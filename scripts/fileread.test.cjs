// Reading a file through one open handle: the size check and the read see the same file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { withFile } = require('../electron/fileread.cjs');

test('reads an ordinary file whole, or at most the bytes asked for', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-fileread-'));
  try {
    const f = path.join(dir, 'a.txt');
    fs.writeFileSync(f, 'hello world');
    assert.strictEqual(withFile(f, (x) => x.size), 11);
    assert.strictEqual(withFile(f, (x) => x.read().toString()), 'hello world');
    assert.strictEqual(withFile(f, (x) => x.read(5).toString()), 'hello');
    assert.strictEqual(withFile(f, (x) => x.read(100).toString()), 'hello world');
    fs.writeFileSync(path.join(dir, 'empty.txt'), '');
    assert.strictEqual(withFile(path.join(dir, 'empty.txt'), (x) => x.read().length), 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a folder is not a file, and a missing file throws', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-fileread-'));
  try {
    assert.strictEqual(withFile(dir, () => 'read', () => 'not a file'), 'not a file');
    assert.strictEqual(withFile(dir, () => 'read'), null);
    assert.throws(() => withFile(path.join(dir, 'none.txt'), () => 'read'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
