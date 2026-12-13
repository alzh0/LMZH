// Saved chats: one JSON file per chat in the app's data folder (data/chats).
// Delete is a real delete: the file waits in data/chats/.trash for 10 seconds so Undo can bring it
// back, then it is wiped (overwritten with zeros, then removed). Anything still in .trash when LMZH
// starts (it was closed within those 10 seconds) is wiped then. Nothing here touches files outside
// that folder.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { wipeFile } = require('./wipe.cjs');

const UNDO_MS = 10000; // the most time Undo has; then the chat is gone for good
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
    minP: num(s.minP, 0, 1, 0.05),
    presencePenalty: num(s.presencePenalty, -2, 2, 0),
    stop: Array.isArray(s.stop)
      ? [...new Set(s.stop.filter((x) => typeof x === 'string' && x.length > 0).map((x) => x.slice(0, 40)))].slice(0, 8)
      : [],
    thinkingBudget: Math.round(num(s.thinkingBudget, 0, 262144, 0)),
    overflow: ['stop', 'middle', 'oldest'].includes(s.overflow) ? s.overflow : 'stop',
    seed: Math.round(num(s.seed, -1, 2147483647, -1)),
  };
}

/**
 * About how many tokens the chat holds, for the chat list: a reply's own count when the engine gave
 * one, else about four characters a token.
 */
function tokenEstimate(messages) {
  let n = 0;
  for (const m of Array.isArray(messages) ? messages : []) {
    const text = String(m?.content ?? '').length + String(m?.reasoning ?? '').length
      + (Array.isArray(m?.attachments) ? m.attachments.reduce((s, a) => s + String(a?.text ?? '').length, 0) : 0);
    n += m?.role === 'assistant' && Number.isFinite(m?.tokens) && m.tokens > 0 ? m.tokens : Math.ceil(text / 4);
  }
  return n;
}

function summary(c) {
  return { id: c.id, title: c.title, starred: !!c.starred, createdAt: c.createdAt, updatedAt: c.updatedAt, projectId: c.projectId || null,
    tokens: tokenEstimate(c.messages) };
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
  // A chat deleted in this run is never written again (a reply that finishes after the delete would
  // otherwise bring it back); Undo takes it off this list. The caller still gets its summary back.
  if (deleted.has(id)) return summary({ id, title: String(chat.title || 'New chat').slice(0, 200), createdAt: Date.now(), updatedAt: Date.now(), messages: [] });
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

// ---- Deleting ----
// A deleted chat waits in the bin (.trash) for UNDO_MS so Undo can bring it back, then it is wiped.
const timers = new Map(); // chat id -> the timer that wipes it
const deleted = new Set(); // chat ids deleted in this run: save() never writes them again

/** The chat files in a folder (only names shaped like a chat id). */
function chatFiles(folder) {
  try { return fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile() && /^[a-z0-9-]{8,64}\.json$/.test(e.name)).map((e) => e.name); } catch { return []; }
}

/** Moves the chat to the bin; it is wiped for good in UNDO_MS unless Undo brings it back first. */
function remove(id) {
  const from = fileFor(id); // checks the id
  if (!fs.existsSync(from)) { deleted.add(id); return true; }
  fs.mkdirSync(trash(), { recursive: true, mode: 0o700 });
  // Only a chat that really went to the bin stops being saved: if the move fails, the chat is still
  // there and the error reaches the window, so its next messages must still be written.
  renameRetry(from, fileFor(id, true));
  deleted.add(id);
  clearTimeout(timers.get(id));
  const t = setTimeout(() => { try { purge(id); } catch { /* wiped at the next start */ } }, UNDO_MS);
  if (t.unref) t.unref();
  timers.set(id, t);
  return true;
}

/** Undo: brings the chat back while its 10 seconds last. False when it is already gone for good. */
function restore(id) {
  const f = fileFor(id, true);
  if (!timers.has(id) || !fs.existsSync(f)) return false;
  clearTimeout(timers.get(id));
  timers.delete(id);
  renameRetry(f, fileFor(id));
  deleted.delete(id);
  return true;
}

/** The chats in the bin now (their Undo is still open), newest delete first. */
function trashList() {
  return chatFiles(trash()).flatMap((f) => {
    const c = readJson(path.join(trash(), f));
    return c && ID.test(String(c.id)) && `${c.id}.json` === f ? [summary(c)] : [];
  });
}

/** Wipes one chat in the bin now. Only files inside the bin, by a checked id. */
function purge(id) {
  const f = fileFor(id, true);
  clearTimeout(timers.get(id));
  timers.delete(id);
  return wipeFile(f);
}

/** At start (and when LMZH closes): wipes everything left in the bin. */
function emptyTrash() {
  let n = 0;
  for (const f of chatFiles(trash())) {
    const id = f.slice(0, -5);
    clearTimeout(timers.get(id));
    timers.delete(id);
    try { if (wipeFile(path.join(trash(), f))) n++; } catch { /* held: wiped at the next start */ }
  }
  return n;
}

/** Delete all chats: wipes every chat and the bin, with no Undo. Returns how many went and how many are left. */
function wipeAll() {
  let removed = 0;
  for (const folder of [dir(), trash()]) {
    for (const f of chatFiles(folder)) {
      const id = f.slice(0, -5);
      deleted.add(id);
      clearTimeout(timers.get(id));
      timers.delete(id);
      try { if (wipeFile(path.join(folder, f))) removed++; } catch { /* held: counted as left below */ }
    }
  }
  // Half-written copies (a save cut short) hold chat text too.
  for (const e of (() => { try { return fs.readdirSync(dir(), { withFileTypes: true }); } catch { return []; } })()) {
    if (e.isFile() && /^[a-z0-9-]{8,64}\.json\.tmp$/.test(e.name)) { try { wipeFile(path.join(dir(), e.name)); } catch { /* next time */ } }
  }
  return { removed, left: chatFiles(dir()).length + chatFiles(trash()).length };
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

module.exports = { cleanSettings, list, get, save, update, remove, restore, search, emptyTrash, trashList, purge, wipeAll, tokenEstimate, UNDO_MS };
