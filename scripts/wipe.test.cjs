// Deleting for good (electron/wipe.cjs): a file is overwritten with zeros and flushed before it is
// removed; folders and missing files are handled; the settings' old copies go with "forget". Runs in a
// temporary folder only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-wipe-'));
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: { app: { getPath: () => tmp } } };
const { wipeFile } = require('../electron/wipe.cjs');

test('a wiped file is overwritten with zeros, flushed, then removed', () => {
  const f = path.join(tmp, 'secret.json');
  const text = 'my private words '.repeat(200000); // over 3 MB: more than one block of zeros
  fs.writeFileSync(f, text);
  const written = [];
  let synced = 0;
  const { writeSync, fsyncSync } = fs;
  fs.writeSync = (fd, buf, off, len, pos) => { written.push({ pos, bytes: Buffer.from(buf.subarray(off, off + len)) }); return writeSync(fd, buf, off, len, pos); };
  fs.fsyncSync = (fd) => { synced++; return fsyncSync(fd); };
  try { assert.strictEqual(wipeFile(f), true); } finally { fs.writeSync = writeSync; fs.fsyncSync = fsyncSync; }
  assert.strictEqual(fs.existsSync(f), false, 'removed');
  const total = written.reduce((a, w) => a + w.bytes.length, 0);
  assert.strictEqual(total, Buffer.byteLength(text), 'every byte was written over');
  assert.ok(written.every((w) => w.bytes.every((b) => b === 0)), 'only zeros were written');
  assert.ok(synced >= 1, 'the zeros reached the disk before the file was removed');
});

test('a missing file is fine, a folder is refused and left alone', () => {
  assert.strictEqual(wipeFile(path.join(tmp, 'not-there.json')), false);
  const d = path.join(tmp, 'a-folder');
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'inside.txt'), 'keep');
  assert.throws(() => wipeFile(d), /Not a file/);
  assert.strictEqual(fs.readFileSync(path.join(d, 'inside.txt'), 'utf8'), 'keep');
});

test('a read-only file is still removed', () => {
  const f = path.join(tmp, 'locked.json');
  fs.writeFileSync(f, 'words');
  fs.chmodSync(f, 0o444);
  try { wipeFile(f); } catch (e) { fs.chmodSync(f, 0o644); throw e; }
  assert.strictEqual(fs.existsSync(f), false);
});

test('a link is removed as a link: the file it points to is never touched', (t) => {
  const target = path.join(tmp, 'elsewhere.txt');
  fs.writeFileSync(target, 'not LMZH\'s file');
  const link = path.join(tmp, 'link.json');
  try { fs.symlinkSync(target, link); } catch { t.skip('this PC does not allow links without admin rights'); return; }
  wipeFile(link);
  assert.strictEqual(fs.existsSync(link), false);
  assert.strictEqual(fs.readFileSync(target, 'utf8'), 'not LMZH\'s file');
});

test('a hard link is removed by name only: the other name keeps its bytes', () => {
  const other = path.join(tmp, 'other-name.txt');
  fs.writeFileSync(other, 'another file\'s words');
  const link = path.join(tmp, 'hard-link.json');
  fs.linkSync(other, link);
  assert.strictEqual(wipeFile(link), true);
  assert.strictEqual(fs.existsSync(link), false);
  assert.strictEqual(fs.readFileSync(other, 'utf8'), 'another file\'s words');
});

test('a chat whose move to the bin fails is still saved afterwards', () => {
  const chats = require('../electron/chats.cjs');
  const c = chats.save({ title: 'Kept', messages: [{ role: 'user', content: 'first' }] });
  const { renameSync } = fs;
  fs.renameSync = (from, to) => { if (String(to).includes('.trash')) { const e = new Error('disk trouble'); e.code = 'EIO'; throw e; } return renameSync(from, to); };
  try { assert.throws(() => chats.remove(c.id), /disk trouble/); } finally { fs.renameSync = renameSync; }
  chats.save({ id: c.id, title: 'Kept', messages: [{ role: 'user', content: 'first' }, { role: 'user', content: 'second' }] });
  assert.strictEqual(chats.get(c.id).messages.length, 2, 'the later message was written');
  assert.strictEqual(chats.remove(c.id), true);
  assert.strictEqual(chats.get(c.id), null, 'a real delete still works');
  chats.emptyTrash();
});

test('forgetBackup wipes settings.json.bak and settings.json.broken-*, nothing else', () => {
  const settings = require('../electron/settings.cjs');
  settings.update({ profile: { name: 'Sam', preferences: 'Short answers' } });
  settings.update({ profile: { name: '', preferences: '' } }); // the .bak now holds Sam
  assert.match(fs.readFileSync(path.join(tmp, 'settings.json.bak'), 'utf8'), /Sam/);
  fs.writeFileSync(path.join(tmp, 'settings.json.broken-1765400000000'), '{"profile":{"name":"Sam"}');
  fs.writeFileSync(path.join(tmp, 'settings.json.other'), 'keep');
  assert.strictEqual(settings.forgetBackup(), 2);
  assert.ok(!fs.existsSync(path.join(tmp, 'settings.json.bak')));
  assert.ok(!fs.existsSync(path.join(tmp, 'settings.json.broken-1765400000000')));
  assert.strictEqual(fs.readFileSync(path.join(tmp, 'settings.json.other'), 'utf8'), 'keep');
  assert.strictEqual(settings.get().profile.name, '', 'the settings themselves stay');
});

test('every delete of the user\'s own words goes through the wipe', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(src('electron/chats.cjs'), /wipeFile\(f\)/, 'chats');
  assert.doesNotMatch(src('electron/chats.cjs'), /unlinkSync/, 'chats are never just unlinked');
  assert.match(src('electron/images.cjs'), /for \(const p of \[f\.png, f\.json, f\.thumb\]\) wipeFile\(p\)/, 'a picture');
  assert.doesNotMatch(src('electron/images.cjs'), /rmSync\(/, 'pictures are never just removed');
  assert.match(src('electron/projects.cjs'), /wipeFile\(f\)/, 'a project');
  assert.match(src('electron/speech.cjs'), /wipeFile\(file\)/, 'a voice recording');
  assert.match(src('electron/cleardata.cjs'), /forgetBackup\(\)[\s\S]*forgetBackup\(\)/, 'both Clear data actions wipe the settings backup');
  assert.match(src('electron/paths.cjs'), /f === '\.trash'/, 'deleted chats are never copied at first start');
  const screen = src('src/images/ImagesScreen.tsx');
  assert.match(screen, /const \{ negative: _words, \.\.\.kept \} = next;/, 'the negative prompt is not remembered');
  assert.match(screen, /localStorage\.setItem\(FORM_KEY, JSON\.stringify\(kept\)\)/);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
