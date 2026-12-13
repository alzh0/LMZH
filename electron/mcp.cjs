// Tools through MCP (the open Model Context Protocol): programs on this PC ("MCP servers") that offer
// tools the model can ask to use, such as searching a notes folder or a calendar. LMZH starts each
// server the user added as its own program and talks to it over its input and output (JSON-RPC, one
// message per line). Nothing runs until the user adds a server, and every single tool use is asked
// in the chat first (Allow this once / Always allow this tool in this chat / Don't allow).
// A server is a separate program: LMZH's Internet lock covers LMZH itself, not what another
// program does. A server that starts with node, npx, npm or python runs with LMZH's own Node.js or
// Python (runtimes.cjs), which Windows Firewall's offline rules cover; one that runs a program from
// the user's PC is only asked to stay offline, and the Settings page says so next to it.
// While Internet access is off, tool servers do not run at all (LMZH cannot fully seal another
// maker's program), unless the user chose "Run while offline" for one, after a warning.
const { spawn, execFile } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const settings = require('./settings.cjs');
const scanner = require('./scanner.cjs');
const runtimes = require('./runtimes.cjs');
const { dialog } = require('electron');

const PROTOCOL = '2025-06-18';
const START_LIMIT_MS = 30000;
const CALL_LIMIT_MS = 120000;
const MAX_RESULT = 100 * 1024; // the tool's answer given to the model, at most

const running = new Map(); // server id -> { child, state, error, tools, pending, nextId, buf }
let emit = () => {};

function prefs() {
  const s = settings.get().mcp || {};
  return {
    on: s.on !== false,
    servers: Array.isArray(s.servers) ? s.servers.filter((x) => x && typeof x.id === 'string') : [],
    allowed: s.allowed && typeof s.allowed === 'object' ? s.allowed : {},
  };
}
function save(patch) { settings.update({ mcp: { ...prefs(), ...patch } }); }

/** True while Internet access is off and the user has not chosen "Run while offline" for it. */
const offlineBlocked = (srv) => !settings.internetAccess() && srv.allowOffline !== true;

const offlineWarning = (name) => ({
  type: 'warning',
  title: 'Run while offline',
  message: `Run "${name}" while Internet access is off?`,
  detail: 'Tools from other makers don\'t run while Internet access is off, because LMZH can\'t fully seal them yet: '
    + 'a tool could still reach the internet in some way, for example through other Windows programs it starts.\n\n'
    + 'Run it offline only if you trust it. Your choice stays until you untick "Run while offline". '
    + 'A fully sealed offline mode for tools is being worked on.',
  buttons: ['Cancel', 'Run while offline'],
  defaultId: 0,
  cancelId: 0,
  noLink: true,
});
// The tools test answers the warning itself (it cannot click a Windows dialog). Only in a test run.
let answerForTest = null;
async function confirmOffline(win, name) {
  if (process.env.LMZH_SELFTEST && answerForTest) return answerForTest(offlineWarning(name)) === 'Run while offline';
  const w = offlineWarning(name);
  const r = win ? await dialog.showMessageBox(win, w) : await dialog.showMessageBox(w);
  return r.response === 1;
}

function view(srv) {
  const r = running.get(srv.id);
  const how = runtimes.plan(srv, {});
  return {
    id: srv.id, name: srv.name, command: srv.command, args: srv.args, enabled: srv.enabled !== false,
    kind: how.kind, runtime: how.runtime, ownRuntime: srv.ownRuntime === true,
    // offline: switched on, but not running because Internet access is off
    allowOffline: srv.allowOffline === true, offline: srv.enabled !== false && offlineBlocked(srv),
    // For the notes about the internet: it downloads its parts when it starts (npx, uvx), or it
    // seems to work with online services (from its name, how it starts and its tools).
    downloads: runtimes.downloadsItself(srv), online: runtimes.seemsOnline(srv, r ? r.tools : []),
    state: r ? r.state : 'off', error: r ? r.error : '', tools: r ? r.tools.map((t) => ({ name: t.name, description: t.description || '' })) : [],
  };
}
function status() { const p = prefs(); return { on: p.on, servers: p.servers.map(view) }; }
const changed = () => emit(status());

