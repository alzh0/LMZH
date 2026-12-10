// The picture of a model's maker (its Hugging Face organization or user), shown on Discover's
// model cards. Fetched only while Internet access is on, through the same guarded connection as
// the rest of Discover, then kept on this PC, so it shows again without asking.
// Nothing is fetched for a maker already known to have no picture (remembered for a week).
// Only PNG, JPEG, WebP or GIF pictures are kept (checked by their first bytes, never SVG), at most 1 MB.
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings.cjs');

const HF = 'https://huggingface.co';
const NAME = /^[A-Za-z0-9][\w.-]{0,95}$/;
// Hugging Face's own picture servers only: an avatar link elsewhere (an outside site) is not followed.
const HOSTS = new Set(['cdn-avatars.huggingface.co', 'huggingface.co']);
const MAX_BYTES = 1024 * 1024;
const NONE_DAYS = 7;
const inFlight = new Map();

function folder() {
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'avatars');
}

// "hf-" first, so a maker named like a Windows device (con, nul, aux, com1) is still a plain file.
const fileOf = (name) => path.join(folder(), `hf-${name.toLowerCase()}.img`);
const noneOf = (name) => path.join(folder(), `hf-${name.toLowerCase()}.none`);

async function getJson(url) {
  const { net } = require('electron');
  const r = await net.fetch(url, { headers: { Accept: 'application/json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json();
}

/** The avatar link Hugging Face gives for `name` (an organization first, then a user), or ''. */
async function avatarUrl(name) {
  for (const kind of ['organizations', 'users']) {
    const j = await getJson(`${HF}/api/${kind}/${encodeURIComponent(name)}/avatar`);
    if (j && typeof j.avatarUrl === 'string') return j.avatarUrl;
  }
  return '';
}

/** True when `u` is an https link on one of Hugging Face's picture servers. */
function allowedUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && HOSTS.has(x.hostname.toLowerCase()) && !x.username && !x.password && !x.port;
  } catch { return false; }
}

/** The picture type from a file's first bytes ('' for anything else, SVG included). */
function sniff(buf) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 6 && /^GIF8[79]a$/.test(buf.toString('latin1', 0, 6))) return 'image/gif';
  return '';
}

const dataUrl = (buf) => { const t = sniff(buf); return t ? `data:${t};base64,${buf.toString('base64')}` : ''; };

async function fetchPicture(name) {
  const { net } = require('electron');
  const link = await avatarUrl(name);
  if (!link || !allowedUrl(link)) return null;
  const r = await net.fetch(link, { redirect: 'error' });
  if (r.status === 429 || r.status >= 500) throw new Error(`answered ${r.status}`); // passing: asked again next time
  if (!r.ok) return null;
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES || !r.body) { if (r.body) r.body.cancel().catch(() => {}); return null; }
  // Read in pieces and stop past the limit, whatever the server says the size is.
  const reader = r.body.getReader();
  const pieces = [];
  let got = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > MAX_BYTES) { reader.cancel().catch(() => {}); return null; }
    pieces.push(Buffer.from(value));
  }
  const buf = Buffer.concat(pieces);
  if (!buf.length || !sniff(buf)) return null;
  return buf;
}

/**
 * A data: URL of the maker's picture, or '' when there is none (the window then shows the maker's
 * first letter). Reads the copy on this PC first; asks Hugging Face only with Internet access on.
 */
async function get(rawName) {
  const name = String(rawName || '');
  if (!NAME.test(name) || name.includes('..')) return '';
  const file = fileOf(name);
  try { const d = dataUrl(fs.readFileSync(file)); if (d) return d; } catch { /* not kept yet */ }
  try {
    const st = fs.statSync(noneOf(name));
    if (Date.now() - st.mtimeMs < NONE_DAYS * 864e5) return '';
  } catch { /* not marked */ }
  if (!settings.internetAccess()) return '';
  if (inFlight.has(name)) return inFlight.get(name);
  const job = (async () => {
    try {
      const pic = await fetchPicture(name);
      fs.mkdirSync(folder(), { recursive: true });
      if (!pic) { fs.writeFileSync(noneOf(name), ''); return ''; }
      fs.writeFileSync(file, pic);
      return dataUrl(pic);
    } catch {
      return ''; // a passing trouble: no mark, so the next visit asks again
    } finally {
      inFlight.delete(name);
    }
  })();
  inFlight.set(name, job);
  return job;
}

module.exports = { get, allowedUrl, sniff, NAME };
