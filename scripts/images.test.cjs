// Images (beta): the AI-generated mark, the prompt staying out of files, picture-model detection,
// request limits, safe picture ids and the picture engine's pick. No GPU and no engine needed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const images = require('../electron/images.cjs');
const kits = require('../electron/imageKits.cjs');
const { cleanRequest, LIMITS } = require('../electron/imageEngine.cjs');
const engines = require('../electron/engines.cjs');

// The pictures folder under plain Node is a private temporary one: removed when the tests end.
test.after(() => fs.rmSync(images.root(), { recursive: true, force: true }));

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
/** A 1x1 PNG, with the text notes an engine might add. */
function tinyPng(extra = []) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = zlib.deflateSync(Buffer.from([0, 200, 100, 50]));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
const text = (k, v) => chunk('tEXt', Buffer.concat([Buffer.from(k, 'latin1'), Buffer.from([0]), Buffer.from(v, 'latin1')]));

test('every picture gets the AI-generated mark, and the engine\'s own notes (prompt, folders) are dropped', () => {
  const raw = tinyPng([text('parameters', 'a red fox, Model: E:\\My models\\secret\\x.gguf'), text('dgl', 'load_dit("C:\\\\Users\\\\me\\\\m.gguf")')]);
  const out = images.mark(raw, '');
  const n = images.notes(out);
  assert.ok(n['XML:com.adobe.xmp'].includes(images.IPTC_AI), 'IPTC trainedAlgorithmicMedia');
  assert.strictEqual(n.Comment, images.MARK_TEXT);
  assert.ok(!out.includes('red fox') && !out.includes('My models') && !out.includes('Users'), 'no prompt and no folder in the file');
  assert.deepStrictEqual(Object.keys(n).sort(), ['Comment', 'XML:com.adobe.xmp']);
  assert.ok(images.chunks(out).every((c, i, a) => i === 0 ? c.type === 'IHDR' : true) && images.chunks(out).at(-1).type === 'IEND');
});

test('the prompt goes into the file only when asked, safely escaped in the XMP', () => {
  const p = 'a fox <b>"bold"</b> & café';
  const out = images.mark(tinyPng(), p);
  const n = images.notes(out);
  assert.strictEqual(n.Description, p);
  assert.ok(n['XML:com.adobe.xmp'].includes('a fox &lt;b&gt;&quot;bold&quot;&lt;/b&gt; &amp; café'));
  assert.ok(!images.mark(out, '').includes('fox'), 'marking again without the prompt removes it');
});

test('a file that is not a whole PNG is refused', () => {
  assert.throws(() => images.mark(Buffer.from('GIF89a not a png at all, long enough to read'), ''));
  const cut = tinyPng().subarray(0, 40);
  assert.throws(() => images.mark(cut, ''));
  // Only the full signature, undamaged chunks with well-formed types, and a 13-byte header pass.
  const badSig = Buffer.from(tinyPng()); badSig[0] = 0x00;
  assert.throws(() => images.mark(badSig, ''), /Not a PNG/);
  const badCrc = Buffer.from(tinyPng()); badCrc[8 + 8 + 13] ^= 0xff; // the IHDR chunk's CRC
  assert.throws(() => images.mark(badCrc, ''), /damaged/);
  const badType = Buffer.concat([tinyPng().subarray(0, 33), chunk('ID@T', Buffer.from([1])), tinyPng().subarray(33)]);
  assert.throws(() => images.mark(badType, ''), /Not a PNG/);
  const shortHeader = Buffer.concat([tinyPng().subarray(0, 8), chunk('IHDR', Buffer.alloc(12)), tinyPng().subarray(33)]);
  assert.throws(() => images.mark(shortHeader, ''), /Not a whole PNG/);
  // Anything after the end of the picture is left out of the saved file.
  const tail = Buffer.concat([tinyPng(), Buffer.from('MZ trailing bytes after IEND')]);
  assert.ok(!images.mark(tail, '').includes('MZ trailing'));
});

