// Settings › Appearance › Sidebar: the saved layout is cleaned; New chat is not a place (it always shows at
// the top); a layout never customized is the usual one, with Search, Projects and Local server under More;
// places added later appear where they usually are, even in a layout saved before they existed.
const test = require('node:test');
const assert = require('node:assert');
const { cleanSidebar, TABS, MORE } = require('../electron/prefs.cjs');

test('a sidebar never customized: the usual places, with Search, Projects and Local server under More', () => {
  assert.deepStrictEqual(TABS, ['images', 'models', 'discover', 'skills', 'colibri', 'search', 'projects', 'server']);
  assert.deepStrictEqual(MORE, ['search', 'projects', 'server']);
  assert.deepStrictEqual(cleanSidebar(undefined), { order: TABS, hidden: MORE });
  assert.ok(!TABS.includes('newchat'), 'New chat is not in the list: it always shows');
});

test('every place once, unknown ones dropped', () => {
  const r = cleanSidebar({ order: ['models', 'evil', 'models', 'projects'], hidden: ['skills', 'evil'] });
  assert.deepStrictEqual(r.hidden, ['skills']);
  assert.strictEqual(new Set(r.order).size, TABS.length);
  assert.ok(r.order.every((t) => TABS.includes(t)));
});

test('a layout saved by 0.3.0 or earlier keeps its choices, without New chat', () => {
  const saved = { order: ['newchat', 'search', 'images', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: ['newchat', 'search', 'projects', 'server'] };
  assert.deepStrictEqual(cleanSidebar(saved), { order: ['search', 'images', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: ['search', 'projects', 'server'] });
  const allShown = { order: ['newchat', 'search', 'images', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: [] };
  assert.deepStrictEqual(cleanSidebar(allShown).hidden, [], 'someone who showed everything keeps everything shown');
});

test('a layout saved before Images joined gets it where it usually is', () => {
  const before = { order: ['search', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: ['server'] };
  assert.deepStrictEqual(cleanSidebar(before), { order: ['images', 'search', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: ['server'] });
});

test('Check spelling is on unless turned off, and it is a setting that can be saved', () => {
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'electron', 'settings.cjs'), 'utf8'), /'spellCheck'/, 'in the writable list');
  const main = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'electron', 'main.cjs'), 'utf8');
  assert.match(main, /ses\.setSpellCheckerDictionaryDownloadURL\('http:\/\/127\.0\.0\.1:9\/'\);\r?\n/, 'the dictionary download points at this PC on every system');
  assert.doesNotMatch(main, /if \(LINUX_SPELL\) \{\r?\n\s*ses\.setSpellCheckerDictionaryDownloadURL/, 'not only on Linux');
});
