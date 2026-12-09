// Prepares the private Node.js, Python and uv that LMZH ships for tool servers (bin/node, bin/python,
// bin/uv), so a tool server runs with programs inside LMZH's own folder (the ones its firewall rules
// cover). Nothing is downloaded here:
// - Node.js and uv come from their official zips in tools/dl, each checked against the SHA-256 pinned
//   below (the values the projects publish), then unpacked from that same checked copy.
// - Python is a copy of the embeddable Python that the skill scanner already uses, without the
//   scanner's own libraries.
// Each folder is built next to its place and swapped in only when complete.
// Run:  tools\node\node.exe scripts/runtimes.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const bin = path.join(root, 'bin');
const dl = path.join(root, 'tools', 'dl');

// The published SHA-256 of each file (nodejs.org SHASUMS256.txt; the .sha256 file next to the uv
// release on GitHub, which also carries a GitHub build attestation).
const NODE = { version: 'v26.15.0', zip: path.join('node-v26.15.0', 'node-v26.15.0-win-x64.zip'), sha256: '879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53' };
const UV = { version: '0.13.13', zip: path.join('uv-0.13.13', 'uv-x86_64-pc-windows-msvc.zip'), sha256: 'b656d0fee47bfac6d2656743c74131b248aaadcfa7359fa0b0c05b07d8ed576a' };

/** Reads a zip once, checks it, and writes the checked bytes to a private copy to unpack. */
function checkedCopy(file, want) {
  const data = fs.readFileSync(file);
  const got = crypto.createHash('sha256').update(data).digest('hex');
  if (got !== want) throw new Error(`${path.basename(file)} does not match its published checksum (${got} != ${want})`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-runtime-'));
  const copy = path.join(dir, path.basename(file));
  fs.writeFileSync(copy, data);
  return { dir, copy };
}

/** Windows' own tar (System32) reads zip files; another tar earlier on PATH may not. */
function unzip(zip, to) {
  fs.mkdirSync(to, { recursive: true });
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', to], { stdio: 'inherit' });
}

/** Builds a folder with `fill(dir)` beside bin/<name>, then puts it in place in one step. */
function build(name, fill) {
  const out = path.join(bin, name);
  const next = `${out}.new`;
  fs.rmSync(next, { recursive: true, force: true });
  fs.mkdirSync(next, { recursive: true });
  fill(next);
  fs.rmSync(out, { recursive: true, force: true });
  fs.renameSync(next, out);
  return out;
}

function node() {
  const { dir, copy } = checkedCopy(path.join(dl, NODE.zip), NODE.sha256);
  try {
    unzip(copy, dir);
    const src = path.join(dir, path.basename(NODE.zip, '.zip'));
    return build('node', (out) => {
      // npm.cmd and npx.cmd too: a tool that runs "npx" or "npm" itself then finds LMZH's (they start
      // the node.exe next to them).
      for (const f of ['node.exe', 'LICENSE', 'npm.cmd', 'npx.cmd']) fs.copyFileSync(path.join(src, f), path.join(out, f));
      fs.cpSync(path.join(src, 'node_modules', 'npm'), path.join(out, 'node_modules', 'npm'), { recursive: true });
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function uv() {
  const { dir, copy } = checkedCopy(path.join(dl, UV.zip), UV.sha256);
  try {
    const src = path.join(dir, 'unpacked');
    unzip(copy, src);
    return build('uv', (out) => {
      for (const f of fs.readdirSync(src)) fs.copyFileSync(path.join(src, f), path.join(out, f)); // uv.exe, uvx.exe, uvw.exe
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function python() {
  const src = path.join(bin, 'skillspector', 'python');
  if (!fs.existsSync(path.join(src, 'python.exe'))) throw new Error('bin/skillspector/python is missing (set up the skill scanner first)');
  return build('python', (out) => {
    fs.cpSync(src, out, { recursive: true, filter: (p) => !/__pycache__/.test(p) });
    // Its own search path: the standard library and its folder only (never the scanner's libraries).
    const pth = fs.readdirSync(out).find((f) => /^python\d+\._pth$/i.test(f));
    const zipLib = fs.readdirSync(out).find((f) => /^python\d+\.zip$/i.test(f));
    fs.writeFileSync(path.join(out, pth), `${zipLib}\n.\nimport site\n`);
    // The embeddable Python leaves the script's own folder off the search path, so a tool server made
    // of several files could not import its own modules. This puts it back as a normal Python does:
    // the script's folder first, or the current folder with -m and -c; never with -I or -P (or
    // PYTHONSAFEPATH), which ask for no such folder. (The ._pth file itself sets sys.flags.isolated and
    // sys.flags.safe_path, so the command line is read instead.)
    fs.writeFileSync(path.join(out, 'sitecustomize.py'), [
      'import os, sys',
      'def _lmzh_first():',
      '    if os.environ.get("PYTHONSAFEPATH"):',
      '        return None',
      '    skip = False',
      '    for o in getattr(sys, "orig_argv", [])[1:]:',
      '        if skip:',
      '            skip = False',
      '            continue',
      '        if o in ("-X", "-W"):',
      '            skip = True  # its value comes next',
      '            continue',
      '        if o in ("-c", "-m") or not o.startswith("-") or o.startswith("--"):',
      '            break',
      '        if o[1:2] not in ("X", "W") and ("I" in o[1:] or "P" in o[1:]):',
      '            return None',
      "    a = sys.argv[0] if sys.argv else ''",
      "    if a not in ('', '-m', '-c') and os.path.isfile(a):",
      '        return os.path.dirname(os.path.abspath(a))',
      '    try:',
      '        return os.getcwd()',
      '    except OSError:',
      '        return None',
      '_f = _lmzh_first()',
      'if _f and _f not in sys.path:',
      '    sys.path.insert(0, _f)',
      'del _f, _lmzh_first',
      '',
    ].join('\n'));
  });
}

function size(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    n += e.isDirectory() ? size(p) : fs.statSync(p).size;
  }
  return n;
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const n = node();
const u = uv();
const p = python();
console.log(`bin/node ${mb(size(n))}, bin/uv ${mb(size(u))}, bin/python ${mb(size(p))}`);
const v = (f, a) => execFileSync(f, a, { encoding: 'utf8' }).trim();
console.log(v(path.join(n, 'node.exe'), ['--version']), v(path.join(u, 'uv.exe'), ['--version']),
  v(path.join(p, 'python.exe'), ['-c', 'import sys; print(sys.version.split()[0], sys.flags.no_user_site)']));
