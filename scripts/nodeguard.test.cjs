// The offline lock on the main process's own Node.js connections (electron/nodeguard.cjs): while Internet
// access is off, sockets, http, https, fetch and name lookups reach this PC only. Nothing here leaves the
// PC: every outside address is refused before a connection starts, and "online" checks use .invalid names.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns');
const guard = require('../electron/nodeguard.cjs');

let online = false;
const blocked = [];
guard.install(() => online, (h) => blocked.push(h));

const server = http.createServer((_q, r) => r.end('ok'));
test.before(() => new Promise((res) => server.listen(0, '127.0.0.1', res)));
test.after(() => server.close());
const port = () => server.address().port;

test('this PC is always reachable: fetch, http, a socket and localhost names', async () => {
  assert.strictEqual(await (await fetch(`http://127.0.0.1:${port()}/`)).text(), 'ok');
  const body = await new Promise((res, rej) => http.get(`http://localhost:${port()}/`, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => res(b)); }).on('error', rej));
  assert.strictEqual(body, 'ok');
  await new Promise((res, rej) => { const s = net.connect(port(), '127.0.0.1', () => { s.end(); res(); }); s.on('error', rej); });
  assert.ok((await dns.promises.lookup('localhost')).address);
});

test('outside this PC is refused while Internet access is off', async () => {
  online = false;
  await assert.rejects(fetch('https://huggingface.co/api/models'), /offline lock/);
  await assert.rejects(new Promise((res, rej) => https.get('https://example.com/', res).on('error', rej)), /offline lock/);
  await assert.rejects(new Promise((res, rej) => { const s = net.connect(443, '93.184.216.34', res); s.on('error', rej); }), /offline lock/);
  await assert.rejects(new Promise((res, rej) => { const s = net.connect({ host: 'example.org', port: 80 }, res); s.on('error', rej); }), /offline lock/);
  await assert.rejects(dns.promises.lookup('example.com'), /offline lock/);
  await assert.rejects(new Promise((res, rej) => dns.lookup('example.net', (e, a) => (e ? rej(e) : res(a)))), /offline lock/);
  await assert.rejects(dns.promises.resolve4('example.com'), /offline lock/);
  assert.ok(blocked.includes('huggingface.co') && blocked.includes('93.184.216.34'), 'each refusal is reported');
});

test('with Internet access on, the guard steps aside (checked with names that never resolve)', async () => {
  online = true;
  const err = await new Promise((res) => dns.lookup('lmzh-test.invalid', (e) => res(e)));
  assert.ok(err && !/offline lock/.test(err.message), `a real lookup failure, not the lock: ${err && err.message}`);
  online = false;
});

test('where a connection goes, read from each way of calling connect', () => {
  assert.deepStrictEqual(guard.target([{ host: 'a.b', port: 1 }]), { host: 'a.b' });
  assert.deepStrictEqual(guard.target([[{ port: 1, host: 'c.d' }, () => {}]]), { host: 'c.d' });
  assert.deepStrictEqual(guard.target([80, 'e.f']), { host: 'e.f' });
  assert.deepStrictEqual(guard.target([80]), { host: 'localhost' });
  assert.deepStrictEqual(guard.target(['\\\\.\\pipe\\lmzh']), { path: '\\\\.\\pipe\\lmzh' });
  assert.deepStrictEqual(guard.target([{ path: '/tmp/s' }]), { path: '/tmp/s' });
  for (const h of ['127.0.0.1', '127.5.6.7', 'localhost', 'LOCALHOST', '[::1]', '::1', 'app.localhost']) assert.ok(guard.isLocalHost(h), h);
  for (const h of ['10.0.0.1', '192.168.1.2', '128.0.0.1', 'localhost.evil.com', 'huggingface.co']) assert.ok(!guard.isLocalHost(h), h);
});

test('UDP to outside this PC is refused while Internet access is off; to this PC it is sent', async () => {
  const dgram = require('node:dgram');
  online = false;
  const s = dgram.createSocket('udp4');
  await assert.rejects(new Promise((res, rej) => s.send('x', 53, '8.8.8.8', (e) => (e ? rej(e) : res()))), /offline lock/);
  const r = dgram.createSocket('udp4');
  await new Promise((res) => r.bind(0, '127.0.0.1', res));
  const got = new Promise((res) => r.once('message', (m) => res(String(m))));
  s.send('hello', r.address().port, '127.0.0.1');
  assert.strictEqual(await got, 'hello');
  s.close(); r.close();
});