test('picture ids never become other paths', () => {
  for (const bad of ['../../settings', '20240115-181500-1a2b3c4d/../../x', 'C:\\Windows\\win.ini', '', '20240115-181500-1A2B3C4D']) {
    assert.throws(() => images.filesOf(bad), /No such picture/);
  }
  assert.match(images.filesOf('20240115-181500-1a2b3c4d').png, /2024-01-15[\\/]20240115-181500-1a2b3c4d\.png$/);
});

test('removing all pictures removes only LMZH\'s own picture files', () => {
  const root = images.root();
  const day = path.join(root, '1999-01-01');
  fs.mkdirSync(day, { recursive: true });
  const mine = path.join(day, '19990101-000000-0a0b0c0d.png');
  const other = path.join(day, 'my-notes.txt');
  fs.writeFileSync(mine, tinyPng()); fs.writeFileSync(other, 'keep me');
  try {
    assert.ok(images.removeAll() >= 1);
    assert.ok(!fs.existsSync(mine));
    assert.strictEqual(fs.readFileSync(other, 'utf8'), 'keep me');
  } finally { fs.rmSync(day, { recursive: true, force: true }); }
});

test('picture GGUFs are told apart from chat models by their tensors', () => {
  const g = (names, shapes = {}, values = {}) => ({ values, tensorNames: names, tensorShapes: shapes });
  assert.strictEqual(kits.ggufFamily(g(['cap_pad_token', 'cap_embedder.1.weight'], { 'cap_embedder.1.weight': [2560, 3840] })), 'z-image');
  assert.strictEqual(kits.ggufFamily(g(['double_blocks.0.x'], { 'txt_in.weight': [7680, 3072] })), 'flux2-klein-4b');
  assert.strictEqual(kits.ggufFamily(g(['double_blocks.0.x'], { 'txt_in.weight': [12288, 4096] })), 'flux2-klein-9b');
  assert.strictEqual(kits.ggufFamily(g(['double_blocks.0.x'], { 'txt_in.weight': [15360, 6144] })), 'flux2-dev');
  assert.strictEqual(kits.ggufFamily(g(['blk.0.attn_q.weight'], {}, { 'general.architecture': 'qwen3' })), '', 'a chat model');
  assert.strictEqual(kits.ggufFamily(g(['double_blocks.0.x'], { 'txt_in.weight': [999, 1] })), '', 'an unknown FLUX size is not guessed');
  // Licenses: the non-commercial ones say so.
  assert.strictEqual(kits.FAMILIES['flux2-klein-9b'].license.commercial, false);
  assert.strictEqual(kits.FAMILIES['flux2-klein-4b'].license.commercial, true);
});

