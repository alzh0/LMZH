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
  'profile', 'styles', 'style', 'chatFont', 'thinking',
  'quickEntry', 'closeToTray', 'zoom', 'colibriFolder', 'speeds', 'autoSwitch', 'power', 'helper', 'welcomed', 'filesReading', 'skills', 'mcp', 'scanner', 'engine', 'spill', 'autoUnload', 'hub']);

function file() { return path.join(app.getPath('userData'), 'settings.json'); }

function readRaw() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; }
}

function get() { return { ...DEFAULTS, ...readRaw() }; }

/** Saves the given keys only; unknown keys and internetAccess are refused. */
function update(patch) {
  const raw = readRaw();
  for (const [k, v] of Object.entries(patch)) {
    if (!WRITABLE.has(k)) throw new Error(`Setting ${k} cannot be changed here.`);
    raw[k] = v;
  }
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(raw, null, 2));
  return get();
}

/** Internet access: true ONLY when the user turned it on. Off by default. */
function internetAccess() {
  return readRaw().internetAccess === true;
}

/** Only for electron/internet.cjs, after the user's confirm (on) or at once (off). */
function setInternetAccess(on) {
  const raw = readRaw();
  raw.internetAccess = on === true;
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(raw, null, 2));
  return raw.internetAccess;
}

module.exports = { get, update, internetAccess, setInternetAccess };
