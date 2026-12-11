// Downloads that survive a dropped connection: a small server on this PC sends a file, cuts the
// connection part way, ignores or honours Range requests, or goes quiet; the download must keep what
// it has, continue from there, and still end with the right checksum.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { fetchResume, isPassing, friendly } = require('../electron/fetchResume.cjs');

const DATA = crypto.randomBytes(3 * 1024 * 1024 + 123);
const SHA = crypto.createHash('sha256').update(DATA).digest('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-dl-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// mode: 'ok' | 'cut' (drop the connection after `cutAt` bytes) | 'norange' (always the whole file) | 'quiet' (headers, then nothing)
function serve(mode, cutAt = 0) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const range = /bytes=(\d+)-/.exec(req.headers.range || '');
    seen.push(req.headers.range || '');
    const from = range && mode !== 'norange' ? Number(range[1]) : 0;
    const body = DATA.subarray(from);
    const head = { 'Content-Length': String(body.length), 'Content-Type': 'application/octet-stream' };
    if (from > 0) res.writeHead(206, { ...head, 'Content-Range': `bytes ${from}-${DATA.length - 1}/${DATA.length}` });
    else res.writeHead(200, head);
    if (mode === 'quiet') { res.flushHeaders(); return; } // never sends the body
    if (mode === 'cut' && seen.length === 1) {
      res.write(body.subarray(0, cutAt), () => setTimeout(() => req.socket.destroy(), 30));
      return;
    }
    res.end(body);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}/f.gguf` })));
}

const opts = (url, part, extra = {}) => ({ fetch, url, part, size: DATA.length, sha256: SHA, signal: new AbortController().signal, ...extra });

test('a whole file arrives and matches its checksum', async () => {
  const s = await serve('ok');
  const part = path.join(dir, 'a.part');
  await fetchResume(opts(s.url, part));
  assert.ok(fs.readFileSync(part).equals(DATA));
  s.server.close();
});

test('a dropped connection keeps the bytes, and the next try asks only for the rest', async () => {
  const s = await serve('cut', 1024 * 1024);
  const part = path.join(dir, 'b.part');
  const memo = {};
  let err = null;
  try { await fetchResume(opts(s.url, part, { memo })); } catch (e) { err = e; }
  assert.ok(err, 'the cut is reported');
  assert.ok(isPassing(err), `a passing trouble: ${err && err.message}`);
  const kept = fs.readFileSync(part).length;
  assert.ok(kept > 0 && kept < DATA.length, `part of the file is kept (${kept})`);
  assert.strictEqual(memo.bytes, kept, 'the checksum so far is remembered');
  await fetchResume(opts(s.url, part, { memo }));
  assert.strictEqual(s.seen[1], `bytes=${kept}-`, 'the second request continues from the kept bytes');
  assert.ok(fs.readFileSync(part).equals(DATA), 'the joined file is exact');
  s.server.close();
});

test('a server that ignores Range sends the whole file again, and the result is still exact', async () => {
  const s = await serve('norange');
  const part = path.join(dir, 'c.part');
  fs.writeFileSync(part, DATA.subarray(0, 5000));
  const sizes = [];
  await fetchResume(opts(s.url, part, { onProgress: (n) => sizes.push(n) }));
  assert.ok(sizes.includes(0), 'progress goes back to 0');
  assert.ok(fs.readFileSync(part).equals(DATA));
  s.server.close();
});

test('a connection that goes quiet counts as stalled and is tried again', async () => {
  const s = await serve('quiet');
  const part = path.join(dir, 'd.part');
  let err = null;
  try { await fetchResume(opts(s.url, part, { stallMs: 300 })); } catch (e) { err = e; }
  assert.ok(err && /stalled/.test(err.message), String(err && err.message));
  assert.ok(isPassing(err));
  s.server.closeAllConnections(); s.server.close();
});

test('a wrong checksum removes the part file and is not retried', async () => {
  const s = await serve('ok');
  const part = path.join(dir, 'e.part');
  let err = null;
  try { await fetchResume(opts(s.url, part, { sha256: '0'.repeat(64) })); } catch (e) { err = e; }
  assert.ok(err && err.checksum);
  assert.strictEqual(isPassing(err), false);
  assert.strictEqual(fs.existsSync(part), false);
  s.server.close();
});

test('a part file already complete is checked without asking the server', async () => {
  const part = path.join(dir, 'f.part');
  fs.writeFileSync(part, DATA);
  let asked = false;
  await fetchResume({ ...opts('http://127.0.0.1:9/never', part), fetch: () => { asked = true; throw new Error('no'); } });
  assert.strictEqual(asked, false);
});

test('a stop (Internet access turned off) is not a passing trouble', async () => {
  const s = await serve('ok');
  const part = path.join(dir, 'g.part');
  let err = null;
  try { await fetchResume(opts(s.url, part, { check: () => { throw Object.assign(new Error('off'), { offline: true }); } })); } catch (e) { err = e; }
  assert.ok(err && err.offline);
  s.server.close();
});

test('which errors wait and try again', () => {
  assert.ok(isPassing(new Error('net::ERR_NETWORK_IO_SUSPENDED')));
  assert.ok(isPassing(new Error('net::ERR_INTERNET_DISCONNECTED')));
  assert.ok(isPassing(new Error('net::ERR_CONNECTION_RESET')));
  assert.ok(isPassing(new Error('net::ERR_ABORTED')), 'connections closed under the download (not by the user)');
  assert.ok(isPassing(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })));
  assert.ok(isPassing(new Error('answered 503')));
  assert.strictEqual(isPassing(new Error('net::ERR_BLOCKED_BY_CLIENT')), false, 'blocked by the offline guard: never retried');
  assert.strictEqual(isPassing(new Error('answered 404')), false);
  assert.strictEqual(isPassing(Object.assign(new Error('x'), { code: 'ENOSPC' })), false);
  assert.match(friendly(new Error('net::ERR_NETWORK_IO_SUSPENDED')), /sleep/);
});

test('without a checksum an old part file is not trusted: the file starts again', async () => {
  const s = await serve('ok');
  const part = path.join(dir, 'h.part');
  fs.writeFileSync(part, Buffer.alloc(4000, 7)); // not the start of DATA
  await fetchResume(opts(s.url, part, { sha256: '' }));
  assert.strictEqual(s.seen[0], '', 'no Range request');
  assert.ok(fs.readFileSync(part).equals(DATA));
  s.server.close();
});
