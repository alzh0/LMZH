// Guard tests for the installer: the icon file is well formed, and the installer
// settings keep the promises made to the user (per user, no models inside, data kept).
const test = require('node:test');
const assert = require('node:assert');
const { ico, SIZES } = require('./make-ico.cjs');
const config = require('../electron-builder.config.cjs');

test('icon.ico holds every size, 256 as PNG', () => {
  const b = ico();
  assert.strictEqual(b.readUInt16LE(2), 1); // icon
  assert.strictEqual(b.readUInt16LE(4), SIZES.length);
  const last = 6 + 16 * (SIZES.length - 1);
  const off = b.readUInt32LE(last + 12);
  assert.strictEqual(b.subarray(off + 1, off + 4).toString('ascii'), 'PNG');
  assert.strictEqual(b.readUInt32LE(6 + 8 + 4) > 0, true);
});

test('installer is per user, with no admin prompt', () => {
  assert.strictEqual(config.nsis.perMachine, false);
  assert.strictEqual(config.nsis.allowElevation, false);
  assert.strictEqual(config.nsis.oneClick, false);
});

test('installer never removes the user data on its own and never auto-updates', () => {
  assert.strictEqual(config.nsis.deleteAppDataOnUninstall, false);
  assert.strictEqual(config.publish, null);
});

test('the license and every third-party notice go into the installer', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  assert.deepStrictEqual(config.extraFiles, ['LICENSE', 'THIRD_PARTY_NOTICES.txt', { from: 'licenses', to: 'licenses' }, { from: 'clients', to: 'clients' }]);
  for (const f of ['LICENSE', 'licenses/llama.cpp-LICENSE.txt', 'licenses/LLVM-OpenMP-LICENSE.txt',
    'licenses/colibri-LICENSE.txt', 'licenses/NVIDIA-CUDA-NOTICE.txt',
    'licenses/DMSans-OFL.txt', 'licenses/Inter-OFL.txt', 'licenses/nvidia-skillspector-LICENSE.txt', 'licenses/python-3.13-LICENSE.txt']) {
    assert.ok(fs.existsSync(path.join(root, f)), `${f} is missing`);
  }
  assert.match(config.copyright, /alzh0/);
});

test('no model files go into the installer, except the small built-in helper AI', () => {
  const rest = config.extraResources.filter((r) => r.from !== 'bin/helper');
  const all = JSON.stringify([config.files, rest]);
  assert.ok(!/models|\.gguf|\.colibri/i.test(all), all);
  assert.deepStrictEqual(config.extraResources.map((r) => r.from), ['skills', 'bin/skillspector', 'bin/helper']);
  assert.deepStrictEqual(config.win.extraResources.map((r) => r.from), ['bin/llama', 'bin/llama-vulkan', 'bin/llama-cpu', 'bin/colibri']);
  assert.deepStrictEqual(config.linux.extraResources.map((r) => r.from), ['bin/llama-vulkan', 'bin/llama-cpu', 'dictionaries']);
  const helper = config.extraResources.find((r) => r.from === 'bin/helper');
  assert.deepStrictEqual(helper.filter, ['Qwen3.5-0.8B-Q4_K_M.gguf']);
});
