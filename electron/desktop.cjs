// Desktop touches: zoom (Ctrl+= / Ctrl+- / Ctrl+0), a tray icon,
// "close to tray", quick entry from anywhere (Ctrl+Alt+Space) and start at login. All but zoom
// are off until the user turns them on in Settings. Nothing here goes online.
const { app, BrowserWindow, Menu, Tray, globalShortcut } = require('electron');
const path = require('node:path');
const settings = require('./settings.cjs');

const QUICK_KEY = 'Control+Alt+Space';
const ZOOM_MIN = -3;
const ZOOM_MAX = 4;
const TEST = !!process.env.LMZH_SELFTEST; // the self-test never touches Windows (tray, hotkey, login)

let tray = null;
let quitting = false;
let loginForTest = false;

function mainWindow() { return BrowserWindow.getAllWindows()[0] || null; }

function show(win = mainWindow()) {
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

function makeTray() {
  if (TEST || tray) return;
  tray = new Tray(trayImage());
  tray.setToolTip('LM Manager LMZH');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open LMZH', click: () => show() },
    { label: 'New chat', click: newChat },
    { type: 'separator' },
    { label: 'Quit LMZH', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => show());
}

function applyQuickEntry() {
  if (TEST) return false;
  globalShortcut.unregister(QUICK_KEY);
  if (!settings.get().quickEntry) return false;
  return globalShortcut.register(QUICK_KEY, newChat);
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
  win.on('close', (e) => {
    if (!quitting && !TEST && settings.get().closeToTray) { e.preventDefault(); win.hide(); }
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
  return { quickEntry: !!s.quickEntry, quickKey: 'Ctrl+Alt+Space', closeToTray: !!s.closeToTray,
    startAtLogin: loginOn(), zoom: Number(s.zoom) || 0 };
}

/** Changes the user's desktop settings; returns them all. */
function set(patch) {
  if (typeof patch.quickEntry === 'boolean') { settings.update({ quickEntry: patch.quickEntry }); applyQuickEntry(); }
  if (typeof patch.closeToTray === 'boolean') settings.update({ closeToTray: patch.closeToTray });
  if (typeof patch.startAtLogin === 'boolean') applyLogin(patch.startAtLogin);
  return status();
}

module.exports = { attach, start, status, set, show, trayImage };
