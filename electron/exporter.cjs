// Export your data (Settings → Export data): every chat, project, preset and
// setting in one JSON file the user saves where they choose. The Local server's key is left
// out. Nothing is sent anywhere.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings.cjs');
const chats = require('./chats.cjs');
const projects = require('./projects.cjs');

function collect() {
  const s = { ...settings.get() };
  if (s.server) s.server = { ...s.server, key: undefined };
  return {
    app: 'LMZH', exportedAt: new Date().toISOString(), version: app.getVersion(),
    settings: s,
    projects: projects.list().map((p) => projects.get(p.id)).filter(Boolean),
    chats: chats.list().map((c) => chats.get(c.id)).filter(Boolean),
  };
}

/** Asks where to save, then writes the file. `toFile` skips the question (self-test only). */
async function exportAll(win, toFile) {
  let file = process.env.LMZH_SELFTEST ? toFile : null;
  if (!file) {
    const day = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(win, {
      title: 'Export your data', defaultPath: path.join(app.getPath('documents'), `LMZH export ${day}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return { saved: false };
    file = r.filePath;
  }
  const data = collect();
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file); // never half a file over an earlier export
  return { saved: true, file, chats: data.chats.length, projects: data.projects.length };
}

/** One chat as Markdown (headings per speaker) or plain text. Thinking and tool details are left out. */
function chatText(chat, format) {
  const md = format === 'md';
  const lines = [md ? `# ${chat.title}` : chat.title, ''];
  if (chat.model) lines.push(md ? `_Model: ${chat.model}_` : `Model: ${chat.model}`, '');
  for (const m of chat.messages || []) {
    const who = m.role === 'user' ? 'You' : 'LMZH';
    lines.push(md ? `## ${who}` : `${who}:`);
    for (const a of m.attachments || []) lines.push(md ? `> Attached: ${a.name}` : `[Attached: ${a.name}]`);
    lines.push(String(m.content ?? '').trim(), ''); // the version on screen (others are kept in alts)
  }
  return `${lines.join('\n').trim()}\n`;
}

/** Saves one chat where the user chooses (`toFile` skips the question: self-test only). */
async function exportChat(win, id, format, toFile) {
  const chat = chats.get(String(id));
  if (!chat) return { saved: false, error: 'This chat is not saved yet: send a message first.' };
  const fmt = format === 'txt' ? 'txt' : 'md';
  let file = process.env.LMZH_SELFTEST ? toFile : null;
  if (!file) {
    let safe = String(chat.title).replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim().slice(0, 80) || 'Chat';
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(safe)) safe = `Chat ${safe}`; // a Windows device name
    const r = await dialog.showSaveDialog(win, {
      title: 'Export this chat', defaultPath: path.join(app.getPath('documents'), `${safe}.${fmt}`),
      filters: fmt === 'md' ? [{ name: 'Markdown', extensions: ['md'] }, { name: 'Text', extensions: ['txt'] }] : [{ name: 'Text', extensions: ['txt'] }, { name: 'Markdown', extensions: ['md'] }],
    });
    if (r.canceled || !r.filePath) return { saved: false };
    file = r.filePath;
  }
  fs.writeFileSync(`${file}.tmp`, chatText(chat, /\.txt$/i.test(file) ? 'txt' : 'md'));
  fs.renameSync(`${file}.tmp`, file);
  return { saved: true, file };
}

module.exports = { exportAll, exportChat, chatText, collect };
