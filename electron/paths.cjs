// Where LMZH finds its parts and keeps its data.
// - Started from the project folder (`npm start`, development): everything stays in the
//   project, as before: engines in bin/, data in data/, logs in logs/.
// - Installed (packaged by electron-builder): the engines ship inside the install, next to the app
//   (resources\bin); the user's data lives in Windows' usual place, %APPDATA%\LMZH, so a
//   reinstall keeps it; logs go in that data folder too. Model files are never installed: the
//   app reads them where they are (the folders the user adds and the project's models folder).
const fs = require('node:fs');
const path = require('node:path');

// Under plain Node (the guard tests) require('electron') is only a path, with no app.
const { app } = (() => { const e = require('electron'); return typeof e === 'object' ? e : {}; })();
const DEV_ROOT = path.join(__dirname, '..');
const packaged = () => !!(app && app.isPackaged);

// Written into the package at build time (scripts/installer.cjs): the project folder it was built
// from, so the installed app can still find the project's models folder and first-start data.
function buildInfo() {
  try { return JSON.parse(fs.readFileSync(path.join(DEV_ROOT, 'build-info.json'), 'utf8')); } catch { return {}; }
}

/** The project folder: this folder in development, the recorded one when installed. */
function projectFolder() { return packaged() ? (buildInfo().projectFolder || '') : DEV_ROOT; }

/** Where llama.cpp and Colibri are: resources\bin when installed, the project's bin otherwise. */
function binDir() { return packaged() ? path.join(process.resourcesPath, 'bin') : path.join(DEV_ROOT, 'bin'); }

/** The user's real data folder (never the self-test's own one). */
function dataDir() { return packaged() ? path.join(app.getPath('appData'), 'LMZH') : path.join(DEV_ROOT, 'data'); }

/** Engine and Colibri logs. */
function logsDir() { return packaged() ? path.join(dataDir(), 'logs') : path.join(DEV_ROOT, 'logs'); }

/** The project's own models folder, when there is a project folder to point at. */
function projectModels() { const p = projectFolder(); return p ? path.join(p, 'models') : ''; }

// What the first start of the installed app copies over from the project's data folder.
const IMPORT = ['chats', 'projects', 'colibri', 'Local Storage', 'settings.json']; // settings last: their copy marks the import done

/**
 * First start of the installed app: if its data folder has no settings yet, COPY (never move)
 * the user's chats, projects, settings, Colibri tuning and theme from the project's data
 * folder. The project's copy is left as it is. Returns what was copied.
 */
function importProjectData() {
  if (!packaged()) return [];
  const from = projectFolder() && path.join(projectFolder(), 'data');
  const to = dataDir();
  if (!from || !fs.existsSync(path.join(from, 'settings.json')) || fs.existsSync(path.join(to, 'settings.json'))) return [];
  fs.mkdirSync(to, { recursive: true });
  const copied = [];
  for (const name of IMPORT) {
    const src = path.join(from, name);
    if (!fs.existsSync(src)) continue;
    try {
      if (name === 'chats' || name === 'projects') {
        // One file at a time: a file in use is skipped, the others still come over.
        fs.mkdirSync(path.join(to, name), { recursive: true });
        for (const f of fs.readdirSync(src)) {
          if (f === '.trash') continue; // deleted chats are never copied
          try { fs.cpSync(path.join(src, f), path.join(to, name, f), { recursive: true, force: false, errorOnExist: false }); } catch { /* in use: skipped */ }
        }
        copied.push(name);
        continue;
      }
      fs.cpSync(src, path.join(to, name), { recursive: true, force: false, errorOnExist: false });
      if (name === 'settings.json') { // Internet access starts off in the new copy, whatever the project had
        const f = path.join(to, name);
        try { const s = JSON.parse(fs.readFileSync(f, 'utf8')); delete s.internetAccess; fs.writeFileSync(f, JSON.stringify(s, null, 2)); } catch { /* left as copied */ }
      }
      copied.push(name);
    } catch { /* a file in use (the project's copy of LMZH is open): skip it, keep the rest */ }
  }
  return copied;
}

module.exports = { projectFolder, binDir, dataDir, logsDir, projectModels, importProjectData, packaged };
