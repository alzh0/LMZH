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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-colibri-'));
  const f = path.join(dir, 'colibri.log');
  fs.writeFileSync(f, '  QuickEdit is off in this console while colibri runs\r\ninvalid resource plan: Qwen3.8 RAM budget cannot hold one expert slot per loaded layer\r\n');
  assert.match(colibri.reasonFromLog(f), /^Not enough free memory to start Colibri/);
  fs.writeFileSync(f, 'something else went wrong\n');
  assert.strictEqual(colibri.reasonFromLog(f), 'Colibri stopped while starting: something else went wrong');
  fs.unlinkSync(f);
  assert.strictEqual(colibri.reasonFromLog(f), 'Colibri stopped while starting.');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Prepare says why a file cannot be used: a network or shared folder, a missing file', () => {
  const share = colibri.fileProblem('\\\\nas\\share\\models\\gemma-4-26B-A4B-it-UD-IQ3_S.gguf');
  assert.ok(share && share.network, 'a \\\\server\\share path is a network folder');
  assert.match(share.text, /network or shared folder/);
  assert.match(share.text, /\\\\nas\\share\)/, 'names the share');
  assert.strictEqual(colibri.fileProblem('C:\\notes.txt').text, 'Choose a .gguf file.');
  if (process.platform !== 'win32') return; // Colibri runs on Windows: the rest uses drive-letter paths
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-prep-'));
  assert.match(colibri.fileProblem(path.join(dir, 'none', 'x.gguf')).text, /no longer there/);
  const f = path.join(dir, 'prep.gguf');
  fs.writeFileSync(f, 'GGUF');
  assert.strictEqual(colibri.fileProblem(f), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Copy to this PC copies every part of a split model and never replaces a different file', async () => {
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-from-'));
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-to-'));
  for (const n of ['m-00001-of-00002.gguf', 'm-00002-of-00002.gguf']) fs.writeFileSync(path.join(from, n), n.repeat(1000));
  const seen = [];
  const out = await colibri.copyLocal(path.join(from, 'm-00001-of-00002.gguf'), to, (p) => seen.push(p));
  assert.strictEqual(out.length, 2);
  assert.ok(out.every((f) => fs.readFileSync(f, 'utf8') === path.basename(f).repeat(1000)));
  assert.deepStrictEqual(seen.at(-1), { done: 2 * 21000, total: 2 * 21000 });
  assert.ok(!fs.readdirSync(to).some((n) => n.endsWith('.part')));
  fs.writeFileSync(path.join(to, 'm-00001-of-00002.gguf'), 'different');
  await assert.rejects(colibri.copyLocal(path.join(from, 'm-00001-of-00002.gguf'), to), /does not replace/);
  fs.rmSync(from, { recursive: true, force: true }); fs.rmSync(to, { recursive: true, force: true });
});

test('Colibri is offered only for models it can really run (its importer\'s architecture list)', () => {
  const { makeGguf } = require('./fixtures/make-gguf.cjs');
  if (!colibri.installed()) return; // the public checks run without the bundled Colibri
  for (const a of ['qwen35moe', 'qwen3moe', 'qwen4exp', 'deepseek4']) assert.ok(colibri.canImport(a), a);
  for (const a of ['llama', 'gemma4', 'gpt-oss', 'mixtral', '']) assert.strictEqual(colibri.canImport(a), false, a || '(none)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-arch-'));
  const llama = makeGguf(path.join(dir, 'llama.gguf'), { 'general.architecture': 'llama' });
  const why = colibri.fileProblem(llama);
  assert.ok(why && why.unsupported, 'a llama GGUF is refused with its reason');
  assert.match(why.text, /design \(llama\)/);
  const qwen = makeGguf(path.join(dir, 'qwen.gguf'), { 'general.architecture': 'qwen3moe' });
  assert.strictEqual(colibri.fileProblem(qwen), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
