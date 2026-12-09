// Auto-unload: off by default; unloads only a ready, quiet model after the chosen time; never while a
// reply is written or the local server is answering; remembers the model so the next message loads it.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

// The settings, kept in memory for the test.
let stored = {};
const settingsFile = path.join(__dirname, '..', 'electron', 'settings.cjs');
require.cache[settingsFile] = { id: settingsFile, filename: settingsFile, loaded: true,
  exports: { get: () => ({ ...stored }), update: (p) => { stored = { ...stored, ...p }; return stored; } } };
const idle = require('../electron/idle.cjs');

function fakes(status = 'ready') {
  const engine = {
    st: { status, file: 'D:/m/model.gguf', model: 'Model' }, unloaded: false, marked: null,
    status() { return this.st; },
    async unload() { this.unloaded = true; this.st = { status: 'idle' }; },
    markIdleUnloaded(w) { this.marked = w; },
  };
  return { engine, colibri: { active: () => false }, apiServer: { inFlight: () => 0 } };
}
const MIN = 60000;

test('on by default (30 minutes); turned off, it never unloads', async () => {
  stored = {}; idle._reset();
  assert.deepStrictEqual(idle.config(), { on: true, minutes: 30 });
  idle.set({ on: false });
  const d = fakes();
  assert.strictEqual(await idle.check(Date.now() + 999 * MIN, d), false);
  assert.strictEqual(d.engine.unloaded, false);
});

test('on: unloads after the chosen time, and remembers the model', async () => {
  stored = {}; idle.set({ on: true, minutes: 15 });
  const d = fakes();
  assert.strictEqual(await idle.check(Date.now() + 14 * MIN, d), false);
  assert.strictEqual(await idle.check(Date.now() + 16 * MIN, d), true);
  assert.strictEqual(d.engine.unloaded, true);
  assert.deepStrictEqual(d.engine.marked, { file: 'D:/m/model.gguf', name: 'Model', minutes: 15 });
});

test('never while a reply is written or the local server answers', async () => {
  stored = {}; idle.set({ on: true, minutes: 5 });
  const d = fakes();
  idle.touch(true);
  assert.strictEqual(await idle.check(Date.now() + 60 * MIN, d), false);
  idle.touch(false); // the reply ended: the clock starts from now
  assert.strictEqual(await idle.check(Date.now() + 4 * MIN, d), false);
  d.apiServer.inFlight = () => 1;
  assert.strictEqual(await idle.check(Date.now() + 60 * MIN, d), false);
  assert.strictEqual(d.engine.unloaded, false);
});

test('only a ready model; odd minutes fall back to 30', async () => {
  stored = {}; idle.set({ on: true, minutes: 7 });
  assert.strictEqual(idle.config().minutes, 30);
  const d = fakes('loading');
  assert.strictEqual(await idle.check(Date.now() + 999 * MIN, d), false);
});
