// Tools through MCP (the open Model Context Protocol): programs on this PC ("MCP servers") that offer
// tools the model can ask to use, such as searching a notes folder or a calendar. LMZH starts each
// server the user added as its own program and talks to it over its input and output (JSON-RPC, one
// message per line). Nothing runs until the user adds a server, and every single tool use is asked
// in the chat first (Allow this once / Always allow this tool in this chat / Don't allow).
// A server is a separate program: LMZH's Internet lock covers LMZH itself, not what another
// program does, so the Settings page says so next to every server.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const settings = require('./settings.cjs');
const scanner = require('./scanner.cjs');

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

function view(srv) {
  const r = running.get(srv.id);
  return {
    id: srv.id, name: srv.name, command: srv.command, args: srv.args, enabled: srv.enabled !== false,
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
async function add({ name, command, args }, win = null) {
  const n = String(name || '').trim().slice(0, 40);
  const c = String(command || '').trim();
  if (!n || !c) throw new Error('Give the tool server a name and the program that starts it.');
  if (/[\r\n]/.test(c)) throw new Error('The program must be one line.');
  const srv = { id: crypto.randomUUID(), name: n, command: c, args: Array.isArray(args) ? args.map(String) : splitArgs(args), enabled: true };
  // NVIDIA skill scanner checks how it starts before it ever runs, then the tools it offers.
  if (!(await scanServer(win, srv, null, `the tool server "${n}"`))) return { ...status(), cancelled: true };
  save({ servers: [...prefs().servers, srv] });
  if (prefs().on) {
    await start(srv);
    const r = running.get(srv.id);
    if (r && r.state === 'ready' && r.tools.length && !(await scanServer(win, srv, r.tools, `the tools of "${n}"`))) return remove(srv.id);
  }
  return status();
}

function remove(id) {
  stop(id);
  const p = prefs();
  const allowed = {};
  for (const [chat, keys] of Object.entries(p.allowed)) allowed[chat] = (keys || []).filter((k) => !k.startsWith(`${id}/`));
  save({ servers: p.servers.filter((s) => s.id !== id), allowed });
  return status();
}

function set(patch) {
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
  return status();
}

/**
 * Windows runs .cmd and .bat programs (npx, uvx and most installed tools) through cmd.exe; each
 * argument is quoted so that its text is never read as another command.
 */
function launch(command, args) {
  const env = { ...process.env };
  const needsCmd = process.platform === 'win32' && (/\.(cmd|bat)$/i.test(command) || (!path.extname(command) && !fs.existsSync(command)));
  if (!needsCmd) return spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  // Inside quotes cmd.exe reads & | < > ^ as plain text; " and % are the two it would still act on.
  for (const a of [command, ...args]) if (/["%\r\n]/.test(String(a))) throw new Error('The program and its arguments cannot contain " or % or line breaks.');
  const q = (a) => `"${a}"`;
  return spawn('cmd.exe', ['/d', '/s', '/c', `"${[q(command), ...args.map(q)].join(' ')}"`],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env, windowsVerbatimArguments: true });
}

function request(r, method, params, ms) {
  return new Promise((resolve, reject) => {
    const id = r.nextId++;
    const timer = setTimeout(() => { r.pending.delete(id); reject(new Error(`The tool server did not answer within ${Math.round(ms / 1000)} s.`)); }, ms);
    r.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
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
    listTools(r).then(changed).catch(() => {});
  }
}

async function listTools(r) {
  const tools = [];
  let cursor;
  for (let page = 0; page < 10; page++) {
    const res = await request(r, 'tools/list', cursor ? { cursor } : {}, START_LIMIT_MS);
    for (const t of res?.tools || []) if (t && typeof t.name === 'string') tools.push(t);
    cursor = res?.nextCursor;
    if (!cursor) break;
  }
  r.tools = tools.slice(0, 100);
}

/** Starts one server and reads its tools. */
async function start(srv) {
  if (running.has(srv.id) && running.get(srv.id).state !== 'error') return;
  stop(srv.id);
  let child;
  try { child = launch(srv.command, srv.args || []); } catch (e) {
    running.set(srv.id, { state: 'error', error: e.message, tools: [], pending: new Map() });
    changed();
    return;
  }
  const r = { child, state: 'starting', error: '', tools: [], pending: new Map(), nextId: 1, buf: '', stderr: '' };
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
  child.on('exit', (code) => fail(`The tool server stopped (code ${code}). ${r.stderr.trim().split(/\r?\n/).pop() || ''}`.trim()));
  try {
    await request(r, 'initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'LMZH', version: '0.1.0' } }, START_LIMIT_MS);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    await listTools(r);
    if (running.get(srv.id) === r) { r.state = 'ready'; changed(); }
  } catch (e) {
    fail(e.message);
    try { child.kill(); } catch { /* gone */ }
  }
}

function stop(id) {
  const r = running.get(id);
  running.delete(id);
  if (r?.child) { try { r.child.stdin.end(); r.child.kill(); } catch { /* gone */ } }
  if (r) for (const p of r.pending.values()) p.reject(new Error('The tool server was stopped.'));
  changed();
}
function startAll() { if (prefs().on) for (const s of prefs().servers) if (s.enabled !== false) start(s); }
function stopAll() { for (const id of [...running.keys()]) stop(id); }

/** A tool's name for the model: letters, digits, _ and - only, 64 at most, unique per server. */
const toolKey = (srv, tool) => `${srv.name.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 20)}__${tool.replace(/[^A-Za-z0-9_-]+/g, '_')}`.slice(0, 64);

/** The tools the model may ask for now, in the chat API's format. */
function tools() {
  if (!prefs().on) return [];
  const out = [];
  for (const srv of prefs().servers) {
    const r = running.get(srv.id);
    if (!r || r.state !== 'ready' || srv.enabled === false) continue;
    for (const t of r.tools) {
      out.push({
        key: toolKey(srv, t.name), server: srv.id, serverName: srv.name, tool: t.name,
        spec: { type: 'function', function: { name: toolKey(srv, t.name), description: String(t.description || '').slice(0, 1024),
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
    return { ok: !res?.isError, text: parts.join('\n').slice(0, MAX_RESULT) || '(no answer)' };
  } catch (e) {
    return { ok: false, text: `The tool failed: ${e.message}` };
  }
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
  status, add, remove, set, startAll, stopAll, tools, call, alwaysAllowed, forget, splitArgs,
  onChange: (fn) => { emit = fn; },
};
