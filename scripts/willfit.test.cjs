// "Will it fit?": the estimate against speeds measured on a test PC with a 16 GB graphics card,
// and the hardware helpers.
const test = require('node:test');
const assert = require('node:assert');
const wf = require('../electron/willfit.cjs');
const hw = require('../electron/hardware.cjs');

const GIB = 1024 ** 3;
const HW = { gpu: { totalMB: 16303, bandwidthGBs: 896 }, ram: { bandwidthGBs: 83.2 } };
const dense = (layers) => ({ arch: 'llama', layers, kvHeads: 8, keyLength: 128, valueLength: 128, experts: 0, fullAttentionInterval: 0, slidingWindow: 0 });
const near = (got, want, pct) => assert.ok(Math.abs(got - want) / want <= pct, `${got.toFixed(1)} vs measured ${want}`);

test('memory bus and bandwidth from nvidia-smi numbers', () => {
  assert.strictEqual(hw.busBits('NVIDIA GeForce RTX 4080', 16376), 256);
  assert.strictEqual(hw.busBits('NVIDIA GeForce RTX 3080', 10240), 320);
  assert.strictEqual(hw.busBits('NVIDIA GeForce RTX 3070', 8192), 256);
  assert.strictEqual(hw.busBits('NVIDIA GeForce RTX 2080 Ti', 11264), 352);
  assert.strictEqual(hw.busBits('NVIDIA GeForce RTX 4060', 8188), 128);
  assert.strictEqual(hw.busBits('NVIDIA GeForce RTX 4060 Ti', 16380), 128);
  assert.strictEqual(hw.busBits('Some card', 12288), 192);
  assert.strictEqual(Math.round(hw.gpuBandwidthGBs(14001, 256)), 896);
  assert.strictEqual(Math.round(hw.ramBandwidthGBs(5200, 2)), 83);
  assert.strictEqual(Math.round(hw.ramBandwidthGBs(5200, 4)), 83);
});

test('a 9B model on the card: estimate near the measured 107 tokens/s', () => {
  const e = wf.estimate(6.85 * GIB, dense(32), { context: 16384, kvCache: 'f16' }, HW, 20000);
  assert.strictEqual(e.level, 'fits');
  near(e.tokensPerSec, 107, 0.25);
});

test('a 27B model a little bigger than the card: partly fits, near 12 tokens/s', () => {
  const e = wf.estimate(15.41 * GIB, dense(62), { context: 16384, kvCache: 'q8_0' }, HW, 20000);
  assert.strictEqual(e.level, 'partly');
  near(e.tokensPerSec, 12, 0.35);
});

test('a 70B model: slow, near 2.5 tokens/s, and refused when RAM is short', () => {
  const load = { context: 8192, kvCache: 'q8_0' };
  const e = wf.estimate(31.91 * GIB, dense(80), load, HW, 26000);
  assert.strictEqual(e.level, 'slow');
  near(e.tokensPerSec, 2.5, 0.35);
  assert.strictEqual(wf.estimate(31.91 * GIB, dense(80), load, HW, 12000).level, 'no');
});

test('an MoE model reads only its active experts: near the measured 97 tokens/s', () => {
  const info = { ...dense(30), experts: 128, expertsUsed: 8, sizeLabel: '26B-A4B' };
  assert.ok(Math.abs(wf.activeShare(info) - 4 / 26) < 1e-9);
  const e = wf.estimate(15.64 * GIB, info, { context: 16384, kvCache: 'q8_0' }, HW, 20000);
  near(e.tokensPerSec, 97, 0.3);
});

test('a measured speed wins over the estimate; calibration stays in its bounds', () => {
  const e = wf.estimate(6.85 * GIB, dense(32), { context: 4096, kvCache: 'f16' }, HW, 20000, 80);
  assert.strictEqual(e.tokensPerSec, 80);
  assert.strictEqual(e.measured, true);
  assert.strictEqual(wf.calibrate([]), 1);
  assert.strictEqual(wf.calibrate([{ measured: 300, estimated: 100 }]), 1.4);
  near(wf.calibrate([{ measured: 90, estimated: 100 }, { measured: 110, estimated: 100 }, { measured: 100, estimated: 100 }]), 1, 0.01);
});
