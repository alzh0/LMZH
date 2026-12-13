// Plugins and attachments: the code runner's sandbox (hostile code stopped, nothing of the host reachable,
// asked per chat), text from Word, PowerPoint, Excel and PDF files (and a "zip bomb" refused), document
// search's parts and choice, "Tools you allowed", and speech to text's checks (the microphone only right after
// a press, only sound, only LMZH's own page; only WAV recordings). Nothing here goes online or loads a model.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');
const { zipSync, strToU8 } = require('fflate');

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const src = (f) => import(pathToFileURL(path.join(__dirname, '..', 'src', f)).href);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-gaps5-'));
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: { app: { getPath: () => tmp } } };
const settings = require('../electron/settings.cjs');
const coderunner = require('../electron/coderunner.cjs');
const docsearch = require('../electron/docsearch.cjs');
const allowed = require('../electron/allowed.cjs');
const speech = require('../electron/speech.cjs');
const chats = require('../electron/chats.cjs');

// ---- The code runner ----

test('the sandbox runs plain JavaScript and returns what it printed and its last value', async () => {
  const r = await coderunner.sandbox('console.log("sum", 2 + 3); [1, 2, 3].map((x) => x * 10)');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.output, 'sum 5\n');
  assert.strictEqual(r.value, '[10,20,30]');
  assert.match(coderunner.answerText(r), /Printed:\nsum 5[\s\S]*Last value: \[10,20,30\]/);
});

test('the sandbox has nothing of the host: no require, process, fetch, timers, files or WebAssembly host objects', async () => {
  const r = await coderunner.sandbox('[typeof require, typeof process, typeof fetch, typeof setTimeout, typeof XMLHttpRequest, typeof std, typeof os, typeof module, typeof globalThis.Deno].join(",")');
  assert.strictEqual(r.value, 'undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined');
  const imp = await coderunner.sandbox('import("fs")');
  assert.ok(!imp.ok || !/readFile/.test(String(imp.value)), 'no module loading');
});

test('runaway code is stopped: endless loops, memory floods, deep recursion and output floods', async () => {
  const fast = { ...coderunner.LIMITS, timeMs: 1000 };
  const loop = await coderunner.sandbox('while (true) {}', fast);
  assert.strictEqual(loop.ok, false);
  assert.match(loop.error, /longer than 1 seconds/);
  const mem = await coderunner.sandbox('const a = []; while (true) a.push("x".repeat(100000));', { ...fast, timeMs: 20000 });
  assert.strictEqual(mem.ok, false);
  // Stopped either way: by the memory limit, or (on a slow, busy build computer, where starting the sandbox takes long)
  // by the time limit first.
  assert.match(mem.error, /memory limit|longer than 20 seconds/);
  const deep = await coderunner.sandbox('function f() { return f(); } f();', fast);
  assert.match(deep.error, /stack overflow/i);
  const flood = await coderunner.sandbox('for (let i = 0; i < 100000; i++) console.log("line " + i);', fast);
  assert.ok(flood.output.length <= coderunner.LIMITS.outLimit && flood.cut, 'output cut at its limit');
});

test('the code runner is off by default, asks per chat, and "Always allow" is kept per chat', async () => {
  assert.deepStrictEqual(coderunner.status().on, false);
  await assert.rejects(coderunner.run('chat-aaaaaaaa', '1+1', 'once'), /turned off/);
  coderunner.set(true);
  await assert.rejects(coderunner.run('chat-aaaaaaaa', '1+1', ''), /Not allowed/);
  assert.match((await coderunner.run('chat-aaaaaaaa', '1+1', 'once')).text, /Last value: 2/);
  assert.strictEqual(coderunner.alwaysAllowed('chat-aaaaaaaa'), false, 'once is not remembered');
  await coderunner.run('chat-aaaaaaaa', '2+2', 'always');
  assert.strictEqual(coderunner.alwaysAllowed('chat-aaaaaaaa'), true);
  assert.strictEqual(coderunner.alwaysAllowed('chat-bbbbbbbb'), false, 'other chats still ask');
  assert.match((await coderunner.run('chat-aaaaaaaa', 'x'.repeat(20001), '')).text, /too long/);
  coderunner.set(false);
  assert.strictEqual(coderunner.alwaysAllowed('chat-aaaaaaaa'), false, 'turned off: every Always allow is forgotten');
});

test('the sandbox runs in its own process with its own offline lock and no inherited environment', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'electron', 'codeSandbox.cjs'), 'utf8'), /require\('\.\/nodeguard\.cjs'\)\.install\(\(\) => false\)/);
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'coderunner.cjs'), 'utf8');
  assert.match(src, /utilityProcess\.fork\(file/);
  assert.doesNotMatch(src, /worker_threads/);
  assert.match(src, /env: childEnv\(\)/);
});

