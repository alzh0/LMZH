// The release files: every installer with and without its version, and checksums for both names.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { versionless, prepare } = require('./release-files.cjs');

test('names without the version', () => {
  assert.strictEqual(versionless('LMZH-Setup-0.2.1.exe', '0.2.1'), 'LMZH-Setup.exe');
  assert.strictEqual(versionless('LMZH-Setup-0.2.1-arm64-beta.exe', '0.2.1'), 'LMZH-Setup-arm64-beta.exe');
  assert.strictEqual(versionless('LMZH-0.2.1-x86_64.AppImage', '0.2.1'), 'LMZH-x86_64.AppImage');
  assert.strictEqual(versionless('LMZH-Setup-0.2.0.exe', '0.2.1'), null, 'another version is not this release');
  assert.strictEqual(versionless('LMZH-Setup-0.2.1.exe.blockmap', '0.2.1'), null);
});

test('both names, the same bytes, in SHA256SUMS', () => {
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-rel-'));
  const out = path.join(from, 'out');
  fs.mkdirSync(path.join(from, 'LMZH-windows-x64'));
  fs.writeFileSync(path.join(from, 'LMZH-windows-x64', 'LMZH-Setup-0.2.1.exe'), 'installer');
  fs.writeFileSync(path.join(from, 'LMZH-Setup-0.2.1.exe.blockmap'), 'x');
  const r = prepare('0.2.1', from, out);
  assert.deepStrictEqual(r.files, ['LMZH-Setup-0.2.1.exe']);
  const sum = crypto.createHash('sha256').update('installer').digest('hex');
  assert.strictEqual(fs.readFileSync(path.join(out, 'SHA256SUMS-0.2.1.txt'), 'utf8'), `${sum}  LMZH-Setup-0.2.1.exe\n${sum}  LMZH-Setup.exe\n`);
  assert.strictEqual(fs.readFileSync(path.join(out, 'LMZH-Setup.exe'), 'utf8'), 'installer');
  assert.throws(() => prepare('0.2.2', from, path.join(from, 'none')), /No installers/);
  fs.rmSync(from, { recursive: true, force: true });
});

test('release notes come from the version\'s CHANGELOG section', () => {
  const { notes } = require('./release-files.cjs');
  const log = '# Changes\n\n## 0.2.1 (Dec 2026)\n\n- Fix A\n- Fix B\n\n## 0.2.0\n\n- First\n';
  assert.strictEqual(notes('0.2.1', log), '- Fix A\n- Fix B');
  assert.strictEqual(notes('0.2.0', log), '- First');
  assert.throws(() => notes('0.3.0', log), /no "## 0.3.0" section/);
});
