// Settings › Privacy › Tools you allowed: every "Always allow" answer given in a chat (reading files on
// this PC, a tool of a tool server, running code), with the chat's title, and taking any one back. A
// taken-back answer makes that chat ask again next time. Nothing here goes online.
const settings = require('./settings.cjs');

const CHAT_ID = /^[a-z0-9-]{8,64}$/;
const titleOf = (id) => { try { return (require('./chats.cjs').get(id) || {}).title || ''; } catch { return ''; } };

/** [{ kind: 'files' | 'tool' | 'code', chatId, chatTitle, key, label }] newest chats first is not known: by chat title. */
function list() {
  const s = settings.get();
  const out = [];
  for (const id of Array.isArray(s.filesReading?.chats) ? s.filesReading.chats : []) {
    if (CHAT_ID.test(String(id))) out.push({ kind: 'files', chatId: id, chatTitle: titleOf(id), key: 'files', label: 'Read files and folders on this PC' });
  }
  const servers = Array.isArray(s.mcp?.servers) ? s.mcp.servers : [];
  const allowed = s.mcp?.allowed && typeof s.mcp.allowed === 'object' ? s.mcp.allowed : {};
  for (const [id, keys] of Object.entries(allowed)) {
    if (!CHAT_ID.test(id) || !Array.isArray(keys)) continue;
    for (const k of keys) {
      const [server, ...rest] = String(k).split('/');
      const name = (servers.find((x) => x.id === server) || {}).name || server;
      out.push({ kind: 'tool', chatId: id, chatTitle: titleOf(id), key: String(k), label: `${rest.join('/')} (tool server ${name})` });
    }
  }
  for (const id of Array.isArray(s.codeRunner?.allowed) ? s.codeRunner.allowed : []) {
    if (CHAT_ID.test(String(id))) out.push({ kind: 'code', chatId: id, chatTitle: titleOf(id), key: 'code', label: 'Run code in the sandbox' });
  }
  return out.map((x) => ({ ...x, chatTitle: x.chatTitle || 'A deleted chat' }));
}

/** Takes one answer back: that chat asks again the next time. */
function revoke({ kind, chatId, key } = {}) {
  const id = String(chatId || '');
  const s = settings.get();
  if (kind === 'files') {
    settings.update({ filesReading: { ...(s.filesReading || {}), chats: (s.filesReading?.chats || []).filter((c) => c !== id) } });
  } else if (kind === 'tool') {
    const allowed = { ...(s.mcp?.allowed || {}) };
    const left = (allowed[id] || []).filter((k) => k !== String(key || ''));
    if (left.length) allowed[id] = left; else delete allowed[id];
    settings.update({ mcp: { ...(s.mcp || {}), allowed } });
  } else if (kind === 'code') {
    settings.update({ codeRunner: { ...(s.codeRunner || {}), allowed: (s.codeRunner?.allowed || []).filter((c) => c !== id) } });
  } else {
    throw new Error('Unknown kind of permission.');
  }
  return list();
}

/** Takes every answer back. */
function revokeAll() {
  const s = settings.get();
  settings.update({ filesReading: { ...(s.filesReading || {}), chats: [] } });
  if (s.mcp) settings.update({ mcp: { ...s.mcp, allowed: {} } });
  if (s.codeRunner) settings.update({ codeRunner: { ...s.codeRunner, allowed: [] } });
  return list();
}

module.exports = { list, revoke, revokeAll };
