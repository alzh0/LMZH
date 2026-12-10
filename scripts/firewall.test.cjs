// Offline mode enforced by Windows: the rules LMZH asks Windows for. No administrator rights needed:
// this checks the PowerShell that would run, not Windows itself (scripts/firewall-live-test.cjs does that).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const fw = require('../electron/firewall.cjs');

// An IPv4 or IPv6 address as a number, to check the ranges.
function num(a) {
  if (!a.includes(':')) return a.split('.').reduce((n, x) => n * 256n + BigInt(x), 0n);
  let [head, tail] = a.split('::');
  const part = (s) => (s ? s.split(':') : []).flatMap((x) => (x.includes('.') ? [((num(x) >> 16n) & 0xffffn).toString(16), (num(x) & 0xffffn).toString(16)] : [x]));
  const h = part(head);
  const t = tail === undefined ? [] : part(tail);
  const all = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  return all.reduce((n, x) => n * 65536n + BigInt(parseInt(x, 16)), 0n);
}
const blocked = (addr) => fw.REMOTE.some((r) => {
  const [lo, hi] = r.split('-');
  const v6 = addr.includes(':');
  return lo.includes(':') === v6 && num(lo) <= num(addr) && num(addr) <= num(hi);
});

test('the rules block every address except this PC (loopback stays open, also written as IPv6)', () => {
  for (const a of ['127.0.0.1', '127.255.255.254', '::1', '::ffff:127.0.0.1', '::ffff:127.255.255.255']) assert.ok(!blocked(a), `${a} stays open`);
  for (const a of ['0.0.0.0', '1.1.1.1', '10.0.0.1', '126.255.255.255', '128.0.0.0', '192.168.1.1', '255.255.255.255',
    '::2', '2606:4700:4700::1111', 'fe80::1', '::ffff:1.1.1.1', '::ffff:126.255.255.255', '::ffff:128.0.0.0', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff']) {
    assert.ok(blocked(a), `${a} is blocked`);
  }
});

test('turning offline mode on makes a block rule for each program in LMZH\'s own folders, in its own group', () => {
  const s = fw.script(true, ['C:\\Program Files\\LMZH', "C:\\Users\\O'Brien\\AppData\\Roaming\\LMZH\\engines"]);
  assert.match(s, /Get-NetFirewallRule -Group 'LMZH offline mode'/);
  assert.match(s, /\$mine \| Remove-NetFirewallRule/, 'only this account\'s LMZH rules come off');
  assert.strictEqual((s.match(/New-NetFirewallRule/g) || []).length, 1, 'one rule line, run for each program found');
  assert.match(s, /-Direction Outbound -Action Block -Program \$p /, 'program paths are passed as values, never written into the command');
  assert.match(s, /'C:\\Users\\O''Brien\\/, 'an apostrophe in a path is written twice (PowerShell quoting)');
  assert.match(s, /-DisplayName 'LMZH - block internet \(offline mode\)'/);
  assert.ok(s.includes(fw.SEARCH), 'the same search the tests compare with LMZH\'s own list');
});

test('the command stays short however many programs there are (Windows limits a command line to 32,767 characters)', () => {
  const s = fw.script(true, ['C:\\Program Files\\LMZH', 'C:\\Users\\x\\AppData\\Roaming\\LMZH\\engines', 'C:\\Users\\x\\AppData\\Roaming\\LMZH\\tools']);
  const outer = Buffer.from(fw.elevate(s), 'utf16le').toString('base64');
  assert.ok(outer.length < 20000, `outer command is ${outer.length} characters`);
});

test('Windows\' own PowerShell by its full path, and "no" told apart from other failures by number', { skip: process.platform !== 'win32' && 'Windows paths' }, () => {
  assert.match(fw.POWERSHELL, /^[A-Za-z]:\\.+\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
  const e = fw.elevate('exit 0');
  assert.ok(e.includes(fw.psQuote(fw.POWERSHELL)));
  assert.match(e, /NativeErrorCode -eq 1223\) \{ exit 1223 \}/);
  assert.match(e, /exit 3/);
  assert.doesNotMatch(e, /canceled|cancelled/i, 'never matched by its (translated) message');
});

test('turning it off only removes LMZH\'s own rules', () => {
  const s = fw.script(false, ['C:\\LMZH']);
  assert.match(s, /\$mine \| Remove-NetFirewallRule/);
  assert.doesNotMatch(s, /Remove-NetFirewallRule -Group/, 'never the whole group: other accounts on this PC have their own rules in it');
  assert.doesNotMatch(s, /New-NetFirewallRule/);
  // Whose rules are "mine": programs inside this LMZH's folders, whole folder names only.
  assert.ok(fw.under('C:\\Users\\a\\LMZH\\x.exe', ['C:\\Users\\a\\LMZH']));
  assert.ok(fw.under('c:\\users\\A\\lmzh\\bin\\x.exe', ['C:\\Users\\a\\LMZH\\']), 'case does not matter');
  assert.ok(!fw.under('C:\\Users\\a\\LMZH2\\x.exe', ['C:\\Users\\a\\LMZH']), 'a folder that only starts the same is not inside');
  assert.ok(!fw.under('C:\\Users\\b\\LMZH\\x.exe', ['C:\\Users\\a\\LMZH']), 'another account\'s LMZH');
});

test('only plain paths are ever put in a command (no injection)', () => {
  for (const bad of ['C:\\x\\a.exe"; Remove-Item C:\\ -Recurse; "', 'C:\\x\\$(evil).exe', 'C:\\x\\a`b.exe', '\\\\server\\share\\a.exe', 'relative\\a.exe', 'C:\\x\\a.bat', 'C:\\x\\a\nb.exe', 'C:\\x\\a\u2019; calc; \u2019.exe', 'C:\\x\\a\u201c.exe']) {
    assert.throws(() => fw.psQuote(bad), `refused: ${JSON.stringify(bad)}`);
  }
  for (const bad of ['C:\\x\\a"; calc; "', 'C:\\x\\$(evil)', '\\\\server\\share', 'relative', 'C:\\x\u2018; calc; \u2018', '']) {
    assert.throws(() => fw.psQuoteDir(bad), `refused folder: ${JSON.stringify(bad)}`);
    assert.throws(() => fw.script(true, [bad]), `no command with folder: ${JSON.stringify(bad)}`);
  }
  assert.strictEqual(fw.psQuote('C:\\A B\\c.exe'), "'C:\\A B\\c.exe'");
  assert.strictEqual(fw.psQuoteDir('C:\\A B\\'), "'C:\\A B'");
  assert.doesNotThrow(() => fw.psQuote('C:\\Users\\\u0639\u0644\u064a\\LMZH\\LMZH.exe'), 'Arabic letters in a user name are fine');
});

test('the elevated command is valid PowerShell (checked by PowerShell\'s own parser, nothing run)', { skip: process.platform !== 'win32' }, () => {
  for (const block of [true, false]) {
    const s = fw.script(block, ['C:\\Program Files\\LMZH', "C:\\Users\\O'Brien\\AppData\\Roaming\\LMZH\\tools"]);
    const check = `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${Buffer.from(s, 'utf16le').toString('base64')}')), [ref]$null, [ref]$e); $e.Count`;
    const n = execFileSync(fw.POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', check], { encoding: 'utf8', windowsHide: true }).trim();
    assert.strictEqual(n, '0', `parse errors with block=${block}`);
  }
});

test('the installed app ignores the test switches', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'firewall.cjs'), 'utf8');
  assert.match(src, /const TEST = process\.env\.LMZH_FIREWALL_TEST === '1' && !paths\.packaged\(\);/);
});