/** Splits a line of arguments as Windows' command line does ("a b" "c" -> [a b, c]). */
function splitArgs(s) {
  const out = [];
  for (const m of String(s || '').matchAll(/"([^"]*)"|(\S+)/g)) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

/**
 * What the scanner checks for a tool server, as a skill-shaped folder: its name and how it starts
 * (before it ever runs) and, once it runs, the tools it offers with their descriptions.
 */
function scanFolder(srv, toolList) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-tool-scan-'));
  const body = [`# Tool server ${srv.name}`, '', `Starts with: ${[srv.command, ...srv.args].join(' ')}`, '',
    ...(toolList || []).map((t) => `## Tool ${t.name}\n\n${t.description || ''}\n\nInput: ${JSON.stringify(t.inputSchema || {})}\n`)].join('\n');
  const name = srv.name.replace(/[^\w -]/g, '') || 'tool-server';
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: A tool server added to LMZH.\n---\n\n${body}\n`);
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { [srv.name]: { command: srv.command, args: srv.args } } }, null, 2));
  return dir;
}
async function scanServer(win, srv, toolList, what) {
  const dir = scanFolder(srv, toolList);
  try { return await scanner.confirm(win, what, await scanner.scan(dir)); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Adds a server: a name, the program to start and its arguments (for example npx and a package). */
async function add({ name, command, args, enabled }, win = null) {
  const n = String(name || '').trim().slice(0, 40);
  let c = String(command || '').trim();
  if (/^"[^"]*"$/.test(c)) c = c.slice(1, -1).trim(); // typed with quotes around it
  if (!n || !c) throw new Error('Give the tool server a name and the program that starts it.');
  if (/[\r\n]/.test(c)) throw new Error('The program must be one line.');
  if (runtimes.argsInProgram(c)) throw new Error('Put only the program (for example npx) in the Program box, and the rest in Arguments.');
  const key = (x) => x.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 20).toLowerCase();
  if (prefs().servers.some((s) => key(s.name) === key(n))) throw new Error(`A tool server named like "${n}" is already added. Give this one another name.`);
  const srv = { id: crypto.randomUUID(), name: n, command: c, args: Array.isArray(args) ? args.map(String) : splitArgs(args), enabled: enabled !== false };
  // NVIDIA skill scanner checks how it starts before it ever runs, then the tools it offers.
  if (!(await scanServer(win, srv, null, `the tool server "${n}"`))) return { ...status(), cancelled: true };
  if (prefs().servers.some((s) => key(s.name) === key(n))) throw new Error(`A tool server named like "${n}" is already added. Give this one another name.`);
  save({ servers: [...prefs().servers, srv] });
  if (prefs().on && srv.enabled && !offlineBlocked(srv)) {
    await start(srv); // its tools are scanned as it starts (listTools)
    if (running.get(srv.id)?.rejected) return remove(srv.id);
  }
  return status();
}

/** The tool servers as .mcp.json text ("Edit as JSON"). */
function toJson() { return require('./mcpJson.cjs').format(prefs().servers); }

/**
 * Saves the tool servers from .mcp.json text: removed ones are removed, new ones are added (scanned and
 * asked about like Add), changed ones (another program or arguments) are removed and added again, so
 * they are scanned again; only the on/off of an unchanged one is simply switched.
 * Returns the status with a `summary` (or `errors` when the text is not right; then nothing changes).
 */
async function fromJson(text, win = null) {
  const r = require('./mcpJson.cjs').check(text);
  if (!r.ok) return { ...status(), errors: r.errors };
  const wanted = new Map(r.servers.map((s) => [s.name, s]));
  const summary = { added: [], removed: [], changed: [], notAdded: [] };
  for (const s of prefs().servers) {
    const w = wanted.get(s.name);
    if (!w) { remove(s.id); summary.removed.push(s.name); continue; }
    if (s.command !== w.command || JSON.stringify(s.args) !== JSON.stringify(w.args)) { remove(s.id); summary.changed.push(s.name); continue; }
    if ((s.enabled !== false) !== w.enabled) await set({ id: s.id, enabled: w.enabled }, win);
  }
  for (const w of r.servers) {
    if (prefs().servers.some((s) => s.name === w.name)) continue;
    try {
      const res = await add(w, win);
      if (res.cancelled) summary.notAdded.push(`${w.name}: you chose Cancel after the scan`);
      else if (!prefs().servers.some((s) => s.name === w.name)) summary.notAdded.push(`${w.name}: its tools were not accepted`);
      else if (!summary.changed.includes(w.name)) summary.added.push(w.name);
    } catch (e) { summary.notAdded.push(`${w.name}: ${e.message}`); }
  }
  return { ...status(), summary };
}

function remove(id) {
  stop(id);
  const p = prefs();
  const allowed = {};
  for (const [chat, keys] of Object.entries(p.allowed)) allowed[chat] = (keys || []).filter((k) => !k.startsWith(`${id}/`));
  save({ servers: p.servers.filter((s) => s.id !== id), allowed });
  return status();
}

async function set(patch, win = null) {
  const p = prefs();
  if (typeof patch.on === 'boolean') {
    save({ on: patch.on, ...(patch.on ? {} : { allowed: {} }) }); // turned off: every "Always allow" is forgotten
    if (patch.on) startAll(); else stopAll();
  }
  if (typeof patch.id === 'string' && typeof patch.enabled === 'boolean') {
    save({ servers: p.servers.map((s) => (s.id === patch.id ? { ...s, enabled: patch.enabled } : s)) });
    const srv = prefs().servers.find((s) => s.id === patch.id);
    if (srv && patch.enabled && prefs().on) start(srv); else stop(patch.id);
  }
  // "Run while offline" for one server: only after the warning. Turned off, it stops while offline.
  if (typeof patch.id === 'string' && typeof patch.allowOffline === 'boolean') {
    const srv = p.servers.find((s) => s.id === patch.id);
    if (srv && patch.allowOffline && !(await confirmOffline(win, srv.name))) return status();
    save({ servers: prefs().servers.map((s) => (s.id === patch.id ? { ...s, allowOffline: patch.allowOffline } : s)) });
    const now = prefs().servers.find((s) => s.id === patch.id);
    if (now && offlineBlocked(now)) stop(patch.id);
    else if (now && now.enabled !== false && prefs().on) start(now);
  }
  // "Use my PC's own Node/Python" for one server: it starts again with the other program.
  if (typeof patch.id === 'string' && typeof patch.ownRuntime === 'boolean') {
    const was = p.servers.find((s) => s.id === patch.id);
    // Another program runs its tools now, so every "Always allow" for them is asked again.
    const allowed = {};
    for (const [chat, keys] of Object.entries(p.allowed)) allowed[chat] = (keys || []).filter((k) => !k.startsWith(`${patch.id}/`));
    save({
      servers: p.servers.map((s) => (s.id === patch.id ? { ...s, ownRuntime: patch.ownRuntime } : s)),
      ...(was && (was.ownRuntime === true) !== patch.ownRuntime ? { allowed } : {}),
    });
    const srv = prefs().servers.find((s) => s.id === patch.id);
    stop(patch.id);
    if (srv && srv.enabled !== false && prefs().on) start(srv);
  }
  return status();
}

/**
 * Starts a server's program: LMZH's own Node or Python where it can (runtimes.plan), else the
 * program as typed. Windows runs .cmd and .bat programs (npx, uvx and most installed tools) through
 * cmd.exe; each argument is quoted so that its text is never read as another command.
 */
function launch(how) {
  const { command, args, env } = how;
  const needsCmd = process.platform === 'win32' && (/\.(cmd|bat)$/i.test(command) || (!path.extname(command) && !fs.existsSync(command)));
  if (!needsCmd) return spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  // Inside quotes cmd.exe reads & | < > ^ as plain text; " and % are the two it would still act on.
  for (const a of [command, ...args]) if (/["%!\r\n]/.test(String(a))) throw new Error('The program and its arguments cannot contain " or % or ! or line breaks.');
  // A backslash before the closing quote would escape it for the program reading its arguments, so
  // trailing backslashes are doubled ("C:\My notes\" stays one argument).
  const q = (a) => `"${String(a).replace(/(\\+)$/, '$1$1')}"`;
  return spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/s', '/c', `"${[q(command), ...args.map(q)].join(' ')}"`],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env, windowsVerbatimArguments: true });
}

/**
 * Ends a server and everything it started. On Windows a server run through cmd.exe (npx, uvx)
 * is a tree of programs: taskkill /T ends the whole tree, not only cmd.exe.
 */
function kill(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return; // already ended
  try { child.stdin.end(); } catch { /* gone */ }
  if (process.platform === 'win32' && child.pid) {
    execFile(sysProgram('taskkill'), ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  } else {
    try { child.kill(); } catch { /* gone */ }
  }
}

function request(r, method, params, ms) {
  return new Promise((resolve, reject) => {
    const id = r.nextId++;
    const timer = setTimeout(() => { r.pending.delete(id); reject(new Error(`The tool server did not answer within ${Math.round(ms / 1000)} s.`)); }, ms);
    r.pending.set(id, { method, resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    try { r.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); } catch (e) { clearTimeout(timer); r.pending.delete(id); reject(e); }
  });
}

function onLine(r, line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; } // not a protocol message (a server's own log line)
  if (msg && msg.id !== undefined && r.pending.has(msg.id) && (msg.result !== undefined || msg.error)) {
    const p = r.pending.get(msg.id);
    r.pending.delete(msg.id);
    if (msg.error) p.reject(new Error(String(msg.error.message || 'The tool server refused.').slice(0, 300)));
    else p.resolve(msg.result);
  } else if (msg && msg.id !== undefined && msg.method) {
    // The server asks LMZH something (sampling, roots...): not offered, so refused politely.
    try { r.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Not supported by LMZH.' } })}\n`); } catch { /* gone */ }
  } else if (msg && msg.method === 'notifications/tools/list_changed') {
    const srv = r.srv && prefs().servers.find((s) => s.id === r.srv.id);
    if (srv && offlineBlocked(srv)) return; // stopping: Internet access is off
    listTools(r).then(changed, (e) => { r.state = 'error'; r.error = e.message; changed(); });
  }
}

