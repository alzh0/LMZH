// Settings › Appearance › Sidebar: the saved layout is cleaned, and places added later (New chat and
// Search) appear where they usually are, even in a layout saved before they could be moved.
const test = require('node:test');
const assert = require('node:assert');
const { cleanSidebar, TABS } = require('../electron/prefs.cjs');

test('every place once, unknown ones dropped, in the usual order by default', () => {
  assert.deepStrictEqual(cleanSidebar(undefined), { order: TABS, hidden: [] });
  assert.deepStrictEqual(TABS.slice(0, 2), ['newchat', 'search']);
  const r = cleanSidebar({ order: ['models', 'evil', 'models', 'projects'], hidden: ['skills', 'evil'] });
  assert.deepStrictEqual(r.hidden, ['skills']);
  assert.strictEqual(new Set(r.order).size, TABS.length);
  assert.ok(r.order.every((t) => TABS.includes(t)));
});

test('a layout saved before New chat and Search joined keeps its order, with them back at the top', () => {
  const old = { order: ['discover', 'projects', 'models', 'skills', 'colibri', 'server'], hidden: ['colibri'] };
  assert.deepStrictEqual(cleanSidebar(old).order, ['newchat', 'search', 'images', 'discover', 'projects', 'models', 'skills', 'colibri', 'server']);
  const moved = { order: ['projects', 'search', 'images', 'models', 'discover', 'skills', 'colibri', 'server', 'newchat'], hidden: ['newchat'] };
  assert.deepStrictEqual(cleanSidebar(moved), moved, 'a layout that has them is kept as it is');
});

test('a layout saved before Images joined gets it right after Search, where it usually is', () => {
  const before = { order: ['newchat', 'search', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: ['server'] };
  assert.deepStrictEqual(cleanSidebar(before), { order: ['newchat', 'search', 'images', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'], hidden: ['server'] });
});
