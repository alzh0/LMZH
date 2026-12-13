// Engines, hardware and developer options: the CUDA 12 engine and old NVIDIA drivers, "works on this
// PC", engine versions and updates (a newer update is used, Remove update goes back, Remove unused), Check
// for updates (only with Internet access on, GitHub's answer size-limited and checked, file names and
// checksums checked, the download address built from the tag), the engine log level, the hardware
// choices (cards turned off for CUDA, conversation memory on the card), the live reading, Copy hardware
// info and the bug report, Advanced mode and the developer options, presets that keep load settings.
// Nothing here goes online: the network calls go to a stand-in for Electron's net.fetch.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-gaps4-'));
const calls = []; // every address the stand-in net.fetch was asked for
let answer = () => new Response('[]', { status: 200 });
const electron = {
  app: { getPath: () => tmp },
  net: { fetch: async (url, opts) => { calls.push({ url: String(url), opts }); return answer(String(url), opts); } },
  session: { defaultSession: { closeAllConnections: async () => {} } },
  clipboard: { writeText: async () => {} },
};
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: electron };
const settings = require('../electron/settings.cjs');
const engines = require('../electron/engines.cjs');
const hwinfo = require('../electron/hwinfo.cjs');
const fit = require('../electron/fit.cjs');
const prefs = require('../electron/prefs.cjs');
const presets = require('../electron/presets.cjs');
const paths = require('../electron/paths.cjs');
const win = process.platform === 'win32' && process.arch === 'x64';
const exe = (n) => (process.platform === 'win32' ? `${n}.exe` : n);

const NV = (driver) => ({ name: 'NVIDIA GeForce RTX 5070 Ti', vendor: 'nvidia', integrated: false, driver });

test('the NVIDIA driver number is read from Windows\' driver version', () => {
  assert.strictEqual(engines.nvidiaDriver('32.0.15.8180'), 581.8);
  assert.strictEqual(engines.nvidiaDriver('31.0.15.5222'), 552.22);
  assert.strictEqual(engines.nvidiaDriver(''), 0);
  assert.strictEqual(engines.nvidiaDriver('not.a.version'), 0);
});

test('Automatic picks CUDA 12 only for a driver too old for CUDA 13, and only when it is installed', () => {
  const has = (ids) => (id) => ids.includes(id);
  assert.strictEqual(engines.autoPick([NV('32.0.15.8180')], has(['cuda', 'cuda12', 'cpu'])), 'cuda');
  assert.strictEqual(engines.autoPick([NV('31.0.15.5222')], has(['cuda', 'cuda12', 'cpu'])), 'cuda12');
  assert.strictEqual(engines.autoPick([NV('31.0.15.5222')], has(['cuda', 'cpu'])), 'cuda'); // nothing better installed
  assert.strictEqual(engines.autoPick([NV('')], has(['cuda12', 'cpu'])), 'cuda12'); // the only NVIDIA engine
  assert.strictEqual(engines.worksHere('cuda', [NV('31.0.15.5222')]), false);
  assert.strictEqual(engines.worksHere('cuda12', [NV('31.0.15.5222')]), true);
  assert.strictEqual(engines.worksHere('rocm', [NV('32.0.15.8180')]), false);
  assert.strictEqual(engines.worksHere('vulkan', []), false);
  assert.strictEqual(engines.worksHere('cpu', []), true);
});

// ---- Check for updates ----

const asset = (name, size = 1000, hex = 'a'.repeat(64)) => ({ name, size, digest: `sha256:${hex}`, browser_download_url: 'https://evil.example.com/x.zip' });
const release = (tag, extra = {}) => ({
  tag_name: tag, draft: false, prerelease: true, published_at: '2026-01-10T16:20:36Z', body: 'Changes:\n- faster\u0007 things',
  assets: [
    asset(`llama-${tag}-bin-win-cuda-13.5-x64.zip`, 2000), asset('cudart-llama-bin-win-cuda-13.5-x64.zip', 3000),
    asset(`llama-${tag}-bin-win-cuda-12.4-x64.zip`), asset('cudart-llama-bin-win-cuda-12.4-x64.zip'),
    asset(`llama-${tag}-bin-win-vulkan-x64.zip`, 40, 'b'.repeat(64)), asset(`llama-${tag}-bin-win-cpu-x64.zip`, 25),
    asset(`llama-${tag}-bin-win-rocm-10.0-x64.zip`), asset(`llama-${tag}-bin-win-sycl-x64.zip`),
  ],
  ...extra,
});

