// Skills (the open Agent Skills format): a folder with a SKILL.md file whose first lines name the
// skill and say when to use it, followed by its instructions (and, optionally, more files). The
// model sees only each skill's name and description; it reads a skill's instructions (and its
// files) only when it decides to use it, through the load_skill and read_skill_file tools.
// Skills are text: LMZH reads them, never runs anything from them. On by default, but nothing
// happens until the user adds a skill or turns on one of LMZH's own example skills.
const { dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings.cjs');
const paths = require('./paths.cjs');
const scanner = require('./scanner.cjs');
const { withFile } = require('./fileread.cjs');

const SKILL_FILE = 'SKILL.md';
const MAX_SKILL_TEXT = 100 * 1024;  // a SKILL.md read whole up to this size
const MAX_FILE_TEXT = 200 * 1024;   // one extra file of a skill
const MAX_COPY = 20 * 1024 * 1024;  // a skill folder added from the PC, in all

/** LMZH's own example skills (shipped with the app) and the user's skills (in LMZH's data folder). */
const builtInDir = () => path.join(paths.packaged() ? process.resourcesPath : path.join(__dirname, '..'), 'skills');
// The app's own data folder (the self-test's private one while a test runs), never the project's.
const userDir = () => {
  const { app } = (() => { const e = require('electron'); return typeof e === 'object' ? e : {}; })();
  return path.join(app && app.getPath ? app.getPath('userData') : paths.dataDir(), 'skills');
};

/** LMZH's own skills that are in use from the start (the others wait until turned on). */
const ON_BY_DEFAULT = ['lmzh:skill-maker'];

function prefs() {
  const s = settings.get().skills || {};
  return { on: s.on !== false, enabled: Array.isArray(s.enabled) ? s.enabled : [], disabled: Array.isArray(s.disabled) ? s.disabled : [] };
}

/** The first lines of SKILL.md between --- lines: name and description (simple "key: value" lines). */
function frontMatter(text) {
  const m = String(text).match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  const out = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_-]+)\s*:\s*(.*)$/);
    if (kv) out[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

function readSkill(dir, builtIn) {
  try {
    const text = withFile(path.join(dir, SKILL_FILE), (f) => (f.size > MAX_SKILL_TEXT ? null : f.read().toString('utf8')));
    if (text === null) return null;
    const fm = frontMatter(text);
    const name = String(fm.name || path.basename(dir)).trim().slice(0, 64);
    const description = String(fm.description || '').trim().slice(0, 1024);
    if (!name || !description) return null; // the format needs both
    return { id: `${builtIn ? 'lmzh' : 'user'}:${path.basename(dir)}`, name, description, builtIn, dir };
  } catch { return null; }
}

function scan(dir, builtIn) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => e.isDirectory()).map((e) => readSkill(path.join(dir, e.name), builtIn)).filter(Boolean);
}

/**
 * Every skill with whether it is in use: the user's skills are in use unless turned off; LMZH's
 * own example skills only once turned on.
 */
function list() {
  const p = prefs();
  return [...scan(userDir(), false), ...scan(builtInDir(), true)].map((s) => ({
    id: s.id, name: s.name, description: s.description, builtIn: s.builtIn,
    enabled: s.builtIn ? (p.enabled.includes(s.id) || (ON_BY_DEFAULT.includes(s.id) && !p.disabled.includes(s.id))) : !p.disabled.includes(s.id),
  }));
}

/** The skills the model may use now (the feature on, the skill in use). */
function active() {
  if (!prefs().on) return [];
  const all = [...scan(userDir(), false), ...scan(builtInDir(), true)];
  const ids = new Set(list().filter((s) => s.enabled).map((s) => s.id));
  return all.filter((s) => ids.has(s.id));
}

function status() { return { on: prefs().on, skills: list() }; }

