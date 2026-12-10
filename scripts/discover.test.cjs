// Discover AI models: every sort and filter, on made-up search results shaped like Hugging Face's.
const test = require('node:test');
const assert = require('node:assert');
const { apply, apiSort, quantBits } = require('../electron/discoverFilter.cjs');

const GB = 1e9;
const v = (name, size, quant, level, tps, colibri = false) => ({ name, size: size * GB, quant, colibri, fit: { level, tokensPerSec: tps } });
const REPOS = [
  { id: 'a/Qwen3.5-9B-GGUF', downloads: 900, likes: 50, created: '2026-03-01', updated: '2026-06-01', license: 'apache-2.0', task: 'image-text-to-text', moe: false, addons: 1,
    versions: [v('Qwen3.5-9B-Q4_K_M', 5.6, 'Q4_K_M', 'fits', 110), v('Qwen3.5-9B-Q8_0', 9.5, 'Q8_0', 'fits', 70), v('Qwen3.5-9B-BF16', 17.9, 'BF16', 'partly', 9)] },
  { id: 'b/gemma-4-26B-A4B-it-GGUF', downloads: 500, likes: 90, created: '2026-05-01', updated: '2026-05-02', license: 'gemma', task: 'text-generation', moe: true, addons: 0,
    versions: [v('gemma-4-26B-A4B-it-Q4_K_M', 16.8, 'Q4_K_M', 'partly', 95), v('gemma-4-26B-A4B-it-Q2_K', 10, 'Q2_K', 'fits', 120)] },
  { id: 'c/Llama-3.3-70B-Instruct-GGUF', downloads: 300, likes: 10, created: '2025-01-01', updated: '2026-07-01', license: 'llama3.3', task: 'text-generation', moe: false, addons: 0,
    versions: [v('Llama-3.3-70B-Q3_K_M', 34, 'Q3_K_M', 'slow', 2.5)] },
  { id: 'd/Qwen3-Coder-480B-A35B-GGUF', downloads: 100, likes: 70, created: '2026-08-01', updated: '2026-08-01', license: 'apache-2.0', task: 'text-generation', moe: true, addons: 0,
    versions: [v('Qwen3-Coder-480B-A35B-Q2_K', 180, 'Q2_K', 'no', 0.5, true)] },
  { id: 'e/SmolLM2-135M-GGUF', downloads: 50, likes: 5, created: '2024-11-01', updated: '2024-11-02', license: 'mit', task: 'text-generation', moe: false, addons: 0,
    versions: [v('SmolLM2-135M-Q8_0', 0.15, 'Q8_0', 'fits', 400)] },
];
const ids = (list) => list.map((r) => r.id[0]).join('');

test('sorts: downloads, likes, newest, updated', () => {
  assert.strictEqual(ids(apply(REPOS, {}, 'downloads')), 'abcde');
  assert.strictEqual(ids(apply(REPOS, {}, 'likes')), 'bdace');
  assert.strictEqual(ids(apply(REPOS, {}, 'newest')), 'dbace');
  assert.strictEqual(ids(apply(REPOS, {}, 'updated')), 'dcabe');
});

test('sorts on this PC: smallest, largest, fastest, best fit', () => {
  assert.strictEqual(ids(apply(REPOS, {}, 'smallest')), 'eabcd');
  assert.strictEqual(ids(apply(REPOS, {}, 'largest')), 'dcabe');
  assert.strictEqual(ids(apply(REPOS, {}, 'fastest')), 'ebacd');
  assert.strictEqual(ids(apply(REPOS, {}, 'bestfit')), 'ebacd'.replace('ebacd', 'ebacd'));
  const fastest = apply(REPOS, {}, 'fastest')[2]; // Qwen 9B: its fastest version first
  assert.strictEqual(fastest.versions[0].quant, 'Q4_K_M');
});

