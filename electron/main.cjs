// LMZH main process: opens the window, serves the app's files on app://lmzh, and keeps
// the app offline unless the user turns on Internet access.
const { app, BrowserWindow, Menu, nativeTheme, protocol, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { isAllowedUrl } = require('./netguard.cjs');
const settings = require('./settings.cjs');
const engine = require('./engine.cjs');
const ipc = require('./ipc.cjs');
const desktop = require('./desktop.cjs');
const privacy = require('./privacy.cjs');
// The same offline lock on the main process's own Node.js connections (sockets, fetch, http, name lookups),
// which do not pass through the session's request guard below. Installed before anything can connect.
require('./nodeguard.cjs').install(() => settings.internetAccess(), (host) => privacy.record(`node://${host}/`, false));

// The data folder (electron/paths.cjs): the project's data/ when started from the project,
// %APPDATA%\LMZH when installed (its first start copies the project's data over, never moves it).
// The self-test uses its own data folder, so it never changes the user's settings or chats.
const paths = require('./paths.cjs');
app.setPath('userData', process.env.LMZH_SELFTEST
  ? path.join(process.env.LMZH_SELFTEST, 'userdata')
  : paths.dataDir());
// Linux: the data folder (settings with the server key, chats) is readable by this user only.
if (process.platform === 'linux') {
  try { require('node:fs').mkdirSync(app.getPath('userData'), { recursive: true, mode: 0o700 }); require('node:fs').chmodSync(app.getPath('userData'), 0o700); } catch { /* best effort */ }
}

// The installer runs "LMZH.exe --lmzh-firewall=on" (after its explanation screen, or on an update
// that keeps the rules): LMZH sets Windows' block rules to match the Internet access switch (Windows
// asks), then quits without opening a window. Exit code: 0 done, 2 Windows' prompt declined, 1 failed.
const FIREWALL_ARG = process.argv.includes('--lmzh-firewall=on');
if (FIREWALL_ARG) {
  app.whenReady().then(async () => {
    let code = 1;
    try {
      const r = await require('./firewall.cjs').apply(!settings.internetAccess());
      code = r.ok ? 0 : r.declined ? 2 : 1;
    } catch (e) { console.error('Setting up the firewall rules:', e); }
    app.exit(code);
  });
}

// One LMZH at a time per data folder: starting it again (for example from the Start menu while it
// sits in the tray) shows the running window instead of loading the model a second time.
const firstInstance = !FIREWALL_ARG && app.requestSingleInstanceLock();
if (firstInstance) paths.importProjectData(); // the first start of an installed LMZH copies the project's data
// The same app id as the installer's shortcuts, so a pinned LMZH has one taskbar button.
if (process.platform === 'win32') app.setAppUserModelId('local.lmzh.app');
if (!firstInstance && !FIREWALL_ARG) app.quit();
app.on('second-instance', () => desktop.show());

// Linux: spell checking with the English dictionary that ships with LMZH. Chromium looks in
// <data>/Dictionaries before it would download one, so it finds this copy and never goes online.
// (Windows uses its own spell checker; LMZH keeps spell checking off there.)
const LINUX_SPELL = process.platform === 'linux';
const DICTIONARY = 'en-US-10-2.bdic';
const fsSync = require('node:fs');
if (LINUX_SPELL && firstInstance) {
  try {
    const from = path.join(paths.packaged() ? process.resourcesPath : path.join(__dirname, '..'), 'dictionaries', DICTIONARY);
    const dir = path.join(app.getPath('userData'), 'Dictionaries');
    const to = path.join(dir, DICTIONARY);
    if (fsSync.existsSync(from) && (!fsSync.existsSync(to) || fsSync.statSync(to).size !== fsSync.statSync(from).size)) {
      fsSync.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fsSync.copyFileSync(from, to);
    }
  } catch { /* no spell checking then; never a download */ }
}

// Chromium's own background calls (component updates, pings, prefetch) are off.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('dns-prefetch-disable');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const DIST = path.join(__dirname, '..', 'dist');
const blocked = []; // outside requests refused this session (for the self-test and logs)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.json': 'application/json' };

// Reads the files straight from disk (file:// itself stays blocked by the guard).
function serveAppFiles() {
  protocol.handle('app', async (request) => {
    let file;
    try { file = path.normalize(path.join(DIST, decodeURIComponent(new URL(request.url).pathname))); } catch { return new Response('Not found', { status: 404 }); }
    if (!file.startsWith(DIST + path.sep)) return new Response('Not found', { status: 404 });
    try {
      const body = await fs.readFile(file);
      const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, { headers: { 'content-type': type } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function lockDown(ses) {
  // Offline: Chromium connects directly (no "automatically detect settings" lookup on the network).
  ses.setProxy(settings.internetAccess() ? { mode: 'system' } : { mode: 'direct' }).catch(() => {});
  ses.webRequest.onBeforeRequest((details, callback) => {
    const ok = isAllowedUrl(details.url, settings.internetAccess());
    if (!ok) blocked.push(details.url);
    privacy.record(details.url, ok); // only counts what the guard decided, for the privacy panel
    callback({ cancel: !ok });
  });
  ses.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  // On Linux, Chromium would fetch a spelling dictionary from Google, outside the request guard
  // above. Its address points at this PC (nothing listens there), and the English dictionary that
  // ships with LMZH is already in place, so nothing is ever fetched.
  if (LINUX_SPELL) {
    ses.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/');
    try { ses.setSpellCheckerLanguages(['en-US']); } catch { /* no dictionary: no spell checking */ }
    ses.setSpellCheckerEnabled(true);
  } else {
    ses.setSpellCheckerEnabled(false);
  }
}

function createWindow({ show = true } = {}) {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 720, minHeight: 500,
    show, paintWhenInitiallyHidden: true,
    // The window's colour before the page paints: Windows' dark or light, so a dark start never flashes light.
    title: 'LM Manager LMZH', backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1a1c' : '#f6f2ea',
    icon: require('./icon.cjs').appIcon(256), // logo B, the LZ ribbon (window and taskbar)
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      devTools: !!process.env.LMZH_SELFTEST, // only the self-tests may look inside the page
      webviewTag: false, spellcheck: LINUX_SPELL,
      backgroundThrottling: show, // the hidden self-test window keeps drawing
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  // Right-click: Cut, Copy, Paste and Select all in text fields (with spelling suggestions where the
  // spell checker is on), Copy on selected text, and nothing on the rest of the window.
  win.webContents.on('context-menu', (_e, p) => {
    const items = [];
    if (p.misspelledWord) {
      for (const w of (p.dictionarySuggestions || []).slice(0, 5)) items.push({ label: w, click: () => win.webContents.replaceMisspelling(w) });
      if (items.length) items.push({ type: 'separator' });
    }
    if (p.isEditable) {
      items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy },
        { role: 'paste', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' });
    } else if (p.selectionText && p.selectionText.trim()) {
      items.push({ role: 'copy' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  desktop.attach(win);
  // A reload or a crashed window ends its replies without telling: their power meters stop too.
  const endMeters = () => { try { require('./power.cjs').endAll(); } catch { /* best effort */ } };
  win.webContents.on('did-start-loading', endMeters);
  win.webContents.on('render-process-gone', endMeters);
  win.loadURL('app://lmzh/index.html');
  return win;
}

app.whenReady().then(async () => {
  if (!firstInstance) return;
  Menu.setApplicationMenu(null);
  lockDown(session.defaultSession);
  serveAppFiles();
  // A problem while starting (a damaged setting, a folder that cannot be written) never leaves LMZH
  // running without a window: it is logged and the window opens anyway.
  try { ipc.wire(); } catch (e) { console.error('Starting LMZH:', e); }
  require('./engines.cjs').refresh().catch(() => {}); // which engine runs models on this hardware
  try { require('./engines.cjs').cleanLeftovers(); } catch { /* best effort */ }
  if (process.env.LMZH_SELFTEST) {
    await require('./selftest.cjs').run({ createWindow, blocked, outDir: process.env.LMZH_SELFTEST, engine, ipc });
    return;
  }
  // Engines a crashed or force-ended LMZH left running are ended first (they would hold graphics memory).
  await require('./orphans.cjs').cleanup().catch(() => 0);
  try { ipc.loadStartModel(); } catch (e) { console.error('Loading the last model:', e); }
  createWindow();
  try { require('./mcp.cjs').startAll(); } catch (e) { console.error('Starting tool servers:', e); } // the tool servers the user added (none at first)
  desktop.start();
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  if (!firstInstance) return; // a second start that only showed the running LMZH
  const steps = [() => require('./discover.cjs').stopAll(), () => require('./engines.cjs').cleanLeftovers(), () => engine.stop(),
    () => require('./slots.cjs').unloadAll(), () => require('./colibri.cjs').stop(), () => require('./apiServer.cjs').stop(),
    () => require('./helper.cjs').stop(), () => require('./mcp.cjs').stopAll(), () => require('./imageEngine.cjs').stopServer()];
  for (const step of steps) { try { step(); } catch { /* the next step still runs */ } }
});