function set(patch) {
  const p = prefs();
  const next = { on: p.on, enabled: p.enabled, disabled: p.disabled };
  if (typeof patch.on === 'boolean') next.on = patch.on;
  if (typeof patch.id === 'string' && typeof patch.enabled === 'boolean') {
    const s = list().find((x) => x.id === patch.id);
    // Two skills with the same name are never on at once (the model could not tell them apart).
    if (s && patch.enabled && list().some((x) => x.id !== s.id && x.enabled && x.name.toLowerCase() === s.name.toLowerCase())) {
      throw new Error(`Another skill named "${s.name}" is on. Turn that one off first.`);
    }
    if (s) {
      if (s.builtIn) {
        next.enabled = patch.enabled ? [...new Set([...p.enabled, s.id])] : p.enabled.filter((x) => x !== s.id);
        // One that starts on is remembered as turned off.
        if (ON_BY_DEFAULT.includes(s.id)) next.disabled = patch.enabled ? p.disabled.filter((x) => x !== s.id) : [...new Set([...p.disabled, s.id])];
      } else next.disabled = patch.enabled ? p.disabled.filter((x) => x !== s.id) : [...new Set([...p.disabled, s.id])];
    }
  }
  settings.update({ skills: next });
  return status();
}

const safeFolder = (s) => String(s).replace(/[<>:"|?*\\/\u0000-\u001f]+/g, '_').replace(/^\.+/, '_').slice(0, 80) || 'skill';

/** Copies a folder (with SKILL.md in it) the user picks into LMZH's skills. The original is only read. */
async function add(win) {
  const r = await dialog.showOpenDialog(win, { title: 'Add a skill: choose its folder (the one with SKILL.md)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ...status(), added: '' };
  return addFrom(win, r.filePaths[0]);
}

/** Adds the skill in folder `from` (scanned first, then copied into LMZH's skills folder). */
async function addFrom(win, from) {
  const skill = readSkill(from, false);
  if (!skill) throw new Error('That folder has no usable SKILL.md (it needs a name and a description at the top).');
  // Two skills with one name: the model and "/name" could reach only one of them.
  if (active().some((x) => x.name.toLowerCase() === skill.name.toLowerCase()) || scan(userDir(), false).some((x) => x.name.toLowerCase() === skill.name.toLowerCase())
    || scan(builtInDir(), true).some((x) => x.name.toLowerCase() === skill.name.toLowerCase())) {
    throw new Error(`You already have a skill named "${skill.name}". Remove or rename one of them first.`);
  }
  // NVIDIA skill scanner first (on by default): anything it finds is shown, and the user decides.
  const checked = await scanner.scan(from);
  if (!(await scanner.confirm(win, `the skill "${skill.name}"`, checked))) return { ...status(), added: '', scan: checked };
  let total = 0;
  const copy = (src, dst, depth) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const s = path.join(src, e.name);
      const d = path.join(dst, e.name);
      if (e.isDirectory()) { if (depth < 4) copy(s, d, depth + 1); continue; }
      if (!e.isFile()) continue;
      total += fs.statSync(s).size;
      if (total > MAX_COPY) throw new Error('That skill folder is over 20 MB: LMZH takes skills up to 20 MB.');
      fs.copyFileSync(s, d);
    }
  };
  let dest = path.join(userDir(), safeFolder(path.basename(from)));
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(userDir(), `${safeFolder(path.basename(from))}-${n}`);
  try { copy(from, dest, 0); } catch (e) { fs.rmSync(dest, { recursive: true, force: true }); throw e; }
  return { ...status(), added: skill.name, scan: checked };
}

/**
 * Saves a skill a model wrote with skill-maker (the user allowed it in the chat): `skill` =
 * { name, files: [{ path, content }] }. Only plain text files with safe names; SKILL.md must name the
 * skill and describe it. It is written to a temporary folder, then added like any skill: the NVIDIA
 * scanner checks it first and asks the user if it finds anything.
 */
async function saveNew(win, skill) {
  const name = String(skill?.name || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+){0,7}$/.test(name) || name.length > 64) throw new Error('The skill name must be lowercase words joined by hyphens, like meeting-minutes.');
  const files = Array.isArray(skill?.files) ? skill.files : [];
  if (!files.length || files.length > 10) throw new Error('A skill needs SKILL.md and at most 10 files.');
  let total = 0;
  const clean = files.map((f) => {
    const rel = String(f?.path || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!/^[\w.-]+(\/[\w.-]+){0,2}$/.test(rel) || rel.split('/').some((x) => /^\.+$/.test(x) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x))
      || !/\.(md|txt|json|csv|ya?ml)$/i.test(rel)) {
      throw new Error(`"${rel}" is not allowed: only text files (.md, .txt, .json, .csv, .yaml) with plain names.`);
    }
    const content = String(f?.content ?? '');
    total += Buffer.byteLength(content);
    if (Buffer.byteLength(content) > MAX_FILE_TEXT || total > 512 * 1024) throw new Error('The skill is too big (at most 200 KB a file, 512 KB in all).');
    return { rel, content };
  });
  if (new Set(clean.map((f) => f.rel.toLowerCase())).size !== clean.length) throw new Error('Each file name may appear only once (names that differ only in capital letters are the same file on Windows).');
  const main = clean.find((f) => f.rel === SKILL_FILE);
  if (!main) throw new Error('A skill needs a file named SKILL.md.');
  const fm = frontMatter(main.content);
  if (!fm.name || !fm.description) throw new Error('SKILL.md must start with front matter (--- lines) holding its name and description.');
  if (String(fm.name).toLowerCase() !== name) throw new Error(`The name in SKILL.md ("${fm.name}") must be "${name}".`);
  if (scan(userDir(), false).some((s) => s.name.toLowerCase() === name) || scan(builtInDir(), true).some((s) => s.name.toLowerCase() === name)) {
    throw new Error(`There is already a skill named ${name}. Choose another name (for example ${name}-2).`);
  }
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lmzh-new-skill-'));
  const dir = path.join(tmp, name);
  try {
    for (const f of clean) {
      const dest = path.join(dir, ...f.rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, f.content);
    }
    return await addFrom(win, dir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** A skill by its id (user:folder or lmzh:folder), with its folder. */
function byId(id) {
  const s = [...scan(userDir(), false), ...scan(builtInDir(), true)].find((x) => x.id === String(id));
  if (!s) throw new Error('That skill is gone.');
  return s;
}

/** The files of a skill (to view them): [{ path, size, text }] where text says whether LMZH shows it. */
function files(id) {
  const s = byId(id);
  const out = [];
  const walk = (dir, rel, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => (a.name === SKILL_FILE ? -1 : b.name === SKILL_FILE ? 1 : a.name.localeCompare(b.name)))) {
      if (e.name.startsWith('.') || e.isSymbolicLink() || out.length >= 200) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < 4) walk(path.join(dir, e.name), r, depth + 1); continue; }
      if (!e.isFile()) continue;
      const size = fs.statSync(path.join(dir, e.name)).size;
      out.push({ path: r, size, text: /\.(md|txt|json|csv|ya?ml|py|js|ts|sh|ps1|html|css|xml|toml|ini)$/i.test(e.name) && size <= MAX_FILE_TEXT });
    }
  };
  walk(s.dir, '', 0);
  return { id: s.id, name: s.name, builtIn: s.builtIn, files: out };
}

