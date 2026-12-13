// Chat settings "More options", the chat look and chat options, deleting with Undo, and the model
// loading options: saved values are cleaned, every default keeps LMZH as it was, and the window-side
// logic (context fitting, request fields, chat list order, picture shrinking) does what it says.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');

// The window's TypeScript files import each other without ".ts"; Node strips the types itself.
registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const src = (f) => import(pathToFileURL(path.join(__dirname, '..', 'src', f)).href);

// The chats store reads Electron's data folder: give it a temporary one (never the real data folder).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-gaps-'));
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: { app: { getPath: () => tmp } } };
const chats = require('../electron/chats.cjs');
const prefs = require('../electron/prefs.cjs');
const { ramRisk } = require('../electron/engine.cjs');

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('chat look, chat options and model options: defaults keep today, bad values are dropped', () => {
  assert.deepStrictEqual(prefs.cleanLook(undefined), prefs.LOOK);
  assert.deepStrictEqual(prefs.cleanBehave(null), prefs.BEHAVE);
  assert.deepStrictEqual(prefs.cleanModelOpts({}), prefs.MODEL_OPTS);
  assert.strictEqual(prefs.LOOK.messageStyle, 'bubbles');
  assert.strictEqual(prefs.LOOK.replyInfo, 'all');
  assert.strictEqual(prefs.LOOK.sidebarSide, 'left');
  assert.strictEqual(prefs.BEHAVE.sendKey, 'enter');
  assert.strictEqual(prefs.BEHAVE.autoTitle, 'always');
  assert.strictEqual(prefs.BEHAVE.sort, 'used');
  assert.strictEqual(prefs.MODEL_OPTS.safety, 'balanced');
  assert.strictEqual(prefs.MODEL_OPTS.loadAnyway, 'ask');
  const l = prefs.cleanLook({ messageStyle: 'plain', fullWidth: 'yes', textSize: 'huge', sidebarSide: 'right', evil: 1 });
  assert.strictEqual(l.messageStyle, 'plain');
  assert.strictEqual(l.fullWidth, false, 'a string is not a switch');
  assert.strictEqual(l.textSize, 'normal');
  assert.strictEqual(l.sidebarSide, 'right');
  assert.ok(!('evil' in l));
  const m = prefs.cleanModelOpts({ pictureMax: 99999, defaultContext: 12345, safety: 'custom', safetyGB: 1000 });
  assert.strictEqual(m.pictureMax, 2048);
  assert.strictEqual(m.defaultContext, 'lmzh');
  assert.strictEqual(m.safetyGB, 64);
  assert.strictEqual(prefs.cleanModelOpts({ defaultContext: 32768 }).defaultContext, 32768);
  assert.strictEqual(prefs.cleanModelOpts({ pictureMax: 0 }).pictureMax, 0, '0 = no limit is allowed');
});

test('memory safety levels: balanced is the 2 GB check LMZH always had; off never refuses', () => {
  assert.strictEqual(prefs.ramMarginMB({}), 2048);
  assert.strictEqual(prefs.ramMarginMB({ safety: 'off' }), null);
  assert.strictEqual(prefs.ramMarginMB({ safety: 'relaxed' }), 512);
  assert.strictEqual(prefs.ramMarginMB({ safety: 'strict' }), 6144);
  assert.strictEqual(prefs.ramMarginMB({ safety: 'custom', safetyGB: 3.5 }), 3584);
  // 10 GB needed with 11 GB free: fine with 0.5 GB kept free, refused with 2 GB, never asked with the check off.
  assert.strictEqual(ramRisk(10240, 11264, 512), null);
  assert.deepStrictEqual(ramRisk(10240, 11264, 2048), { needMB: 10240, freeMB: 11264 });
  assert.deepStrictEqual(ramRisk(10240, 11264), { needMB: 10240, freeMB: 11264 }, 'no margin given = the usual 2 GB');
  assert.strictEqual(ramRisk(999999, 1, null), null);
});

