// The Colibri section: the memory check before Start, and the plain-word reasons.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const colibri = require('../electron/colibri.cjs');

const GB = 1024 ** 3;
const plan = (slots, freeGB) => ({
  model: { dense_bytes: 4.41 * GB, per_cap_bytes: 0.077 * GB },
  tiers: { ram: { runtime_bytes: 5.32 * GB, cache_slots_per_layer: slots } },
  memory: { available_bytes: freeGB * GB },
});

test('Start is refused with numbers when Colibri has no room for one expert slot per layer', () => {
  const m = colibri.memoryNeed(plan(0, 9.5));
  assert.strictEqual(m.ok, false);
  assert.ok(m.needMB > 11000 && m.needMB < 11700, String(m.needMB));
  assert.ok(m.freeMB > 9500 && m.freeMB < 9800, String(m.freeMB));
  assert.strictEqual(colibri.memoryNeed(plan(30, 14)).ok, true);
});

test("Colibri's memory error from its log becomes plain words", () => {
  const f = path.join(os.tmpdir(), `lmzh-colibri-${process.pid}.log`);
  fs.writeFileSync(f, '  QuickEdit is off in this console while colibri runs\r\ninvalid resource plan: Qwen3.8 RAM budget cannot hold one expert slot per loaded layer\r\n');
  assert.match(colibri.reasonFromLog(f), /^Not enough free memory to start Colibri/);
  fs.writeFileSync(f, 'something else went wrong\n');
  assert.strictEqual(colibri.reasonFromLog(f), 'Colibri stopped while starting: something else went wrong');
  fs.unlinkSync(f);
  assert.strictEqual(colibri.reasonFromLog(f), 'Colibri stopped while starting.');
});
