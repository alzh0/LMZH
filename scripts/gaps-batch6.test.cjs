// General bits: Check for LMZH updates (only with Internet access on, GitHub's answer size-limited, Stable
// or Beta, drafts never, the link built from the tag and only that kind of link copied), the text layer
// for later translations, and the new chat options (all off by default). The network call goes to a
// stand-in for Electron's net.fetch; nothing here goes online.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const src = (f) => import(pathToFileURL(path.join(__dirname, '..', 'src', f)).href);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-gaps6-'));
const calls = [];
let answer = () => new Response('[]');
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true,
  exports: { app: { getPath: () => tmp }, net: { fetch: async (url, opts) => { calls.push({ url: String(url), opts }); return answer(); } } } };
const settings = require('../electron/settings.cjs');
const appUpdate = require('../electron/appUpdate.cjs');
const prefs = require('../electron/prefs.cjs');

test('versions compare as numbers, betas before their full release', () => {
  assert.strictEqual(appUpdate.compare('0.10.0', '0.9.9'), 1);
  assert.strictEqual(appUpdate.compare('v0.2.1', '0.2.1'), 0);
  assert.strictEqual(appUpdate.compare('0.3.0-beta.2', '0.3.0'), -1);
  assert.strictEqual(appUpdate.compare('0.3.0-beta.2', '0.3.0-beta.1'), 1);
  assert.strictEqual(appUpdate.parse('latest'), null);
  assert.strictEqual(appUpdate.compare('nonsense', '0.0.1'), -1);
});

const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, published_at: '2026-01-20T10:00:00Z', body: '## What is new\n<details>\nFaster\u0007 replies\n</details>', ...extra });

test('Stable takes full releases only, Beta also pre-releases; drafts and odd tags never', () => {
  const list = [rel('v0.2.1'), rel('v0.3.0-beta.1', { prerelease: true }), rel('v0.4.0', { draft: true }), rel('nightly')];
  assert.strictEqual(appUpdate.pick(list, 'stable').tag_name, 'v0.2.1');
  assert.strictEqual(appUpdate.pick(list, 'beta').tag_name, 'v0.3.0-beta.1');
  assert.strictEqual(appUpdate.pick([], 'stable'), null);
  assert.strictEqual(appUpdate.cleanNotes(rel('x').body), '## What is new\n\nFaster replies');
});

test('the check does nothing while Internet access is off', async () => {
  settings.setInternetAccess(false);
  calls.length = 0;
  await assert.rejects(appUpdate.check('0.2.1'), /Internet access is off/);
  assert.strictEqual(calls.length, 0);
});

test('the check reads LMZH\'s own release list once, with no redirects, and builds the link itself', async () => {
  settings.setInternetAccess(true);
  calls.length = 0;
  answer = () => new Response(JSON.stringify([rel('v0.2.1'), rel('v0.3.0', { html_url: 'https://evil.example.com/' })]));
  const r = await appUpdate.check('0.2.1');
  assert.deepStrictEqual(calls.map((c) => c.url), ['https://api.github.com/repos/alzh0/LMZH/releases?per_page=20']);
  assert.strictEqual(calls[0].opts.redirect, 'error');
  assert.strictEqual(r.latest, '0.3.0');
  assert.strictEqual(r.newer, true);
  assert.strictEqual(r.link, 'https://github.com/alzh0/LMZH/releases/tag/v0.3.0');
  assert.strictEqual(r.notes.includes('\u0007'), false);
  answer = () => new Response(JSON.stringify([rel('v0.2.1')]));
  assert.strictEqual((await appUpdate.check('0.2.1')).newer, false);
  answer = () => new Response('x'.repeat(5 * 1024 * 1024));
  await assert.rejects(appUpdate.check('0.2.1'), /far bigger/);
  answer = () => new Response('{}', { status: 403 });
  await assert.rejects(appUpdate.check('0.2.1'), /wait/);
  settings.setInternetAccess(false);
});

test('Stable or Beta is saved; only LMZH\'s own release pages can be copied', () => {
  assert.strictEqual(appUpdate.channel(), 'stable');
  assert.deepStrictEqual(appUpdate.setChannel('beta'), { channel: 'beta' });
  assert.deepStrictEqual(appUpdate.setChannel('anything'), { channel: 'stable' });
  assert.strictEqual(appUpdate.isReleaseLink('https://github.com/alzh0/LMZH/releases/tag/v0.3.0'), true);
  for (const bad of ['https://github.com/alzh0/LMZH/releases/tag/v0.3.0?x=1', 'https://evil.example.com/alzh0/LMZH/releases/tag/v1', 'javascript:alert(1)',
    'https://github.com/someone/else/releases/tag/v1', 'https://github.com/alzh0/LMZH/releases/tag/../../x/y']) {
    assert.strictEqual(appUpdate.isReleaseLink(bad), false, bad);
  }
});

test('the privacy check lists the update check, and the Privacy Policy copies name it', () => {
  const guard = fs.readFileSync(path.join(__dirname, 'privacy.guard.test.cjs'), 'utf8');
  assert.match(guard, /'electron\/appUpdate\.cjs': \{ 'net\.fetch': 1 \}/);
  for (const f of ['build/legal/privacy.html', 'build/installer-license.rtf']) {
    assert.match(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /checking GitHub for new LMZH versions/, f);
  }
});

test('the text layer: English by default, translations by key, unknown languages keep English', async () => {
  const text = await src('text.ts');
  assert.strictEqual(text.t('x.y', 'Hello {name}', { name: 'Sam' }), 'Hello Sam');
  assert.strictEqual(text.setLanguage('xx'), false);
  text.addDictionary('test', { 'x.y': 'Hallo {name}' });
  assert.strictEqual(text.setLanguage('test'), true);
  assert.strictEqual(text.t('x.y', 'Hello {name}', { name: 'Sam' }), 'Hallo Sam');
  assert.strictEqual(text.t('x.missing', 'Fallback'), 'Fallback');
  text.setLanguage('en');
});

test('the new chat options are off by default and only take true or false', () => {
  const b = prefs.get().behave;
  for (const k of ['openDownloads', 'chatTabs', 'askPresetSave', 'fullLoader']) assert.strictEqual(b[k], false, k);
  assert.strictEqual(prefs.set({ behave: { chatTabs: true, fullLoader: 'yes' } }).behave.chatTabs, true);
  assert.strictEqual(prefs.get().behave.fullLoader, false);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