test('chat settings: the new fields are cleaned, and an older chat gets their defaults', () => {
  const old = chats.cleanSettings({ systemPrompt: 'x', temperature: 0.5 });
  assert.strictEqual(old.minP, 0.05);
  assert.strictEqual(old.presencePenalty, 0);
  assert.deepStrictEqual(old.stop, []);
  assert.strictEqual(old.thinkingBudget, 0);
  assert.strictEqual(old.overflow, 'stop');
  assert.strictEqual(old.seed, -1);
  const s = chats.cleanSettings({ minP: 7, presencePenalty: -9, stop: ['END', 'END', '', 5, 'x'.repeat(99), 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
    thinkingBudget: 512.4, overflow: 'evil', seed: '42' });
  assert.strictEqual(s.minP, 1);
  assert.strictEqual(s.presencePenalty, -2);
  assert.strictEqual(s.stop.length, 8, 'at most 8 stop strings');
  assert.strictEqual(s.stop[0], 'END');
  assert.strictEqual(s.stop[1].length, 40, 'each at most 40 characters');
  assert.strictEqual(s.thinkingBudget, 512);
  assert.strictEqual(s.overflow, 'stop');
  assert.strictEqual(s.seed, 42);
});

test('a deleted chat has 10 seconds of Undo, then it is wiped for good', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.strictEqual(chats.UNDO_MS, 10000);
  const a = chats.save({ title: 'Keep me', messages: [{ role: 'user', content: 'hello there', reasoning: '', status: 'done' }] });
  const b = chats.save({ title: 'Bin me', messages: [{ role: 'user', content: 'bye', reasoning: '', status: 'done' }] });
  chats.remove(a.id);
  chats.remove(b.id);
  assert.deepStrictEqual(chats.trashList().map((c) => c.id).sort(), [a.id, b.id].sort());
  t.mock.timers.tick(9000);
  assert.strictEqual(chats.restore(a.id), true, 'Undo within 10 seconds brings it back');
  assert.ok(chats.list().some((c) => c.id === a.id));
  t.mock.timers.tick(1000);
  assert.deepStrictEqual(chats.trashList(), [], 'after 10 seconds the bin is empty');
  assert.strictEqual(chats.get(b.id), null);
  assert.strictEqual(chats.restore(b.id), false, 'too late: nothing comes back');
  // A reply that finishes after the delete never writes the chat back.
  chats.save({ id: b.id, title: 'Bin me', messages: [{ role: 'assistant', content: 'late answer', reasoning: '', status: 'done' }] });
  assert.strictEqual(chats.get(b.id), null, 'a deleted chat is never saved again');
  assert.ok(chats.get(a.id), 'the restored chat saves as usual');
  assert.throws(() => chats.purge('../settings'), /Bad chat id/, 'only ids, never a path');
});

test('a chat left in the bin (LMZH closed within the 10 seconds) is wiped at the next start', () => {
  const c = chats.save({ title: 'Closed fast', messages: [{ role: 'user', content: 'quick', reasoning: '', status: 'done' }] });
  chats.remove(c.id);
  assert.strictEqual(chats.emptyTrash(), 1);
  assert.deepStrictEqual(chats.trashList(), []);
  assert.strictEqual(chats.restore(c.id), false);
});

test('chat list token count: a reply\'s own count, else about four characters a token', () => {
  assert.strictEqual(chats.tokenEstimate([
    { role: 'user', content: 'x'.repeat(40) },
    { role: 'assistant', content: 'y'.repeat(4000), tokens: 120 },
    { role: 'assistant', content: 'z'.repeat(8) },
  ]), 10 + 120 + 2);
  assert.strictEqual(chats.tokenEstimate(null), 0);
});

test('request fields: untouched "More options" send nothing new; set ones reach the engine', async () => {
  const { DEFAULT_SETTINGS, requestFields, sameSettings, withDefaults, moreOptionsChanged } = await src('chat/sampling.ts');
  const plain = requestFields(DEFAULT_SETTINGS, true);
  for (const k of ['min_p', 'presence_penalty', 'stop', 'seed', 'thinking_budget_tokens']) assert.ok(!(k in plain), k);
  assert.strictEqual(moreOptionsChanged(DEFAULT_SETTINGS), 0);
  const set = { ...DEFAULT_SETTINGS, minP: 0.1, presencePenalty: 0.5, stop: ['###'], seed: 7, thinkingBudget: 256 };
  const f = requestFields(set, true);
  assert.strictEqual(f.min_p, 0.1);
  assert.strictEqual(f.presence_penalty, 0.5);
  assert.deepStrictEqual(f.stop, ['###']);
  assert.strictEqual(f.seed, 7);
  assert.strictEqual(f.thinking_budget_tokens, 256);
  assert.ok(!('thinking_budget_tokens' in requestFields(set, false)), 'no thinking limit when Thinking is off');
  assert.strictEqual(moreOptionsChanged(set), 5);
  assert.strictEqual(sameSettings(DEFAULT_SETTINGS, set), false);
  assert.strictEqual(sameSettings(set, { ...set, stop: ['###'] }), true);
  // A chat saved before these existed (no fields at all) matches the defaults.
  const older = withDefaults({ systemPrompt: '', temperature: 0.8, topP: 0.95, topK: 40, repeatPenalty: 1, maxTokens: 0 });
  assert.strictEqual(sameSettings(older, DEFAULT_SETTINGS), true);
});

