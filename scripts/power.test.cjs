// Power and heat: energy from power readings over time.
const test = require('node:test');
const assert = require('node:assert');
const { addEnergy } = require('../electron/power.cjs');

test('energy adds up as power x time (trapezoid between readings)', () => {
  const m = { wh: 0, lastW: 0, lastAt: 0, peakW: 0 };
  addEnergy(m, 300, 0 + 1);          // first reading only starts the count
  addEnergy(m, 300, 36000 + 1);      // 300 W for 36 s = 3 Wh
  assert.ok(Math.abs(m.wh - 3) < 1e-9);
  addEnergy(m, 100, 36000 + 1 + 10000); // 10 s ramping 300 -> 100 W: average 200 W
  assert.ok(Math.abs(m.wh - (3 + 200 * 10 / 3600)) < 1e-9);
  assert.strictEqual(m.peakW, 300);
  // A gap of more than a minute (the PC slept) is not counted as power used.
  const before = m.wh;
  addEnergy(m, 150, 36000 + 1 + 10000 + 3600000);
  assert.ok(Math.abs(m.wh - before) < 1e-9);
});
