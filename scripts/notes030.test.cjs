// Fixes from testing 0.3.0: the one tooltip stays inside the window, the sidebar's defaults
// (New chat always, a More item, the meter on), and the rest of the notes as they land.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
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
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a tooltip goes above its element, below when there is no room, and never leaves the window', async () => {
  const { placeTip } = await src('components/tipPlace.ts');
  const win = { width: 1000, height: 700 };
  const tip = { width: 120, height: 26 };
  // In the middle: centred above.
  let p = placeTip({ left: 480, top: 300, bottom: 330, width: 40 }, tip, win);
  assert.deepStrictEqual(p, { left: 440, top: 266, below: false });
  // At the very top: below instead.
  p = placeTip({ left: 480, top: 2, bottom: 30, width: 40 }, tip, win);
  assert.strictEqual(p.below, true);
  assert.strictEqual(p.top, 38);
  // The gear at the sidebar's right end and a button in the window's right corner: moved inside.
  p = placeTip({ left: 975, top: 660, bottom: 690, width: 24 }, tip, win);
  assert.strictEqual(p.left, 1000 - 6 - 120);
  p = placeTip({ left: 0, top: 660, bottom: 690, width: 24 }, tip, win);
  assert.strictEqual(p.left, 6);
  // Asked to go below but no room there: above.
  p = placeTip({ left: 480, top: 660, bottom: 690, width: 40 }, tip, win, true);
  assert.strictEqual(p.below, false);
});

