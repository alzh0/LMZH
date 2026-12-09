// The engine: one llama-server child process on this PC only (127.0.0.1), with a private
// key made fresh each start. Offline rule: it gets no flag that can reach the internet (no -hf,
// no model URLs, its own web UI and MCP proxy off). One model is loaded at a time.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fit = require('./fit.cjs');

const SERVER = path.join(require('./paths.cjs').binDir(), 'llama', 'llama-server.exe');
const LOAD_LIMIT_MS = 300000;
const STOP_LIMIT_MS = 8000;

let child = null;
let logFile = '';
let loadToken = 0;
const IDLE = { status: 'idle', phase: '', model: '', file: '', gpuLayers: 0, context: 0, port: 0, key: '', error: '', plan: null, risk: null, load: null };
const RAM_MARGIN_MB = 2048; // system memory kept free so Windows and other programs stay responsive
let state = { ...IDLE };
const listeners = new Set();

function set(patch) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn(state);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

/** The engine's own words for why it failed, from the end of its log. */
function reasonFromLog() {
  try {
    const lines = fs.readFileSync(logFile, 'utf8').trim().split(/\r?\n/).slice(-60);
    const bad = lines.filter((l) => /out of memory|failed|error|unable|cannot/i.test(l)).slice(-2);
    const text = bad.map((l) => l.replace(/^[\d.]+\s+\w\s+/, '').trim()).join(' / ');
    if (/out of memory|cudaMalloc/i.test(text)) return 'Not enough graphics memory. Try fewer GPU layers or a shorter context.';
    if (/unknown model architecture|unknown architecture/i.test(text)) return 'This llama.cpp build does not know this kind of model yet, so it cannot load it.';
    if (/failed to read magic|invalid magic|not a gguf|failed to load model|error loading model/i.test(text)) return 'This file could not be opened as a model. It may be incomplete (still downloading) or damaged.';
    return text ? `The engine said: ${text.slice(0, 300)}` : '';
  } catch { return ''; }
}

async function waitHealthy(port, key, token, deadline) {
  while (Date.now() < deadline) {
    if (token !== loadToken) throw new Error('cancelled');
    if (!child) throw new Error(reasonFromLog() || 'The engine stopped while loading. See logs/engine.log.');
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Authorization: `Bearer ${key}` } });
      if (r.ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('The model did not finish loading within 5 minutes.');
}

/** Stops the engine and waits until it has really exited (its memory is free again). */
function unload() {
  loadToken++;
  const c = child;
  child = null;
  set({ ...IDLE });
  if (!c) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, STOP_LIMIT_MS);
    c.once('exit', () => { clearTimeout(t); resolve(); });
    c.kill();
  });
}

/** The engine arguments for the model's memory settings: the plan's, or the user's own. */
function memoryArgs(model, plan) {
  if (plan) return [...plan.args, ...fit.memoryFlags(model), '--fit', 'off'];
  const a = ['-c', String(model.context), '-ngl', String(model.gpuLayers)];
  if (model.cpuMoe > 0) a.push('--n-cpu-moe', String(model.cpuMoe));
  return [...a, ...fit.memoryFlags(model), '--fit', 'off'];
}

/**
 * System memory free for a model, in MB: what is free now plus what the loaded model holds,
 * since loading another model unloads it first (so the running model is not judged too big).
 */
function freeForModelsMB() {
  const own = state.status === 'ready' && state.plan ? state.plan.hostMB || 0 : 0;
  return Math.round(os.freemem() / 1048576) + own;
}

/** Would this need more system memory than is free? Then the PC could freeze or crawl. */
function ramRisk(hostMB, freeMB = Math.round(os.freemem() / 1048576)) {
  return hostMB > freeMB - RAM_MARGIN_MB ? { needMB: hostMB, freeMB } : null;
}

/**
 * Loads `model` = { name, file, mode, gpuLayers, cpuMoe, context, kvCache, flashAttn },
 * replacing any loaded model. In 'auto' mode llama.cpp's planner picks the split first.
 * If the model would need more system memory than is free, it stops with status 'risky'
 * (nothing started) unless `force` is set.
 */
