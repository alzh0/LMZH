// Speed-up helpers (DFlash drafts) and formats the engine cannot load: how GGUF files are read,
// which model each helper is offered to, the engine flags it gets, and the plain-words reasons.
// Run: node --test scripts/drafts.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeGguf } = require('./fixtures/make-gguf.cjs');
const gguf = require('../electron/gguf.cjs');
const drafts = require('../electron/drafts.cjs');
const fit = require('../electron/fit.cjs');
const models = require('../electron/models.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-drafts-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const VOCAB = { 'tokenizer.ggml.model': 'gpt2', 'tokenizer.ggml.pre': 'qwen35', 'tokenizer.ggml.tokens': ['a', 'b', 'c'] };
const OTHER_VOCAB = { 'tokenizer.ggml.model': 'llama', 'tokenizer.ggml.pre': 'default', 'tokenizer.ggml.tokens': ['x', 'y'] };
const T = (name, type) => ({ name, dims: [32, 32], type });

function target(file, embed, vocab = VOCAB) {
  return makeGguf(path.join(dir, file), {
    'general.architecture': 'qwen35moe', 'general.name': 'Qwen4 35B A3B', 'qwen35moe.block_count': 40,
    'qwen35moe.embedding_length': embed, 'qwen35moe.attention.head_count': 16, 'qwen35moe.context_length': 262144, ...vocab,
  }, [T('token_embd.weight', 12), T('output.weight', 14)]);
}
function dflash(file, targetHidden, vocab = VOCAB) {
  return makeGguf(path.join(dir, file), {
    'general.architecture': 'dflash', 'general.name': 'Df2_Hf', 'general.tags': ['speculative-decoding', 'dflash2'],
    'dflash.block_count': 5, 'dflash.embedding_length': 2048, 'dflash.target_hidden_size': targetHidden,
    'dflash.target_layers': [1, 20, 38], 'dflash.block_size': 16, ...vocab,
  }, [T('blk.0.attn_q.weight', 12), T('output.weight', 8)]);
}

test('the reader lists the tensor formats a file uses', () => {
  const f = makeGguf(path.join(dir, 'formats.gguf'), { 'general.architecture': 'llama' }, [T('a', 12), T('b', 14), T('c', 12), T('d', 0)]);
  assert.deepStrictEqual(gguf.readGguf(f).tensorTypes, [0, 12, 14]);
});

test('a PTQ1_0 file (type 143) is marked as a format the engine does not support yet', () => {
  const f = makeGguf(path.join(dir, 'Ternary-Bonsai-PTQ1_0.gguf'), { 'general.architecture': 'qwen3', 'general.name': 'Ternary Bonsai' },
    [T('token_embd.weight', 143), T('output.weight', 143), T('norm.weight', 0)]);
  const g = gguf.readGguf(f);
  const info = gguf.modelInfo(g.values, g.tensorTypes);
  assert.deepStrictEqual(info.unsupported, ['PTQ1_0']);
  const msg = gguf.unsupportedMessage(info.unsupported);
  assert.match(msg, /does not support yet \(PTQ1_0\)/);
  assert.doesNotMatch(msg, /planner|code 1|plan\.log/);
  // Listed with its own format name (not "Q1_0") and the reason.
  const sub = fs.mkdtempSync(path.join(dir, 'bonsai-'));
  fs.copyFileSync(f, path.join(sub, path.basename(f)));
  const [m] = models.list({ modelFolders: [sub], models: {} });
  assert.strictEqual(m.quant, 'PTQ1_0');
  assert.deepStrictEqual(m.info.unsupported, ['PTQ1_0']);
});

test('the formats the engine knows are all accepted, removed and unknown ones are not', () => {
  const known = [0, 1, 2, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 34, 35, 39, 40, 41, 42, 43];
  assert.deepStrictEqual(gguf.unsupportedTypes(known), []);
  assert.deepStrictEqual(gguf.unsupportedTypes([4, 31, 44, 142, 143]), ['type 4', 'type 31', 'type 44', 'PQ2_0', 'PTQ1_0']);
  assert.strictEqual(gguf.unsupportedMessage([]), '');
});

test('a damaged tensor list keeps the values and claims no formats', () => {
  const f = makeGguf(path.join(dir, 'cut.gguf'), { 'general.architecture': 'llama', 'general.name': 'Cut' }, [T('a', 12)]);
  const b = fs.readFileSync(f);
  // The tensor count says 1000 but only one entry follows.
  b.writeBigUInt64LE(1000n, 8);
  fs.writeFileSync(f, b);
  const g = gguf.readGguf(f);
  assert.strictEqual(g.values['general.name'], 'Cut');
  assert.deepStrictEqual(g.tensorTypes, []);
});

test('a DFlash file is read as a speed-up helper for a model with that hidden size', () => {
  const g = gguf.readGguf(dflash('dflash-Qwen4-35B-A3B-Q4_K_M.gguf', 2048));
  const info = gguf.modelInfo(g.values, g.tensorTypes);
  assert.strictEqual(info.helper, 'draft-dflash');
  assert.strictEqual(info.targetHidden, 2048);
  assert.ok(info.vocab, 'it carries its model\'s vocabulary');
  assert.deepStrictEqual(info.unsupported, []);
});

test('the model list marks helpers; they are offered only to the model they were made for', () => {
  const sub = fs.mkdtempSync(path.join(dir, 'folder-'));
  const big = path.join(sub, 'Qwen4-35B-A3B-Q4_K_M.gguf');
  const wrong = path.join(sub, 'Other-30B-Q4_K_M.gguf');
  const help = path.join(sub, 'dflash-Qwen4-35B-A3B-Q4_K_M.gguf');
  fs.copyFileSync(target('t1.gguf', 2048), big);
  fs.copyFileSync(target('t2.gguf', 4096, OTHER_VOCAB), wrong);
  fs.copyFileSync(dflash('h1.gguf', 2048), help);
  // Sizes: the models must be bigger than the helper (padding only, the reader stops at the header).
  fs.appendFileSync(big, Buffer.alloc(200000));
  fs.appendFileSync(wrong, Buffer.alloc(200000));
  const found = models.list({ modelFolders: [sub], models: {} });
  const chat = found.filter((m) => !drafts.isHelper(m));
  const helpers = found.filter(drafts.isHelper);
  assert.deepStrictEqual(helpers.map((h) => path.basename(h.file)), ['dflash-Qwen4-35B-A3B-Q4_K_M.gguf']);
  assert.ok(!chat.some((m) => m.file === help), 'the helper is not a chat model');

  const forBig = drafts.draftsFor(chat.find((m) => m.file === big), chat, helpers);
  assert.deepStrictEqual(forBig, [{ file: help, name: 'dflash-Qwen4-35B-A3B-Q4_K_M', type: 'draft-dflash' }]);
  assert.deepStrictEqual(drafts.draftsFor(chat.find((m) => m.file === wrong), chat, helpers), []);
  assert.deepStrictEqual(drafts.helperList(helpers, chat).map((h) => h.for), [['Qwen4 35B A3B']]);
});

test('a helper whose hidden size differs is not offered, even with the same vocabulary', () => {
  const m = { file: 'big.gguf', name: 'Big', size: 10e9, info: { vocab: 'v', embed: 4096 } };
  const h = { file: 'dflash-x.gguf', name: 'x', size: 1e9, info: { helper: 'draft-dflash', vocab: 'v', targetHidden: 2048 } };
  assert.strictEqual(drafts.helperFits(h, m), false);
  assert.strictEqual(drafts.helperFits({ ...h, info: { ...h.info, targetHidden: 4096 } }, m), true);
});

test('a helper with no vocabulary needs the hidden size and a shared name word', () => {
  const m = { file: 'D:/m/Qwen4-35B-A3B-Q4_K_M.gguf', name: 'Qwen4 35B A3B', size: 10e9, info: { vocab: 'v', embed: 2048 } };
  const h = { file: 'D:/m/dflash-Qwen4-35B-A3B.gguf', name: 'Df2_Hf', size: 1e9, info: { helper: 'draft-dflash', vocab: '', targetHidden: 2048 } };
  assert.strictEqual(drafts.helperFits(h, m), true);
  assert.strictEqual(drafts.helperFits({ ...h, file: 'D:/m/dflash-Gemma9.gguf' }, m), false);
  assert.strictEqual(drafts.helperFits({ ...h, info: { ...h.info, targetHidden: 0 } }, m), false);
});

test('a helper is never a draft for a smaller model or for another helper', () => {
  const h = { file: 'h.gguf', name: 'h', size: 5e9, info: { helper: 'draft-dflash', vocab: 'v', targetHidden: 2048 } };
  assert.strictEqual(drafts.helperFits(h, { file: 'm.gguf', size: 4e9, info: { vocab: 'v', embed: 2048 } }), false);
  assert.strictEqual(drafts.helperFits(h, { ...h, file: 'h2.gguf', size: 9e9 }), false);
});

test('the engine gets the DFlash type for a helper and the plain type for a small model', () => {
  const dfl = drafts.draftArgs({ draft: 'D:/m/dflash.gguf', draftType: 'draft-dflash' });
  assert.deepStrictEqual(dfl.slice(0, 2), ['--spec-type', 'draft-dflash']);
  assert.ok(dfl.includes('--spec-draft-model') && dfl.includes('D:/m/dflash.gguf'));
  assert.ok(!dfl.includes('--spec-draft-p-min'), 'no minimum sureness: DSpark helpers without a confidence head refuse one');
  const plain = drafts.draftArgs({ draft: 'D:/m/small.gguf', draftType: 'draft-simple' });
  assert.deepStrictEqual(plain.slice(0, 2), ['--spec-type', 'draft-simple']);
  assert.ok(plain.includes('--spec-draft-p-min'));
  // A saved draft from before helpers existed has no type: it stays a plain draft.
  assert.deepStrictEqual(drafts.draftArgs({ draft: 'x.gguf' }).slice(0, 2), ['--spec-type', 'draft-simple']);
  // Anything unknown is never passed to the engine as a type.
  assert.deepStrictEqual(drafts.draftArgs({ draft: 'x.gguf', draftType: 'ngram-cache --hf-repo x' }).slice(0, 2), ['--spec-type', 'draft-simple']);
});

test('the planner\'s known failures become plain reasons', () => {
  const t143 = "gguf_init_from_file_impl: tensor 'output.weight' has invalid ggml type 143. should be in [0, 44)\nllama_model_load: error loading model";
  assert.match(fit.failureReason(t143), /does not support yet \(PTQ1_0\)/);
  assert.match(fit.failureReason('llama_model_load: error loading model: dflash requires ctx_other to be set'), /speed-up helper/);
  assert.strictEqual(fit.failureReason('something else went wrong'), '');
  assert.strictEqual(fit.failureReason(''), '');
});
