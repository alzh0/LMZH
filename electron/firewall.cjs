// Offline mode enforced by Windows: outbound "block" rules in Windows Firewall for LMZH and every
// program it ships or downloads (the llama.cpp engines, its own Node.js, Python and uv, Colibri's
// programs, and the Python tools uv installs into LMZH's data folder). With Internet access off the
// rules are on, so even a program that ignored LMZH's own lock could not reach the internet.
// Connections inside this PC (127.0.0.1, the local server on 7020, the engines) are never blocked:
// the rules cover every address except loopback.
//
// Windows' rules are per program: a program that one of these starts from elsewhere on the PC (for
// example Windows' own curl or PowerShell) is not covered, and Windows may still look up names (DNS)
// for them. The Privacy page says so.
//
// Changing the rules needs administrator rights, so each change shows Windows' own prompt (UAC). The
// commands run in a one-off elevated PowerShell built here (no script file on disk that something
// else could change before Windows asks). It names only LMZH's own folders; the program files in
// them are found by that PowerShell and passed to Windows as values, never written into the command.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths.cjs');

// The test switches only work in a copy run from the project, never in the installed app.
const TEST = process.env.LMZH_FIREWALL_TEST === '1' && !paths.packaged();
// The live test uses its own group, so it never touches the user's real rules.
const TEST_GROUP = TEST && /^[A-Za-z0-9 ()_.-]{1,60}$/.test(process.env.LMZH_FIREWALL_GROUP || '') ? process.env.LMZH_FIREWALL_GROUP : '';
const GROUP = TEST_GROUP || 'LMZH offline mode';
const NAME = 'LMZH - block internet (offline mode)';
// Every address except this PC's own: 127.0.0.0/8, ::1, and 127.x written as IPv6 (::ffff:127.x).
const REMOTE = [
  '0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255',
  '::2-::ffff:7eff:ffff', '::ffff:8000:0-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
];
// How deep the program search goes in each folder (the same for LMZH's list and Windows' rules).
const DEPTH = 8;
// Windows' own PowerShell by its full path, never one found in the current or LMZH's folder.
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

const available = () => process.platform === 'win32' && (paths.packaged() || TEST);

// A plain Windows path. PowerShell also reads the typographic quotes (U+2018 to U+201F) as quotes,
// so they are refused like " ` $ (only the plain ' is written twice).
const PLAIN = /^[A-Za-z]:\\[^\0\r\n"`$\u2018-\u201f]*$/;

/** Single-quoted PowerShell text (a ' is written twice), only for a plain Windows program path. */
function psQuote(s) {
  const v = String(s);
  if (!PLAIN.test(v) || !/\.exe$/i.test(v)) throw new Error(`Not a program path LMZH covers: ${v}`);
  return `'${v.replace(/'/g, "''")}'`;
}

/** The same for a folder. */
function psQuoteDir(s) {
  const v = String(s).replace(/[\\/]+$/, '');
  if (!PLAIN.test(v) || v.length < 3) throw new Error(`Not a folder LMZH covers: ${v}`);
  return `'${v.replace(/'/g, "''")}'`;
}

/**
 * LMZH's own folders whose programs get a rule: the install folder (LMZH.exe, bin, Node.js, Python,
 * uv, Colibri, the uninstaller) or bin in a copy run from the project, the engines downloaded later
 * (ROCm, SYCL), and the tools folder where uv keeps the Python tools and Pythons it installs. Never
 * the user's other programs. The live test names its own folder instead.
 */
function roots(testRoots) {
  if (TEST && Array.isArray(testRoots) && testRoots.length) return testRoots.map(String);
  return [paths.packaged() ? path.dirname(process.execPath) : paths.binDir(), path.join(paths.dataDir(), 'engines'), path.join(paths.dataDir(), 'tools')]
    .filter((r) => PLAIN.test(r)); // a folder on a network share (a company profile) cannot get rules
}

/** True for a program inside one of `folders` (case-insensitive, whole folder names). */
const under = (p, folders) => folders.some((r) => String(p).toLowerCase().startsWith(`${r.replace(/[\\/]+$/, '').toLowerCase()}\\`));

/**
 * Every program in those folders (what the rules must cover). Folder links (junctions) and file
 * links are not followed, the same as the elevated search below.
 */
function programs(testRoots) {
  const out = new Set();
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth < DEPTH) walk(full, depth + 1);
      else if (e.isFile() && /\.exe$/i.test(e.name)) out.add(full);
    }
  };
  for (const r of roots(testRoots)) walk(r, 0);
  return [...out].sort();
}

