// the memory plan's parsing, the engine's memory flags and the freeze check.
const test = require('node:test');
const assert = require('node:assert');
const fit = require('../electron/fit.cjs');
const engine = require('../electron/engine.cjs');

test('the planner line splits into engine arguments without quotes', () => {
  const a = fit.splitArgs('-c 16384 -ngl 31 -ot "blk\.23\.ffn_down.*=CPU,blk\.24\.ffn_(up|down)_(ch|)exps=CPU"');
  assert.deepStrictEqual(a, ['-c', '16384', '-ngl', '31', '-ot', 'blk\.23\.ffn_down.*=CPU,blk\.24\.ffn_(up|down)_(ch|)exps=CPU']);
});

test('the plan numbers come from the last trial that fitted', () => {
  const log = [
    'x |   - CUDA0 (RTX 4080) | 16275 = 15037 + (17174 = 16000 +     620 +     551) +      -15000 |',
    'x |   - Host                |                    500 =   460 +       0 +      39                |',
    'x |   - CUDA0 (RTX 4080) | 16275 = 15037 + (13916 = 12744 +     620 +     551) +      -12677 |',
    'x |   - Host                |                   3874 =  3835 +       0 +      39                |',
    'x |   - CUDA0 (RTX 4080) | 16275 = 15037 + (14500 = 13300 +     620 +     551) +      -12677 |',
    'x |   - Host                |                   3300 =  3260 +       0 +      39                |',
    'x common_params_fit_impl:   - CUDA0 (NVIDIA GeForce RTX 4080): 31 layers ( 8 overflowing),  13916 MiB used,   1120 MiB free',
  ].join('\n');
  const p = fit.parseLog(log);
  assert.strictEqual(p.gpuMB, 13916);
  assert.strictEqual(p.hostMB, 3874);
  assert.strictEqual(p.gpuLayers, 31);
  assert.strictEqual(p.splitLayers, 8);
});

test('with two graphics cards the plan adds up both cards', () => {
  const log = [
    'x |   - CUDA0 (RTX 4080) | 16275 = 15037 + (12000 = 11000 +     500 +     500) +      -3037 |',
    'x |   - CUDA1 (RTX 4070) | 12000 = 11500 + ( 9000 =  8000 +     500 +     500) +      -2500 |',
    'x |   - Host                |                    400 =   360 +       0 +      40                |',
    'x common_params_fit_impl:   - CUDA0 (NVIDIA GeForce RTX 4080): 30 layers ( 0 overflowing),  12000 MiB used,   3037 MiB free',
    'x common_params_fit_impl:   - CUDA1 (NVIDIA GeForce RTX 4070): 20 layers ( 0 overflowing),   9000 MiB used,   2500 MiB free',
  ].join('\n');
  const p = fit.parseLog(log);
  assert.strictEqual(p.gpuMB, 21000);
  assert.strictEqual(p.freeMB, 26537);
  assert.strictEqual(p.hostMB, 400);
  assert.strictEqual(p.gpuLayers, 50);
  assert.strictEqual(p.splitLayers, 0);
});

test('compact conversation memory turns flash attention on', () => {
  assert.deepStrictEqual(fit.memoryFlags({ kvCache: 'q8_0', flashAttn: 'off' }), ['-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0']);
  assert.deepStrictEqual(fit.memoryFlags({ kvCache: 'f16', flashAttn: 'auto' }), ['-fa', 'auto', '-ctk', 'f16', '-ctv', 'f16']);
});

test('manual mode passes the user\'s layers and MoE experts, and turns the engine\'s own fitting off', () => {
  const a = engine.memoryArgs({ mode: 'manual', gpuLayers: 20, cpuMoe: 12, context: 8192, kvCache: 'f16', flashAttn: 'auto' }, null);
  assert.deepStrictEqual(a, ['-c', '8192', '-ngl', '20', '--n-cpu-moe', '12', '-fa', 'auto', '-ctk', 'f16', '-ctv', 'f16', '--fit', 'off']);
});

test('a model that needs more system memory than is free (minus 2 GB) is risky', () => {
  assert.deepStrictEqual(engine.ramRisk(20638, 13700), { needMB: 20638, freeMB: 13700 });
  assert.strictEqual(engine.ramRisk(3874, 13700), null);
  assert.ok(engine.ramRisk(12000, 13700));
});

test('a model too big for this PC memory gets a plain message with the numbers (issue 2)', () => {
  const log = '0.01.813.416 W common_fit_params: failed to fit params to free device memory: was unable to fit model into system memory by reducing context, abort\n0.01.813.440 E llama_fit_params: failed to fit CLI arguments to free memory, exiting...';
  const GB = 1024 ** 3;
  const msg = fit.failureReason(log, { modelBytes: 16 * GB, ramBytes: 6 * GB, freeBytes: 2.5 * GB });
  assert.match(msg, /too big for this PC's memory/);
  assert.match(msg, /about 17\.6 GB/);
  assert.match(msg, /this PC has 6\.0 GB of system memory \(2\.5 GB free now\)/);
  assert.match(msg, /smaller version/);
  assert.doesNotMatch(msg, /code 1|plan\.log/);
  assert.match(fit.failureReason(log), /too big for this PC's memory/, 'still plain without the numbers');
});
