// Allow files reading (off by default): when a message names a file or folder on this PC, LMZH can
// read it and give its text to the model, only after the user allows it in that chat ("Allow this
// once" for this read, or "Always allow" for this chat only). Text files only; nothing leaves the PC.
const { execFile, execFileSync } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings.cjs');
const { isText, FILE_LIMIT } = require('./projects.cjs');
const { withFile } = require('./fileread.cjs');

const FOLDER_FILES = 40;            // files read from one folder at most
const TOTAL_LIMIT = 2 * 1024 * 1024; // text given to the model per message at most
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\.|$)/i;
const SKIP_DIRS =/^(node_modules|\.git|\.venv|venv|__pycache__|dist|build|\.next)$/i;

function status() {
  const s = settings.get().filesReading || {};
  return { on: s.on === true };
}

/** Turning it off also forgets every "Always allow": turned on again later, each chat asks again. */
function setOn(on) {
  const s = settings.get().filesReading || {};
  settings.update({ filesReading: on === true ? { ...s, on: true } : { on: false, chats: [] } });
  return status();
}

const allowedChats = () => (Array.isArray(settings.get().filesReading?.chats) ? settings.get().filesReading.chats : []);
function alwaysAllowed(chatId) { return !!chatId && allowedChats().includes(chatId); }

// Drive letters mapped to another computer (Windows' "network drives"). Looking at a path on one
// makes Windows contact that computer, around the Internet access setting, and can hang when it
// is unreachable: such drives are never looked at or read. Refreshed every 30 seconds at most.
let netDrives = new Set();
let netKnown = false; // until Windows has answered once, only the system drive counts as local
let netUnknown = false; // Windows could not say (PowerShell and net use both failed): the same
let netAt = 0;
function refreshNetDrives() {
  if (process.platform !== 'win32' || Date.now() - netAt < 30000) return;
  netAt = Date.now();
  execFile(sysProgram('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
    "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=4' | ForEach-Object { $_.DeviceID }"],
  { windowsHide: true, timeout: 10000 }, (err, out) => {
    if (err) return; // the last answer stays
    netDrives = new Set(String(out).split(/\r?\n/).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]:$/.test(s)));
    netKnown = true;
    netUnknown = false;
  });
}
refreshNetDrives();
const driveList = (out) => new Set(String(out).split(/\r?\n/).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]:$/.test(s)));
/**
 * The first time a path is looked at before Windows has answered: asks now (once, a second or
 * so). If PowerShell is blocked, `net use` (Windows' list of mapped drives) answers instead; if
 * both fail, only the system drive counts as this PC's until Windows answers (fails closed).
 */
function ensureNetKnown() {
  if (netKnown || process.platform !== 'win32') return;
  try {
    netDrives = driveList(execFileSync(sysProgram('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=4' | ForEach-Object { $_.DeviceID }"],
    { windowsHide: true, timeout: 8000, encoding: 'utf8' }));
  } catch {
    try {
      const out = execFileSync(sysProgram('net'), ['use'], { windowsHide: true, timeout: 5000, encoding: 'utf8' });
      netDrives = new Set([...out.matchAll(/\b([A-Z]:)\s+\\\\/g)].map((m) => m[1].toUpperCase()));
    } catch { netDrives = new Set(); netUnknown = true; }
  }
  netKnown = true;
  netAt = Date.now();
}
/** True for a path on this PC's own drives (C:\...), not a network drive or a \\server path. */
function localPath(p) {
  refreshNetDrives();
  let n = path.normalize(String(p));
  if (!/^[A-Za-z]:\\/.test(n)) return false; // a full path on a drive letter, as written
  ensureNetKnown();
  if (netDrives.has(n.slice(0, 2).toUpperCase())) return false; // a network drive: never looked at
  if (netUnknown && n.slice(0, 2).toUpperCase() !== String(process.env.SystemDrive || 'C:').toUpperCase()) return false;
  try { n = fs.realpathSync.native(n); } catch { /* not there: checked as written */ }
  if (n.startsWith('\\\\') || !/^[A-Za-z]:\\/.test(n)) return false; // \\server\share, also when reached through a link
  return !netDrives.has(n.slice(0, 2).toUpperCase());
}

/**
 * Windows paths named in a message: quoted ("C:\My files\a.txt") or plain (C:\notes\a.md, and
 * also C:\My files\a.txt with spaces: the longest piece of the line that exists on this PC is
 * taken). Kept only if they exist. Returns [{ path, kind: 'file' | 'folder' }].
 */
function find(text) {
  const t = String(text || '');
  const found = new Map();
  const keep = (p) => {
    // A name can really end in ) or ] ("report(1)"): try it as written first, then without
    // the punctuation that ends a sentence.
    const raw = p.trim();
    if (!localPath(raw)) return false;
    let clean = raw;
    try { fs.statSync(raw); } catch { clean = raw.replace(/[.,;:!?)\]]+$/, ''); }
    try {
      const st = fs.statSync(clean);
      if (!st.isFile() && !st.isDirectory()) return false; // a device (CON, NUL...), not a file or folder
      found.set(path.normalize(clean).toLowerCase(), { path: path.normalize(clean), kind: st.isDirectory() ? 'folder' : 'file' });
      return true;
    } catch { return false; }
  };
  for (const m of t.matchAll(/["“']([A-Za-z]:[\\/][^"”'\n]+)["”']/g)) keep(m[1]);
  for (const m of t.matchAll(/(?:^|[\s(])([A-Za-z]:[\\/])/g)) {
    const start = m.index + m[0].length - m[1].length;
    const words = t.slice(start).split('\n')[0].split(/(?<=\s)/).slice(0, 30);
    for (let n = words.length; n > 0; n--) if (keep(words.slice(0, n).join(''))) break;
  }
  return [...found.values()].slice(0, 10);
}

