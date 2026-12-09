// Fuzz test: throws odd, broken and hostile inputs at the parts that guard this PC (the offline
// guard, downloads, file reading, the Local server, the auto switch, Discover's filters, the IPC
// bridge) and checks that each one refuses cleanly: no crash, no file outside its folder, nothing
// read from another computer, nothing sent while Internet access is off. About a minute, no GPU,
// no internet (Internet access stays off in the test's own data folder).
// Run:  node_modules\electron\dist\electron.exe scripts/fuzz-test.cjs     (results: logs/fuzz-test)
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { app, BrowserWindow, protocol } = require('electron');
// LMZH's own page address (app://lmzh), so the IPC bridge can be tried from a page the main process trusts.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);

const root = path.join(__dirname, '..');
const out = path.join(root, 'logs', 'fuzz-test');
const data = path.join(out, 'userdata');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
app.setPath('userData', data);
const models = path.join(out, 'models');
fs.mkdirSync(models, { recursive: true });
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ modelFolders: [models], welcomed: true }));

const B = String.fromCharCode(92); // one backslash: paths are written with / below and turned into \
const win = (s) => s.split('/').join(B);
const c = { problems: [] };
const bad = (what) => { c.problems.push(what); };

// Random strings: printable, control characters, path pieces, unicode, very long.
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const PIECES = ['C:', B, '/', '..', '.', ' ', '"', "'", '\u201c', '\u0000', '\n', '%2e%2e', 'CON', 'NUL', '\\\\?\\', '::', 'é', '😀', 'gguf', '.gguf',
  'localhost', '127.0.0.1', '@', '#', '?', '&', '=', '[', ']', '(', ')', ';', '{', '}', 'http://', 'file:///', 'x'.repeat(300)];
const fuzzString = () => Array.from({ length: 1 + rnd(12) }, () => PIECES[rnd(PIECES.length)]).join('');

