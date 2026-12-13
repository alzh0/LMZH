// The user's app settings, saved in LMZH's data folder (data/settings.json while in development).
// Offline rule: `internetAccess` is never written by update(); only setInternetAccess() may, which the
// Internet access switch calls after the user confirmed the warning (electron/internet.cjs).
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths.cjs');

/**
 * The project's models folder, plus the folders the user adds. The self-tests run with their own
 * empty data folder, so they start from the user's model folders to find the test models.
 */
function defaultFolders() {
  if (process.env.LMZH_SELFTEST) {
    try {
      const f = JSON.parse(fs.readFileSync(path.join(paths.dataDir(), 'settings.json'), 'utf8')).modelFolders;
      if (Array.isArray(f) && f.length) return f;
    } catch { /* no user settings yet */ }
  }
  return [paths.projectModels()].filter(Boolean);
}

const DEFAULTS = {
  modelFolders: defaultFolders(),
  models: {},        // per model file: { gpuLayers, context }
  lastModel: '',     // the file loaded last, loaded again at start
  chatDefaults: null, // settings for new chats (system prompt, sampling)
};
const WRITABLE = new Set(['modelFolders', 'models', 'lastModel', 'chatDefaults', 'presets', 'server',
  'profile', 'styles', 'style', 'chatFont', 'thinking', 'typoHelp', 'spellCheck', 'sidebar', 'look', 'behave', 'modelOpts', 'modelLib', 'modelChatDefaults',
  'quickEntry', 'closeToTray', 'zoom', 'colibriFolder', 'speeds', 'autoSwitch', 'power', 'helper', 'welcomed', 'filesReading', 'skills', 'mcp', 'scanner', 'engine', 'spill', 'autoUnload', 'hub', 'images', 'hw', 'engineCfg', 'dev', 'codeRunner', 'docSearch', 'speech', 'appUpdates']);

function file() { return path.join(app.getPath('userData'), 'settings.json'); }

/**
 * The saved settings. A missing file is a first start ({}). A file that cannot be read as JSON is
 * kept aside (settings.json.broken) and the last good copy (settings.json.bak) is used, so one bad
 * write never resets every setting.
 */
let lastGood = null; // the last settings read or written, for a read that fails for a moment
function readRaw(strict = false) {
  let text;
  for (let i = 0; ; i++) {
    try { text = fs.readFileSync(file(), 'utf8'); break; } catch (e) {
      if (e.code === 'ENOENT') return {}; // a first start
      if (i >= 4) {
        if (strict) throw new Error(`LMZH could not read its settings (${e.code || e.message}). Nothing was changed.`);
        return lastGood ? JSON.parse(JSON.stringify(lastGood)) : {};
      }
      const until = Date.now() + 50 * (i + 1); while (Date.now() < until) { /* held for a moment (antivirus, the indexer) */ }
    }
  }
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) { lastGood = v; return JSON.parse(JSON.stringify(v)); }
  } catch { /* damaged: fall back below */ }
  try { fs.copyFileSync(file(), `${file()}.broken-${Date.now()}`); } catch { /* keep going */ }
  try {
    const good = JSON.parse(fs.readFileSync(file() + '.bak', 'utf8'));
    delete good.internetAccess; // fail closed: the user turns Internet access on again if wanted
    write(good, false);
    return good;
  } catch { return {}; }
}

/** Writes to a temporary file and renames it over settings.json, keeping the previous copy as .bak. */
function write(raw, backup = true) {
  fs.mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 });
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(raw, null, 2), { mode: 0o600 }); // this user only (Linux)
  lastGood = JSON.parse(JSON.stringify(raw));
  if (backup) { try { if (fs.existsSync(file())) fs.copyFileSync(file(), file() + '.bak'); } catch { /* no backup this time */ } }
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file()); return; } catch (e) {
      if (i >= 4) throw e;
      const until = Date.now() + 50 * (i + 1); while (Date.now() < until) { /* brief wait: antivirus or indexer */ }
    }
  }
}

function get() { return { ...DEFAULTS, ...readRaw() }; }

/** Saves the given keys only; unknown keys and internetAccess are refused. */
function update(patch) {
  const raw = readRaw(true); // never write over a file that could not be read
  for (const [k, v] of Object.entries(patch)) {
    if (!WRITABLE.has(k)) throw new Error(`Setting ${k} cannot be changed here.`);
    raw[k] = v;
  }
  write(raw);
  return get();
}

/** Internet access: true ONLY when the user turned it on. Off by default. */
function internetAccess() {
  return readRaw().internetAccess === true;
}

/** Only for electron/internet.cjs, after the user's confirm (on) or at once (off). */
function setInternetAccess(on) {
  const raw = readRaw(true);
  raw.internetAccess = on === true;
  write(raw);
  return raw.internetAccess;
}

/**
 * Wipes the old copies of the settings (settings.json.bak and any settings.json.broken-*): after "Clear
 * all memories" or "Delete all chats" they would still hold the forgotten name, preferences and per-chat
 * answers. The next change makes a fresh backup of the settings as they are then.
 */
function forgetBackup() {
  const { wipeFile } = require('./wipe.cjs');
  const base = path.basename(file());
  let names = [];
  try { names = fs.readdirSync(path.dirname(file()), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name); } catch { return 0; }
  let n = 0;
  for (const name of names) {
    if (name !== `${base}.bak` && !/^settings\.json\.broken-\d{1,16}$/.test(name)) continue;
    try { if (wipeFile(path.join(path.dirname(file()), name))) n++; } catch { /* held: wiped next time */ }
  }
  return n;
}

module.exports = { get, update, internetAccess, setInternetAccess, forgetBackup };
