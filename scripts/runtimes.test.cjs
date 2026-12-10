// Tool servers run with LMZH's own Node.js, Python and uv (bin/node, bin/python, bin/uv), the
// programs LMZH's firewall rules cover, unless the user chose their PC's own for that tool. No
// graphics card, no network: tiny tool servers that only answer on their input and output.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const rt = require('../electron/runtimes.cjs');

const fake = {
  node: { dir: 'C:\\L\\bin\\node', exe: 'C:\\L\\bin\\node\\node.exe', npm: 'C:\\L\\npm-cli.js', npx: 'C:\\L\\npx-cli.js' },
  python: { dir: 'C:\\L\\bin\\python', exe: 'C:\\L\\bin\\python\\python.exe' },
  uv: { dir: 'C:\\L\\bin\\uv', exe: 'C:\\L\\bin\\uv\\uv.exe', uvx: 'C:\\L\\bin\\uv\\uvx.exe' },
};
const DIRS = `${fake.node.dir};${fake.python.dir};${fake.uv.dir}`;
// The PATH checks use Windows paths and ";" between entries, as LMZH builds them on Windows.
const WIN = { skip: process.platform !== 'win32' && 'Windows paths' };

test('node, npx, npm, python, python3, py, uv and uvx run with LMZH\'s own programs', WIN, () => {
  const env = { Path: 'C:\\Windows', OTHER: '1' };
  let p = rt.plan({ command: 'npx', args: ['-y', 'some-server'] }, env, fake);
  assert.deepStrictEqual([p.command, p.args, p.runtime, p.kind], [fake.node.exe, [fake.node.npx, '-y', 'some-server'], 'lmzh', 'node']);
  assert.strictEqual(p.env.Path, `${DIRS};C:\\Windows`, 'LMZH\'s programs come first on PATH');
  assert.strictEqual(p.env.OTHER, '1');
  p = rt.plan({ command: 'NPM.cmd', args: ['exec', 'x'] }, env, fake);
  assert.deepStrictEqual([p.command, p.args[0]], [fake.node.exe, fake.node.npm]);
  p = rt.plan({ command: '"node.exe"', args: ['server.js'] }, env, fake);
  assert.deepStrictEqual([p.command, p.args], [fake.node.exe, ['server.js']], 'quotes around the program are fine');
  for (const c of ['python', 'python3', 'Python.exe']) assert.strictEqual(rt.plan({ command: c, args: ['s.py'] }, env, fake).command, fake.python.exe);
  for (const v of ['-3', '-3.12', '-V:3.12']) {
    p = rt.plan({ command: 'py', args: [v, 's.py'] }, env, fake);
    assert.deepStrictEqual([p.command, p.args], [fake.python.exe, ['s.py']], `py's version choice ${v} is dropped (LMZH has one Python)`);
  }
  p = rt.plan({ command: 'uvx', args: ['mcp-server-time'] }, env, fake);
  assert.deepStrictEqual([p.command, p.args, p.kind], [fake.uv.uvx, ['mcp-server-time'], 'uv']);
  assert.strictEqual(rt.plan({ command: 'uv', args: ['tool', 'run', 'x'] }, env, fake).command, fake.uv.exe);
});

test('uv keeps what it installs in LMZH\'s data folder and never uses the PC\'s own Python', () => {
  const p = rt.plan({ command: 'uvx', args: ['x'] }, { Path: 'C:\\Windows' }, fake);
  const tools = path.join(require('../electron/paths.cjs').dataDir(), 'tools');
  for (const k of ['UV_PYTHON_INSTALL_DIR', 'UV_CACHE_DIR', 'UV_TOOL_DIR', 'UV_TOOL_BIN_DIR']) assert.ok(p.env[k].startsWith(tools), k);
  assert.strictEqual(p.env.UV_PYTHON_PREFERENCE, 'only-managed');
  // A node tool that starts uvx itself gets the same settings.
  assert.strictEqual(rt.plan({ command: 'node', args: [] }, {}, fake).env.UV_CACHE_DIR, p.env.UV_CACHE_DIR);
});

