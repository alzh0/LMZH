// Report a problem: a report the user reads in full before anything happens with it. It holds the
// technical facts (LMZH version, system, graphics, engine, the model's name, recent engine errors)
// and what the user wrote. This chat's messages and file names are added only when the user ticks
// them. Two ways out: copy or save it (offline), or open a new GitHub issue in the user's own browser
// (needs the Internet access setting). LMZH itself never sends the report anywhere.
const { app, clipboard, dialog, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const settings = require('./settings.cjs');
const paths = require('./paths.cjs');

const ISSUES = 'https://github.com/alzh0/LMZH/issues/new';
const URL_LIMIT = 6000; // longer reports are pasted from the clipboard instead of going in the link
// By email, for people without a GitHub account: LMZH's contact address (the same one the Privacy Policy
// names). Email apps take only short mailto: links, so a longer report goes through the clipboard.
const EMAIL = 'privacy@lmzh.app';
const MAIL_LIMIT = 1500;

/** Hides this PC's own paths: the home folder, the user name and the model folders. */
function redact(text) {
  let t = String(text);
  const home = os.homedir();
  const s = settings.get();
  const folders = [...(s.modelFolders || []), s.colibriFolder].filter((f) => typeof f === 'string' && f).sort((a, b) => b.length - a.length);
  for (const f of folders) if (f) t = t.split(f).join('<model folder>');
  if (home) t = t.split(home).join('~');
  const user = os.userInfo().username;
  if (user && user.length > 2) t = t.replace(new RegExp(`(?<![A-Za-z0-9])${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'gi'), '<user>');
  return t;
}

/** The last error lines of the engine logs (paths hidden). */
function recentErrors() {
  const out = [];
  for (const name of ['engine.log', 'plan.log', 'helper.log']) {
    let text = '';
    try { text = fs.readFileSync(path.join(paths.logsDir(), name), 'utf8'); } catch { continue; }
    const lines = text.split(/\r?\n/).slice(-400).filter((l) => /\b(error|failed|fail|exception|out of memory|abort)/i.test(l));
    for (const l of lines.slice(-6)) out.push(`${name}: ${redact(l.trim()).slice(0, 300)}`);
  }
  return out;
}

/** The technical facts, gathered on this PC. */
async function facts() {
  const engines = require('./engines.cjs');
  const engine = require('./engine.cjs');
  const st = await engines.status().catch(() => null);
  const e = engine.status();
  const s = settings.get();
  return {
    version: require('../package.json').version, // LMZH's own (app.getVersion is Electron's when run from the project)
    system: `${os.type()} ${os.release()} (${process.platform} ${process.arch})`,
    memory: `${Math.round(os.totalmem() / 1073741824)} GB`,
    processor: `${os.cpus()[0]?.model?.trim() || 'unknown'} (${os.cpus().length} threads)`,
    graphics: st ? st.gpus.map((g) => `${g.name}${g.integrated ? ' (built-in)' : ''}${g.driver ? `, driver ${g.driver}` : ''}`) : [],
    engine: st ? `${st.engines.find((x) => x.id === st.using)?.label || st.using}${st.choice === 'auto' ? ' (automatic)' : ' (chosen)'}` : 'unknown',
    model: e.model ? `${e.model} (${e.status}${e.context ? `, context ${e.context}` : ''}${e.load?.kvCache ? `, memory ${e.load.kvCache}` : ''})` : 'none loaded',
    modelFile: e.file ? path.basename(e.file) : '',
    settings: `Internet ${settings.internetAccess() ? 'on' : 'off'}, spilling to RAM ${s.spill === true ? 'on' : 'off'}, file access ${s.filesReading?.on ? 'on' : 'off'}`,
    errors: recentErrors(),
    hardware: await require('./hwinfo.cjs').text().then(redact).catch(() => ''),
  };
}

/**
 * The report as Markdown, exactly as it will be copied, saved or sent. `opts` = { what, expected,
 * chatId, withChat, withNames }.
 */
async function compose(opts) {
  const f = await facts();
  const lines = ['## What happened', String(opts.what || '').trim() || '(not written)', ''];
  if (String(opts.expected || '').trim()) lines.push('## What I expected', String(opts.expected).trim(), '');
  lines.push('## About this PC (filled in by LMZH)',
    `- LMZH: ${f.version}`, `- System: ${f.system}`, `- Processor: ${f.processor}`, `- Memory: ${f.memory}`,
    `- Graphics: ${f.graphics.length ? f.graphics.join('; ') : 'none found'}`, `- Engine: ${f.engine}`,
    `- Model: ${f.model}${opts.withNames && f.modelFile ? `, file ${f.modelFile}` : ''}`, `- Settings: ${f.settings}`, '');
  if (f.hardware) lines.push('## Hardware (filled in by LMZH)', ...f.hardware.split(/\r?\n/).map((l) => `- ${l}`), '');
  lines.push('## Recent engine errors', ...(f.errors.length ? f.errors.map((l) => `    ${l}`) : ['None.']), '');
  if (opts.withChat && opts.chatId) {
    const chat = require('./chats.cjs').get(String(opts.chatId));
    if (chat) {
      lines.push('## This chat (added by the user)');
      for (const m of chat.messages || []) {
        lines.push(`**${m.role === 'user' ? 'User' : 'Model'}:** ${redact(String(m.content || '').trim()).slice(0, 4000)}`);
        if (opts.withNames) for (const a of m.attachments || []) lines.push(`(attached: ${redact(a.name)})`);
        lines.push('');
      }
    }
  }
  return `${lines.join('\n').trim()}\n`;
}

/** A picture of the LMZH window as it is now (before the report form opens). */
let shot = null;
async function snapshot(win) {
  shot = null;
  try { shot = win ? (await win.webContents.capturePage()).toPNG() : null; } catch { shot = null; }
  return shot ? `data:image/png;base64,${shot.toString('base64')}` : '';
}

/** Copy (offline). */
async function copy(text) { await clipboard.writeText(String(text)); return { ok: true }; }

/** Save (offline): the report, and the picture next to it when included. */
async function save(win, text, withShot, toFile) {
  let file = process.env.LMZH_SELFTEST ? toFile : null;
  if (!file) {
    const day = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(win, {
      title: 'Save the problem report', defaultPath: path.join(app.getPath('documents'), `LMZH problem report ${day}.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }, { name: 'Text', extensions: ['txt'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false };
    file = r.filePath;
  }
  fs.writeFileSync(file, String(text));
  let picture = '';
  if (withShot && shot) { picture = file.replace(/\.(md|txt)$/i, '') + '.png'; fs.writeFileSync(picture, shot); }
  return { ok: true, file, picture };
}

/**
 * Send on GitHub (needs Internet): opens a new issue in the user's own browser with the report in
 * it. A long report is copied instead, for the user to paste. The picture is saved for them to drag
 * in (GitHub takes pictures only that way).
 */
async function github(text, title, withShot, dryRun = false) {
  if (!settings.internetAccess()) return { ok: false, offline: true };
  const t = String(title || 'Problem report').slice(0, 120);
  const body = String(text);
  const short = body.length <= URL_LIMIT;
  if (!short) await clipboard.writeText(body);
  let picture = '';
  // One file, written over each time, so pictures of the window do not pile up in the temp folder.
  if (withShot && shot) { picture = path.join(app.getPath('temp'), 'LMZH screenshot for report.png'); fs.writeFileSync(picture, shot); }
  const url = `${ISSUES}?${new URLSearchParams({ title: t, labels: 'problem', body: short ? body : 'The report is in your clipboard: paste it here (Ctrl+V).' })}`;
  if (!dryRun) {
    await shell.openExternal(url);
    if (picture) shell.showItemInFolder(picture);
  }
  return { ok: true, copied: !short, picture, url };
}

/**
 * Opens the user's own email app with a new message to LMZH holding the report (or, when it is long, a
 * line saying to paste it: the report is then in the clipboard). LMZH sends nothing itself: the user
 * checks the message in their email app and presses Send. Works with Internet access off (the email app
 * sends it whenever it is online). A picture of the window is saved to a file for the user to attach.
 */
async function email(text, title, withShot, dryRun = false) {
  const subject = `LMZH problem report: ${String(title || 'Problem report').slice(0, 100)}`;
  const body = String(text);
  const short = body.length <= MAIL_LIMIT;
  if (!short) await clipboard.writeText(body);
  let picture = '';
  if (withShot && shot) { picture = path.join(app.getPath('temp'), 'LMZH screenshot for report.png'); fs.writeFileSync(picture, shot); }
  // mailto: wants %20 for spaces, not URLSearchParams' "+".
  const enc = (v) => encodeURIComponent(v).replace(/%0A/g, '%0D%0A');
  const url = `mailto:${EMAIL}?subject=${enc(subject)}&body=${enc(short ? body : 'The report is in your clipboard: paste it here (Ctrl+V).')}`;
  if (!dryRun) {
    await shell.openExternal(url);
    if (picture) shell.showItemInFolder(picture);
  }
  return { ok: true, copied: !short, picture, url, to: EMAIL };
}

module.exports = { facts, compose, snapshot, copy, save, github, email, redact, EMAIL };