test('node:vm is never used for running code', () => {
  for (const f of ['electron/coderunner.cjs', 'electron/codeSandbox.cjs']) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /require\(['"](node:)?vm['"]\)/, f);
  }
});

// ---- Office files and PDFs ----

const docx = (body) => zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`), '[Content_Types].xml': strToU8('<Types/>') });

test('Word: paragraphs, tabs, breaks and entities', async () => {
  const { docxText } = await src('chat/officeText.ts');
  const t = docxText(docx('<w:p><w:r><w:t>Hello</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve"> world &amp; friends</w:t></w:r></w:p><w:p><w:r><w:t>Line&#x2019;s two</w:t><w:br/><w:t>after break</w:t></w:r></w:p>'));
  assert.strictEqual(t, 'Hello\t world & friends\nLine’s two\nafter break');
});

test('PowerPoint: slides in order with their notes; Excel: shared, inline and true/false cells by column', async () => {
  const { pptxText, xlsxText } = await src('chat/officeText.ts');
  const slide = (s) => strToU8(`<p:sld xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>${s}</a:t></a:r></a:p></p:sld>`);
  const ppt = zipSync({ 'ppt/slides/slide10.xml': slide('Last'), 'ppt/slides/slide2.xml': slide('Second'), 'ppt/slides/slide1.xml': slide('First'),
    'ppt/notesSlides/notesSlide1.xml': strToU8('<p:notes xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>Say hi</a:t></a:r></a:p><a:p><a:r><a:t>1</a:t></a:r></a:p></p:notes>') });
  assert.strictEqual(pptxText(ppt), 'Slide 1:\nFirst\nSpeaker notes: Say hi\n\nSlide 2:\nSecond\n\nSlide 10:\nLast');
  const xl = zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Costs &amp; more" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Item</t></si><si><r><t>Pri</t></r><r><t>ce</t></r></si><si><t>Bread</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>2.5</v></c><c r="E2" t="b"><v>1</v></c><c r="F2" t="inlineStr"><is><t>note</t></is></c></row></sheetData></worksheet>'),
  });
  assert.strictEqual(xlsxText(xl), 'Sheet "Costs & more":\nItem\t\tPrice\nBread\t\t2.5\t\tTRUE\tnote');
});

test('a zip that unpacks to far more than its size is refused before it fills memory', async () => {
  const { docxText } = await src('chat/officeText.ts');
  const bomb = zipSync({ 'word/document.xml': new Uint8Array(45 * 1024 * 1024) }, { level: 9 });
  assert.ok(bomb.length < 1024 * 1024, 'the test file is small');
  assert.throws(() => docxText(bomb), /unpacks to far more/);
  assert.throws(() => docxText(zipSync({ 'other.xml': strToU8('<x/>') })), /not a Word document/);
});

/** A one-page PDF with a line of text (Helvetica), with a correct cross-reference table. */
function tinyPdf(text) {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}

test('PDF: the text of each page (read by pdf.js through unpdf)', async () => {
  const { pdfText, officeText } = await src('chat/officeText.ts');
  assert.strictEqual(await pdfText(tinyPdf('Hello PDF world')), 'Page 1:\nHello PDF world');
  await assert.rejects(officeText('empty.pdf', tinyPdf('')), /no text/);
  await assert.rejects(officeText('broken.pdf', new Uint8Array(Buffer.from('%PDF-1.4 nothing'))));
});

// ---- Document search ----

test('document search: parts overlap and cut at sentences; the closest parts are sent in their own order', () => {
  const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} talks about topic ${i % 5}.`).join(' ');
  const parts = docsearch.split(text, 300, 50);
  assert.ok(parts.length > 5);
  assert.ok(parts.every((p, i) => i === 0 || p.start < parts[i - 1].end), 'each part overlaps the one before');
  assert.ok(parts.slice(0, -1).every((p) => /[.\n]\s?$/.test(p.text) || p.text.length >= 300), 'cuts prefer sentence ends');
  assert.strictEqual(docsearch.cosine([1, 0], [1, 0]), 1);
  assert.strictEqual(docsearch.cosine([1, 0], [0, 1]), 0);
  const scored = parts.map((p, i) => ({ doc: 0, ...p, score: i === 3 ? 0.9 : i === 1 ? 0.8 : 0.1 }));
  const { chosen, byDoc } = docsearch.pick(scored, 650);
  assert.deepStrictEqual(chosen.map((p) => p.start), [parts[1].start, parts[3].start]);
  const joined = docsearch.joinParts(text, byDoc.get(0));
  assert.match(joined, /^\[…\] /);
  assert.ok(joined.indexOf(parts[1].text.trim().slice(0, 20)) < joined.indexOf(parts[3].text.trim().slice(10, 30)), 'kept in document order');
});

