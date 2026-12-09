// The LMZH Hub: browse and add presets and skills that LMZH users share, from a public GitHub
// repository. READY BUT SWITCHED OFF: nothing of it shows or runs until HUB_AVAILABLE is true (the
// Hub repository must exist and be public first; see Docs/hub.md). Then too it is off by default, works
// only while Internet access is on, checks every file against the checksum the index lists, and runs
// every skill through the NVIDIA skill scanner before adding it, as a skill added by hand is. Sharing
// is never automatic: "Share" only prepares a file and opens the Hub's page in the user's browser.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const settings = require('./settings.cjs');

/** Turn on once the Hub repository is public (Docs/hub.md). */
const HUB_AVAILABLE = false;
const HUB_REPO = 'alzh0/LMZH-Hub';
const BASE = () => (process.env.LMZH_SELFTEST && process.env.LMZH_HUB_BASE) || `https://raw.githubusercontent.com/${HUB_REPO}/main`;
const SHARE_PAGE = `https://github.com/${HUB_REPO}/issues/new?labels=share`;
const ITEM_LIMIT = 2 * 1024 * 1024; // one preset or one skill file
const SAFE_PATH = /^[\w.-]+(\/[\w.-]+){0,4}$/;
/** A plain relative path: letters, digits, dot, dash, underscore; never "." or ".." as a part. */
const safePath = (p) => SAFE_PATH.test(String(p)) && !String(p).split('/').some((x) => /^\.+$/.test(x));

const available = () => HUB_AVAILABLE || (!!process.env.LMZH_SELFTEST && !!process.env.LMZH_HUB_BASE);
function status() {
  return { available: available(), on: available() && settings.get().hub?.on === true, internet: settings.internetAccess() };
}
function set(on) {
  if (!available()) return status();
  settings.update({ hub: { on: on === true } });
  return status();
}

function check() {
  if (!status().on) throw new Error('The Hub is off.');
  if (!settings.internetAccess()) throw new Error('Internet access is off. Turn it on in Settings › Privacy to use the Hub.');
}

async function getBytes(rel) {
  if (!safePath(rel)) throw new Error('The Hub listed an unsafe file name.');
  const { net } = require('electron');
  const r = await net.fetch(`${BASE()}/${rel}`);
  if (!r.ok) throw new Error(`The Hub answered ${r.status}.`);
  if (Number(r.headers.get('content-length')) > ITEM_LIMIT) throw new Error('That Hub file is too big.');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > ITEM_LIMIT) throw new Error('That Hub file is too big.');
  return buf;
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/**
 * The Hub's list: index.json = { items: [{ id, kind: 'preset' | 'skill', name, description, author,
 * files: [{ path, sha256 }] }] }. Anything malformed is left out.
 */
async function browse() {
  check();
  let index;
  try { index = JSON.parse((await getBytes('index.json')).toString('utf8')); } catch (e) { throw new Error(`The Hub's list could not be read: ${e.message}`); }
  const items = Array.isArray(index?.items) ? index.items : [];
  return items.filter((i) => i && /^(?!\.+$)[\w.-]{1,64}$/.test(i.id) && ['preset', 'skill'].includes(i.kind) && Array.isArray(i.files) && i.files.length
    && i.files.length <= 50 && i.files.every((f) => safePath(f.path) && /^[0-9a-f]{64}$/.test(String(f.sha256))))
    .map((i) => ({ id: i.id, kind: i.kind, name: String(i.name || i.id).slice(0, 80), description: String(i.description || '').slice(0, 300),
      author: String(i.author || '').slice(0, 60), files: i.files.map((f) => ({ path: f.path, sha256: f.sha256 })) }));
}

/** Adds a Hub item: a preset to the presets, a skill (after the scanner) to the skills. */
async function install(win, id) {
  const item = (await browse()).find((i) => i.id === String(id));
  if (!item) throw new Error('That item is no longer on the Hub.');
  const files = [];
  for (const f of item.files) {
    const b = await getBytes(f.path);
    if (sha(b) !== f.sha256) throw new Error(`${path.posix.basename(f.path)} did not match the Hub's checksum, so nothing was added.`);
    files.push({ ...f, bytes: b });
  }
  if (item.kind === 'preset') {
    const p = JSON.parse(files[0].bytes.toString('utf8'));
    const presets = require('./presets.cjs').save({ name: String(p.name || item.name), settings: p.settings || {} });
    return { kind: 'preset', added: item.name, presets };
  }
  // A skill: its files into a temporary folder that keeps their layout under the item's own folder.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-hub-'));
  const dir = path.join(tmp, item.id);
  try {
    const prefix = commonFolder(item.files.map((f) => f.path));
    for (const f of files) {
      const dest = path.join(dir, ...f.path.slice(prefix.length).split('/'));
      if (!path.resolve(dest).startsWith(path.resolve(dir) + path.sep)) throw new Error('The Hub listed an unsafe file name.');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, f.bytes);
    }
    const r = await require('./skills.cjs').addFrom(win, dir);
    return { kind: 'skill', added: r.added, scan: r.scan };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The folder all the paths share ("skills/meeting-notes/"), so the skill's own layout is kept. */
function commonFolder(paths) {
  const parts = paths.map((p) => p.split('/').slice(0, -1));
  let n = 0;
  while (parts.every((p) => p.length > n && p[n] === parts[0][n])) n++;
  return n ? `${parts[0].slice(0, n).join('/')}/` : '';
}

/** Share (opt-in): a preset as a file the user saves, and the Hub's share page in their browser. */
async function sharePreset(win, presetId) {
  if (!status().on) throw new Error('The Hub is off.');
  const p = require('./presets.cjs').list().find((x) => x.id === String(presetId));
  if (!p) throw new Error('That preset is gone.');
  const { dialog, shell, app } = require('electron');
  const r = await dialog.showSaveDialog(win, { title: 'Save the preset to share', defaultPath: path.join(app.getPath('documents'), `${p.name}.lmzh-preset.json`) });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, JSON.stringify({ name: p.name, settings: p.settings }, null, 2));
  if (settings.internetAccess()) await shell.openExternal(SHARE_PAGE);
  return { ok: true, file: r.filePath };
}

module.exports = { status, set, browse, install, sharePreset, commonFolder, HUB_REPO };