test('LMZH\'s list of programs and Windows\' search find the same files, and neither follows a folder link', { skip: process.platform !== 'win32' }, () => {
  // The temp folder by its long name: on some PCs TEMP holds a short 8.3 name (RUNNER~1), while
  // Windows' search always answers with long names.
  const tmp = fs.realpathSync.native(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(tmp, 'lmzh-fw-'));
  const outside = fs.mkdtempSync(path.join(tmp, 'lmzh-fw-out-'));
  try {
    let d = dir;
    for (let i = 0; i <= fw.DEPTH + 1; i++) { fs.writeFileSync(path.join(d, `p${i}.exe`), ''); d = path.join(d, `d${i}`); fs.mkdirSync(d); }
    fs.writeFileSync(path.join(dir, 'up.EXE'), '');
    fs.writeFileSync(path.join(dir, 'not.exe1'), '');
    fs.writeFileSync(path.join(dir, 'hidden.exe'), '');
    execFileSync('attrib', ['+h', path.join(dir, 'hidden.exe')]);
    // A junction (no administrator rights needed) to a folder with a program the rules must not name.
    fs.writeFileSync(path.join(outside, 'someone-else.exe'), '');
    execFileSync('cmd.exe', ['/d', '/c', 'mklink', '/J', path.join(dir, 'link'), outside], { windowsHide: true });
    process.env.LMZH_FIREWALL_TEST = '1';
    delete require.cache[require.resolve('../electron/firewall.cjs')];
    const t = require('../electron/firewall.cjs');
    const mine = t.programs([dir]).map((p) => p.toLowerCase());
    const ps = `${t.SEARCH}\nFind-LmzhPrograms ${t.psQuoteDir(dir)} 0`;
    const theirs = execFileSync(t.POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true })
      .split(/\r?\n/).filter(Boolean).map((p) => p.toLowerCase()).sort();
    assert.deepStrictEqual(mine, theirs);
    assert.strictEqual(mine.length, fw.DEPTH + 3, 'files down to the depth limit, .EXE and hidden count, .exe1 does not');
    assert.ok(!mine.some((p) => p.includes('someone-else')), 'a folder link is not followed');
  } finally {
    delete process.env.LMZH_FIREWALL_TEST;
    fs.rmSync(path.join(dir, 'link'), { recursive: false, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
