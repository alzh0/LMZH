// Desktop touches: zoom (Ctrl+= / Ctrl+- / Ctrl+0), a tray icon,
// "close to tray", quick entry from anywhere (Ctrl+Alt+Space) and start at login. Close to tray is on
// by default on Windows (off on Linux, where many desktops show no tray); the others are off until the
// user turns them on in Settings. Nothing here goes online.
const { app, BrowserWindow, Menu, Tray, globalShortcut } = require('electron');
const path = require('node:path');
const settings = require('./settings.cjs');

const QUICK_KEY = 'Control+Alt+Space';
const ZOOM_MIN = -3;
const ZOOM_MAX = 4;
const TEST = !!process.env.LMZH_SELFTEST; // the self-test never touches Windows (tray, hotkey, login)

let tray = null;
let quickFailed = false; // Ctrl+Alt+Space is taken by another program
/** Closing the window keeps LMZH in the tray: the user's choice, else on (Windows) or off (Linux). */
const closeToTray = () => {
  const v = settings.get().closeToTray;
  return typeof v === 'boolean' ? v : process.platform !== 'linux';
};
let quitting = false;
let loginForTest = false;

/** The main window (never the engine log's own window). */
function mainWindow() { return BrowserWindow.getAllWindows().find((w) => !w.lmzhLog && !w.isDestroyed()) || null; }

let maker = null; // opens a new main window (main.cjs), after the window was closed while the server kept running

function show(win = mainWindow()) {
  if (!win && maker) win = maker();
  if (!win) return null;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return win;
}

/** The tray picture: the app icon (logo B, the LZ ribbon) at tray size. */
function trayImage() {
  return require('./icon.cjs').appIcon(32);
}

function newChat() {
  const win = show();
  if (win) win.webContents.send('app:quick-entry');
}

/** The tray menu; while the Local server runs it says so, with a way to stop it. */
function trayMenu() {
  const api = require('./apiServer.cjs');
  const st = api.status();
  return Menu.buildFromTemplate([
    { label: 'Open LMZH', click: () => show() },
    { label: 'New chat', click: newChat },
    ...(st.running ? [{ type: 'separator' }, { label: `Local server on port ${st.activePort}`, enabled: false },
      { label: 'Stop the local server', click: () => { api.stop().catch(() => {}); } }] : []),
    { type: 'separator' },
    { label: 'Quit LMZH', click: () => { quitting = true; app.quit(); } },
  ]);
}
function refreshTray() {
  if (!tray) return;
  const st = require('./apiServer.cjs').status();
  tray.setToolTip(st.running ? `LM Manager LMZH (local server on port ${st.activePort})` : 'LM Manager LMZH');
  tray.setContextMenu(trayMenu());
}

function makeTray() {
  if (TEST || tray) return;
  tray = new Tray(trayImage());
  refreshTray();
  require('./apiServer.cjs').onEvent((kind) => { if (kind === 'state') refreshTray(); });
  tray.on('click', () => show());
}

/**
 * Whether LMZH keeps running with no window: only with a tray icon (to open it again or quit), while the
 * Local server runs and the user chose "Keep the server running when the window is closed".
 */
function keepAliveWhen({ hasTray, quitting: q, running, keepRunning }) { return !!hasTray && !q && !!running && !!keepRunning; }
function keepAlive() {
  const api = require('./apiServer.cjs');
  return keepAliveWhen({ hasTray: !!tray, quitting, running: api.running(), keepRunning: api.status().keepRunning });
}

function applyQuickEntry() {
  if (TEST) return false;
  globalShortcut.unregister(QUICK_KEY);
  quickFailed = false;
  if (!settings.get().quickEntry) return false;
  const ok = globalShortcut.register(QUICK_KEY, newChat);
  quickFailed = !ok;
  return ok;
}

function applyLogin(on) {
  if (TEST) { loginForTest = on; return; }
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: app.isPackaged ? [] : [path.join(__dirname, '..')] });
}

function loginOn() {
  if (TEST) return loginForTest;
  const args = app.isPackaged ? [] : [path.join(__dirname, '..')];
  return app.getLoginItemSettings({ path: process.execPath, args }).openAtLogin;
}

/** Zoom keys and the saved zoom for a window; close to tray for the main one. */
function attach(win) {
  attachZoom(win);
  win.on('close', (e) => {
    if (!quitting && !TEST && tray && closeToTray()) { e.preventDefault(); win.hide(); }
  });
}

/** Ctrl+= / Ctrl+- / Ctrl+0 and the saved zoom, for any LMZH window. */
function attachZoom(win) {
  const zoom = () => Number(settings.get().zoom) || 0;
  win.webContents.on('did-finish-load', () => win.webContents.setZoomLevel(zoom()));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return;
    let z = null;
    if (input.key === '=' || input.key === '+') z = zoom() + 0.5;
    else if (input.key === '-') z = zoom() - 0.5;
    else if (input.key === '0') z = 0;
    if (z === null) return;
    e.preventDefault();
    z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    settings.update({ zoom: z });
    win.webContents.setZoomLevel(z);
  });
}

function start() {
  makeTray();
  applyQuickEntry();
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

function status() {
  const s = settings.get();
  return { quickEntry: !!s.quickEntry && !quickFailed, quickFailed, quickKey: 'Ctrl+Alt+Space', closeToTray: closeToTray(),
    startAtLogin: loginOn(), zoom: Number(s.zoom) || 0 };
}

/** Changes the user's desktop settings; returns them all. */
function set(patch) {
  if (typeof patch.quickEntry === 'boolean') { settings.update({ quickEntry: patch.quickEntry }); applyQuickEntry(); }
  if (typeof patch.closeToTray === 'boolean') settings.update({ closeToTray: patch.closeToTray });
  if (typeof patch.startAtLogin === 'boolean') applyLogin(patch.startAtLogin);
  // Zoom (the welcome screen and Settings): a level, as Ctrl+= and Ctrl+- set it, for every window.
  if (typeof patch.zoom === 'number' && Number.isFinite(patch.zoom)) {
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(patch.zoom)));
    settings.update({ zoom: z });
    for (const w of require('electron').BrowserWindow.getAllWindows()) w.webContents.setZoomLevel(z);
  }
  return status();
}

module.exports = { attach, attachZoom, start, status, set, show, trayImage, keepAlive, keepAliveWhen, mainWindow, setMaker: (fn) => { maker = fn; } };
