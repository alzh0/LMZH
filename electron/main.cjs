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

// The data folder (electron/paths.cjs): the project's data/ when started from the project,
// %APPDATA%\LMZH when installed (its first start copies the project's data over, never moves it).
// The self-test uses its own data folder, so it never changes the user's settings or chats.
const paths = require('./paths.cjs');
paths.importProjectData();
app.setPath('userData', process.env.LMZH_SELFTEST
  ? path.join(process.env.LMZH_SELFTEST, 'userdata')
  : paths.dataDir());

// Linux: spell checking with the English dictionary that ships with LMZH. Chromium looks in
// <data>/Dictionaries before it would download one, so it finds this copy and never goes online.
// (Windows uses its own spell checker; LMZH keeps spell checking off there.)
const LINUX_SPELL = process.platform === 'linux';
const DICTIONARY = 'en-US-10-2.bdic';
const fsSync = require('node:fs');
if (LINUX_SPELL) {
  try {
    const from = path.join(paths.packaged() ? process.resourcesPath : path.join(__dirname, '..'), 'dictionaries', DICTIONARY);
    const dir = path.join(app.getPath('userData'), 'Dictionaries');
    const to = path.join(dir, DICTIONARY);
    if (fsSync.existsSync(from) && (!fsSync.existsSync(to) || fsSync.statSync(to).size !== fsSync.statSync(from).size)) {
      fsSync.mkdirSync(dir, { recursive: true });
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
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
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
      webviewTag: false, spellcheck: LINUX_SPELL,
      backgroundThrottling: show, // the hidden self-test window keeps drawing
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  desktop.attach(win);
  win.loadURL('app://lmzh/index.html');
  return win;
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  lockDown(session.defaultSession);
  serveAppFiles();
  ipc.wire();
  require('./engines.cjs').refresh().catch(() => {}); // which engine runs models on this hardware
  if (process.env.LMZH_SELFTEST) {
    await require('./selftest.cjs').run({ createWindow, blocked, outDir: process.env.LMZH_SELFTEST, engine, ipc });
    return;
  }
  ipc.loadStartModel();
  createWindow();
  require('./mcp.cjs').startAll(); // the tool servers the user added (none at first)
  desktop.start();
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { engine.stop(); require('./slots.cjs').unloadAll(); require('./colibri.cjs').stop(); require('./apiServer.cjs').stop(); require('./helper.cjs').stop(); require('./mcp.cjs').stopAll(); });
