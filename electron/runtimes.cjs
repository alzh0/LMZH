// LMZH's own Node.js, Python and uv for tool servers (bin/node, bin/python, bin/uv). A tool server
// that starts with node, npx, npm, python, python3, py, uv or uvx runs with these by default, so it
// is a program inside LMZH's folders: while Internet access is off, Windows Firewall's offline rules
// block it too. uv keeps the Python tools and the Pythons it installs in LMZH's data folder
// (tools\), which the rules cover as well. The user can choose "Use my PC's own Node/Python" for one
// tool; that tool is then only asked to stay offline (no proxy, npm, pip and uv offline), not blocked.
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths.cjs');

// The program names a tool server may start with, and which of LMZH's programs runs them.
const KIND = { node: 'node', npx: 'node', npm: 'node', python: 'python', python3: 'python', py: 'python', uv: 'uv', uvx: 'uv' };

// Settings from the PC that would make LMZH's programs load the PC's code or packages (or use the
// PC's Python through uv): never passed to them.
const DROP = /^(NODE_OPTIONS|NODE_PATH|NPM_CONFIG_CACHE|PLAYWRIGHT_BROWSERS_PATH|PUPPETEER_CACHE_DIR|PYTHONPATH|PYTHONHOME|PYTHONSTARTUP|PYTHONUSERBASE|PYTHONEXECUTABLE|VIRTUAL_ENV|CONDA_PREFIX|CONDA_DEFAULT_ENV|UV_PYTHON|UV_SYSTEM_PYTHON|UV_PYTHON_INSTALL_DIR|UV_PYTHON_PREFERENCE|UV_CACHE_DIR|UV_TOOL_DIR|UV_TOOL_BIN_DIR|UV_PROJECT_ENVIRONMENT)$/i;

/** Where LMZH's own programs are, or null for one that is not shipped (Linux, a project copy without them). */
function installed() {
  const bin = paths.binDir();
  const has = (...f) => f.every((x) => { try { return fs.statSync(x).isFile(); } catch { return false; } });
  const nodeDir = path.join(bin, 'node');
  const node = {
    dir: nodeDir, exe: path.join(nodeDir, 'node.exe'),
    npm: path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    npx: path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npx-cli.js'),
  };
  const pyDir = path.join(bin, 'python');
  const python = { dir: pyDir, exe: path.join(pyDir, 'python.exe') };
  const uvDir = path.join(bin, 'uv');
  const uv = { dir: uvDir, exe: path.join(uvDir, 'uv.exe'), uvx: path.join(uvDir, 'uvx.exe') };
  const win = process.platform === 'win32';
  return {
    node: win && has(node.exe, node.npm, node.npx) ? node : null,
    python: win && has(python.exe) ? python : null,
    uv: win && has(uv.exe, uv.uvx) ? uv : null,
  };
}

/**
 * Where uv and npm keep what they install for tools (and Playwright its browsers): inside LMZH's data
 * folder, which the firewall rules cover.
 */
function uvEnv() {
  const t = path.join(paths.dataDir(), 'tools');
  return {
    npm_config_cache: path.join(t, 'npm-cache'), PLAYWRIGHT_BROWSERS_PATH: path.join(t, 'ms-playwright'),
    PUPPETEER_CACHE_DIR: path.join(t, 'puppeteer'),
    UV_PYTHON_INSTALL_DIR: path.join(t, 'python'), UV_CACHE_DIR: path.join(t, 'uv-cache'),
    UV_TOOL_DIR: path.join(t, 'uv-tools'), UV_TOOL_BIN_DIR: path.join(t, 'uv-bin'),
    UV_PYTHON_PREFERENCE: 'only-managed', // never the PC's own Python
  };
}

/** The bare program name as typed (npx, NPX.cmd, "python3.exe") or '' for a path or another program. */
function nameOf(command) {
  let c = String(command || '').trim();
  if (/^"[^"]*"$/.test(c)) c = c.slice(1, -1).trim(); // typed with quotes around it
  if (!c || /[\\/:\s]/.test(c)) return ''; // a path names the user's own program
  const n = c.toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
  return KIND[n] ? n : '';
}

/** node, python or uv for a program name, or '' for anything else. */
function kindOf(command) { return KIND[nameOf(command)] || ''; }

/** A program typed together with its arguments ("npx -y server"): they belong in the Arguments box. */
function argsInProgram(command) {
  return /^"?(node|npx|npm|python3?|py|uvx?)(\.(exe|cmd|bat))?"?\s+\S/i.test(String(command || '').trim());
}

/**
 * How to start a tool server: { command, args, env, runtime, kind }. runtime is 'lmzh' when it runs
 * with LMZH's own Node, Python or uv, 'own' when it runs a program from the user's PC. `env` is the
 * PC's environment (without what would load the PC's code into LMZH's programs) plus `extra` (the
 * offline settings), with LMZH's programs first on PATH, so whatever the tool starts itself (node,
 * npx, python, uvx) is LMZH's too.
 */
