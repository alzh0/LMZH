// Projects: a name, instructions for every chat in it, and text
// files it knows about. One JSON file per project in the app's data folder (data/projects).
// Files are COPIED in when added (the user's own files are only read, never changed).
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { withFile } = require('./fileread.cjs');

const ID = /^[a-z0-9-]{8,64}$/;
const FILE_LIMIT = 1024 * 1024;   // 1 MB of text a file
const FILES_MAX = 20;
const dir = () => path.join(app.getPath('userData'), 'projects');

/** Renames, trying again for a moment if Windows briefly holds the file (antivirus, the indexer). */
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      const until = Date.now() + 40 * (i + 1); while (Date.now() < until) { /* wait */ }
    }
  }
}

function fileFor(id) {
  if (!ID.test(String(id))) throw new Error('Bad project id');
  return path.join(dir(), `${id}.json`);
}

function readJson(f) {
  for (let i = 0; ; i++) {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {
      if (e.code === 'ENOENT' || e instanceof SyntaxError || i >= 4) return null;
      const until = Date.now() + 50 * (i + 1); while (Date.now() < until) { /* held for a moment (antivirus, the indexer) */ }
    }
  }
}

function cleanFile(f) {
  const name = path.basename(String(f?.name ?? '')).slice(0, 200);
  const text = String(f?.text ?? '');
  if (!name || text.length > FILE_LIMIT) return null;
  return { name, text };
}

function list() {
  fs.mkdirSync(dir(), { recursive: true });
  return fs.readdirSync(dir()).filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(dir(), f))).filter(Boolean)
    .map((p) => ({ id: p.id, name: p.name, files: p.files.length, updatedAt: p.updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function get(id) { return readJson(fileFor(id)); }

/** Saves a project whole (name, instructions, files); a new one gets an id. */
function save(p) {
  const id = p.id && ID.test(p.id) ? p.id : crypto.randomUUID();
  const old = p.id ? get(id) : null;
  const full = {
    id,
    name: String(p.name || 'Untitled project').trim().slice(0, 80),
    instructions: String(p.instructions ?? '').slice(0, 20000),
    files: (Array.isArray(p.files) ? p.files : old?.files || []).map(cleanFile).filter(Boolean).slice(0, FILES_MAX),
    createdAt: old?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${fileFor(id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(full));
  renameRetry(tmp, fileFor(id));
  return full;
}

/** Removes the project's own file only, wiped (its chats stay, as ordinary chats). */
function remove(id) {
  const f = fileFor(id); // checks the id
  try { require('./wipe.cjs').wipeFile(f); } catch { try { fs.unlinkSync(f); } catch { /* already gone */ } }
  return true;
}

/** True when the bytes look like text (UTF-8, no NUL bytes). */
function isText(buf) {
  if (buf.includes(0)) return false;
  const s = buf.toString('utf8');
  return !s.includes('�');
}

/** Reads text files the user picked; anything too big or not text is skipped with a reason. */
function readTextFiles(paths) {
  const files = [];
  const skipped = [];
  for (const p of paths) {
    const name = path.basename(p);
    try {
      const why = withFile(p, (f) => {
        if (f.size > FILE_LIMIT) return 'over 1 MB';
        const buf = f.read();
        if (!isText(buf)) return 'not a text file';
        files.push({ name, text: buf.toString('utf8') });
        return '';
      }, () => 'could not be read');
      if (why) skipped.push(`${name} (${why})`);
    } catch { skipped.push(`${name} (could not be read)`); }
  }
  return { files, skipped };
}

/** Opens Windows' file picker and adds the chosen text files to the project. */
async function addFiles(win, id) {
  const p = get(id);
  if (!p) return null;
  const r = await dialog.showOpenDialog(win, { title: 'Add files to the project', properties: ['openFile', 'multiSelections'] });
  if (r.canceled) return { project: p, skipped: [] };
  const { files, skipped } = readTextFiles(r.filePaths);
  // A project keeps at most FILES_MAX files: the ones past that are named, never dropped silently.
  const room = Math.max(0, FILES_MAX - p.files.length);
  for (const f of files.slice(room)) skipped.push(`${f.name} (a project holds at most ${FILES_MAX} files)`);
  return { project: save({ ...p, files: [...p.files, ...files.slice(0, room)] }), skipped };
}

module.exports = { list, get, save, remove, addFiles, readTextFiles, isText, FILE_LIMIT };