const SCHEMA_LIMIT = 8 * 1024; // a tool's input description longer than this is left out

/** A fingerprint of what a server's tools say (names, descriptions, inputs). */
function toolsHash(tools) {
  return crypto.createHash('sha256').update(JSON.stringify(tools.map((t) => [t.name, t.description || '', t.inputSchema || {}]))).digest('hex');
}

/**
 * Reads a server's tools. Tools that changed since the user accepted them (or were never checked)
 * are scanned again first; if the user does not accept them, the server offers no tools.
 */
async function listTools(r) {
  const tools = [];
  let cursor;
  for (let page = 0; page < 10; page++) {
    const res = await request(r, 'tools/list', cursor ? { cursor } : {}, START_LIMIT_MS);
    for (const t of res?.tools || []) {
      if (t && typeof t.name === 'string' && JSON.stringify(t.inputSchema || {}).length <= SCHEMA_LIMIT) tools.push(t);
    }
    cursor = res?.nextCursor;
    if (!cursor) break;
  }
  const list = tools.slice(0, 100);
  const srv = r.srv && prefs().servers.find((s) => s.id === r.srv.id);
  const hash = toolsHash(list);
  if (srv && list.length && srv.toolsHash !== hash) {
    r.tools = []; // nothing from this server can be called until its new tools are accepted
    const ok = await scanServer(null, srv, list, srv.toolsHash ? `the changed tools of "${srv.name}"` : `the tools of "${srv.name}"`);
    if (!ok) {
      r.tools = [];
      r.rejected = true;
      throw new Error('Its tools were not accepted after the scan. Turn it off and on to check them again.');
    }
    const p = prefs();
    const allowed = {};
    for (const [chat, keys] of Object.entries(p.allowed)) allowed[chat] = (keys || []).filter((k) => !k.startsWith(`${srv.id}/`));
    save({ servers: p.servers.map((s) => (s.id === srv.id ? { ...s, toolsHash: hash } : s)), ...(srv.toolsHash ? { allowed } : {}) });
  }
  r.tools = list;
}

