// The model library: kinds, the filter, pinned models, totals and names; a model's Hugging Face link is
// only ever a huggingface.co model page; Delete only takes a listed model, unloads it first, moves every
// part of it (here: a test "Recycle Bin" folder) and forgets its settings; per-model chat defaults.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const src = (f) => import(pathToFileURL(path.join(__dirname, '..', 'src', f)).href);

// A temporary data folder, and the self-test's mode, so Delete never touches Windows' Recycle Bin.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-gaps2-'));
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: { app: { getPath: () => tmp } } };
const oldTest = process.env.LMZH_SELFTEST;
process.env.LMZH_SELFTEST = path.join(tmp, 'selftest');
const modelLib = require('../electron/modelLib.cjs');
const settings = require('../electron/settings.cjs');
const prefs = require('../electron/prefs.cjs');
const { splitParts } = require('../electron/models.cjs');

test.after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  if (oldTest === undefined) delete process.env.LMZH_SELFTEST; else process.env.LMZH_SELFTEST = oldTest;
});

const entry = (name, extra = {}) => ({ file: path.join(tmp, 'models', `${name}.gguf`), folder: path.join(tmp, 'models'), size: 1e9, quant: 'Q4_K_M', name,
  info: { arch: 'qwen35', sizeLabel: '9B' }, load: {}, drafts: [], ...extra });

test('Hugging Face link: only a huggingface.co model page, built from the file\'s own text', () => {
  assert.strictEqual(modelLib.hfLink('https://huggingface.co/Qwen/Qwen3.5-0.8B'), 'https://huggingface.co/Qwen/Qwen3.5-0.8B');
  assert.strictEqual(modelLib.hfLink('https://huggingface.co/unsloth/gemma-4-26b-GGUF/tree/main'), 'https://huggingface.co/unsloth/gemma-4-26b-GGUF');
  assert.strictEqual(modelLib.hfLink('bartowski/Llama-3.3-70B-GGUF'), 'https://huggingface.co/bartowski/Llama-3.3-70B-GGUF');
  for (const bad of ['', 'http://huggingface.co/a/b', 'https://huggingface.co.evil.com/a/b', 'https://evil.com/huggingface.co/a/b',
    'https://huggingface.co/datasets/x', 'https://huggingface.co/../x', 'javascript:alert(1)', 'a/b/c', 'https://huggingface.co/a b/c']) {
    assert.strictEqual(modelLib.hfLink(bad), '', bad);
  }
});

test('the model page\'s settings: cards by default, pins cleaned', () => {
  assert.deepStrictEqual(prefs.cleanModelLib(undefined), { view: 'cards', pinned: [], fileNames: false });
  const c = prefs.cleanModelLib({ view: 'grid', pinned: ['a', 'a', 5, '', 'b'], fileNames: 'yes' });
  assert.deepStrictEqual(c, { view: 'cards', pinned: ['a', 'b'], fileNames: false });
});

test('kinds, filter, pinned first, totals, names', async () => {
  const lib = await src('models/library.ts');
  const big = entry('Big Model', { drafts: [] });
  const small = entry('Small Model', { info: { arch: 'qwen35', sizeLabel: '0.8B', maker: 'Qwen' }, vision: 'x/mmproj.gguf', size: 5e8 });
  big.drafts = [small.file];
  const embed = entry('Nomic Embed', { info: { arch: 'nomic-bert', sizeLabel: '137M', embedding: true }, hf: 'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5' });
  const all = [big, small, embed];
  assert.deepStrictEqual(lib.kindsOf(big, all), ['chat']);
  assert.deepStrictEqual(lib.kindsOf(small, all), ['chat', 'draft', 'vision']);
  assert.deepStrictEqual(lib.kindsOf(embed, all), ['embeddings']);
  assert.deepStrictEqual(lib.filterModels(all, '', 'draft').map((m) => m.name), ['Small Model']);
  assert.deepStrictEqual(lib.filterModels(all, '', 'embeddings').map((m) => m.name), ['Nomic Embed']);
  assert.deepStrictEqual(lib.filterModels(all, 'qwen 0.8', 'all').map((m) => m.name), ['Small Model'], 'words match name, maker and size');
  assert.deepStrictEqual(lib.filterModels(all, 'nomic-ai', 'all').map((m) => m.name), ['Nomic Embed'], 'the maker from the link');
  assert.deepStrictEqual(lib.pinnedFirst(all, [embed.file]).map((m) => m.name), ['Nomic Embed', 'Big Model', 'Small Model']);
  assert.deepStrictEqual(lib.totals(all), { count: 3, bytes: 2.5e9 });
  assert.strictEqual(lib.shownName(small, true), 'Small Model.gguf');
  assert.strictEqual(lib.shownName(small, false), 'Small Model');
  assert.strictEqual(lib.makerOf(embed), 'nomic-ai');
});

