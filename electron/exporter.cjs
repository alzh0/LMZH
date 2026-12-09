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
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return { saved: true, file, chats: data.chats.length, projects: data.projects.length };
}

module.exports = { exportAll, collect };