async function load(logDir, model, force = false) {
  await unload();
  const token = ++loadToken;
  if (!fs.existsSync(SERVER)) { set({ status: 'error', error: 'The llama.cpp engine is missing (bin/llama).' }); return state; }
  if (!fs.existsSync(model.file)) { set({ status: 'error', model: model.name, error: `Model file not found: ${model.file}` }); return state; }

  set({ status: 'loading', phase: 'planning', model: model.name, file: model.file, gpuLayers: model.gpuLayers,
    context: model.context, error: '', plan: null, risk: null, load: model });
  let plan = null;
  if (model.mode !== 'manual') {
    try { plan = await fit.plan(logDir, model); } catch (e) {
      if (token === loadToken) set({ status: 'error', phase: '', error: e.message });
      return state;
    }
    if (token !== loadToken) return state;
  }
  const hostMB = plan ? plan.hostMB : 0;
  const risk = ramRisk(hostMB);
  if (risk && !force) { set({ status: 'risky', phase: '', plan, risk }); return state; }

  const port = await freePort();
  const key = crypto.randomBytes(24).toString('hex');
  set({ phase: 'loading', port, key, plan, risk,
    gpuLayers: plan ? plan.gpuLayers : model.gpuLayers });
  fs.mkdirSync(logDir, { recursive: true });
  logFile = path.join(logDir, 'engine.log');
  const log = fs.openSync(logFile, 'w');

  const c = spawn(SERVER, [
    '-m', model.file, '--host', '127.0.0.1', '--port', String(port), '--api-key', key,
    ...memoryArgs(model, plan), '--parallel', '1',
    '--no-ui', '--no-ui-mcp-proxy',
  ], { windowsHide: true, stdio: ['ignore', log, log] });
  child = c;
  c.on('exit', (code) => {
    fs.closeSync(log);
    if (child !== c) return; // unloaded on purpose
    child = null;
    if (state.status === 'ready') set({ status: 'error', error: reasonFromLog() || `The engine stopped (code ${code}).` });
  });

  try {
    await waitHealthy(port, key, token, Date.now() + LOAD_LIMIT_MS);
    if (token === loadToken) set({ status: 'ready', phase: '' });
  } catch (e) {
    if (token !== loadToken) return state; // another load or an unload took over
    const msg = e.message;
    await unload();
    set({ status: 'error', model: model.name, file: model.file, error: msg });
  }
  return state;
}

/**
 * After a reply was stopped: makes sure the engine really stopped writing. It asks the engine
 * (its /slots list) for up to 3 seconds; if a slot is still busy, the engine is restarted with
 * the same model and settings, which ends the work for certain.
 */
async function ensureStopped(logDir, limitMs = 3000, wrote = true, othersBusy = () => false) {
  if (state.status !== 'ready' || !child) return { stopped: true };
  const end = Date.now() + limitMs;
  let first = null; // the task ids busy at the first look: the stopped reply is one of them
  while (Date.now() < end) {
    try {
      const r = await fetch(`http://127.0.0.1:${state.port}/slots`, { headers: { Authorization: `Bearer ${state.key}` } });
      if (!r.ok) return { stopped: true, checked: false };
      const busy = (await r.json()).filter((s) => s.is_processing).map((s) => s.id_task);
      if (first === null) first = busy;
      // Done when none of those tasks runs any more (a newer task is another request, not ours).
      if (!busy.some((t) => first.includes(t))) return { stopped: true, checked: true };
    } catch { return { stopped: true, checked: false }; }
    await new Promise((res) => setTimeout(res, 250));
  }
  // The stopped reply had not written anything yet while another program is using the Local server:
  // the busy task may be that program's (it may have been ahead in the queue). Never cut it off.
  if (!wrote && othersBusy()) return { stopped: true, checked: true, shared: true };
  // Restarted with the same model and settings. It was running a moment ago, so it is loaded again
  // as it was (no new memory check while Windows is still taking back the old process's memory).
  const again = { name: state.model, file: state.file, ...state.load };
  await load(logDir, again, true);
  return { stopped: true, restarted: true };
}

module.exports = {
  load, unload, ensureStopped, memoryArgs, ramRisk, freeForModelsMB,
  /** Self-test only: shows the freeze warning for `model` without loading anything. */
  testRisk: (model, risk) => set({ ...IDLE, status: 'risky', model: model.name, file: model.file, risk }),
  stop: () => { if (child) { loadToken++; child.kill(); child = null; } },
  status: () => state,
  onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