test('the PC\'s settings that would load its own code into LMZH\'s programs are left out', () => {
  const pc = { Path: 'C:\\Windows', NODE_OPTIONS: '--require C:\\pc\\x.js', NODE_PATH: 'C:\\pc', PYTHONPATH: 'C:\\pc', PYTHONUSERBASE: 'C:\\pc',
    PYTHONSTARTUP: 'C:\\pc\\s.py', VIRTUAL_ENV: 'C:\\venv', UV_PYTHON: 'C:\\Python\\python.exe', UV_CACHE_DIR: 'C:\\pc\\uv', HOME: 'C:\\Users\\me' };
  const p = rt.plan({ command: 'node', args: [] }, pc, fake, { npm_config_offline: 'true' });
  for (const k of ['NODE_OPTIONS', 'NODE_PATH', 'PYTHONPATH', 'PYTHONUSERBASE', 'PYTHONSTARTUP', 'VIRTUAL_ENV', 'UV_PYTHON']) assert.ok(!(k in p.env), k);
  assert.notStrictEqual(p.env.UV_CACHE_DIR, 'C:\\pc\\uv');
  assert.strictEqual(p.env.PYTHONNOUSERSITE, '1');
  assert.strictEqual(p.env.HOME, 'C:\\Users\\me', 'everything else stays');
  assert.strictEqual(p.env.npm_config_offline, 'true', 'the offline settings are added');
  // The PC's own programs keep the PC's settings, plus the offline ones.
  const own = rt.plan({ command: 'node', args: [], ownRuntime: true }, pc, fake, { npm_config_offline: 'true' });
  assert.strictEqual(own.env.NODE_OPTIONS, pc.NODE_OPTIONS);
  assert.strictEqual(own.env.npm_config_offline, 'true');
});

test('"Use my PC\'s own Node/Python", a full path, another program or a missing runtime run as typed', () => {
  const env = { PATH: 'C:\\Windows' };
  let p = rt.plan({ command: 'npx', args: ['-y', 'x'], ownRuntime: true }, env, fake);
  assert.deepStrictEqual([p.command, p.args, p.runtime, p.kind, p.env.PATH], ['npx', ['-y', 'x'], 'own', 'node', 'C:\\Windows']);
  for (const c of ['C:\\Program Files\\nodejs\\node.exe', '.\\node', 'pipx', 'docker', 'C:\\Tools\\server.exe']) {
    p = rt.plan({ command: c, args: [] }, env, fake);
    assert.deepStrictEqual([p.command, p.runtime], [c, 'own'], c);
  }
  p = rt.plan({ command: 'python', args: [] }, env, { node: fake.node, python: null, uv: null });
  assert.strictEqual(p.runtime, 'own', 'no Python shipped (Linux): the PC\'s own');
});

test('one PATH entry, whatever its spelling', WIN, () => {
  const p = rt.plan({ command: 'node', args: [] }, { PATH: 'C:\\A', path: 'C:\\B' }, fake);
  assert.deepStrictEqual(Object.keys(p.env).filter((k) => k.toLowerCase() === 'path'), ['Path']);
  assert.strictEqual(p.env.Path, `${DIRS};C:\\A`, 'the first spelling found is kept');
});

test('a program typed with its arguments is caught', () => {
  for (const c of ['npx -y server', 'uvx mcp-server-time', '"python" server.py']) assert.ok(rt.argsInProgram(c), c);
  for (const c of ['npx', 'C:\\Program Files\\nodejs\\node.exe', 'C:\\My Tools\\server.exe']) assert.ok(!rt.argsInProgram(c), c);
});

test('tools that download their parts, and tools that seem to need the internet', () => {
  assert.ok(rt.downloadsItself({ command: 'npx', args: ['-y', 'x'] }));
  assert.ok(rt.downloadsItself({ command: 'uvx', args: ['x'] }));
  assert.ok(rt.downloadsItself({ command: 'uv', args: ['tool', 'run', 'x'] }));
  assert.ok(rt.downloadsItself({ command: 'npm', args: ['exec', 'x'] }));
  assert.ok(!rt.downloadsItself({ command: 'node', args: ['server.js'] }));
  assert.ok(rt.seemsOnline({ name: 'Web search', command: 'uvx', args: ['x'] }));
  assert.ok(rt.seemsOnline({ name: 'Notes', command: 'node', args: [] }, [{ name: 'fetch_page', description: 'Fetches a URL from the internet' }]));
  assert.ok(!rt.seemsOnline({ name: 'My notes', command: 'node', args: ['C:\\notes\\server.js'] }, [{ name: 'search_notes', description: 'Searches my notes' }]));
});

test('hints say what fits: an internet note only while offline, the Python note only for LMZH\'s Python', () => {
  const npx = { command: 'npx', args: ['-y', 'x'] };
  assert.strictEqual(rt.hint({ srv: npx, kind: 'node', runtime: 'lmzh', text: 'npm error code ENOTCACHED', online: false }), rt.DOWNLOAD_NOTE);
  assert.strictEqual(rt.hint({ srv: npx, kind: 'node', runtime: 'lmzh', text: 'npm error code ENOTCACHED', online: true }), '', 'no "turn on Internet access" when it is on');
  assert.strictEqual(rt.hint({ srv: { command: 'node' }, text: 'getaddrinfo ENOTFOUND api.example.com', online: false }), rt.OFFLINE_CALL);
  assert.match(rt.hint({ kind: 'python', runtime: 'lmzh', text: "ModuleNotFoundError: No module named 'mcp'", online: true }), /uvx/);
  assert.strictEqual(rt.hint({ kind: 'python', runtime: 'own', text: "No module named 'mcp'", online: true }), '');
  assert.ok(rt.NET_ERROR.test('[WinError 10013] An attempt was made to access a socket in a way forbidden by its access permissions'), 'the firewall\'s refusal');
  assert.ok(rt.NET_ERROR.test('connect ECONNREFUSED 127.0.0.1:9'), 'the closed proxy');
  for (const ok of ['Set up a reverse proxy in nginx', 'Offline mode is explained on the Privacy page', 'Found 3 files in C:\\proxy\\notes']) {
    assert.ok(!rt.NET_ERROR.test(ok), `not a network error: ${ok}`);
  }
});