test('an update for an engine needs every one of its files, each with a plain name, a size and a sha256', () => {
  const r = release('b13146');
  const cuda = engines.offerIn(r, 'cuda', 'win32-x64');
  assert.deepStrictEqual(cuda.files.map((f) => f.file), ['llama-b13146-bin-win-cuda-13.5-x64.zip', 'cudart-llama-bin-win-cuda-13.5-x64.zip']);
  assert.strictEqual(cuda.size, 5000);
  assert.strictEqual(engines.offerIn(r, 'cuda12', 'win32-x64').files[1].file, 'cudart-llama-bin-win-cuda-12.4-x64.zip');
  // Missing runtime, a bad checksum, a path in the name, a hidden name or a huge size: no offer.
  const noRuntime = release('b13146', { assets: [asset('llama-b13146-bin-win-cuda-13.5-x64.zip')] });
  assert.strictEqual(engines.offerIn(noRuntime, 'cuda', 'win32-x64'), null);
  assert.strictEqual(engines.offerIn(release('b1', { assets: [{ name: 'llama-b1-bin-win-cpu-x64.zip', size: 5, digest: 'sha256:xyz' }] }), 'cpu', 'win32-x64'), null);
  assert.strictEqual(engines.cleanAsset({ name: '../llama-b1-bin-win-cpu-x64.zip', size: 5, digest: `sha256:${'a'.repeat(64)}` }), null);
  assert.strictEqual(engines.cleanAsset({ name: '..\\x.zip', size: 5, digest: `sha256:${'a'.repeat(64)}` }), null);
  assert.strictEqual(engines.cleanAsset({ name: '.hidden.zip', size: 5, digest: `sha256:${'a'.repeat(64)}` }), null);
  assert.strictEqual(engines.cleanAsset({ name: 'a.zip', size: 4 * 1024 ** 3, digest: `sha256:${'a'.repeat(64)}` }), null);
  assert.strictEqual(engines.cleanAsset({ name: 'a.zip', size: 5, digest: `sha512:${'a'.repeat(64)}` }), null);
  // Tags other than "bNNNNN" (the nightly-tag.txt release) and drafts are never used.
  assert.strictEqual(engines.offerIn(release('nightly'), 'cpu', 'win32-x64'), null);
  const picked = engines.pickRelease([release('b13145'), release('b13146', { draft: true }), release('nightly'), release('b13144')], 'win32-x64');
  assert.strictEqual(picked.tag_name, 'b13145');
  // No rules for a platform without update support: nothing is offered.
  assert.strictEqual(engines.offerIn(r, 'cuda', 'linux-x64'), null);
});

test('release notes are plain text without control characters, and cut to a sensible length', () => {
  assert.strictEqual(engines.cleanNotes('a\u0007b\nc\td\u202ee'), 'ab\nc\tde');
  assert.strictEqual(engines.cleanNotes('<details open>\n\nvulkan : faster (#1)\n\n\n\n</details>\n<summary>x</summary>'), 'vulkan : faster (#1)\n\nx');
  assert.strictEqual(engines.cleanNotes('a < b and c > d'), 'a < b and c > d');
  assert.ok(engines.cleanNotes('x'.repeat(50000)).length <= 20002);
});

test('Check for updates does nothing while Internet access is off', async () => {
  settings.setInternetAccess(false);
  calls.length = 0;
  await assert.rejects(engines.checkUpdates(), /Internet access is off/);
  await assert.rejects(engines.update('cpu'), /Internet access is off|Only an installed engine/);
  assert.strictEqual(calls.length, 0);
});