test('single-file checkpoints and VAEs are read from their header only; pickle files are never listed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-kits-'));
  const st = (name, header) => {
    const json = Buffer.from(JSON.stringify(header));
    const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(json.length));
    fs.writeFileSync(path.join(dir, name), Buffer.concat([len, json]));
  };
  try {
    st('sdxl.safetensors', { 'conditioner.embedders.1.model.x': { shape: [1] }, 'model.diffusion_model.y': { shape: [1] } });
    st('ae.safetensors', { 'decoder.conv_in.weight': { shape: [512, 16, 3, 3] }, 'encoder.conv_out.weight': { shape: [32, 512, 3, 3] } });
    fs.writeFileSync(path.join(dir, 'evil.ckpt'), 'pickle');
    fs.writeFileSync(path.join(dir, 'broken.safetensors'), Buffer.from([255, 255, 255, 255, 255, 255, 255, 255]));
    assert.deepStrictEqual(kits.safetensorsKind(path.join(dir, 'sdxl.safetensors')), { kind: 'sdxl' });
    assert.deepStrictEqual(kits.safetensorsKind(path.join(dir, 'ae.safetensors')), { kind: 'vae', channels: 16 });
    assert.deepStrictEqual(kits.safetensorsKind(path.join(dir, 'broken.safetensors')), { kind: '' }, 'a huge header size is refused');
    const list = kits.list([dir]);
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].family, 'sdxl');
    assert.deepStrictEqual(list[0].missing, []);
    assert.deepStrictEqual(kits.engineArgs(list[0]).slice(0, 2), ['-m', path.join(dir, 'sdxl.safetensors')]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('requests are limited so a typo cannot freeze the PC', () => {
  const kit = { negative: false, defaults: { steps: 8, cfg: 1 } };
  const r = cleanRequest({ prompt: '  hi  ', width: 99999, height: 10, steps: 5000, cfg: 999, count: 50, seed: -5, negative: 'x' }, kit);
  assert.strictEqual(r.prompt, 'hi');
  assert.strictEqual(r.width, LIMITS.maxSide);
  assert.strictEqual(r.height, LIMITS.minSide);
  assert.strictEqual(r.steps, LIMITS.maxSteps);
  assert.strictEqual(r.cfg, LIMITS.maxCfg);
  assert.strictEqual(r.count, LIMITS.maxCount);
  assert.strictEqual(r.negative, '', 'no negative prompt for a model that does not use one');
  assert.ok(Number.isInteger(r.seed) && r.seed >= 0, 'a random seed is chosen and kept');
  assert.strictEqual(cleanRequest({ prompt: 'x', width: 1000, height: 1000, seed: 42 }, kit).width % 64, 0);
  assert.strictEqual(cleanRequest({ prompt: 'x', seed: 42 }, kit).seed, 42);
  assert.throws(() => cleanRequest({ prompt: '   ' }, kit), /Write what the picture should show/);
  assert.strictEqual(cleanRequest({ prompt: 'y'.repeat(9000) }, kit).prompt.length, LIMITS.maxPrompt);
});

test('the picture engine for this hardware', () => {
  const nv = [{ vendor: 'nvidia', integrated: false }];
  const amd = [{ vendor: 'amd', integrated: false }];
  const igpu = [{ vendor: 'intel', integrated: true }];
  const all = () => true;
  assert.strictEqual(engines.imageAutoPick(nv, all), 'cuda');
  assert.strictEqual(engines.imageAutoPick(amd, all), 'rocm');
  assert.strictEqual(engines.imageAutoPick(igpu, all), 'vulkan');
  assert.strictEqual(engines.imageAutoPick([], all), 'cpu');
  assert.strictEqual(engines.imageAutoPick(nv, (id) => id === 'cpu'), 'cpu');
  assert.strictEqual(engines.imageAutoPick(nv, () => false), '');
  const offered = { cuda: 1, rocm: 1, vulkan: 1, cpu: 1 };
  assert.strictEqual(engines.imageSuggest(nv, offered), 'cuda');
  assert.strictEqual(engines.imageSuggest(igpu, offered), 'vulkan');
  assert.strictEqual(engines.imageSuggest([], { cpu: 1 }), 'cpu');
  assert.strictEqual(engines.imageSuggest(nv, {}), '', 'nothing offered on this platform');
});

test('Discover\'s picture models: every part pinned and checked, gated models never downloadable', () => {
  const catalog = require('../electron/imageCatalog.cjs');
  for (const k of catalog.KITS) {
    if (k.gated) { assert.strictEqual(k.versions.length, 0, `${k.id}: a gated model has nothing to download`); assert.match(k.gated.page, /^https:\/\/huggingface\.co\//); continue; }
    assert.ok(k.versions.length > 0);
    for (const v of k.versions) {
      assert.ok(v.parts.some((p) => p.role === (k.upscaler ? 'upscaler' : 'model')), `${k.id}/${v.id} has its main file`);
      assert.strictEqual(new Set(v.parts.map((p) => p.saveAs)).size, v.parts.length, `${k.id}/${v.id}: every part has its own place`);
      for (const p of v.parts) {
        assert.match(p.rev, /^[0-9a-f]{40}$/, `${p.file}: pinned to a commit`);
        assert.match(p.sha256, /^[0-9a-f]{64}$/, `${p.file}: has a checksum`);
        assert.ok(p.size > 1e6);
        assert.match(p.saveAs, /^(vae\/)?[\w.+ -]+\.(gguf|safetensors)$/i, `${p.file}: a plain name`);
        assert.ok(p.license && p.license.name && p.license.summary, `${p.file}: its license is named`);
      }
    }
  }
  // The window never gets download addresses or checksums, only what it shows.
  const shown = JSON.stringify(catalog.list());
  assert.ok(!/resolve\/|[0-9a-f]{64}/.test(shown));
  assert.throws(() => catalog.find('flux2-klein-9b', 'q8'), /not in the list/);
  assert.throws(() => catalog.find('../../x', 'q8'), /not in the list/);
});

test('fit of a picture model on this PC, and when the memory savers turn on', () => {
  const { fit } = require('../electron/imageCatalog.cjs');
  const { useSavers } = require('../electron/imageEngine.cjs');
  const GB = 1024 ** 3;
  const pc16 = { gpu: { totalMB: 16 * 1024 }, ram: { totalMB: 32 * 1024 } };
  assert.strictEqual(fit(9 * GB, pc16).level, 'fits');
  assert.strictEqual(fit(16 * GB, pc16).level, 'partly');
  assert.strictEqual(fit(60 * GB, pc16).level, 'no');
  assert.strictEqual(fit(7 * GB, { gpu: null, ram: { totalMB: 32 * 1024 } }).level, 'slow');
  const kit = { size: 11 * GB };
  assert.strictEqual(useSavers('auto', kit, 14), false, 'room enough');
  assert.strictEqual(useSavers('auto', kit, 8), true, 'too little room');
  assert.strictEqual(useSavers('auto', kit, 0), false, 'processor engine: no budget');
  assert.strictEqual(useSavers('on', kit, 14), true);
  assert.strictEqual(useSavers('off', kit, 4), false);
});

test('a starting picture must really be a PNG, JPEG or WebP, and not too big', () => {
  const { startPicture } = require('../electron/imageEngine.cjs');
  const png = `data:image/png;base64,${tinyPng().toString('base64')}`;
  assert.strictEqual(startPicture({ data: png }), tinyPng().toString('base64'));
  assert.throws(() => startPicture({ data: `data:image/png;base64,${Buffer.from('MZ not a picture at all').toString('base64')}` }), /PNG, JPEG or WebP/);
  assert.throws(() => startPicture({ data: 'data:image/svg+xml;base64,PHN2Zz4=' }), /PNG, JPEG or WebP/);
  assert.throws(() => startPicture({ data: 'file:///C:/Windows/win.ini' }), /PNG, JPEG or WebP/);
  assert.throws(() => startPicture({ id: '../../settings' }), /No such picture/);
});

test('upscalers are told apart from VAEs and checkpoints by their header', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-up-'));
  const st = (name, header) => {
    const json = Buffer.from(JSON.stringify(header));
    const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(json.length));
    fs.writeFileSync(path.join(dir, name), Buffer.concat([len, json]));
  };
  try {
    st('4x.safetensors', { 'gblocks.0.weight': { shape: [1] }, 'gblocks.1.conv.weight': { shape: [1] } });
    st('esrgan.safetensors', { 'conv_first.weight': { shape: [1] }, 'body.0.rdb1.conv1.weight': { shape: [1] } });
    assert.deepStrictEqual(kits.safetensorsKind(path.join(dir, '4x.safetensors')), { kind: 'upscaler' });
    assert.deepStrictEqual(kits.upscalers([dir]).map((u) => u.name).sort(), ['4x', 'esrgan']);
    assert.deepStrictEqual(kits.list([dir]), [], 'an upscaler is not a picture model');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('zero means the least, never the default: change strength and style weights', () => {
  const { strengthOf, styleList } = require('../electron/imageEngine.cjs');
  assert.strictEqual(strengthOf(0), 0.05, 'the smallest change, not 0.6');
  assert.strictEqual(strengthOf(undefined), 0.6);
  assert.strictEqual(strengthOf('x'), 0.6);
  assert.strictEqual(strengthOf(5), 1);
  const have = ['ink', 'film'];
  assert.deepStrictEqual(styleList([{ name: 'ink', weight: 0 }], have), [], 'weight 0 is off');
  assert.deepStrictEqual(styleList([{ name: 'ink' }], have), [{ path: 'ink.safetensors', multiplier: 1 }]);
  assert.deepStrictEqual(styleList([{ name: '../evil', weight: 1 }, { name: 'C:\\x', weight: 1 }], have), [], 'only files in the folder');
  assert.deepStrictEqual(styleList([{ name: 'ink', weight: 9 }, { name: 'ink', weight: 1 }], have), [{ path: 'ink.safetensors', multiplier: 2 }], 'once each, clamped');
  assert.deepStrictEqual(styleList('ink', have), []);
});

test('the window cannot point the styles folder anywhere (only the folder box can), but may clear it', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'imageEngine.cjs'), 'utf8');
  assert.match(src, /patch\.loraFolder === '' \|\| \(trusted &&/);
  const ipc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'ipc.cjs'), 'utf8');
  assert.match(ipc, /images:config', \(_e, patch\) => imageEngine\.setConfig\(patch && typeof patch === 'object' \? patch : \{\}\)\)/, 'the window\'s requests are never trusted');
  assert.match(ipc, /setConfig\(\{ loraFolder: r\.filePaths\[0\] \}, true\)/);
});