// The elevated search: hidden files included, links (junctions, symbolic links) never followed.
const SEARCH = [
  'function Find-LmzhPrograms([string]$dir, [int]$depth) {',
  '  foreach ($e in @(Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue)) {',
  '    if ($e.PSIsContainer) {',
  `      if (-not ($e.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $depth -lt ${DEPTH}) { Find-LmzhPrograms $e.FullName ($depth + 1) }`,
  "    } elseif ($e.LinkType -ne 'SymbolicLink' -and $e.Extension -ieq '.exe') { $e.FullName }",
  '  }',
  '}',
].join('\n');

/**
 * The PowerShell that makes the rules match `block` (true: a block rule for every program in
 * LMZH's folders; false: none). Its length does not grow with the number of programs.
 */
function script(block, folders = roots()) {
  // Only this account's LMZH rules come off (the group is shared by every account on the PC): those
  // whose program is in one of this LMZH's folders.
  const lines = ['$ErrorActionPreference = "Stop"',
    `$roots = @(${folders.map(psQuoteDir).join(',')})`,
    `$mine = @(Get-NetFirewallRule -Group '${GROUP}' -ErrorAction SilentlyContinue | Where-Object { $p = [string](($_ | Get-NetFirewallApplicationFilter).Program); @($roots | Where-Object { $p.StartsWith($_ + '\\', [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0 })`,
    'if ($mine.Count) { $mine | Remove-NetFirewallRule }'];
  if (block) {
    lines.push(
      SEARCH,
      `$remote = @(${REMOTE.map((r) => `'${r}'`).join(',')})`,
      'foreach ($root in $roots) {',
      '  if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }',
      '  foreach ($p in @(Find-LmzhPrograms $root 0)) {',
      `    New-NetFirewallRule -DisplayName '${NAME}' -Group '${GROUP}' -Direction Outbound -Action Block -Program $p -RemoteAddress $remote -Profile Any -Enabled True | Out-Null`,
      '  }',
      '}',
    );
  }
  return lines.join('\n');
}

const encoded = (text) => Buffer.from(text, 'utf16le').toString('base64');

function run(file, args, ms) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: ms, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ err, out: String(stdout || ''), errText: String(stderr || '') }));
  });
}

/** The command that asks Windows to run `inner` with administrator rights and passes on its exit code. */
function elevate(inner, file = POWERSHELL) {
  // Windows' error 1223 means the user said no; any other failure to start exits with 3. The error
  // is matched by its number, never by its (translated) text.
  return [
    'try {',
    '  $si = New-Object System.Diagnostics.ProcessStartInfo',
    `  $si.FileName = ${psQuote(file)}`,
    `  $si.Arguments = '-NoProfile -NonInteractive -EncodedCommand ${encoded(inner)}'`,
    "  $si.Verb = 'runas'; $si.UseShellExecute = $true; $si.WindowStyle = 'Hidden'",
    '  $p = [System.Diagnostics.Process]::Start($si); $p.WaitForExit(); exit $p.ExitCode',
    '} catch {',
    '  $x = $_.Exception',
    '  while ($x) { if ($x -is [System.ComponentModel.Win32Exception] -and $x.NativeErrorCode -eq 1223) { exit 1223 }; $x = $x.InnerException }',
    '  exit 3',
    '}',
  ].join('\n');
}

async function applyNow(block, testRoots) {
  if (!available()) return { ok: false, error: 'Only in the installed LMZH on Windows.' };
  let outer;
  try { outer = elevate(script(block, roots(testRoots))); } catch (e) { return { ok: false, error: e.message }; }
  // The outer PowerShell (not elevated) only starts the elevated one. Windows' prompt waits for the
  // user, so this may take minutes.
  const r = await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(outer)], 15 * 60 * 1000);
  const code = r.err ? (typeof r.err.code === 'number' ? r.err.code : 1) : 0;
  if (code === 1223) return { ok: false, declined: true, error: 'Windows was not allowed to change the firewall.' };
  if (code === 3) return { ok: false, error: 'Windows could not ask for permission to change the firewall.' };
  if (code !== 0) return { ok: false, error: `Windows could not change the firewall (code ${code}).` };
  return { ok: true };
}