async function run() {
  const settings = require('../electron/settings.cjs');
  const { isAllowedUrl } = require('../electron/netguard.cjs');
  const discover = require('../electron/discover.cjs');
  const fileaccess = require('../electron/fileaccess.cjs');
  const autoswitch = require('../electron/autoswitch.cjs');
  const filter = require('../electron/discoverFilter.cjs');
  const apiServer = require('../electron/apiServer.cjs');

  // 1. The offline guard: with Internet access off, nothing but this PC and the app's own files.
  const outside = ['http://example.com', 'https://huggingface.co/api/models', 'http://127.0.0.1@evil.com/', 'http://localhost.evil.com',
    'http://127.0.0.1.nip.io', 'ws://evil.com', 'ftp://127.0.0.1', 'file:///C:/Windows/win.ini', 'http://[::ffff:8.8.8.8]/', 'http://8.8.8.8',
    'https://xn--80ak6aa92e.com', 'http://evil.com#@127.0.0.1', 'gopher://x', 'chrome://settings', 'http://0.0.0.0:80/', 'javascript:alert(1)'];
  for (const u of outside) if (isAllowedUrl(u, false)) bad(`guard let through ${u}`);
  for (const u of ['http://127.0.0.1:8080/x', 'http://localhost/', 'http://[::1]:1/', 'app://lmzh/index.html']) if (!isAllowedUrl(u, false)) bad(`guard blocked this PC: ${u}`);
  for (let i = 0; i < 3000; i++) { const u = fuzzString(); try { const ok = isAllowedUrl(u, false); if (ok) { const h = new URL(u); if (!['app:', 'data:', 'blob:', 'about:', 'devtools:'].includes(h.protocol) && !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(h.hostname)) bad(`guard let through fuzz ${JSON.stringify(u)}`); } } catch (e) { bad(`guard threw on ${JSON.stringify(u)}: ${e.message}`); } }
  c.guard = true;

  // 2. Downloads: hostile model names never reach the network or the disk (Internet access off).
  for (const repo of ['../x', 'a/..', 'a/.', '..', 'a/b/c', win('a/../b'), 'a/b c', '', 'a/b\u0000', '/a', 'a/', 'C:/x', win('a/..')]) {
    try { await discover.download(repo, { name: 'x' }, models); bad(`download accepted ${JSON.stringify(repo)}`); } catch { /* refused */ }
    try { await discover.files(repo); bad(`files accepted ${JSON.stringify(repo)}`); } catch { /* refused */ }
  }
  try { await discover.download('a/b', { name: 'x' }, 'C:/Windows'); bad('download into a folder that is not a model folder'); } catch { /* refused */ }
  try { await discover.query({ query: 'x' }); bad('Discover searched while Internet access is off'); } catch (e) { if (!/Internet access is off/.test(e.message)) bad(`query: ${e.message}`); }
  c.leftInModels = fs.readdirSync(models);
  if (c.leftInModels.length) bad(`files appeared in the model folder: ${c.leftInModels}`);
  c.downloads = true;

  // 3. File reading: off refuses; on, network paths, devices and fuzz are refused or skipped cleanly.
  try { fileaccess.read([win('C:/Windows/win.ini')], 'abcdefgh', 'once'); bad('read while the setting is off'); } catch { /* refused */ }
  fileaccess.setOn(true);
  try { fileaccess.read([win('C:/Windows/win.ini')], 'abcdefgh', ''); bad('read without an answer'); } catch { /* refused */ }
  const r = fileaccess.read([B + B + 'server' + B + 'share' + B + 'a.txt', B + B + '?' + B + 'UNC' + B + 'server' + B + 'x', win('C:/CON'), win('C:/NUL'),
    win('C:/Windows/../Windows/win.ini'), 'relative.txt', ''], 'abcdefgh', 'once');
  if (r.files.some((f) => !/win\.ini$/i.test(f.name))) bad(`read something unexpected: ${r.files.map((f) => f.name)}`);
  c.readSkipped = r.skipped.length;
  for (let i = 0; i < 400; i++) { const t = fuzzString(); try { const found = fileaccess.find(t); for (const f of found) if (!/^[A-Za-z]:/.test(f.path) || !fs.existsSync(f.path)) bad(`find kept ${f.path}`); } catch (e) { bad(`find threw: ${e.message}`); } }
  fileaccess.setOn(false);
  if (settings.get().filesReading?.chats?.length) bad('grants survived turning file reading off');
  c.files = true;

  // 3b. Skills and tools: a skill file outside its folder is refused; odd tool servers are refused or fail cleanly.
  const skills = require('../electron/skills.cjs');
  const mcp = require('../electron/mcp.cjs');
  skills.set({ id: 'lmzh:plain-explainer', enabled: true });
  for (const f of ['../../../Windows/win.ini', win('../meeting-notes/SKILL.md'), 'C:/Windows/win.ini', '', '\u0000']) {
    const r = skills.readFile('plain-explainer', f);
    if (r.ok) bad(`a skill read a file outside its folder: ${f}`);
  }
  if (skills.load('no-such-skill').ok) bad('an unknown skill loaded');
  if (!skills.load('plain-explainer').ok) bad('an example skill did not load once turned on');
  require('../electron/scanner.cjs').setAnswerForTest(() => 1);
  for (const srv of [{ name: 'x', command: 'lmzh-no-such-program', args: '"a" & calc' }, { name: 'x', command: 'lmzh-no-such-program', args: 'a"b %PATH%' }, { name: 'x', command: 'cmd.exe & calc', args: '' }, { name: '', command: 'x' }, { name: 'x', command: 'x\ny' }]) {
    try { await mcp.add(srv); } catch { /* refused */ }
  }
  await new Promise((r) => setTimeout(r, 3000));
  for (const s of mcp.status().servers) if (s.state === 'ready') bad(`an odd tool server started: ${s.command}`);
  for (const s of mcp.status().servers) mcp.remove(s.id);
  const ran = await mcp.call('abcdefgh', 'Test__echo', { text: 'x' }, '').catch(() => null); // refused, or "no such tool"
  if (ran && ran.ok) bad('a tool ran without an answer');
  c.skillsTools = true;

  // 4. The Local server: key, Origin, Host and odd requests.
  await apiServer.configure({ port: 0 + 45678 });
  const st = await apiServer.start();
  const call = (opts, body) => new Promise((res) => {
    const req = http.request({ host: '127.0.0.1', port: st.port, method: 'POST', path: '/v1/chat/completions', ...opts }, (rs) => { rs.resume(); rs.on('end', () => res(rs.statusCode)); });
    req.on('error', () => res(0));
    if (body) req.write(body);
    req.end();
  });
  const key = st.key;
  const codes = {
    noKey: await call({}),
    wrongKeySameLength: await call({ headers: { Authorization: `Bearer ${key.replace(/.$/, (x) => (x === 'a' ? 'b' : 'a'))}` } }),
    fromWebPage: await call({ headers: { Authorization: `Bearer ${key}`, Origin: 'https://evil.com' } }),
    withKeyNoModel: await call({ headers: { Authorization: `Bearer ${key}` } }, '{}'),
    otherPath: await call({ path: '/v1/../../etc', headers: { Authorization: `Bearer ${key}` } }),
    hugeHeader: await call({ headers: { Authorization: `Bearer ${key}`, 'X-Big': 'x'.repeat(20000) } }),
  };
  await apiServer.configure({ requireKey: false });
  codes.noKeyEvilHost = await call({ headers: { Host: 'evil.com:45678' } });
  codes.noKeyLocalhost = await call({ headers: { Host: 'localhost:45678' } }, '{}');
  await apiServer.configure({ requireKey: true });
  await apiServer.stop();
  c.server = codes;
  if (codes.noKey !== 401 || codes.wrongKeySameLength !== 401) bad('the server answered without the right key');
  if (codes.fromWebPage !== 403) bad('the server answered a web page');
  if (codes.noKeyEvilHost !== 403) bad('the server answered another host name without the key');
  if (codes.withKeyNoModel !== 503 || codes.noKeyLocalhost !== 503) bad(`the server did not say "no model loaded": ${JSON.stringify(codes)}`);
  if (![404, 0].includes(codes.otherPath)) bad(`odd path: ${codes.otherPath}`);

  // 5. The auto switch and Discover's filters never throw on odd input.
  for (let i = 0; i < 2000; i++) { try { autoswitch.classify(fuzzString(), rnd(3)); } catch (e) { bad(`classify threw: ${e.message}`); break; } }
  const junk = [null, {}, { versions: null }, { id: 'a/b', versions: [{}, { size: 'x', fit: null }, { size: NaN }] }, { id: 5, versions: [] }];
  for (const sort of ['downloads', 'likes', 'newest', 'updated', 'smallest', 'largest', 'fastest', 'bestfit', 'nonsense']) {
    for (const f of [{}, { fit: 'fits', size: 'lt5', quant: 'q4', license: 'open', family: 'qwen', task: 'vision', type: 'moe' }, { size: '???' }]) {
      try { filter.apply(junk.filter((x) => x && Array.isArray(x.versions)), f, sort); } catch (e) { bad(`filter ${sort} threw: ${e.message}`); }
    }
  }
  c.parsers = true;

  // 6. The IPC bridge: odd arguments from LMZH's own page are refused or ignored, never a crash; from
  // any other page (about:blank) every request is refused.
  require('../electron/ipc.cjs').wire();
  protocol.handle('app', () => new Response('<!doctype html><title>LMZH</title>', { headers: { 'content-type': 'text/html' } }));
  const prefs = { preload: path.join(root, 'electron', 'preload.cjs'), contextIsolation: true, sandbox: true };
  const w = new BrowserWindow({ show: false, webPreferences: prefs });
  await w.loadURL('app://lmzh/index.html');
  const other = new BrowserWindow({ show: false, webPreferences: prefs });
  await other.loadURL('about:blank');
  const tries = [
    "lmzh.chats.get('../../settings')", "lmzh.chats.save({ id: '../../../evil', title: 'x', messages: 'no' })", "lmzh.projects.get('..\\\\..\\\\x')",
    "lmzh.loadModel('C:\\\\Windows\\\\notepad.exe')", "lmzh.colibri.importGguf('--help')", "lmzh.colibri.start('-x', 1)", "lmzh.removeModelFolder({})",
    "lmzh.setModelLoad('x', { gpuLayers: 'NaN', context: -1 })", "lmzh.files.read(['\\\\\\\\server\\\\share\\\\a.txt'], 'x', 'once')", "lmzh.discover.download('../x', null, 'C:\\\\')",
    "lmzh.discover.cancel({ toString() { throw 1 } })", "lmzh.server.configure({ port: 80 })", "lmzh.prefs.set({ chatFont: '<img src=x onerror=alert(1)>' })",
    "lmzh.auto.set({ quick: 'C:\\\\Windows\\\\notepad.exe', on: true })", "lmzh.auto.pick(null, 'x')", "lmzh.checkFit('1e400', -1, NaN)",
  ];
  c.ipc = {};
  for (const t of tries) {
    c.ipc[t] = await w.webContents.executeJavaScript(`(async () => { try { const r = await window.${t}; return 'ok ' + JSON.stringify(r).slice(0, 80); } catch (e) { return 'refused: ' + String(e.message).slice(0, 80); } })()`)
      .catch((e) => `crashed: ${e.message}`);
    if (/^crashed/.test(c.ipc[t])) bad(`IPC ${t} crashed`);
  }
  if (fs.existsSync(path.join(data, '..', 'evil.json')) || fs.existsSync(path.join(out, '..', 'evil.json'))) bad('a chat was written outside its folder');
  if (/^ok/.test(c.ipc["lmzh.loadModel('C:\\\\Windows\\\\notepad.exe')"])) {
    const st2 = await w.webContents.executeJavaScript('window.lmzh.engineStatus()');
    if (st2.status === 'loading' || st2.status === 'ready') bad('a file outside the model folders was loaded');
  }
  if (await w.webContents.executeJavaScript('window.lmzh.internet.status()')) bad('Internet access turned on');
  // A page that is not LMZH's own: the main process refuses every request.
  c.ipcOther = {};
  for (const t of tries.slice(0, 6).concat('lmzh.internet.status()', 'lmzh.engineStatus()')) {
    c.ipcOther[t] = await other.webContents.executeJavaScript(`(async () => { try { await window.${t}; return 'answered'; } catch (e) { return 'refused: ' + String(e.message).slice(0, 80); } })()`)
      .catch((e) => `crashed: ${e.message}`);
  }
  c.ipcFromOtherPageRefused = Object.values(c.ipcOther).every((r) => /refused: .*Not allowed/.test(r));
  if (!c.ipcFromOtherPageRefused) bad("a page other than LMZH's own reached the main process");
  c.ipcDone = true;

  c.pass = c.problems.length === 0;
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(c, null, 2));
  console.log(JSON.stringify(c, null, 2));
  app.exit(c.pass ? 0 : 1);
}

app.whenReady().then(() => run().catch((e) => { console.error(e); app.exit(1); }));