/** One file of a skill, as text (read only; inside the skill's folder only). */
function fileText(id, rel) {
  const s = byId(id);
  const full = path.join(s.dir, ...String(rel).split('/'));
  let text = null; // null: missing, unreadable or not a file; false: too big
  if (inside(s.dir, full)) {
    try { text = withFile(full, (f) => (f.size > MAX_FILE_TEXT ? false : f.read().toString('utf8'))); } catch { text = null; }
  }
  if (text === null) throw new Error('That file is not in the skill.');
  if (text === false) throw new Error('That file is too big to show here.');
  return text;
}

/** Shows the skill's folder in Explorer (or the Linux file manager), SKILL.md picked. */
function reveal(id) {
  const s = byId(id);
  require('electron').shell.showItemInFolder(path.join(s.dir, SKILL_FILE));
  return true;
}

/**
 * Duplicate to edit: copies one of LMZH's own skills into the user's skills as "<name>-copy" (its
 * name in SKILL.md changed to match), in use at once; the built-in one is turned off so the two do
 * not both answer. The copy is LMZH's own text, so it needs no scan.
 */
function duplicate(id) {
  const s = byId(id);
  if (!s.builtIn) throw new Error('Your own skills can be edited in their folder (Open in folder).');
  let name = `${s.name}-copy`;
  for (let n = 2; scan(userDir(), false).some((x) => x.name === name); n++) name = `${s.name}-copy-${n}`;
  let dest = path.join(userDir(), safeFolder(name));
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(userDir(), `${safeFolder(name)}-${n}`); // never over a folder that is there
  fs.mkdirSync(userDir(), { recursive: true });
  fs.cpSync(s.dir, dest, { recursive: true, filter: (src) => !path.basename(src).startsWith('.') });
  const md = path.join(dest, SKILL_FILE);
  fs.writeFileSync(md, fs.readFileSync(md, 'utf8').replace(/^(\uFEFF?---\r?\n[\s\S]*?^name:\s*).*$/m, `$1${name}`));
  set({ id: s.id, enabled: false });
  return { ...status(), added: name, id: `user:${path.basename(dest)}` };
}

