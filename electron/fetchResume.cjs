// Downloads one file and picks up where it stopped. What is already in the `.part` file is kept and
// only the rest is asked for (an HTTP Range request), so a dropped connection, a PC that went to
// sleep or a Resume after a pause costs only the missing bytes. The fetch function is passed in
// (Electron's net.fetch in the app, Node's fetch in the tests), so this file needs no Electron.
const crypto = require('node:crypto');
const fs = require('node:fs');

// Troubles that pass by themselves: the PC slept (ERR_NETWORK_IO_SUSPENDED), Wi-Fi dropped or
// changed, the connection was reset or went quiet, the server was busy for a moment. A download
// waits and tries again after these. Anything else (a missing file, a full drive, a wrong
// checksum, Internet access turned off) stops it with its own message.
const PASSING = new RegExp([
  'net::ERR_(ABORTED|NETWORK_IO_SUSPENDED|NETWORK_CHANGED|INTERNET_DISCONNECTED|CONNECTION_[A-Z_]+|TIMED_OUT|NAME_NOT_RESOLVED',
  '|NAME_RESOLUTION_FAILED|ADDRESS_UNREACHABLE|HTTP2_[A-Z_]+|QUIC_[A-Z_]+|EMPTY_RESPONSE|CONTENT_LENGTH_MISMATCH',
  '|INCOMPLETE_CHUNKED_ENCODING|SOCKET_NOT_CONNECTED|NETWORK_IO_[A-Z_]*|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED',
  '|SSL_PROTOCOL_ERROR|HTTP_RESPONSE_CODE_FAILURE)\\b',
  '|ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH|EPIPE|UND_ERR_[A-Z_]+',
  '|\\bterminated\\b|other side closed|stalled|starts again|answered (5\\d\\d|408|429)',
].join(''), 'i');

/** True when the error is a passing network trouble, worth waiting for and trying again. */
function isPassing(e) {
  if (!e) return false;
  if (e.passing === true) return true;
  if (e.passing === false) return false;
  const texts = [e.message, e.code, e.cause && e.cause.message, e.cause && e.cause.code].filter(Boolean).map(String);
  return texts.some((t) => PASSING.test(t));
}

/** The plain-words reason for a passing trouble, for the Downloads list. */
function friendly(e) {
  const t = [e && e.message, e && e.cause && e.cause.code].filter(Boolean).join(' ');
  if (/NETWORK_IO_SUSPENDED/i.test(t)) return 'The PC went to sleep, so the connection paused.';
  if (/INTERNET_DISCONNECTED|ENETDOWN|ENETUNREACH|ADDRESS_UNREACHABLE/i.test(t)) return 'The internet connection is down.';
  if (/NETWORK_CHANGED/i.test(t)) return 'The network changed (another Wi-Fi or cable).';
  if (/NAME_NOT_RESOLVED|NAME_RESOLUTION|EAI_AGAIN/i.test(t)) return 'Hugging Face could not be found (the connection may be down).';
  if (/stalled/i.test(t)) return 'The connection stopped sending data.';
  if (/answered (5\d\d|408|429)/i.test(t)) return 'Hugging Face is busy for a moment.';
  if (/starts again/i.test(t)) return String(e.message);
  return 'The connection dropped.';
}

function failure(message, props = {}) { return Object.assign(new Error(message), props); }

/** Reads the first `bytes` of `file` into `hash`. */
function hashPart(hash, file, bytes) {
  return new Promise((resolve, reject) => {
    if (bytes <= 0) { resolve(); return; }
    fs.createReadStream(file, { end: bytes - 1 }).on('data', (d) => hash.update(d)).on('error', reject).on('end', resolve);
  });
}

/**
 * Fetches `o.url` into `o.part`, continuing from the bytes already there, and checks the whole file
 * against `o.sha256` (when given). Resolves when `o.part` holds the complete, correct file.
 *
 * o: { fetch, url, part, size, sha256, signal, onProgress(bytesOfThisFile), check(), stallMs, memo }
 * - `check()` is called a few times a second and may throw to stop (Internet access turned off).
 * - `memo` (an object kept by the caller between tries) remembers the checksum of the bytes already
 *   written, so a retry does not read a big part file again.
 * On a passing trouble the part file is kept (so the next try continues it); it is removed only when
 * its content is known to be wrong (too long, or the checksum does not match).
 */