test('context fitting: "stop" sends everything; the others leave out older turns and keep the newest question', async () => {
  const { fitTurns } = await src('chat/tokens.ts');
  const turn = (role, n) => ({ role, content: 'w'.repeat(n) });
  const turns = [turn('user', 400), turn('assistant', 400), turn('user', 400), turn('assistant', 400), turn('user', 400), turn('assistant', 400), turn('user', 100)];
  // perChar 1/4: each long turn costs 104 tokens, the last 29; total ~653 + system.
  assert.deepStrictEqual(fitTurns(turns, 50, 300, 'stop', 0.25), { turns, dropped: 0 });
  assert.strictEqual(fitTurns(turns, 50, 100000, 'oldest', 0.25).dropped, 0, 'a chat that fits is sent whole');
  const oldest = fitTurns(turns, 50, 300, 'oldest', 0.25);
  assert.ok(oldest.dropped > 0);
  assert.strictEqual(oldest.turns.at(-1), turns.at(-1), 'the newest question stays');
  assert.strictEqual(oldest.turns[0].role, 'user', 'never starts with a reply');
  const middle = fitTurns(turns, 50, 300, 'middle', 0.25);
  assert.strictEqual(middle.turns[0], turns[0], 'the first question stays');
  assert.strictEqual(middle.turns[1], turns[1], 'and its reply');
  assert.strictEqual(middle.turns.at(-1), turns.at(-1));
  assert.strictEqual(middle.turns[2].role, 'user', 'what follows the first exchange starts with a question');
  // Even when nothing fits, the newest question is sent (the engine then says it is too long).
  const tiny = fitTurns(turns, 50, 10, 'oldest', 0.25);
  assert.deepStrictEqual(tiny.turns, [turns.at(-1)]);
  // A tool round: the newest question, the model's tool request and the tool's answer stay together.
  const withTool = [...turns, { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'load_skill', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 's'.repeat(400) }];
  const t = fitTurns(withTool, 50, 300, 'oldest', 0.25);
  assert.deepStrictEqual(t.turns.slice(-3), withTool.slice(-3));
  assert.strictEqual(t.turns.at(-3).role, 'user');
});

test('chat list order: last used (newest first) by default, created, or name', async () => {
  const { sortChats } = await src('chat/useChatList.ts');
  const c = (title, createdAt, updatedAt) => ({ id: title, title, starred: false, createdAt, updatedAt, projectId: null });
  const list = [c('banana', 1, 50), c('Apple', 3, 10), c('cherry', 2, 30)];
  assert.deepStrictEqual(sortChats(list).map((x) => x.title), ['banana', 'cherry', 'Apple']);
  assert.deepStrictEqual(sortChats(list, 'used', 'asc').map((x) => x.title), ['Apple', 'cherry', 'banana']);
  assert.deepStrictEqual(sortChats(list, 'created', 'desc').map((x) => x.title), ['Apple', 'cherry', 'banana']);
  assert.deepStrictEqual(sortChats(list, 'name', 'asc').map((x) => x.title), ['Apple', 'banana', 'cherry']);
  assert.deepStrictEqual(sortChats(list, 'name', 'desc').map((x) => x.title), ['cherry', 'banana', 'Apple']);
});

test('picture size limit: only bigger pictures shrink, keeping their shape', async () => {
  const { shrinkTo } = await src('chat/attachments.ts');
  assert.strictEqual(shrinkTo(1920, 1080, 2048), null);
  assert.strictEqual(shrinkTo(8000, 6000, 0), null, '0 = no limit');
  assert.deepStrictEqual(shrinkTo(4096, 2048, 2048), { w: 2048, h: 1024 });
  assert.deepStrictEqual(shrinkTo(1000, 4000, 1024), { w: 256, h: 1024 });
});
