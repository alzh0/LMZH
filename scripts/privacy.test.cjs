// Privacy proof: reading Windows' connection list, and counting what the guard decided.
const test = require('node:test');
const assert = require('node:assert');
const privacy = require('../electron/privacy.cjs');

test('netstat lines become connections on this PC, outside, or open to the network', () => {
  const text = [
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    127.0.0.1:52011        127.0.0.1:52012        ESTABLISHED     900',
    '  TCP    127.0.0.1:1234         0.0.0.0:0              LISTENING       900',
    '  TCP    0.0.0.0:7000           0.0.0.0:0              LISTENING       901',
    '  TCP    192.168.1.5:50000      142.250.1.1:443        ESTABLISHED     902',
    '  TCP    [::1]:5000             [::1]:5001             ESTABLISHED     903',
    '  UDP    127.0.0.1:55000        *:*                                    904',
    '  UDP    0.0.0.0:5353           *:*                                    905',
  ].join('\r\n');
  const w = privacy.parseNetstat(text).map((c) => `${c.pid}:${c.where}`);
  assert.deepStrictEqual(w, ['900:this-pc', '900:this-pc', '901:open', '902:outside', '903:this-pc', '904:this-pc', '905:open']);
});

test('the counts follow the guard: this PC, outside, blocked; app files apart', async () => {
  privacy.record('http://127.0.0.1:5000/v1/chat/completions?key=secret', true);
  privacy.record('https://example.invalid/', false);
  privacy.record('app://lmzh/index.html', true);
  const live = await privacy.live(false).catch(() => null);
  if (!live) return; // netstat missing (not Windows)
  assert.strictEqual(live.counts.local, 1);
  assert.strictEqual(live.counts.blocked, 1);
  assert.strictEqual(live.counts.outside, 0);
  assert.strictEqual(live.counts.app, 1);
  assert.ok(!JSON.stringify(live.recent).includes('secret'), 'no query strings kept');
});