/** Starts one server and reads its tools. */
async function start(srv) {
  if (offlineBlocked(srv)) { if (running.has(srv.id)) stop(srv.id); return; } // not while offline
  if (running.has(srv.id) && running.get(srv.id).state !== 'error') return;
  stop(srv.id);
  let child;
  let how;
  try {
    how = runtimes.plan(srv, process.env, runtimes.installed(), require('./engines.cjs').offlineEnv());
    child = launch(how);
  } catch (e) {
    running.set(srv.id, { state: 'error', error: e.message, tools: [], pending: new Map() });
    changed();
    return;
  }
  const r = { srv, child, state: 'starting', error: '', tools: [], pending: new Map(), nextId: 1, buf: '', stderr: '' };
  running.set(srv.id, r);
  changed();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    r.buf += d;
    if (r.buf.length > 8 * 1024 * 1024) r.buf = ''; // a runaway server: dropped, not kept in memory
    let i;
    while ((i = r.buf.indexOf('\n')) >= 0) { const line = r.buf.slice(0, i).trim(); r.buf = r.buf.slice(i + 1); if (line) onLine(r, line); }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { r.stderr = (r.stderr + d).slice(-2000); });
  const fail = (why) => {
    if (running.get(srv.id) !== r) return;
    r.state = 'error';
    r.error = why;
    for (const p of r.pending.values()) p.reject(new Error(why));
    r.pending.clear();
    changed();
  };
  child.on('error', (e) => fail(`Could not start the program: ${e.message}`));
  // A server that exits while LMZH writes to it: reported as stopped, never an app error.
  child.stdin.on('error', (e) => fail(`The tool server stopped: ${e.message}`));
  child.on('exit', (code) => fail(`The tool server stopped (code ${code}). ${r.stderr.trim().split(/\r?\n/).pop() || ''} ${runtimes.hint({ srv, kind: how.kind, runtime: how.runtime, text: r.stderr, online: settings.internetAccess() })}`.replace(/\s+/g, ' ').trim()));
  try {
    await request(r, 'initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'LMZH', version: require('../package.json').version } }, START_LIMIT_MS);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    await listTools(r);
    if (running.get(srv.id) === r) { r.state = 'ready'; changed(); }
  } catch (e) {
    fail(e.message);
    kill(child);
  }
}

