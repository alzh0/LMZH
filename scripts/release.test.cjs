// The release files: the installers under their versioned names, SHA256SUMS, the notes and the
// lmzh.app download redirects.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { kindOf, prepare, notes, redirects } = require('./release-files.cjs');

test('which files are this release\'s installers', () => {
  assert.ok(kindOf('LMZH-0.2.2-windows-x64-setup.exe', '0.2.2'));
  assert.ok(kindOf('LMZH-0.2.2-windows-arm64-beta-setup.exe', '0.2.2'));
  assert.ok(kindOf('LMZH-0.2.2-linux-x64-beta.AppImage', '0.2.2'));
  assert.strictEqual(kindOf('LMZH-0.2.1-windows-x64-setup.exe', '0.2.2'), null, 'another version');
  assert.strictEqual(kindOf('LMZH-0.2.2-windows-x64-setup.exe.blockmap', '0.2.2'), null);
  assert.strictEqual(kindOf('LMZH-Setup-0.2.2.exe', '0.2.2'), null, 'the old names are not made any more');
});

test('the installers keep their names, and SHA256SUMS lists each once', () => {
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-rel-'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-rel-out-'));
  fs.mkdirSync(path.join(from, 'LMZH-windows-x64'));
  fs.mkdirSync(path.join(from, 'LMZH-linux-x64'));
  fs.writeFileSync(path.join(from, 'LMZH-windows-x64', 'LMZH-0.2.2-windows-x64-setup.exe'), 'installer');
  fs.writeFileSync(path.join(from, 'LMZH-linux-x64', 'LMZH-0.2.2-linux-x64-beta.AppImage'), 'appimage');
  fs.writeFileSync(path.join(from, 'LMZH-0.2.2-windows-x64-setup.exe.blockmap'), 'x');
  const r = prepare('0.2.2', from, out);
  assert.deepStrictEqual(r.files, ['LMZH-0.2.2-linux-x64-beta.AppImage', 'LMZH-0.2.2-windows-x64-setup.exe']);
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  assert.strictEqual(fs.readFileSync(path.join(out, 'SHA256SUMS-0.2.2.txt'), 'utf8'),
    `${h('appimage')}  LMZH-0.2.2-linux-x64-beta.AppImage\n${h('installer')}  LMZH-0.2.2-windows-x64-setup.exe\n`);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['LMZH-0.2.2-linux-x64-beta.AppImage', 'LMZH-0.2.2-windows-x64-setup.exe', 'SHA256SUMS-0.2.2.txt']);
  assert.throws(() => prepare('0.2.3', from, path.join(from, 'none')), /No installers/);
  fs.rmSync(path.join(from, 'LMZH-windows-x64'), { recursive: true });
  assert.throws(() => prepare('0.2.2', from, path.join(from, 'none2')), /Windows x64 installer .* is missing/);
  fs.rmSync(out, { recursive: true, force: true });
  fs.rmSync(from, { recursive: true, force: true });
});

test('lmzh.app download redirects point at this version\'s files', () => {
  const r = redirects('0.2.2');
  assert.match(r, /^\/download\/windows https:\/\/github\.com\/alzh0\/LMZH\/releases\/download\/v0\.2\.2\/LMZH-0\.2\.2-windows-x64-setup\.exe 302$/m);
  assert.match(r, /^\/download\/windows-arm64 \S+\/LMZH-0\.2\.2-windows-arm64-beta-setup\.exe 302$/m);
  assert.match(r, /^\/download\/linux \S+\/LMZH-0\.2\.2-linux-x64-beta\.AppImage 302$/m);
  assert.match(r, /^\/download\/checksums \S+\/SHA256SUMS-0\.2\.2\.txt 302$/m);
  assert.throws(() => redirects('latest'), /Not a version/);
});

test('release notes come from the version\'s CHANGELOG section', () => {
  const log = '# Changes\n\n## 0.2.1 (Dec 2026)\n\n- Fix A\n- Fix B\n\n## 0.2.0\n\n- First\n';
  assert.strictEqual(notes('0.2.1', log), '- Fix A\n- Fix B');
  assert.strictEqual(notes('0.2.0', log), '- First');
  assert.throws(() => notes('0.3.0', log), /no "## 0.3.0" section/);
});