test('Delete: refuses a file that is not a listed model', async () => {
  const list = [entry('Listed')];
  let unloaded = 0;
  const deps = { list, unloadMain: async () => { unloaded++; }, unloadExtra: async () => { unloaded++; }, shell: { trashItem: async () => { throw new Error('must not be called'); } } };
  await assert.rejects(modelLib.trash(path.join(tmp, 'settings.json'), deps), /no longer in your model folders/);
  await assert.rejects(modelLib.trash(`${list[0].file}/../../settings.json`, deps), /no longer in your model folders/);
  assert.strictEqual(unloaded, 0, 'nothing unloaded for a refused file');
});

test('Delete: unloads first, moves every part, forgets the model\'s settings, keeps other files', async () => {
  const dir = path.join(tmp, 'models');
  fs.mkdirSync(dir, { recursive: true });
  const parts = [1, 2, 3].map((i) => path.join(dir, `Huge-Q4_K_M-0000${i}-of-00003.gguf`));
  for (const p of parts) fs.writeFileSync(p, 'x');
  const other = path.join(dir, 'Other-Q8_0.gguf');
  fs.writeFileSync(other, 'y');
  assert.deepStrictEqual(splitParts(parts[0]), parts);
  const m = { ...entry('Huge'), file: parts[0], parts: splitParts(parts[0]) };
  settings.update({ models: { [m.file]: { context: 4096 }, [other]: { context: 8192 } }, lastModel: m.file,
    modelChatDefaults: { [m.file]: { temperature: 0.2 } } });
  const order = [];
  const moved = await modelLib.trash(m.file, {
    list: [m], shell: {},
    unloadMain: async (f) => { order.push(`unload ${path.basename(f)}`); assert.ok(fs.existsSync(parts[0]), 'unloaded before the move'); },
    unloadExtra: async () => { order.push('unload extra'); },
  });
  assert.deepStrictEqual(moved, parts);
  assert.deepStrictEqual(order, [`unload ${path.basename(parts[0])}`, 'unload extra']);
  for (const p of parts) {
    assert.ok(!fs.existsSync(p), 'gone from the folder');
    assert.ok(fs.existsSync(path.join(process.env.LMZH_SELFTEST, 'recycle-bin', path.basename(p))), 'in the test Recycle Bin');
  }
  assert.ok(fs.existsSync(other), 'the other model is untouched');
  const s = settings.get();
  assert.deepStrictEqual(Object.keys(s.models), [other]);
  assert.strictEqual(s.lastModel, '');
  assert.deepStrictEqual(s.modelChatDefaults, {});
});

test('per-model chat defaults: saved cleaned for a listed model, cleared with null, refused otherwise', () => {
  const m = entry('Chatty');
  const all = modelLib.setChatDefaults(m.file, { systemPrompt: 'Be brief.', temperature: 9 }, [m]);
  assert.strictEqual(all[m.file].temperature, 2, 'cleaned like any chat settings');
  assert.strictEqual(all[m.file].systemPrompt, 'Be brief.');
  assert.deepStrictEqual(modelLib.chatDefaults(), all);
  assert.deepStrictEqual(modelLib.setChatDefaults(m.file, null, [m]), {});
  assert.throws(() => modelLib.setChatDefaults('C:\\elsewhere.gguf', {}, [m]), /no longer in your model folders/);
});

test('Show in folder: only a listed model, and the self-test never opens File Explorer', () => {
  const m = entry('Shown');
  let opened = 0;
  modelLib.reveal(m.file, [m], { showItemInFolder: () => { opened++; } });
  assert.strictEqual(opened, 0);
  assert.deepStrictEqual(modelLib.revealed, [m.file]);
  assert.throws(() => modelLib.reveal('C:\\Windows\\notepad.exe', [m], { showItemInFolder: () => {} }), /no longer/);
});