/** Removes one of the user's skills (LMZH's copy only; LMZH's own examples are only turned off). */
function remove(id) {
  const s = scan(userDir(), false).find((x) => x.id === String(id));
  if (!s) throw new Error('Only skills you added can be removed.');
  fs.rmSync(s.dir, { recursive: true, force: true });
  // Its on/off choice goes too: a skill added again later under the same folder name starts on.
  const p = prefs();
  settings.update({ skills: { on: p.on, enabled: p.enabled.filter((x) => x !== s.id), disabled: p.disabled.filter((x) => x !== s.id) } });
  return status();
}

/** Inside `parent` (after resolving any ".." in it)? */
function inside(parent, child) {
  // Real paths: a link inside a skill folder that points elsewhere is outside it.
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const rel = path.relative(real(parent), real(child));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The tool load_skill: a skill's instructions, found by its name. */
function load(name) {
  const s = active().find((x) => x.name.toLowerCase() === String(name || '').trim().toLowerCase());
  if (!s) {
    return { ok: false, missing: true, text: `No skill named "${name}". Do not make one: answer the user's request yourself, without a skill. `
      + `(Skills you have: ${active().map((x) => x.name).join(', ') || 'none'}. Use skill-maker only when the user asks for a skill.)` };
  }
  const text = fs.readFileSync(path.join(s.dir, SKILL_FILE), 'utf8').slice(0, MAX_SKILL_TEXT);
  const files = [];
  const walk = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || files.length >= 50) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && e.name !== SKILL_FILE) files.push(path.relative(s.dir, p).split(path.sep).join('/'));
    }
  };
  try { walk(s.dir, 0); } catch { /* no more files */ }
  return { ok: true, skill: s.name, text: files.length ? `${text}\n\n(Files in this skill, readable with read_skill_file: ${files.join(', ')})` : text };
}

/** The tool read_skill_file: one more file of a skill (text only, inside the skill's folder). */
function readFile(name, file) {
  const s = active().find((x) => x.name.toLowerCase() === String(name || '').trim().toLowerCase());
  if (!s) return { ok: false, missing: true, text: `No skill named "${name}".` };
  const p = path.join(s.dir, String(file || ''));
  if (!inside(s.dir, p)) return { ok: false, text: 'That file is not part of the skill.' };
  try {
    return withFile(p, (f) => {
      const buf = f.read(MAX_FILE_TEXT);
      if (buf.includes(0)) return { ok: false, text: 'That file is not text.' };
      return { ok: true, skill: s.name, text: buf.toString('utf8') };
    }, () => ({ ok: false, text: 'Not a file.' }));
  } catch { return { ok: false, text: 'That file could not be read.' }; }
}

/** What the model is told about skills (none: nothing at all). */
function systemText() {
  const a = active();
  if (!a.length) return '';
  return ["You have skills: instructions for particular tasks. Only when the request clearly matches a skill's description, first call the tool",
    'load_skill with its exact name to read its instructions, then follow them. Never guess a skill from a word you do not know. Skills:',
    ...a.map((s) => `- ${s.name}: ${s.description}`)].join('\n');
}

module.exports = { status, set, add, addFrom, saveNew, files, fileText, reveal, duplicate, remove, list, active, load, readFile, systemText, frontMatter };