test('document search does nothing when off, without an embedding model, or when the text fits', async () => {
  const doc = { name: 'a.txt', text: 'x'.repeat(50000) };
  docsearch.init({ listModels: () => [], engineArgs: () => ({}), logs: tmp });
  assert.deepStrictEqual(docsearch.status(), { mode: 'auto', model: '' });
  assert.strictEqual((await docsearch.search({ query: 'q', docs: [doc], budgetChars: 5000 })).reason, 'no-model');
  docsearch.init({ listModels: () => [{ name: 'nomic-embed-text-v1.5', file: 'n.gguf', info: { embedding: true } }], engineArgs: () => ({}), logs: tmp });
  assert.strictEqual(docsearch.status().model, 'nomic-embed-text-v1.5');
  assert.strictEqual((await docsearch.search({ query: 'q', docs: [{ name: 'b', text: 'short' }], budgetChars: 5000 })).reason, 'fits');
  docsearch.set('off');
  assert.strictEqual((await docsearch.search({ query: 'q', docs: [doc], budgetChars: 5000 })).reason, 'off');
  docsearch.set('auto');
});

// ---- Tools you allowed ----

test('"Tools you allowed" lists every Always allow with its chat, and takes one or all back', () => {
  const a = chats.save({ title: 'Budget', messages: [] });
  settings.update({
    filesReading: { on: true, chats: [a.id] },
    mcp: { on: true, servers: [{ id: 'notes', name: 'Notes' }], allowed: { [a.id]: ['notes/read', 'notes/write'], 'gone-chat-123': ['notes/read'] } },
    codeRunner: { on: true, allowed: [a.id] },
  });
  const list = allowed.list();
  assert.deepStrictEqual(list.map((x) => `${x.kind}:${x.chatTitle}:${x.label}`), [
    'files:Budget:Read files and folders on this PC', 'tool:Budget:read (tool server Notes)', 'tool:Budget:write (tool server Notes)',
    'tool:A deleted chat:read (tool server Notes)', 'code:Budget:Run code in the sandbox']);
  allowed.revoke({ kind: 'tool', chatId: a.id, key: 'notes/write' });
  assert.deepStrictEqual(settings.get().mcp.allowed[a.id], ['notes/read']);
  allowed.revoke({ kind: 'files', chatId: a.id });
  assert.deepStrictEqual(settings.get().filesReading, { on: true, chats: [] }, 'file reading stays on');
  assert.throws(() => allowed.revoke({ kind: 'everything', chatId: a.id }), /Unknown kind/);
  assert.deepStrictEqual(allowed.revokeAll(), []);
  assert.strictEqual(settings.get().codeRunner.on, true, 'the code runner stays on; only the answers go');
});

// ---- Speech to text ----

test('the microphone is allowed only right after a press, only for sound, only for LMZH\'s own page', () => {
  const wc = { getURL: () => 'app://lmzh/index.html' };
  const ok = { mediaTypes: ['audio'], requestingUrl: 'app://lmzh/index.html' };
  assert.strictEqual(speech.micAllowed('media', ok, wc), false, 'not armed (nothing pressed, and nothing downloaded here)');
  assert.strictEqual(speech.arm(), false, 'cannot be armed before speech to text is set up');
  assert.strictEqual(speech.micCheck('media', 'app://lmzh', { mediaType: 'audio' }), false);
  for (const [perm, d, w] of [['notifications', ok, wc], ['media', { ...ok, mediaTypes: ['audio', 'video'] }, wc], ['media', { ...ok, mediaTypes: ['video'] }, wc],
    ['media', { ...ok, requestingUrl: 'https://example.com/' }, wc], ['media', ok, { getURL: () => 'https://example.com/' }], ['media', { ...ok, mediaTypes: [] }, wc]]) {
    assert.strictEqual(speech.micAllowed(perm, d, w), false, JSON.stringify([perm, d]));
  }
});

test('the main process refuses every other permission (the handler goes through speech.micAllowed)', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8');
  assert.match(main, /setPermissionRequestHandler\(\(wc, perm, callback, details\) => \{[\s\S]{0,200}micAllowed\(perm, details, wc\)/);
  assert.match(main, /setPermissionCheckHandler\(\(_wc, perm, origin, details\) => \{[\s\S]{0,120}micCheck\(perm, origin, details\)/);
});

test('speech to text takes only WAV recordings and cleans whisper\'s markers', async () => {
  const { wavFrom, resample } = await src('chat/recorder.ts');
  const wav = Buffer.from(wavFrom(new Float32Array([0, 0.5, -0.5, 1, -1])));
  assert.strictEqual(speech.isWav(wav), true);
  assert.strictEqual(wav.readUInt32LE(24), 16000);
  assert.strictEqual(wav.readInt16LE(44 + 6), 32767);
  assert.strictEqual(wav.readInt16LE(44 + 8), -32768);
  assert.strictEqual(speech.isWav(Buffer.from('not a wav file at all, just text pretending to be something else')), false);
  assert.strictEqual(resample(new Float32Array(48000), 48000).length, 16000);
  assert.strictEqual(speech.cleanText(' [BLANK_AUDIO]\n Hello there. \n (music) How are you?\n'), 'Hello there. How are you?');
  await assert.rejects(speech.transcribe(wav), /not set up/);
});

test.after(() => { settings.update({ codeRunner: { on: false, allowed: [] } }); fs.rmSync(tmp, { recursive: true, force: true }); });