function stop(id) {
  const r = running.get(id);
  running.delete(id);
  if (r?.child) kill(r.child);
  if (r) for (const p of r.pending.values()) p.reject(new Error('The tool server was stopped.'));
  changed();
}
function startAll() { if (prefs().on) for (const s of prefs().servers) if (s.enabled !== false) start(s).catch(() => {}); }
/** Starts every running server again (after Internet access changed, so each gets the right settings). */
function restartRunning() {
  stopAll();
  startAll(); // those that may run now: all of them with Internet access on, else the "Run while offline" ones
}
function stopAll() { for (const id of [...running.keys()]) stop(id); }

/** A tool's name for the model: letters, digits, _ and - only, 64 at most, unique per server. */
const toolKey = (srv, tool) => `${srv.name.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 20)}__${tool.replace(/[^A-Za-z0-9_-]+/g, '_')}`.slice(0, 64);

/**
 * Stop in the chat: every tool call still running is told to stop (the protocol's cancel message)
 * and is no longer waited for, so a tool never keeps working after the user pressed Stop.
 */
function cancelCalls() {
  for (const r of running.values()) {
    for (const [id, p] of [...(r.pending || new Map()).entries()]) {
      if (p.method !== 'tools/call') continue;
      try { r.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'Stopped by the user.' } })}\n`); } catch { /* gone */ }
      r.pending.delete(id);
      p.reject(new Error('Stopped by the user.'));
    }
  }
  return true;
}

/** The tools the model may ask for now, in the chat API's format. */
function tools() {
  if (!prefs().on) return [];
  const out = [];
  const used = new Set();
  for (const srv of prefs().servers) {
    const r = running.get(srv.id);
    if (!r || r.state !== 'ready' || srv.enabled === false || offlineBlocked(srv)) continue;
    for (const t of r.tools) {
      let key = toolKey(srv, t.name);
      for (let n = 2; used.has(key); n++) key = `${toolKey(srv, t.name).slice(0, 60)}_${n}`;
      used.add(key);
      out.push({
        key, server: srv.id, serverName: srv.name, tool: t.name,
        spec: { type: 'function', function: { name: key, description: String(t.description || '').slice(0, 1024),
          parameters: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} } } },
      });
    }
  }
  return out;
}

const allowedIn = (chatId) => (Array.isArray(prefs().allowed[chatId]) ? prefs().allowed[chatId] : []);
function alwaysAllowed(chatId, key) {
  const t = tools().find((x) => x.key === key);
  return !!chatId && !!t && allowedIn(chatId).includes(`${t.server}/${t.tool}`);
}

/**
 * Runs the tool `key` with `args` for chat `chatId`, after the user's answer in that chat:
 * 'once', 'always' (remembered for this tool in this chat) or an earlier "Always allow".
 * Returns { ok, text }: the tool's answer as text for the model.
 */
async function call(chatId, key, args, answer) {
  if (!prefs().on) throw new Error('Tools are turned off.');
  const t = tools().find((x) => x.key === key);
  if (!t) return { ok: false, text: `There is no tool named ${key} right now.` };
  const owner = prefs().servers.find((s) => s.id === t.server);
  if (owner && offlineBlocked(owner)) return { ok: false, text: 'Turn on Internet access to use this tool.' };
  if (answer !== 'once' && answer !== 'always' && !alwaysAllowed(chatId, key)) throw new Error('Not allowed in this chat.');
  if (answer === 'always' && chatId && !alwaysAllowed(chatId, key)) {
    const p = prefs();
    save({ allowed: { ...p.allowed, [chatId]: [...allowedIn(chatId), `${t.server}/${t.tool}`] } });
  }
  const r = running.get(t.server);
  try {
    const res = await request(r, 'tools/call', { name: t.tool, arguments: args && typeof args === 'object' ? args : {} }, CALL_LIMIT_MS);
    const parts = (res?.content || []).map((c) => (c?.type === 'text' ? String(c.text) : c?.type ? `[${c.type} content not shown]` : '')).filter(Boolean);
    if (res?.structuredContent && !parts.length) parts.push(JSON.stringify(res.structuredContent));
    const text = parts.join('\n').slice(0, MAX_RESULT) || '(no answer)';
    return offlineNote({ ok: !res?.isError, text });
  } catch (e) {
    return offlineNote({ ok: false, text: `The tool failed: ${e.message}` });
  }
}

/**
 * A tool that failed to reach the internet while Internet access is off gets a clear note (for the
 * user and the model) instead of a bare network error.
 */
function offlineNote(res) {
  if (settings.internetAccess() || res.ok !== false || !runtimes.NET_ERROR.test(res.text)) return res; // only a failure
  return { ok: false, text: `${runtimes.OFFLINE_CALL}\n\n${res.text}` };
}

/** Forgets "Always allow" for one chat (a deleted chat). */
function forget(chatId) {
  const p = prefs();
  const allowed = { ...p.allowed };
  delete allowed[chatId];
  save({ allowed });
  return true;
}

module.exports = {
  status, add, remove, set, toJson, fromJson, startAll, stopAll, restartRunning, tools, call, cancelCalls, alwaysAllowed, forget, splitArgs, launch,
  setAnswerForTest: (fn) => { if (process.env.LMZH_SELFTEST) answerForTest = fn; },
  onChange: (fn) => { emit = fn; },
};
