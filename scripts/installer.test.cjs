// Guard tests for the installer: the icon file is well formed, and the installer
// settings keep the promises made to the user (per user, no models inside, data kept).
const test = require('node:test');
const assert = require('node:assert');
const { ico, SIZES } = require('./make-ico.cjs');
const config = require('../electron-builder.config.cjs');
const fs = require('node:fs');
const path = require('node:path');

test('icon.ico holds every size, 256 as PNG', () => {
  const b = ico();
  assert.strictEqual(b.readUInt16LE(2), 1); // icon
  assert.strictEqual(b.readUInt16LE(4), SIZES.length);
  const last = 6 + 16 * (SIZES.length - 1);
  const off = b.readUInt32LE(last + 12);
  assert.strictEqual(b.subarray(off + 1, off + 4).toString('ascii'), 'PNG');
  assert.strictEqual(b.readUInt32LE(6 + 8 + 4) > 0, true);
});

test('installer is per user, with no admin prompt', () => {
  assert.strictEqual(config.nsis.perMachine, false);
  assert.strictEqual(config.nsis.allowElevation, false);
  assert.strictEqual(config.nsis.oneClick, false);
});

test('the install folder can be chosen; a folder that needs admin rights gets a plain page, not an error mid-install', () => {
  assert.strictEqual(config.nsis.allowToChangeInstallationDirectory, true);
  const nsh = fs.readFileSync(path.join(__dirname, '..', 'build', 'installer.nsh'), 'utf8');
  assert.match(nsh, /FileOpen \$0 "\$INSTDIR\\lmzh-write-check\.tmp" w/);
  assert.match(nsh, /"Choose another folder"/);
  assert.match(nsh, /GetDlgItem \$0 \$HWNDPARENT 1\s+EnableWindow \$0 0/, 'Next is off on that page');
  assert.doesNotMatch(nsh, /MessageBox/, 'no Windows message box (its buttons follow the Windows language)');
});

test('installer never removes the user data on its own and never auto-updates', () => {
  assert.strictEqual(config.nsis.deleteAppDataOnUninstall, false);
  assert.strictEqual(config.publish, null);
});

test('the license and every third-party notice go into the installer', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  assert.deepStrictEqual(config.extraFiles, ['LICENSE', 'THIRD_PARTY_NOTICES.txt', { from: 'licenses', to: 'licenses' }, { from: 'clients', to: 'clients' }, { from: 'build/legal', to: 'legal' }]);
  for (const f of ['LICENSE', 'licenses/llama.cpp-LICENSE.txt', 'licenses/LLVM-OpenMP-LICENSE.txt',
    'licenses/colibri-LICENSE.txt', 'licenses/NVIDIA-CUDA-NOTICE.txt',
    'licenses/DMSans-OFL.txt', 'licenses/Inter-OFL.txt', 'licenses/nvidia-skillspector-LICENSE.txt', 'licenses/python-3.13-LICENSE.txt']) {
    assert.ok(fs.existsSync(path.join(root, f)), `${f} is missing`);
  }
  assert.match(config.copyright, /alzh0/);
});

test('no model files go into the installer, except the small built-in helper AI', () => {
  const rest = config.extraResources.filter((r) => r.from !== 'bin/helper');
  const all = JSON.stringify([config.files, rest]);
  assert.ok(!/models|\.gguf|\.colibri/i.test(all), all);
  assert.deepStrictEqual(config.extraResources.map((r) => r.from), ['skills', 'bin/skillspector', 'bin/helper']);
  assert.deepStrictEqual(config.win.extraResources.map((r) => r.from), ['bin/llama', 'bin/llama-vulkan', 'bin/llama-cpu', 'bin/colibri', 'bin/node', 'bin/python', 'bin/uv']);
  assert.deepStrictEqual(config.linux.extraResources.map((r) => r.from), ['bin/llama-vulkan', 'bin/llama-cpu', 'dictionaries']);
  const helper = config.extraResources.find((r) => r.from === 'bin/helper');
  assert.deepStrictEqual(helper.filter, ['Qwen3.5-0.8B-Q4_K_M.gguf']);
});