// The stand-in release lists Windows engines only, so the rest of this test means something on Windows only.
test('Check for updates reads GitHub\'s release list once, with no redirects, and refuses an oversized answer', { skip: !win && 'the stand-in release has Windows engines only' }, async () => {
  settings.setInternetAccess(true);
  calls.length = 0;
  answer = () => new Response('x'.repeat(5 * 1024 * 1024), { status: 200 });
  await assert.rejects(engines.checkUpdates(), /far bigger/);
  answer = () => new Response('not json', { status: 200 });
  await assert.rejects(engines.checkUpdates(), /could not be read/);
  answer = () => new Response('{}', { status: 403 });
  await assert.rejects(engines.checkUpdates(), /wait/);
  answer = () => new Response(JSON.stringify([release('b99998'), release('b99999')]), { status: 200 });
  const st = await engines.checkUpdates();
  assert.ok(calls.every((c) => c.url === engines.RELEASES_API && c.opts.redirect === 'error'));
  assert.strictEqual(new URL(engines.RELEASES_API).host, 'api.github.com');
  assert.strictEqual(st.updates.tag, 'b99999');
  assert.strictEqual(st.updates.published, '2026-01-10');
  assert.strictEqual(st.updates.notes.includes('\u0007'), false);
  if (win && fs.existsSync(path.join(paths.binDir(), 'llama-cpu', exe('llama-server')))) {
    assert.ok(st.updates.engines.some((u) => u.id === 'cpu'), 'the bundled processor engine (b13070) has an update');
  }
});

test('an update downloads from llama.cpp\'s own release address (never the one in GitHub\'s answer) and must match its sha256', { skip: !win || !fs.existsSync(path.join(paths.binDir(), 'llama-cpu', exe('llama-server'))) }, async () => {
  calls.length = 0;
  answer = () => new Response('wrong bytes!', { status: 200 });
  await engines.update('cpu');
  const job = await new Promise((resolve) => {
    engines.onProgress((j) => { if (j && (j.state === 'error' || j.state === 'done')) resolve(j); });
  });
  assert.strictEqual(job.state, 'error');
  assert.match(job.error, /checksum/);
  assert.deepStrictEqual(calls.map((c) => c.url), ['https://github.com/ggml-org/llama.cpp/releases/download/b99999/llama-b99999-bin-win-cpu-x64.zip']);
  // No half file, archive or unpack folder is left behind, and the shipped engine is still the one used.
  const left = fs.existsSync(path.join(tmp, 'engines')) ? fs.readdirSync(path.join(tmp, 'engines')) : [];
  assert.deepStrictEqual(left.filter((n) => /\.(part|zip|unpacking|old)$/.test(n)), []);
  assert.strictEqual((await engines.status()).versions.cpu, engines.BUNDLED);
});

test('an installed update is used when newer, Remove update goes back to the shipped copy, Remove unused clears updates', { skip: !win || !fs.existsSync(path.join(paths.binDir(), 'llama-vulkan', exe('llama-server'))) }, async () => {
  const dir = path.join(tmp, 'engines', 'llama-vulkan');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, exe('llama-server')), '');
  fs.writeFileSync(path.join(dir, 'lmzh-version.json'), JSON.stringify({ tag: 'b99999' }));
  let st = await engines.status();
  assert.strictEqual(st.versions.vulkan, 'b99999');
  assert.strictEqual(st.engines.find((e) => e.id === 'vulkan').updated, true);
  // An older "update" is ignored: the shipped copy is newer.
  fs.writeFileSync(path.join(dir, 'lmzh-version.json'), JSON.stringify({ tag: 'b100' }));
  assert.strictEqual((await engines.status()).versions.vulkan, engines.BUNDLED);
  // A version file that is not a "bNNNN" tag counts as the bundled version.
  fs.writeFileSync(path.join(dir, 'lmzh-version.json'), JSON.stringify({ tag: '../../x' }));
  assert.strictEqual((await engines.status()).versions.vulkan, engines.BUNDLED);
  fs.writeFileSync(path.join(dir, 'lmzh-version.json'), JSON.stringify({ tag: 'b99999' }));
  st = await engines.remove('vulkan');
  assert.strictEqual(st.versions.vulkan, engines.BUNDLED);
  assert.strictEqual(fs.existsSync(dir), false);
  // The shipped copy itself can never be removed.
  await assert.rejects(engines.remove('vulkan'), /Only a downloaded engine or an update/);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, exe('llama-server')), '');
  fs.writeFileSync(path.join(dir, 'lmzh-version.json'), JSON.stringify({ tag: 'b99999' }));
  if (engines.using() !== 'vulkan') {
    assert.ok(engines.unusedIds().includes('vulkan'));
    st = await engines.removeUnused();
    assert.deepStrictEqual(st.failed, []);
    assert.strictEqual(fs.existsSync(dir), false);
  }
});