async function fetchResume(o) {
  const stallMs = o.stallMs || 60000;
  let have = 0;
  try { have = fs.statSync(o.part).size; } catch { have = 0; }
  // Without a checksum to check the joined file against (or a size), an old part is not trusted: the
  // file on the server may have changed since. Start it again.
  if (have > 0 && (!o.sha256 || !o.size)) { fs.rmSync(o.part, { force: true }); have = 0; }
  if (o.size && have > o.size) { fs.rmSync(o.part, { force: true }); have = 0; }
  let hash;
  const memo = o.memo || {};
  if (have > 0 && memo.part === o.part && memo.bytes === have && memo.hash) hash = memo.hash.copy();
  else { hash = crypto.createHash('sha256'); await hashPart(hash, o.part, have); }
  if (o.onProgress) o.onProgress(have);

  if (!(o.size && have === o.size)) {
    if (o.signal && o.signal.aborted) throw failure('Stopped.', { name: 'AbortError', passing: false });
    const attempt = new AbortController();
    const stop = () => attempt.abort();
    if (o.signal) o.signal.addEventListener('abort', stop, { once: true });
    let stalled = false;
    let last = Date.now();
    const watch = setInterval(() => {
      if (Date.now() - last > stallMs) { stalled = true; attempt.abort(); }
    }, Math.max(20, Math.min(1000, stallMs / 4)));
    let out = null;
    let failed = null; // a write error (a full drive, a folder that refuses writing)
    let reader = null;
    try {
      const r = await o.fetch(o.url, { signal: attempt.signal, headers: have > 0 ? { Range: `bytes=${have}-` } : {} });
      last = Date.now();
      if (r.status === 401 || r.status === 403) throw failure(`answered ${r.status}`, { status: r.status, passing: false });
      if (r.status === 416) { // the server cannot continue from there: start the file again
        fs.rmSync(o.part, { force: true });
        throw failure('The server could not continue the file, so it starts again.', { passing: true });
      }
      const append = have > 0 && r.status === 206;
      if (append) {
        const m = /bytes (\d+)-/i.exec(r.headers.get('content-range') || '');
        if (!m || Number(m[1]) !== have) {
          if (r.body) r.body.cancel().catch(() => {});
          fs.rmSync(o.part, { force: true });
          throw failure('The server sent a different piece than asked, so the file starts again.', { passing: true });
        }
      } else if (r.status !== 200 || !r.body) {
        throw failure(`answered ${r.status}`, { status: r.status });
      }
      if (!append && have > 0) { // the server ignored the Range request: the whole file comes again
        have = 0; hash = crypto.createHash('sha256');
        if (o.onProgress) o.onProgress(0);
      }
      out = fs.createWriteStream(o.part, { flags: append ? 'a' : 'w' });
      out.on('error', (e) => { failed = e; });
      // Writes one piece; waits while the drive catches up, and fails at once on a write error.
      const write = (chunk) => new Promise((res, rej) => {
        if (failed) { rej(failed); return; }
        if (out.write(chunk)) { res(); return; }
        const onDrain = () => { out.off('error', onError); res(); };
        const onError = (e) => { out.off('drain', onDrain); rej(e); };
        out.once('drain', onDrain);
        out.once('error', onError);
      });
      reader = r.body.getReader();
      let got = have;
      let checked = 0;
      for (;;) {
        if (o.check && Date.now() - checked > 250) { checked = Date.now(); o.check(); }
        const { value, done } = await reader.read();
        if (done) break;
        last = Date.now();
        if (o.size && got + value.length > o.size) {
          throw failure('The server sent more than the file\'s listed size, so the download stopped.', { passing: false, tooLong: true });
        }
        hash.update(value);
        got += value.length;
        await write(value);
        if (o.onProgress) o.onProgress(got);
      }
      if (o.size && got < o.size) throw failure('The connection closed before the file was complete.', { passing: true });
      have = got;
    } catch (e) {
      if (reader) reader.cancel().catch(() => {}); // closes the connection at once
      if (stalled && !(o.signal && o.signal.aborted)) throw failure('The connection stalled: no data for a while.', { passing: true });
      throw e;
    } finally {
      clearInterval(watch);
      if (o.signal) o.signal.removeEventListener('abort', stop);
      if (out) {
        // Everything received is written out before the next try reads the part file.
        await new Promise((res) => {
          if (failed || out.destroyed) { out.destroy(); res(); return; }
          out.once('error', () => res());
          out.end(res);
        });
        let size = -1;
        try { size = fs.statSync(o.part).size; } catch { /* gone */ }
        // The checksum so far matches the part file only after a clean close.
        if (!failed && size >= 0) { memo.part = o.part; memo.bytes = size; memo.hash = hash.copy(); }
        else { memo.part = ''; memo.hash = null; }
      }
    }
    if (failed) throw failed;
  }
  if (o.sha256 && hash.digest('hex') !== o.sha256) {
    fs.rmSync(o.part, { force: true });
    memo.part = ''; memo.hash = null;
    throw failure('The downloaded file did not match Hugging Face\'s checksum, so it was removed. Try again.', { passing: false, checksum: true });
  }
}

module.exports = { fetchResume, isPassing, friendly };