function plan(srv, baseEnv = process.env, have = installed(), extra = {}) {
  const typed = String(srv.command || '').trim();
  const args = (srv.args || []).map(String);
  const name = nameOf(typed);
  const kind = KIND[name] || '';
  const rt = kind && have[kind];
  if (!rt || srv.ownRuntime === true) return { command: typed, args, env: { ...baseEnv, ...extra }, runtime: 'own', kind };
  // Windows names it Path; other spellings are folded into one entry so there is no second PATH.
  const env = {};
  let oldPath = '';
  for (const [k, v] of Object.entries(baseEnv)) {
    if (k.toLowerCase() === 'path') oldPath = oldPath || v;
    else if (!DROP.test(k)) env[k] = v;
  }
  Object.assign(env, uvEnv(), { PYTHONNOUSERSITE: '1' }, extra);
  const dirs = [have.node && have.node.dir, have.python && have.python.dir, have.uv && have.uv.dir].filter(Boolean);
  env.Path = [...dirs, oldPath].filter(Boolean).join(path.delimiter);
  const how = (command, a) => ({ command, args: a, env, runtime: 'lmzh', kind });
  if (kind === 'node') return how(rt.exe, [...(name === 'npx' ? [rt.npx] : name === 'npm' ? [rt.npm] : []), ...args]);
  if (kind === 'uv') return how(name === 'uvx' ? rt.uvx : rt.exe, args);
  // "py -3", "py -3.12" or "py -V:3.12" picks a Python version in the Windows launcher: LMZH has one.
  return how(rt.exe, name === 'py' && /^-(\d|V:)/.test(args[0] || '') ? args.slice(1) : args);
}

/** Starts by downloading its parts (npx, uvx, npm exec, uv tool run, pipx run): needs Internet access the first time. */
function downloadsItself(srv) {
  const n = nameOf(srv.command);
  const a = (srv.args || []).map((x) => String(x).toLowerCase());
  const bare = String(srv.command || '').trim().toLowerCase().replace(/^"|"$/g, '').replace(/\.(exe|cmd|bat)$/, '');
  return n === 'npx' || n === 'uvx' || bare === 'pipx' || bare === 'bunx'
    || (n === 'npm' && (a[0] === 'exec' || a[0] === 'x')) || (n === 'uv' && a[0] === 'tool' && a[1] === 'run');
}

// Words that suggest a tool works with websites or online services.
const ONLINE = /\b(web|internet|online|websites?|urls?|https?|browser|browse|github|gitlab|slack|discord|notion|google|gmail|weather|news|brave|tavily|exa|perplexity|wikipedia|api key)\b/i;

/** Whether a tool server seems to need the internet to work at all (from its name, how it starts and its tools). */
function seemsOnline(srv, tools = []) {
  const text = [srv.name, srv.command, ...(srv.args || []), ...tools.map((t) => `${t.name} ${t.description || ''}`)].join(' ').replace(/[_-]/g, ' ');
  return ONLINE.test(text);
}

// What a program says when it could not reach the internet (DNS, refused, the closed proxy, the
// firewall's "forbidden by its access permissions", uv and npm offline).
const NET_ERROR = /\b(ENOTFOUND|EAI_AGAIN|ENOTCACHED|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH)\b|getaddrinfo|fetch failed|socket hang up|127\.0\.0\.1:9\b|ProxyError|Cannot connect to proxy|tunneling socket could not be established|Max retries exceeded|Failed to establish a new connection|Name or service not known|Temporary failure in name resolution|WinError 1001[03]\b|WinError 10051\b|forbidden by its access permissions|Network connectivity is disabled/i;

const DOWNLOAD_NOTE = 'This tool needs to download its parts once. Turn on Internet access to install it; after that it works offline.';
/** The note for a tool that tried to reach the internet while Internet access is off. */
const OFFLINE_CALL = 'This tool could not reach the internet: Internet access is off in LMZH. Turn it on (Settings, Privacy) to use this tool online.';

/**
 * A hint for a tool server that stopped or failed: { srv, kind, runtime, text, online } (online is
 * the Internet access switch). Only says what fits: an internet note only while offline, the Python
 * note only for LMZH's own Python.
 */
function hint({ srv = {}, kind = '', runtime = 'own', text = '', online = false }) {
  const s = String(text || '');
  if (!online && NET_ERROR.test(s)) return downloadsItself(srv) ? DOWNLOAD_NOTE : OFFLINE_CALL;
  if (runtime === 'lmzh' && kind === 'python' && /ModuleNotFoundError|No module named/.test(s)) {
    return "LMZH's Python does not have the packages this tool needs. Start it with uvx instead (LMZH's uv installs them while Internet access is on), or choose \"Use my PC's own Node/Python\" (your PC's Python is not blocked by Windows Firewall).";
  }
  return '';
}

module.exports = { installed, kindOf, nameOf, argsInProgram, plan, uvEnv, downloadsItself, seemsOnline, hint, NET_ERROR, DOWNLOAD_NOTE, OFFLINE_CALL, KIND };
