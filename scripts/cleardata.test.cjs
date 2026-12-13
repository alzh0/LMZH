// Settings › Privacy › Clear data: "Delete all chats" removes every chat (Recently deleted too) and the
// per-chat "Always allow" answers, and keeps projects, settings and unrelated files; "Clear all memories"
// forgets the name, personal preferences, the Local server's remembered conversations and every "Always
// allow" answer, and keeps the chats. Runs in a temporary folder only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The 10-second Undo timers never run on their own here: a deleted chat stays in the bin until a test wipes it.
test.mock.timers.enable({ apis: ['setTimeout'] });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-clear-'));
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: { app: { getPath: () => tmp } } };
const settings = require('../electron/settings.cjs');
const chats = require('../electron/chats.cjs');
const memory = require('../electron/serverMemory.cjs');
const cleardata = require('../electron/cleardata.cjs');

function seed() {
  const a = chats.save({ title: 'Garden plan', messages: [{ id: 1, role: 'user', content: 'tomatoes', reasoning: '', status: 'done' }] });
  const b = chats.save({ title: 'Trip', messages: [{ id: 1, role: 'user', content: 'Rome', reasoning: '', status: 'done' }] });
  const c = chats.save({ title: 'Old one', messages: [{ id: 1, role: 'user', content: 'x', reasoning: '', status: 'done' }] });
  chats.remove(c.id); // in Recently deleted
  settings.update({
    profile: { name: 'Sam', preferences: 'Short answers' },
    filesReading: { on: true, chats: [a.id, b.id] },
    mcp: { on: true, servers: [{ id: 'notes', name: 'Notes' }], allowed: { [a.id]: ['notes/read', 'notes/write'] } },
    styles: [{ id: 'abcdefgh-1', name: 'Mine', instructions: 'Be kind' }],
    modelFolders: ['D:\\Models'],
  });
  memory.chatSave('conv-1', [{ role: 'user', content: 'hi' }], { role: 'assistant', content: 'hello' });
  // A project and an unrelated file in the chats folder: never touched.
  fs.mkdirSync(path.join(tmp, 'projects'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'projects', 'p1.json'), '{}');
  fs.writeFileSync(path.join(tmp, 'chats', 'notes.txt'), 'keep me');
  return { a, b, c };
}

test('the counts name exactly what each action removes', () => {
  seed();
  const n = cleardata.counts();
  assert.deepStrictEqual(n, { chats: 2, deleted: 1, fileAllows: 2, toolAllows: 2, name: true, preferences: true, serverConversations: memory.count() });
  assert.ok(n.serverConversations >= 1);
});

test('Clear all memories forgets the user, keeps chats, projects and settings', () => {
  const r = cleardata.clearMemories();
  assert.strictEqual(r.name, true);
  assert.strictEqual(r.preferences, true);
  assert.ok(r.serverConversations >= 1);
  assert.strictEqual(r.allowsForgotten, 4);
  const s = settings.get();
  assert.strictEqual(s.profile.name, '');
  assert.strictEqual(s.profile.preferences, '');
  assert.deepStrictEqual(s.filesReading, { on: true, chats: [] }, 'file reading stays on; only the answers go');
  assert.deepStrictEqual(s.mcp.allowed, {});
  assert.deepStrictEqual(s.mcp.servers, [{ id: 'notes', name: 'Notes' }], 'tool servers stay');
  assert.strictEqual(s.styles.length, 1, 'own styles stay');
  assert.deepStrictEqual(s.modelFolders, ['D:\\Models']);
  assert.strictEqual(memory.count(), 0);
  // The settings backup held the name and preferences: it is wiped with them.
  const left = fs.readdirSync(tmp).filter((n) => n.startsWith('settings.json'))
    .filter((n) => /Sam|Short answers/.test(fs.readFileSync(path.join(tmp, n), 'utf8')));
  assert.deepStrictEqual(left, [], 'no settings file or backup still holds the forgotten name or preferences');
  assert.strictEqual(chats.list().length, 2, 'chats stay');
  assert.strictEqual(chats.trashList().length, 1);
});

test('Delete all chats removes every chat and Recently deleted, keeps projects and other files', () => {
  const { a } = seed();
  const r = cleardata.deleteAllChats();
  assert.strictEqual(r.removed, 6, 'seeded twice: 4 chats and 2 in Recently deleted');
  assert.strictEqual(r.left, 0);
  assert.strictEqual(chats.list().length, 0);
  assert.strictEqual(chats.trashList().length, 0);
  assert.strictEqual(chats.get(a.id), null);
  const words = ['tomatoes', 'Rome', 'Garden plan'];
  const holders = [tmp, path.join(tmp, 'chats'), path.join(tmp, 'chats', '.trash')].flatMap((d) => {
    try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(d, e.name)); } catch { return []; }
  }).filter((f) => words.some((w) => fs.readFileSync(f, 'utf8').includes(w)));
  assert.deepStrictEqual(holders, [], 'no file still holds the chats\' words');
  assert.ok(!fs.existsSync(path.join(tmp, 'settings.json.bak')) || !fs.readFileSync(path.join(tmp, 'settings.json.bak'), 'utf8').includes(a.id),
    'the settings backup no longer lists the chats');
  const s = settings.get();
  assert.deepStrictEqual(s.filesReading.chats, []);
  assert.deepStrictEqual(s.mcp.allowed, {});
  assert.strictEqual(s.profile.name, 'Sam', 'memories stay with Delete all chats');
  assert.ok(fs.existsSync(path.join(tmp, 'projects', 'p1.json')), 'projects stay');
  assert.strictEqual(fs.readFileSync(path.join(tmp, 'chats', 'notes.txt'), 'utf8'), 'keep me', 'only chat files are removed');
  assert.deepStrictEqual(cleardata.counts(), { chats: 0, deleted: 0, fileAllows: 0, toolAllows: 0, name: true, preferences: true, serverConversations: memory.count() });
});

test('the actions never touch anything outside the chats folder, and nothing goes online', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'cleardata.cjs'), 'utf8');
  assert.doesNotMatch(src, /fetch\(|require\(['"](node:)?(https?|net|tls|dns)['"]\)|openExternal/);
  assert.match(src, /\^\[a-z0-9-\]\{8,64\}\\\.json\$/, 'only files named like a chat id');
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
