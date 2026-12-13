// The pictures LMZH made: kept in its data folder (images/<day>/<id>.png), each with a small settings
// file beside it and a thumbnail. Nothing leaves this PC.
//
// Every saved picture carries a machine-readable "AI-generated" mark (EU AI Act Article 50(2)): IPTC
// digitalSourceType trainedAlgorithmicMedia in an XMP packet, plus a plain text note. It cannot be
// turned off. The prompt goes into the file only when the user turns that on (a shared picture would
// otherwise reveal it); the engine's own metadata (which names model folders) is never written.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { withFile } = require('./fileread.cjs');
const { wipeFile } = require('./wipe.cjs');

const MAX_NOTE = 1024 * 1024; // a picture's settings file (real ones are about 1 KB)
const MAX_PICTURE = 512 * 1024 * 1024; // a picture (an 8192 × 8192 PNG is well under this)
/**
 * The bytes of an ordinary file LMZH saved, checked and read through one open handle (never a folder, pipe or a
 * file swapped in between), or null when it is missing, not a file, or bigger than `max`.
 */
function readOwn(file, max) {
  try { return withFile(file, ({ size, read }) => (size <= max ? read(max) : null)); } catch { return null; }
}

const IPTC_AI = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia';
const MARK_TEXT = 'AI-generated image (made with LMZH)';
const ID = /^[0-9]{8}-[0-9]{6}-[a-f0-9]{8}$/; // 20261210-181500-1a2b3c4d
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The app's data folder; under plain Node (the guard tests) a new private folder of its own (made with
// mkdtemp, readable by this user only), so a test can never touch the user's own pictures.
let testRoot = '';
const root = () => {
  const { app } = (() => { const e = require('electron'); return typeof e === 'object' ? e : {}; })();
  if (app && app.getPath) return path.join(app.getPath('userData'), 'images');
  if (!testRoot) testRoot = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lmzh-test-images-'));
  return testRoot;
};

// ---- The PNG mark ----

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

const xmlEscape = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

/** The XMP packet: the IPTC AI-generated source type, and the prompt only when asked for. */
function xmp(prompt) {
  return '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">'
    + '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""'
    + ' xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:dc="http://purl.org/dc/elements/1.1/"'
    + ` Iptc4xmpExt:DigitalSourceType="${IPTC_AI}">`
    + `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(prompt ? `${MARK_TEXT}. Prompt: ${prompt}` : MARK_TEXT)}</rdf:li></rdf:Alt></dc:description>`
    + '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
}

/** iTXt (UTF-8 text): keyword, no compression, no language. */
const itxt = (key, text) => chunk('iTXt', Buffer.concat([Buffer.from(key, 'latin1'), Buffer.from([0, 0, 0, 0, 0]), Buffer.from(text, 'utf8')]));

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHUNK_TYPE = /^[A-Za-z]{4}$/;

/**
 * The PNG's chunks as [{ type, start, end }] (end is past the CRC); throws on anything that is not a whole,
 * undamaged PNG: the full signature, well-formed chunk types, every chunk's CRC, a 13-byte IHDR first and IEND last.
 * Bytes after IEND are never part of a chunk, so `mark` leaves them out.
 */