test('the shipped folders hold no model files (looked at inside, where this copy has them)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const found = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(gguf|safetensors)$/i.test(e.name)) found.push(full);
    }
  };
  for (const r of [...config.extraResources, ...config.win.extraResources]) {
    if (r.from !== 'bin/helper') walk(path.join(__dirname, '..', r.from));
  }
  assert.deepStrictEqual(found, []);
});

test('the installer speaks English whatever the Windows language, in LMZH\'s look, sharp and per user', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  assert.strictEqual(config.nsis.multiLanguageInstaller, false);
  assert.strictEqual(config.nsis.language, '1033');
  assert.match(config.nsis.installerHeader, /installerHeader\.bmp$/);
  assert.match(config.nsis.installerSidebar, /installerSidebar\.bmp$/);
  const nsh = fs.readFileSync(path.join(__dirname, '..', 'build', 'installer.nsh'), 'utf8');
  assert.match(nsh, /ManifestDPIAware true/);
  assert.match(nsh, /StrCpy \$isForceCurrentInstall "1"/, 'no "for whom" page');
  assert.match(nsh, /Block LMZH from the internet while Internet access is off \(recommended\)/);
  assert.match(nsh, /\$\{NSD_Check\} \$lmzhFirewallBox/, 'checked by default');
  assert.doesNotMatch(nsh, /MessageBox/, 'no message boxes: Windows would show their buttons in its own language');
});

test('the standard license page, right after the welcome page: the MIT license, the Terms of Use and the Privacy Policy, offline', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const nsh = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8');
  const start = nsh.indexOf('!macro customWelcomePage');
  const welcome = nsh.slice(start, nsh.indexOf('!macroend', start));
  const license = welcome.indexOf('!insertmacro MUI_PAGE_LICENSE "${BUILD_RESOURCES_DIR}\\installer-license.rtf"');
  assert.ok(license > welcome.indexOf('!insertmacro MUI_PAGE_WELCOME'), 'right after the welcome page');
  assert.doesNotMatch(welcome, /MUI_LICENSEPAGE_(CHECKBOX|RADIOBUTTONS)/, 'the usual "I Agree" button');
  const rtf = fs.readFileSync(path.join(root, 'build', 'installer-license.rtf'), 'latin1');
  assert.ok(rtf.startsWith('{\\rtf1'));
  // The three texts, in this order, each from its source.
  const at = ['MIT License\\b0', 'Terms of Use\\b0', 'Privacy Policy\\b0'].map((t) => rtf.indexOf(t));
  assert.ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], `order: ${at}`);
  const plain = (s) => s.replace(/\s+/g, ' ').trim();
  const mit = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').split(/\r?\n\s*\r?\n/).slice(1).map(plain);
  for (const p of mit) assert.ok(rtf.includes(p), `the MIT license as in LICENSE: ${p.slice(0, 40)}`);
  for (const words of ['No warranty', 'Models are not included', 'Nothing is collected', 'lmzh.app/terms.html', 'lmzh.app/privacy.html']) {
    assert.ok(rtf.includes(words), words);
  }
  assert.doesNotMatch(rtf, /\\(field|object|pict|result)\b/, 'text only: no links or pictures to load');
  assert.match(rtf, /^[\x09\x0a\x0d\x20-\x7e]*$/, 'plain ASCII RTF (other letters escaped)');
});

test('offline copies of the Terms of Use and Privacy Policy are installed with LMZH, loading nothing', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  for (const name of ['terms.html', 'privacy.html']) {
    const page = fs.readFileSync(path.join(root, 'build', 'legal', name), 'utf8');
    assert.ok(page.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'`), `${name}: loads nothing`);
    assert.doesNotMatch(page, /<(script|img|iframe|link|object|embed|form)\b|\ssrc=|url\(/i, `${name}: text only`);
    for (const [, href] of page.matchAll(/href="([^"]*)"/g)) {
      assert.ok(/^(https:\/\/|mailto:|privacy(-ar)?\.html$|terms\.html$)/.test(href), `${name}: ${href}`);
    }
  }
});