// The real programs, when this copy has them (scripts/runtimes.cjs prepares them).
const have = rt.installed();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-rt-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const offline = () => require('../electron/engines.cjs').offlineEnv();

/** Starts a tool server through mcp.cjs's own start function and asks it who runs it. */
function ask(srv, cwd) {
  const { launch } = require('../electron/mcp.cjs');
  const how = rt.plan(srv, process.env, rt.installed(), offline());
  const child = launch({ ...how, ...(cwd ? {} : {}) });
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`no answer: ${err}`)); }, 20000);
    child.stdout.on('data', (d) => {
      out += d;
      const line = out.split('\n').find((l) => l.includes('"result"'));
      if (line) { clearTimeout(timer); child.stdin.end(); child.kill(); resolve({ how, msg: JSON.parse(line) }); }
    });
    child.stderr.on('data', (d) => { err += d; });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  });
}

test('a Node tool server runs with LMZH\'s node.exe, and so does a node it starts itself', { skip: !have.node && 'no bin/node here' }, async () => {
  const file = path.join(tmp, 'server.js');
  fs.writeFileSync(file, [
    "const { execFileSync } = require('node:child_process');",
    "process.stdin.on('data', (d) => { const m = JSON.parse(String(d).split('\\n')[0]);",
    "  const child = execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8', shell: true }).trim();",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { me: process.execPath, child } }) + '\\n'); });",
  ].join('\n'));
  const { how, msg } = await ask({ command: 'node', args: [file] });
  assert.strictEqual(how.runtime, 'lmzh');
  assert.strictEqual(msg.result.me.toLowerCase(), have.node.exe.toLowerCase());
  assert.strictEqual(msg.result.child.toLowerCase(), have.node.exe.toLowerCase(), 'a "node" the tool starts is LMZH\'s too');
});

test('npx and uvx run with LMZH\'s programs (their version answers, no network)', { skip: (!have.node || !have.uv) && 'no bin/node or bin/uv here' }, () => {
  for (const command of ['npx', 'uvx']) {
    const how = rt.plan({ command, args: ['--version'] }, process.env, have, offline());
    const out = execFileSync(how.command, how.args, { env: how.env, encoding: 'utf8', windowsHide: true }).trim();
    assert.match(out, /\d+\.\d+\.\d+/, command);
  }
});

test('a Python tool server runs with LMZH\'s python.exe and imports its own files, the way a normal Python does', { skip: !have.python && 'no bin/python here' }, async () => {
  const dir = path.join(tmp, 'pytool');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'helper.py'), 'NAME = "helper"\n');
  fs.writeFileSync(path.join(dir, 'server.py'), [
    'import sys, json, helper',
    'm = json.loads(sys.stdin.readline())',
    'print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": {"me": sys.executable, "helper": helper.NAME, "usersite": sys.flags.no_user_site}}), flush=True)',
  ].join('\n'));
  const { how, msg } = await ask({ command: 'python', args: [path.join(dir, 'server.py')] });
  assert.strictEqual(how.runtime, 'lmzh');
  assert.strictEqual(msg.result.me.toLowerCase(), have.python.exe.toLowerCase());
  assert.strictEqual(msg.result.helper, 'helper', 'the script\'s own folder is on the search path');
  assert.strictEqual(msg.result.usersite, 1, 'the PC\'s own user packages are never loaded');
  // -I and -P ask for no such folder: then a file next to the script is never imported.
  const py = (args) => execFileSync(have.python.exe, args, { cwd: dir, encoding: 'utf8', env: how.env, windowsHide: true }).trim();
  assert.strictEqual(py(['-c', 'import helper; print(helper.NAME)']), 'helper', '-c: the current folder, as in a normal Python');
  const probe = 'import sys\ntry:\n  import helper; print("found")\nexcept ImportError:\n  print("not found")';
  for (const flags of [['-I'], ['-P'], ['-X', 'utf8', '-I'], ['-W', 'ignore', '-P']]) {
    assert.match(py([...flags, '-c', probe]), /not found/, flags.join(' '));
  }
  assert.match(py(['-X', 'utf8', '-c', probe]), /^found/, 'an option with a value alone changes nothing');
});