function chunks(png) {
  if (!Buffer.isBuffer(png) || png.length < 33 || png.length > MAX_PICTURE
    || !png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('Not a PNG picture.');
  const out = [];
  let i = 8;
  while (i + 12 <= png.length) {
    const len = png.readUInt32BE(i);
    const type = png.toString('latin1', i + 4, i + 8);
    if (!CHUNK_TYPE.test(type)) throw new Error('Not a PNG picture.');
    if (i + 12 + len > png.length) throw new Error('The picture is cut short.');
    if ((zlib.crc32(png.subarray(i + 4, i + 8 + len)) >>> 0) !== png.readUInt32BE(i + 8 + len)) throw new Error('The picture is damaged.');
    out.push({ type, start: i, end: i + 12 + len });
    i += 12 + len;
    if (type === 'IEND') break;
  }
  if (!out.length || out[0].type !== 'IHDR' || out[0].end - out[0].start !== 25 || out[out.length - 1].type !== 'IEND') throw new Error('Not a whole PNG picture.');
  return out;
}

/**
 * The picture with only LMZH's own notes: every text and metadata chunk the engine wrote is dropped,
 * then the AI-generated mark goes right after the header (and the prompt, when `prompt` is given).
 */
function mark(png, prompt = '') {
  const keep = chunks(png).filter((c) => !['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(c.type));
  const parts = [png.subarray(0, 8)];
  for (const c of keep) {
    parts.push(png.subarray(c.start, c.end));
    if (c.type === 'IHDR') {
      parts.push(itxt('XML:com.adobe.xmp', xmp(prompt)));
      parts.push(chunk('tEXt', Buffer.concat([Buffer.from('Comment', 'latin1'), Buffer.from([0]), Buffer.from(MARK_TEXT, 'latin1')])));
      if (prompt) parts.push(itxt('Description', prompt));
    }
  }
  return Buffer.concat(parts);
}

/** The text notes in a PNG ({ keyword: text }), for the tests and the mark check. */
function notes(png) {
  const out = {};
  for (const c of chunks(png)) {
    if (c.type !== 'tEXt' && c.type !== 'iTXt') continue;
    const data = png.subarray(c.start + 8, c.end - 4);
    const z = data.indexOf(0);
    const key = data.toString('latin1', 0, z);
    out[key] = c.type === 'tEXt' ? data.toString('latin1', z + 1) : (() => {
      // iTXt: compression flag, method, language\0, translated keyword\0, text
      let p = z + 3;
      p = data.indexOf(0, p) + 1;
      p = data.indexOf(0, p) + 1;
      return data.toString('utf8', p);
    })();
  }
  return out;
}

// ---- The history ----

function newId(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}-${crypto.randomBytes(4).toString('hex')}`;
}
const dayOf = (id) => `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`;
/** The files of picture `id` (only a well-formed id ever becomes a path). */
function filesOf(id) {
  if (!ID.test(String(id))) throw new Error('No such picture.');
  const dir = path.join(root(), dayOf(id));
  return { dir, png: path.join(dir, `${id}.png`), json: path.join(dir, `${id}.json`), thumb: path.join(dir, `${id}.thumb.jpg`) };
}

/** A small JPEG of the picture for the grid (Electron's own image tools; none under plain Node). */
function thumbnail(png) {
  try {
    const { nativeImage } = require('electron');
    const img = nativeImage.createFromBuffer(png);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const scale = 384 / Math.max(width, height);
    return (scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'good' }) : img).toJPEG(82);
  } catch { return null; }
}

/**
 * Saves one picture the engine made: the marked PNG, its settings and a thumbnail. `info` holds the
 * prompt and settings (kept in LMZH's own data folder for the history and search, never in the file
 * unless `promptInFile`).
 */
function save(rawPng, info, promptInFile = false) {
  const id = newId();
  const f = filesOf(id);
  fs.mkdirSync(f.dir, { recursive: true });
  const png = mark(rawPng, promptInFile ? info.prompt : '');
  const record = { ...info, id, created: new Date().toISOString(), promptInFile: !!promptInFile, bytes: png.length };
  fs.writeFileSync(f.png, png);
  const thumb = thumbnail(png);
  if (thumb) fs.writeFileSync(f.thumb, thumb);
  fs.writeFileSync(f.json, JSON.stringify(record, null, 2));
  return record;
}

/** Every saved picture's settings, newest first (thumbnails are fetched separately). */
function list(limit = 2000) {
  let days = [];
  try { days = fs.readdirSync(root()).filter((d) => DAY.test(d)).sort().reverse(); } catch { return []; }
  const out = [];
  for (const d of days) {
    let names = [];
    try { names = fs.readdirSync(path.join(root(), d)).filter((n) => n.endsWith('.json')).sort().reverse(); } catch { continue; }
    for (const n of names) {
      const id = n.slice(0, -5);
      if (!ID.test(id)) continue;
      try {
        const text = readOwn(path.join(root(), d, n), MAX_NOTE);
        const r = text && JSON.parse(text.toString('utf8'));
        if (r && r.id === id && fs.existsSync(path.join(root(), d, `${id}.png`))) out.push(r);
      } catch { /* a damaged note: skipped */ }
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** A data: URL of the thumbnail (or of the picture itself when it has none). */
function thumbUrl(id) {
  const thumb = readOwn(filesOf(id).thumb, MAX_NOTE * 8);
  return thumb ? `data:image/jpeg;base64,${thumb.toString('base64')}` : fullUrl(id);
}
/** A data: URL of the whole picture. */
function fullUrl(id) { return `data:image/png;base64,${bytes(id).toString('base64')}`; }
/** The picture's bytes (as saved, mark included). */
function bytes(id) {
  const png = readOwn(filesOf(id).png, MAX_PICTURE);
  if (!png) throw new Error('No such picture.');
  return png;
}

/** Removes one picture LMZH made for good (its picture, settings and thumbnail, wiped; nothing else). */
function remove(id) {
  const f = filesOf(id);
  for (const p of [f.png, f.json, f.thumb]) wipeFile(p);
  try { if (!fs.readdirSync(f.dir).length) fs.rmdirSync(f.dir); } catch { /* not empty, or gone */ }
  return true;
}

/** Removes every picture LMZH made for good, wiped (only its own day folders and files; anything else stays). */
function removeAll() {
  let n = 0;
  let days = [];
  try { days = fs.readdirSync(root()).filter((d) => DAY.test(d)); } catch { return 0; }
  for (const d of days) {
    const dir = path.join(root(), d);
    for (const name of fs.readdirSync(dir)) {
      const m = name.match(/^(\d{8}-\d{6}-[a-f0-9]{8})\.(png|json|thumb\.jpg)$/);
      if (!m) continue;
      wipeFile(path.join(dir, name));
      if (m[2] === 'png') n++;
    }
    try { if (!fs.readdirSync(dir).length) fs.rmdirSync(dir); } catch { /* left */ }
  }
  return n;
}

module.exports = { root, mark, notes, chunks, save, list, thumbUrl, fullUrl, bytes, remove, removeAll, filesOf, IPTC_AI, MARK_TEXT };