function walk(dir, depth, outFiles) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (outFiles.length >= FOLDER_FILES * 3) return;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 2 && !SKIP_DIRS.test(e.name) && !e.name.startsWith('.')) walk(full, depth + 1, outFiles); }
    else if (e.isFile()) outFiles.push(full);
  }
}

/**
 * Reads the named files and folders for chat `chatId`, after the user's answer in that chat:
 * 'once' (this read) or 'always' (remembered for this chat only). Refused while the setting is off.
 * Returns { files: [{ name, text }], skipped: [reasons] }.
 */
function read(paths, chatId, answer) {
  if (!status().on) throw new Error('Allow files reading is off.');
  if (answer !== 'once' && answer !== 'always' && !alwaysAllowed(chatId)) throw new Error('Not allowed in this chat.');
  if (answer === 'always' && chatId && !alwaysAllowed(chatId)) {
    const s = settings.get().filesReading || {};
    settings.update({ filesReading: { ...s, chats: [...allowedChats(), chatId].slice(-500) } });
  }
  const files = [];
  const skipped = [];
  let total = 0;
  const add = (p, label) => {
    try {
      // Only ordinary files: Windows device names (CON, NUL, COM1...) would hang a read, so they are
      // refused by name before anything is opened.
      if (DEVICE.test(path.basename(p))) { skipped.push(`${label} (not a file)`); return; }
      const why = withFile(p, (f) => {
        if (f.size > FILE_LIMIT) return 'over 1 MB';
        if (total + f.size > TOTAL_LIMIT) return 'over the 2 MB a message can hold';
        const buf = f.read();
        if (!isText(buf)) return 'not a text file';
        files.push({ name: label, text: buf.toString('utf8') });
        total += f.size;
        return '';
      }, () => 'not a file');
      if (why) skipped.push(`${label} (${why})`);
    } catch { skipped.push(`${label} (could not be read)`); }
  };
  for (const p of (Array.isArray(paths) ? paths : []).slice(0, 10)) {
    const full = path.normalize(String(p));
    // Only this PC's own drives (C:\...): a network path (\\server\share) or a network drive would
    // make Windows connect to another computer, around the Internet access setting.
    if (!localPath(full)) { skipped.push(`${full} (not on this PC's own drives)`); continue; }
    let st;
    try { st = fs.statSync(full); } catch { skipped.push(`${full} (not found)`); continue; }
    if (st.isDirectory()) {
      const list = [];
      walk(full, 0, list);
      let n = 0;
      for (const f of list) {
        if (n >= FOLDER_FILES) { skipped.push(`more files in ${path.basename(full)} (only the first ${FOLDER_FILES} are read)`); break; }
        const before = files.length;
        add(f, path.relative(path.dirname(full), f));
        if (files.length > before) n++;
      }
    } else add(full, path.basename(full));
  }
  return { files, skipped };
}

/** Forgets "Always allow" for one chat (a deleted chat, or the user takes it back). */
function forget(chatId) {
  const s = settings.get().filesReading || {};
  settings.update({ filesReading: { ...s, chats: allowedChats().filter((c) => c !== chatId) } });
  return true;
}

module.exports = { status, setOn, find, read, alwaysAllowed, forget, localPath };
