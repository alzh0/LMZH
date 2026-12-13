// Settings › Privacy › Clear data: two actions the user starts after a confirm that names what goes.
//   Delete all chats: every chat file, the ones just deleted (Undo still open) too, and each chat's
//     "Always allow" answers (file reading and tools). Projects, models and settings stay.
//   Clear all memories: what LMZH keeps about the user outside the chats: the profile name and personal
//     preferences, the Local server's remembered conversations, and every "Always allow" answer.
//     Chats, projects, models and settings stay.
// Nothing here goes online. Only files inside LMZH's own chats folder (and its bin) are removed, each
// by its checked file name and wiped (overwritten, then removed), and so are the old settings copies
// (settings.json.bak) that still hold what was forgotten. Nothing can be undone (Export first is offered).
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings.cjs');

const ID_FILE = /^[a-z0-9-]{8,64}\.json$/;
const chatsDir = () => { const { app } = require('electron'); return path.join(app.getPath('userData'), 'chats'); };
const chatFiles = (dir) => { try { return fs.readdirSync(dir).filter((n) => ID_FILE.test(n)); } catch { return []; } };

/** "Always allow" answers kept per chat: file reading (chat ids) and tools ({ chatId: [tools] }). */
function permissions() {
  const s = settings.get();
  const files = Array.isArray(s.filesReading?.chats) ? s.filesReading.chats.length : 0;
  const allowed = s.mcp && typeof s.mcp.allowed === 'object' && s.mcp.allowed ? s.mcp.allowed : {};
  // Running code in the sandbox counts with the tools.
  const code = Array.isArray(s.codeRunner?.allowed) ? s.codeRunner.allowed.length : 0;
  const tools = Object.values(allowed).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0) + code;
  return { files, tools };
}

/** What each action would remove, counted now (for the confirm dialogs). */
function counts() {
  const s = settings.get();
  const p = permissions();
  return {
    chats: chatFiles(chatsDir()).length,
    deleted: chatFiles(path.join(chatsDir(), '.trash')).length,
    fileAllows: p.files,
    toolAllows: p.tools,
    name: !!String(s.profile?.name || '').trim(),
    preferences: !!String(s.profile?.preferences || '').trim(),
    serverConversations: require('./serverMemory.cjs').count(),
  };
}

/** Forgets every "Always allow" answer (file reading stays on or off as it was; tools stay set up). */
function forgetAllows() { require('./allowed.cjs').revokeAll(); }

/** Deletes every chat (and the bin) for good, wiped, and the per-chat "Always allow" answers. */
function deleteAllChats() {
  const before = counts();
  const { removed, left } = require('./chats.cjs').wipeAll();
  forgetAllows();
  settings.forgetBackup(); // the backup copy still listed the chats' "Always allow" answers
  return { removed, left, allowsForgotten: before.fileAllows + before.toolAllows };
}

/** Forgets what LMZH remembers about the user (not the chats). */
function clearMemories() {
  const before = counts();
  const s = settings.get();
  settings.update({ profile: { ...(s.profile || {}), name: '', preferences: '' } });
  const conversations = require('./serverMemory.cjs').clear();
  forgetAllows();
  settings.forgetBackup(); // the backup copy still held the name and preferences
  return { name: before.name, preferences: before.preferences, serverConversations: conversations, allowsForgotten: before.fileAllows + before.toolAllows };
}

module.exports = { counts, deleteAllChats, clearMemories };