test('the engine log level: the engine\'s default unless changed, only known levels', async () => {
  assert.strictEqual(engines.logLevel(), 'normal');
  assert.deepStrictEqual(engines.logArgs(), []);
  await engines.setLogLevel('detailed');
  assert.deepStrictEqual(engines.logArgs(), ['-lv', '4']);
  assert.deepStrictEqual(engines.logArgs('errors'), ['-lv', '1']);
  assert.throws(() => engines.setLogLevel('--hf-repo x'), /Unknown log level/);
  await engines.setLogLevel('normal');
});

// ---- Hardware ----

test('hardware choices: defaults keep today\'s behaviour, turned-off cards are hidden from CUDA only', () => {
  assert.deepStrictEqual(hwinfo.get(), { gpusOff: [], kvOffload: true });
  assert.deepStrictEqual(hwinfo.clean({ gpusOff: [1, 1, -2, 'x', 3.5, 70, 0], kvOffload: 'no', extra: 1 }), { gpusOff: [0, 1], kvOffload: true });
  const cards = [{ index: 0 }, { index: 1 }];
  assert.deepStrictEqual(hwinfo.cudaEnv({ gpusOff: [], kvOffload: true }, cards), {});
  assert.deepStrictEqual(hwinfo.cudaEnv({ gpusOff: [0], kvOffload: true }, cards), { CUDA_DEVICE_ORDER: 'PCI_BUS_ID', CUDA_VISIBLE_DEVICES: '1' });
  assert.deepStrictEqual(hwinfo.cudaEnv({ gpusOff: [0, 1], kvOffload: true }, cards), { CUDA_DEVICE_ORDER: 'PCI_BUS_ID', CUDA_VISIBLE_DEVICES: '-1' });
  assert.deepStrictEqual(hwinfo.cudaEnv({ gpusOff: [0], kvOffload: true }, []), {}); // no card list: nothing hidden
});

test('the engine and its planner both get the card choice, and the helper AI still runs on the processor', () => {
  const was = process.env.LLAMA_ARG_HOST;
  process.env.LLAMA_ARG_HOST = '0.0.0.0';
  assert.strictEqual(engines.childEnv().LLAMA_ARG_HOST, undefined, 'the user\'s LLAMA_ variables are still left out');
  if (was === undefined) delete process.env.LLAMA_ARG_HOST; else process.env.LLAMA_ARG_HOST = was;
  assert.strictEqual(engines.childEnv({ CUDA_VISIBLE_DEVICES: '-1' }).CUDA_VISIBLE_DEVICES, '-1');
});

test('conversation memory off the card adds -nkvo to both the planner and the engine', () => {
  assert.deepStrictEqual(fit.memoryFlags({ kvCache: 'f16' }), ['-fa', 'auto', '-ctk', 'f16', '-ctv', 'f16']);
  assert.deepStrictEqual(fit.memoryFlags({ kvCache: 'f16', kvOffload: true }), ['-fa', 'auto', '-ctk', 'f16', '-ctv', 'f16']);
  assert.deepStrictEqual(fit.memoryFlags({ kvCache: 'q8_0', kvOffload: false }), ['-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0', '-nkvo']);
  const engine = require('../electron/engine.cjs');
  assert.ok(engine.memoryArgs({ context: 4096, gpuLayers: 10, kvCache: 'f16', kvOffload: false }, null).includes('-nkvo'));
});