test('every hover label is drawn by the one tooltip layer, none by CSS on the element', () => {
  const css = read('src/styles.css');
  assert.match(css, /\[data-tip\]::after \{ content: none !important;/, 'the old CSS labels are retired');
  assert.match(read('src/App.tsx'), /<TooltipLayer \/>/);
  const layer = read('src/components/TooltipLayer.tsx');
  assert.match(layer, /removeAttribute\('title'\)/, 'a title is set aside while hovered (no Windows tooltip)');
  assert.match(layer, /setAttribute\('title', saved\)/, 'and put back afterwards');
});

test('the sidebar: New chat always first, the switched-off places under More, the helper and Report float', () => {
  const side = read('src/components/Sidebar.tsx');
  assert.match(side, /className="side-item new-chat"/);
  assert.match(side, /side-more/);
  assert.doesNotMatch(side, /HelperAsk|report-btn/, 'the helper and Report a problem left the bottom bar');
  const app = read('src/App.tsx');
  assert.match(app, /className="float-helper"><HelperAsk \/>/);
  assert.match(app, /className="icon-btn float-report"/);
  const prefsTs = read('src/prefs.ts');
  assert.match(prefsTs, /SIDEBAR_TABS: SidebarTab\[\] = \['images', 'models', 'discover', 'skills', 'colibri', 'search', 'projects', 'server'\]/, 'the window and the main process agree');
  assert.match(prefsTs, /SIDEBAR_MORE: SidebarTab\[\] = \['search', 'projects', 'server'\]/);
  assert.match(prefsTs, /sidebarMeter: true/, 'the meter is on by default in the window too');
});

test('skills are offered only when the message fits one; random letters get none', async () => {
  const { skillsThatFit } = await src('chat/skillFit.ts');
  const system = ['You have skills: instructions for particular tasks. Skills:',
    '- skill-maker: Makes a new skill (a SKILL.md file of instructions) for a task the user does again and again. Use when the user asks to make or create a skill.',
    '- email-writer: Write or rewrite an email or message so it is clear, polite and short.',
    '- plain-explainer: Explain a technical idea, word or error message in plain everyday words.'].join('\n');
  assert.strictEqual(skillsThatFit(system, 'adawda'), '', 'random letters: no skills at all');
  assert.strictEqual(skillsThatFit(system, 'hello there'), '');
  assert.strictEqual(skillsThatFit(system, ''), '');
  const make = skillsThatFit(system, 'can you create a skill for my weekly report?');
  assert.match(make, /^- skill-maker:/m);
  assert.doesNotMatch(make, /email-writer|plain-explainer/);
  assert.match(skillsThatFit(system, 'please rewrite this so it sounds polite'), /^- email-writer:/m);
  assert.match(skillsThatFit(system, 'explain what this error means'), /^- plain-explainer:/m);
  assert.match(skillsThatFit(system, '/email-writer to my boss'), /^- email-writer:/m, 'a typed /name');
  assert.match(skillsThatFit(system, 'help'), /^$/, 'common words alone do not count');
});

test('a skill that does not exist is a calm grey line, and an unknown /command a friendly hint', () => {
  const chat = read('src/chat/useChat.ts');
  assert.match(chat, /quiet: true, label: `No skill called "\$\{name\}"`, result: undefined/, 'the note meant for the model is not shown');
  assert.match(read('src/chat/MessageView.tsx'), /\{!t\.quiet && <span className="faint">\{TOOL_STATE\[t\.status\]\}<\/span>\}/);
  assert.match(read('electron/skills.cjs'), /missing: true/);
  assert.match(read('src/chat/commands.ts'), /note\('Unknown command', \[`\/\$\{arg\} is not a command or one of your skills/);
  assert.match(read('src/prefs.ts'), /do not guess: say in one short/, 'the spelling line asks instead of guessing at random letters');
});

test('Settings: the everyday spelling example, Internet access at the top of Privacy with a glow, a Skills tab, Check spelling', () => {
  const s = read('src/components/SettingsScreen.tsx');
  assert.match(s, /reads "resturant" as restaurant/);
  assert.doesNotMatch(s, /kideny/);
  assert.match(s, /<PrivacyCard afterFirewall=\{\(\s*<div id="setting-internet">/, 'the switch sits right under the firewall line');
  assert.match(read('src/components/PrivacyCard.tsx'), /<FirewallRow \/>\r?\n\s*\{afterFirewall\}/);
  assert.equal((s.match(/onPrivacy=\{goInternet\}/g) || []).length, 3, 'every link inside Settings scrolls to the switch and lights it');
  assert.match(s, /\{ id: 'skills', label: 'Skills'/);
  assert.match(s, /title="Check spelling"/);
  assert.match(read('src/styles.css'), /\.setting-flash \.internet-toggle \{ animation: switch-glow/);
});

test("the picture engine's scratch folder is not in the pictures folder; the old one goes, pictures stay", () => {
  const images = require('../electron/images.cjs');
  const engine = require('../electron/imageEngine.cjs');
  const root = images.root(); // the test's own private folder
  assert.notStrictEqual(path.dirname(engine.workDir()), path.join(root, 'engine'));
  assert.ok(!engine.workDir().startsWith(path.join(root, 'engine')), 'not the old place');
  const old = path.join(root, 'engine');
  fs.mkdirSync(path.join(old, 'models'), { recursive: true });
  fs.mkdirSync(path.join(old, 'output'), { recursive: true });
  fs.writeFileSync(path.join(old, 'key.txt'), 'abc\n');
  fs.writeFileSync(path.join(old, 'upscale-in.png'), 'a copy of a picture');
  const day = path.join(root, '2025-05-06');
  fs.mkdirSync(day, { recursive: true });
  fs.writeFileSync(path.join(day, '20250506-101010-aaaaaaaa.png'), 'a picture');
  assert.strictEqual(engine.removeOldWorkDir(), true);
  assert.ok(!fs.existsSync(old), 'the old scratch folder is gone');
  assert.ok(fs.existsSync(path.join(day, '20250506-101010-aaaaaaaa.png')), 'pictures are never touched');
  assert.strictEqual(engine.removeOldWorkDir(), false, 'nothing to do the second time');
  // Delete all pictures only ever touches day folders.
  fs.mkdirSync(engine.workDir(), { recursive: true });
  fs.writeFileSync(path.join(engine.workDir(), 'keep.txt'), 'x');
  images.removeAll();
  assert.ok(fs.existsSync(path.join(engine.workDir(), 'keep.txt')));
  fs.rmSync(root, { recursive: true, force: true });
});

test('started offline, Chromium searches for no proxy (no "wpad" lookup on the network)', () => {
  const main = read('electron/main.cjs');
  assert.match(main, /if \(!settings\.internetAccess\(\)\) app\.commandLine\.appendSwitch\('no-proxy-server'\);/);
  assert.ok(main.indexOf("appendSwitch('no-proxy-server')") < main.lastIndexOf('app.whenReady'), 'set before the app starts');
});

test('code scanning rules: the voice recording sits in a private temp folder; the engine log is read through one handle', () => {
  const speech = read('electron/speech.cjs');
  assert.match(speech, /fs\.mkdtempSync\(path\.join\(os\.tmpdir\(\), 'lmzh-speech-'\)\)/);
  assert.doesNotMatch(speech, /path\.join\(os\.tmpdir\(\), `lmzh-speech-/, 'never a file straight in the shared temp folder');
  const log = read('electron/engineLog.cjs');
  assert.doesNotMatch(log, /statSync\(file\)/, 'no separate stat before the read');
  assert.match(log, /fs\.fstatSync\(fd\)/);
});
