// Writes build/icon.ico (the LZ ribbon, logo B) from the same pixels the app draws at run time
// (electron/icon.cjs), so the installer, LMZH.exe, the Start menu and the window all match.
// Small sizes are stored as plain bitmaps, 256 as PNG (what Windows expects in an .ico).
// Usage: node scripts/make-ico.cjs [out.ico | out.png]
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { iconPixels } = require('../electron/icon.cjs');

const SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];

// iconPixels gives premultiplied BGRA; .ico images want straight (not premultiplied) alpha.
function straightBGRA(n) {
  const p = iconPixels(n);
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3];
    if (a && a < 255) for (let j = 0; j < 3; j++) p[i + j] = Math.min(255, Math.round((p[i + j] * 255) / a));
  }
  return p;
}

function bmpEntry(n) {
  const px = straightBGRA(n);
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); header.writeInt32LE(n, 4); header.writeInt32LE(n * 2, 8); // height x2: colour + mask
  header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14);
  const rows = [];
  for (let y = n - 1; y >= 0; y--) rows.push(px.subarray(y * n * 4, (y + 1) * n * 4)); // bottom-up
  const maskRow = Math.ceil(n / 32) * 4;
  return Buffer.concat([header, ...rows, Buffer.alloc(maskRow * n)]); // all-zero mask: alpha decides
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function pngEntry(n) {
  const px = straightBGRA(n);
  const raw = Buffer.alloc(n * (n * 4 + 1));
  for (let y = 0; y < n; y++) {
    raw[y * (n * 4 + 1)] = 0;
    for (let x = 0; x < n; x++) {
      const s = (y * n + x) * 4, d = y * (n * 4 + 1) + 1 + x * 4;
      raw[d] = px[s + 2]; raw[d + 1] = px[s + 1]; raw[d + 2] = px[s]; raw[d + 3] = px[s + 3]; // BGRA -> RGBA
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function ico() {
  const images = SIZES.map((n) => (n >= 256 ? pngEntry(n) : bmpEntry(n)));
  const head = Buffer.alloc(6 + 16 * SIZES.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4);
  let offset = head.length;
  SIZES.forEach((n, i) => {
    const e = 6 + 16 * i;
    head[e] = n >= 256 ? 0 : n; head[e + 1] = n >= 256 ? 0 : n; // 0 means 256
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(images[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

if (require.main === module) {
  const out = process.argv[2] || path.join(__dirname, '..', 'build', 'icon.ico');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  // A .png name writes one 512-pixel picture (the Linux icon); anything else the .ico.
  fs.writeFileSync(out, /\.png$/i.test(out) ? pngEntry(512) : ico());
  console.log(`wrote ${out}`);
}

module.exports = { ico, pngEntry, SIZES };