test('hardware choices are saved and reset', () => {
  assert.deepStrictEqual(hwinfo.set({ kvOffload: false, gpusOff: [0] }), { gpusOff: [0], kvOffload: false });
  assert.deepStrictEqual(settings.get().hw, { gpusOff: [0], kvOffload: false });
  assert.deepStrictEqual(hwinfo.reset(), { gpusOff: [], kvOffload: true });
});

test('the live reading and the hardware text come from this PC only and name no user folder', async () => {
  hwinfo.cpuPercent();
  const v = await hwinfo.live(false);
  assert.ok(v.ramTotalMB > 0 && v.ramUsedMB > 0 && v.ramUsedMB <= v.ramTotalMB);
  assert.strictEqual(v.vramUsedMB, null);
  const info = await hwinfo.info();
  assert.ok(info.cpu && info.threads > 0 && info.ramMB > 0);
  if (process.platform === 'win32' && process.arch === 'x64') assert.strictEqual(typeof info.features.avx2, 'boolean');
  const text = await hwinfo.text(info);
  assert.match(text, /^Processor: /);
  assert.match(text, /System memory: /);
  assert.doesNotMatch(text, new RegExp(os.homedir().replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'i'));
});

test('Report a problem adds the hardware list', async () => {
  const report = require('../electron/report.cjs');
  const md = await report.compose({ what: 'It stopped loading after an update' });
  assert.match(md, /## Hardware \(filled in by LMZH\)/);
  assert.match(md, /- Processor: /);
});

// ---- Advanced mode, developer options, presets ----

test('Advanced mode and the developer options are off by default and only take true or false', () => {
  assert.deepStrictEqual(prefs.get().dev, { advanced: false, debugInfo: false, sidebarMeter: true, presetLoad: false }, 'the sidebar meter is on by default');
  assert.deepStrictEqual(prefs.set({ dev: { advanced: true, debugInfo: 'yes', bogus: 1 } }).dev, { advanced: true, debugInfo: false, sidebarMeter: true, presetLoad: false });
  assert.strictEqual(prefs.set({ dev: { sidebarMeter: false } }).dev.advanced, true, 'one switch at a time is merged');
  assert.strictEqual(prefs.get().dev.sidebarMeter, false, 'turned off by the user, it stays off');
  prefs.set({ dev: { advanced: false, sidebarMeter: false } });
});

test('a preset keeps only clean load settings (no file path) and only when given them', () => {
  const plain = presets.save({ name: 'Plain', settings: {} });
  assert.strictEqual(plain.find((p) => p.name === 'Plain').load, undefined);
  const withLoad = presets.save({ name: 'Long', settings: {} }, { file: 'C:\\models\\x.gguf', context: 32768, gpuLayers: 20, kvCache: 'q8_0', flashAttn: 'on', mode: 'manual', cpuMoe: 2 });
  const p = withLoad.find((x) => x.name === 'Long');
  assert.deepStrictEqual(p.load, { mode: 'manual', gpuLayers: 20, cpuMoe: 2, context: 32768, kvCache: 'q8_0', flashAttn: 'on' });
  assert.deepStrictEqual(presets.cleanLoad({ context: 12345, kvCache: 'evil', gpuLayers: -5 }), { mode: 'auto', gpuLayers: 0, cpuMoe: 0, context: 16384, kvCache: 'f16', flashAttn: 'auto' });
  assert.strictEqual(presets.cleanLoad(null), null);
});

test('the privacy panel names the update check', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'privacy.cjs'), 'utf8');
  assert.match(src, /api\.github\.com'\) return 'engine update check'/);
});

test.after(() => { settings.setInternetAccess(false); fs.rmSync(tmp, { recursive: true, force: true }); });
