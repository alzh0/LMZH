// Power and heat: energy from power readings over time.
const test = require('node:test');
const assert = require('node:assert');
const { addEnergy } = require('../electron/power.cjs');

test('energy adds up as power x time (trapezoid between readings)', () => {
  const m = { wh: 0, lastW: 0, lastAt: 0, peakW: 0 };
  addEnergy(m, 300, 0 + 1);          // first reading only starts the count
  addEnergy(m, 300, 3600000 + 1);    // 300 W for one hour = 300 Wh
  assert.ok(Math.abs(m.wh - 300) < 1e-9);
  addEnergy(m, 100, 3600000 + 1 + 10000); // 10 s ramping 300 -> 100 W: average 200 W
  assert.ok(Math.abs(m.wh - (300 + 200 * 10 / 3600)) < 1e-9);
  assert.strictEqual(m.peakW, 300);
});