// One change at a time, in the order asked, so the last switch always wins.
let queue = Promise.resolve();

/**
 * Asks Windows (UAC) to set the rules: `block` true turns offline mode on. Resolves to
 * { ok, declined, error }. Nothing changes if the user says no in Windows' prompt.
 */
function apply(block, testRoots) {
  const next = queue.then(() => applyNow(block, testRoots));
  queue = next.catch(() => {});
  return next;
}

/**
 * Whether offline mode is enforced by Windows right now: the firewall is on for the network in use,
 * and an enabled block rule covers every program LMZH runs. Reading needs no administrator rights.
 * `rules` is null when Windows could not be read. `fixable` says whether setting the rules up again
 * would help (rules missing or programs not covered, with the firewall itself on).
 */
async function status(testRoots) {
  if (process.platform !== 'win32') return { available: false, enforced: false, rules: null, fixable: false, reason: 'Windows only.' };
  const q = [
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)', // program paths with any letters
    `$rules = @(Get-NetFirewallRule -Group '${GROUP}' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Block' -and $_.Direction -eq 'Outbound' })`,
    '$progs = @($rules | Get-NetFirewallApplicationFilter | ForEach-Object { $_.Program })',
    // The settings in force (a company policy can turn the firewall off or ignore rules made on the PC).
    "$on = @(Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object { [string]$_.Enabled -eq 'True' -and [string]$_.AllowLocalFirewallRules -ne 'False' } | ForEach-Object { [string]$_.Name })",
    // The kind of each network in use (Public, Private or Domain).
    "$active = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | ForEach-Object { $c = [string]$_.NetworkCategory; if ($c -eq 'DomainAuthenticated') { 'Domain' } else { $c } })",
    '[pscustomobject]@{ rules = $rules.Count; programs = $progs; profilesOn = $on; active = $active } | ConvertTo-Json -Compress',
  ].join('; ');
  const r = await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', q], 60000);
  let d = null;
  try { d = JSON.parse(r.out.trim() || 'null'); } catch { /* unreadable: not enforced */ }
  if (!d || typeof d.rules !== 'number') return { available: available(), enforced: false, rules: null, missing: [], fixable: false, reason: 'Windows Firewall could not be read.' };
  const mineProgs = [].concat(d.programs || []).map(String).filter((p) => under(p, roots(testRoots)));
  d.rules = mineProgs.length; // this account's LMZH rules only
  const covered = new Set(mineProgs.map((p) => p.toLowerCase()));
  const need = available() ? programs(testRoots) : [];
  const missing = need.filter((p) => !covered.has(p.toLowerCase()));
  const profilesOn = [].concat(d.profilesOn || []).map(String);
  // Every network in use needs the firewall on (with no network, any profile that is on counts).
  const offFor = [...new Set([].concat(d.active || []).map(String))].filter((p) => !profilesOn.includes(p));
  const firewallOn = profilesOn.length > 0 && offFor.length === 0;
  // No programs found means LMZH's folders could not be read: never counted as covered.
  const enforced = available() && need.length > 0 && d.rules > 0 && missing.length === 0 && firewallOn;
  return {
    available: available(), enforced, rules: d.rules, programs: need.length, missing, profilesOn,
    fixable: available() && firewallOn && need.length > 0 && (d.rules === 0 || missing.length > 0),
    reason: enforced ? '' : !available() ? 'Only in the installed LMZH on Windows.'
      : !profilesOn.length ? 'Windows Firewall is turned off.'
        : offFor.length ? `Windows Firewall is turned off for the ${offFor.join(' and ')} network in use.`
          : !need.length ? 'LMZH\'s folders could not be read.'
            : d.rules === 0 ? 'The block rules are not set up.' : `${missing.length} program(s) not covered yet.`,
  };
}

module.exports = { apply, status, programs, roots, under, script, elevate, psQuote, psQuoteDir, GROUP, NAME, REMOTE, DEPTH, SEARCH, POWERSHELL, available };
