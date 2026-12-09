// Checks the offline guard without starting the app: node --test
const test = require('node:test');
const assert = require('node:assert');
const { isAllowedUrl } = require('../electron/netguard.cjs');

test('outside addresses are blocked while Internet access is off', () => {
  for (const url of ['https://example.com/', 'http://8.8.8.8/', 'wss://example.com/x',
    'https://localhost.example.com/', 'http://127.0.0.1.example.com/', 'https://192.168.1.10/']) {
    assert.strictEqual(isAllowedUrl(url, false), false, url);
    assert.strictEqual(isAllowedUrl(url, undefined), false, url);
  }
});

test('this PC and the app itself are always allowed', () => {
  for (const url of ['http://127.0.0.1:8090/health', 'http://localhost:8090/v1/models',
    'http://[::1]:8090/', 'app://lmzh/index.html', 'data:text/plain,hi']) {
    assert.strictEqual(isAllowedUrl(url, false), true, url);
  }
});

test('file:// and unknown schemes are never allowed', () => {
  for (const url of ['file:///C:/Windows/win.ini', 'ftp://example.com/', 'not a url']) {
    assert.strictEqual(isAllowedUrl(url, false), false, url);
    assert.strictEqual(isAllowedUrl(url, true), false, url);
  }
});

test('outside addresses are allowed only when the user turns Internet access on', () => {
  assert.strictEqual(isAllowedUrl('https://example.com/', true), true);
});
