// Saved chats: one JSON file per chat in the app's data folder (data/chats).
// Delete moves the file to data/chats/.trash so Undo can bring it back; trash older than
// 7 days is emptied when LMZH starts. Nothing here touches files outside that folder.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const TRASH_DAYS = 7;
const dir = () => path.join(app.getPath('userData'), 'chats');
const trash = () => path.join(dir(), '.trash');
const ID = /^[a-z0-9-]{8,64}$/;

/** Renames, trying again for a moment if Windows briefly holds the file (antivirus, the indexer). */
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      const until = Date.now() + 40 * (i + 1); while (Date.now() < until) { /* wait */ }
    }
  }
}

function fileFor(id, inTrash = false) {
  if (!ID.test(String(id))) throw new Error('Bad chat id');
  return path.join(inTrash ? trash() : dir(), `${id}.json`);
}

function readJson(file) {
  for (let i = 0; ; i++) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      if (e.code === 'ENOENT' || e instanceof SyntaxError || i >= 4) return null;
      const until = Date.now() + 50 * (i + 1); while (Date.now() < until) { /* held for a moment (antivirus, the indexer) */ }
    }
  }
}

/** The skills pinned in a chat: plain skill names, at most 10 (null when not given). */
function cleanPins(v) {
  if (!Array.isArray(v)) return null;
  return [...new Set(v.filter((n) => typeof n === 'string' && /^[\w.-]{1,64}$/.test(n)))].slice(0, 10);
}

/** Keeps only known chat settings, as numbers in sane ranges. */
function cleanSettings(s) {
  if (!s || typeof s !== 'object') return null;
  const num = (v, lo, hi, d) => {
    const n = v === null || v === '' || typeof v === 'boolean' ? NaN : Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  return {
    systemPrompt: String(s.systemPrompt ?? '').slice(0, 20000),
    temperature: num(s.temperature, 0, 2, 0.8),
    topP: num(s.topP, 0, 1, 0.95),
    topK: Math.round(num(s.topK, 0, 200, 40)),
    repeatPenalty: num(s.repeatPenalty, 0.8, 2, 1),
    maxTokens: Math.round(num(s.maxTokens, 0, 262144, 0)),
    answerFormat: ['text', 'json', 'schema'].includes(s.answerFormat) ? s.answerFormat : 'text',
    jsonSchema: String(s.jsonSchema ?? '').slice(0, 20000),
  };
}

function summary(c) {
  return { id: c.id, title: c.title, starred: !!c.starred, createdAt: c.createdAt, updatedAt: c.updatedAt, projectId: c.projectId || null };
}

function list() {
  fs.mkdirSync(dir(), { recursive: true });
  return fs.readdirSync(dir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(dir(), f)))
    .filter(Boolean)
    .map(summary)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function get(id) { return readJson(fileFor(id)); }

/** Writes the chat whole, through a temporary file so a crash never leaves half a chat. */
function save(chat) {
  const id = chat.id && ID.test(chat.id) ? chat.id : crypto.randomUUID();
  const old = chat.id ? get(id) : null;
  const now = Date.now();
  const full = {
    id,
    title: String(chat.title || 'New chat').slice(0, 200),
    starred: typeof chat.starred === 'boolean' ? chat.starred : !!old?.starred,
    createdAt: old?.createdAt || now,
    updatedAt: chat.touch === false && old ? old.updatedAt : now,
    model: chat.model || old?.model || '',
    messages: Array.isArray(chat.messages) ? chat.messages : old?.messages || [],
    settings: cleanSettings(chat.settings) || old?.settings || null,
    projectId: typeof chat.projectId === 'string' && ID.test(chat.projectId) ? chat.projectId : old?.projectId || null,
    pinnedSkills: cleanPins(chat.pinnedSkills) ?? old?.pinnedSkills ?? [],
  };
  fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
  const tmp = `${fileFor(id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(full), { mode: 0o600 }); // this user only (Linux)
  renameRetry(tmp, fileFor(id));
  return summary(full);
}

/** Changes only the given fields (title, starred) without moving it up the list. */
function update(id, patch) {
  const c = get(id);
  if (!c) return null;
  if (typeof patch.title === 'string') c.title = patch.title.trim().slice(0, 200) || c.title;
  if (typeof patch.starred === 'boolean') c.starred = patch.starred;
  if (patch.settings) c.settings = cleanSettings(patch.settings) || c.settings;
  if (cleanPins(patch.pinnedSkills)) c.pinnedSkills = cleanPins(patch.pinnedSkills);
  return save({ ...c, touch: false });
}

function remove(id) {
  fs.mkdirSync(trash(), { recursive: true });
  if (fs.existsSync(fileFor(id))) {
    renameRetry(fileFor(id), fileFor(id, true));
    const now = new Date();
    fs.utimesSync(fileFor(id, true), now, now); // the 7 days count from the delete
  }
  return true;
}

function restore(id) {
  if (fs.existsSync(fileFor(id, true))) fs.renameSync(fileFor(id, true), fileFor(id));
  return true;
}

/** Finds chats whose title or messages contain the words. */
function search(query) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list().map((c) => c.id);
  return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).flatMap((f) => {
    const c = readJson(path.join(dir(), f));
    if (!c) return [];
    const text = `${c.title}\n${(c.messages || []).map((m) => m.content).join('\n')}`.toLowerCase();
    return words.every((w) => text.includes(w)) ? [c.id] : [];
  });
}

function emptyOldTrash() {
  try {
    const cut = Date.now() - TRASH_DAYS * 86400000;
    for (const f of fs.readdirSync(trash())) {
      const p = path.join(trash(), f);
      if (f.endsWith('.json') && fs.statSync(p).mtimeMs < cut) fs.unlinkSync(p);
    }
  } catch { /* no trash yet */ }
}

module.exports = { cleanSettings, list, get, save, update, remove, restore, search, emptyOldTrash };