test('fuzz: odd and hostile bytes never crash or hang the picture and model-file readers', () => {
  const crypto = require('node:crypto');
  const { startPicture } = require('../electron/imageEngine.cjs');
  const { readGguf } = require('../electron/gguf.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-fuzz-'));
  const good = tinyPng();
  const t0 = Date.now();
  try {
    for (let i = 0; i < 300; i++) {
      // A real PNG with random bytes changed, cut short or grown.
      const b = Buffer.from(good);
      for (let k = 0; k < 1 + (i % 5); k++) b[crypto.randomInt(0, b.length)] = crypto.randomInt(0, 256);
      const cut = i % 3 === 0 ? b.subarray(0, crypto.randomInt(0, b.length)) : i % 3 === 1 ? Buffer.concat([b, crypto.randomBytes(i)]) : b;
      try { images.mark(cut, i % 2 ? 'x' : ''); } catch (e) { assert.match(String(e.message), /PNG|picture/i); }
      try { startPicture({ data: `data:image/png;base64,${cut.toString('base64')}` }); } catch (e) { assert.match(String(e.message), /PNG|JPEG|MB/); }
      // A .safetensors header and a .gguf of random bytes.
      const f = path.join(dir, `f${i}`);
      const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(i % 4 === 0 ? 2 ** 40 : crypto.randomInt(0, 64)));
      fs.writeFileSync(`${f}.safetensors`, Buffer.concat([len, crypto.randomBytes(crypto.randomInt(0, 64))]));
      assert.ok(['', 'sdxl', 'vae', 'upscaler'].includes(kits.safetensorsKind(`${f}.safetensors`).kind));
      fs.writeFileSync(`${f}.gguf`, Buffer.concat([Buffer.from('GGUF'), crypto.randomBytes(crypto.randomInt(0, 200))]));
      try { readGguf(`${f}.gguf`); } catch { /* refused: fine */ }
    }
    assert.deepStrictEqual(kits.list([dir]), [], 'no random file is taken for a picture model');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.ok(Date.now() - t0 < 20000, 'fast: nothing hangs');
});

test('saved pictures are read through one handle: a folder or a missing file is never read as a picture', () => {
  const id = '19990102-000000-0a0b0c0e';
  const f = images.filesOf(id);
  fs.mkdirSync(f.dir, { recursive: true });
  try {
    fs.mkdirSync(f.png, { recursive: true }); // a folder where the picture should be
    assert.throws(() => images.bytes(id), /No such picture/);
    fs.rmSync(f.png, { recursive: true, force: true });
    fs.writeFileSync(f.png, tinyPng());
    assert.ok(images.thumbUrl(id).startsWith('data:image/png;base64,'), 'no thumbnail: the picture itself');
    fs.writeFileSync(f.json, JSON.stringify({ id, prompt: 'x' }));
    assert.ok(images.list().some((r) => r.id === id));
  } finally { fs.rmSync(f.dir, { recursive: true, force: true }); }
});