test('fit filter: fits, fits or partly, Colibri giants', () => {
  const fits = apply(REPOS, { fit: 'fits' });
  assert.ok(fits.every((r) => r.versions.every((x) => x.fit.level === 'fits')));
  assert.strictEqual(ids(fits), 'abe');
  assert.strictEqual(ids(apply(REPOS, { fit: 'partly' })), 'abe');
  assert.strictEqual(apply(REPOS, { fit: 'partly' })[0].versions.length, 3);
  assert.strictEqual(ids(apply(REPOS, { fit: 'colibri' })), 'd');
});

test('size, quantization and type filters', () => {
  assert.strictEqual(ids(apply(REPOS, { size: 'lt5' })), 'e');
  assert.strictEqual(ids(apply(REPOS, { size: '5to15' })), 'ab');
  assert.strictEqual(ids(apply(REPOS, { size: 'gt40' })), 'd');
  assert.ok(apply(REPOS, { quant: '4' }).every((r) => r.versions.every((x) => quantBits(x.quant) === 4)));
  assert.strictEqual(ids(apply(REPOS, { quant: '16' })), 'a');
  assert.strictEqual(ids(apply(REPOS, { type: 'moe' })), 'bd');
  assert.strictEqual(ids(apply(REPOS, { type: 'normal' })), 'ace');
});

test('license, family and task filters', () => {
  assert.strictEqual(ids(apply(REPOS, { license: 'open' })), 'ade');
  assert.strictEqual(ids(apply(REPOS, { license: 'mit' })), 'e');
  assert.strictEqual(ids(apply(REPOS, { family: 'qwen' })), 'ad');
  assert.strictEqual(ids(apply(REPOS, { family: 'llama' })), 'c');
  assert.strictEqual(ids(apply(REPOS, { task: 'code' })), 'd');
  assert.strictEqual(ids(apply(REPOS, { task: 'vision' })), 'a');
  assert.strictEqual(ids(apply(REPOS, { family: 'qwen', fit: 'fits', quant: '8' })), 'a');
});

test('only chat models are shown: no speech, picture, embedding or tiny add-on files', () => {
  const others = [
    { ...REPOS[0], id: 'x/audio.cpp-gguf', task: '' },
    { ...REPOS[0], id: 'x/whisper-large-v3-gguf', task: 'automatic-speech-recognition' },
    { ...REPOS[0], id: 'x/nomic-embed-text-gguf', task: 'feature-extraction' },
    { ...REPOS[0], id: 'x/FLUX.1-dev-gguf', task: 'text-to-image' },
    { ...REPOS[4], id: 'x/tiny', versions: [v('tiny-f32', 0.01, 'F32', 'fits', 900)] },
  ];
  assert.strictEqual(apply([...others, REPOS[4]], {}).map((r) => r.id).join(), REPOS[4].id);
});

test('Hugging Face does the sorts it knows; quant names read right', () => {
  assert.strictEqual(apiSort('likes'), 'likes');
  assert.strictEqual(apiSort('newest'), 'createdAt');
  assert.strictEqual(apiSort('updated'), 'lastModified');
  assert.strictEqual(apiSort('fastest'), 'downloads');
  assert.deepStrictEqual(['Q4_K_M', 'IQ3_XXS', 'UD-Q5_K_XL', 'BF16', 'MXFP4_MOE', 'Q8_0'].map(quantBits), [4, 3, 5, 16, 4, 8]);
});

test('files far too small to be the model (drafts, patches, old heads) are not listed as versions', () => {
  const { tooSmallForModel } = require('../electron/discoverFilter.cjs');
  const B = 1e9;
  assert.strictEqual(tooSmallForModel(0.4 * B, 27 * B, 30 * B), true, 'a 0.4 GB file next to a 27B model');
  assert.strictEqual(tooSmallForModel(0.6 * B, 27 * B, 30 * B), true);
  assert.strictEqual(tooSmallForModel(6 * B, 27 * B, 30 * B), false, 'IQ1_S of a 27B is a real version');
  assert.strictEqual(tooSmallForModel(0.5 * B, 0.8 * B, 1.6 * B), false, 'a small model is still a model');
  assert.strictEqual(tooSmallForModel(0.3 * B, 0, 20 * B), true, 'no weight count: under a twentieth of the biggest');
  assert.strictEqual(tooSmallForModel(3 * B, 0, 20 * B), false);
});
