// The engine: a llama-server child process on this PC only (127.0.0.1), with a private key made
// fresh each start. Offline rule: it gets no flag that can reach the internet (no -hf, no model
// URLs, its own web UI and MCP proxy off). Each loaded model has its own engine (createEngine);
// this module is the main one, the model chats use. Extra models kept loaded alongside live in
// slots.cjs and can take the main place at once (swap).
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fit = require('./fit.cjs');
const drafts = require('./drafts.cjs');

const engines = require('./engines.cjs');
const LOAD_LIMIT_MS = 300000;
const STOP_LIMIT_MS = 8000;

const RAM_MARGIN_MB = 2048; // system memory kept free so Windows and other programs stay responsive

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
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
 * Would this need more system memory than is free? Then the PC could freeze or crawl. `marginMB` is
 * the memory kept free (Settings › Models › Memory safety check); null turns the check off.
 */
function ramRisk(hostMB, freeMB = Math.round(os.freemem() / 1048576), marginMB = RAM_MARGIN_MB) {
  if (marginMB === null) return null;
  const margin = Number.isFinite(marginMB) && marginMB >= 0 ? marginMB : RAM_MARGIN_MB;
  return hostMB > freeMB - margin ? { needMB: hostMB, freeMB } : null;
}

/** The engine arguments for an embedding model with context `ctx`. */
function embeddingArgs(ctx) {
  const n = String(Math.max(512, Math.min(8192, Number(ctx) || 2048)));
  return ['--embeddings', '--batch-size', n, '--ubatch-size', n];
}

/** True when a memory plan puts part of the model in system memory. */
function spills(plan, layers) {
  if (plan.splitLayers > 0) return true;
  return plan.gpuLayers >= 0 && layers > 0 && plan.gpuLayers < layers;
}

/** One engine: its own process, port, key, state and listeners. */
function createEngine(logName = 'engine.log') {
  let child = null;
  let logFile = '';
  let loadToken = 0;
  let startError = ''; // why the last engine program could not start (shown instead of a general message)
  const IDLE = { status: 'idle', phase: '', model: '', file: '', gpuLayers: 0, context: 0, port: 0, key: '', error: '', plan: null, risk: null, load: null, needsSpill: false, contextLowered: 0, idleUnloaded: null, vision: false, embedding: false };
  let state = { ...IDLE };
  const listeners = new Set();

  function set(patch) {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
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
      if (!child) throw new Error(startError || reasonFromLog() || 'The engine stopped while loading. See logs/engine.log.');
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(3000) });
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
      let t = setTimeout(() => {
        // Still running: ended by force (with what it started), then a short wait for it to go.
        if (process.platform === 'win32' && c.pid) require('node:child_process').execFile(require('./sysprog.cjs').sysProgram('taskkill'), ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }, () => {});
        else { try { c.kill('SIGKILL'); } catch { /* gone */ } }
        t = setTimeout(resolve, 4000);
      }, STOP_LIMIT_MS);
      c.once('exit', () => { clearTimeout(t); resolve(); });
      c.kill();
    });
  }


  /**
   * System memory free for a model, in MB: what is free now plus what the loaded model holds,
   * since loading another model unloads it first (so the running model is not judged too big).
   */
  function freeForModelsMB() {
    const own = state.status === 'ready' && state.plan ? state.plan.hostMB || 0 : 0;
    return Math.round(os.freemem() / 1048576) + own;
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
    startError = '';
    await engines.refresh();
    if (token !== loadToken) return state; // another load or an unload took over
    const SERVER = engines.server();
    if (!fs.existsSync(SERVER)) { set({ status: 'error', error: 'The llama.cpp engine is missing.' }); return state; }
    if (!fs.existsSync(model.file)) { set({ status: 'error', model: model.name, error: `Model file not found: ${model.file}` }); return state; }
    // A format the engine cannot read: say so plainly instead of starting the planner, which would fail.
    if (model.unsupported) { set({ status: 'error', phase: '', model: model.name, file: model.file, error: model.unsupported }); return state; }

    set({ status: 'loading', phase: 'planning', model: model.name, file: model.file, gpuLayers: model.gpuLayers,
      context: model.context, error: '', plan: null, risk: null, load: model, needsSpill: false, contextLowered: 0,
      vision: !!(model.mmproj && fs.existsSync(model.mmproj)), embedding: !!model.embedding });
    let plan = null;
    if (model.mode !== 'manual') {
      try { plan = await fit.plan(logDir, model); } catch (e) {
        if (token === loadToken) set({ status: 'error', phase: '', error: e.message });
        return state;
      }
      if (token !== loadToken) return state;
    }
    // "Allow spilling to RAM" off (the default): nothing goes to system memory. A model that would
    // spill is planned again with shorter contexts; if even the shortest spills, it is not loaded.
    // (Manual mode keeps the user's own split; the processor-only engine uses system memory by design.)
    if (plan && model.spill === false && engines.using() !== 'cpu' && spills(plan, model.layers)) {
      let ctx = model.context;
      let fitted = null;
      while (ctx > 2048 && !fitted) {
        ctx = Math.max(2048, Math.floor(ctx / 2));
        let next = null;
        try { next = await fit.plan(logDir, { ...model, context: ctx }); } catch { break; }
        if (token !== loadToken) return state;
        if (!spills(next, model.layers)) fitted = next;
      }
      if (!fitted) {
        set({ status: 'error', phase: '', needsSpill: true, plan,
          error: 'This model does not fit in graphics memory. Turn on "Allow spilling to RAM" to run it partly from system memory (much slower), or choose a smaller model.' });
        return state;
      }
      plan = fitted;
      model = { ...model, context: ctx };
      set({ context: ctx, contextLowered: ctx });
    }
    const hostMB = plan ? plan.hostMB : 0;
    const risk = ramRisk(hostMB, undefined, model.ramMarginMB === undefined ? RAM_MARGIN_MB : model.ramMarginMB);
    if (risk && !force) { set({ status: 'risky', phase: '', plan, risk }); return state; }

    let port;
    try { port = await freePort(); } catch (e) {
      if (token === loadToken) set({ status: 'error', phase: '', error: `No free port on this PC for the engine: ${e.message}` });
      return state;
    }
    if (token !== loadToken) return state;
    const key = crypto.randomBytes(24).toString('hex');
    set({ phase: 'loading', port, key, plan, risk,
      gpuLayers: plan ? plan.gpuLayers : model.gpuLayers });
    let log;
    try {
      fs.mkdirSync(logDir, { recursive: true });
      logFile = path.join(logDir, logName);
      log = fs.openSync(logFile, 'w');
    } catch (e) {
      set({ status: 'error', phase: '', error: `LMZH could not write its log file: ${e.message}` });
      return state;
    }

    let c;
    try { c = spawn(SERVER, [
      // The key goes in the environment (not the command line, which other programs can read).
      '-m', model.file, '--host', '127.0.0.1', '--port', String(port), '--offline',
      ...memoryArgs(model, plan), '--parallel', '1',
      '--no-ui', '--no-ui-mcp-proxy',
      '--alias', model.name || path.basename(model.file), // its name in answers (never the file's path)
      // The picture add-on next to the model: it can see images.
      ...(model.mmproj && fs.existsSync(model.mmproj) ? ['--mmproj', model.mmproj] : []),
      // A draft model guesses ahead and this model checks the guesses: the same answers, written faster.
      ...(model.draft && fs.existsSync(model.draft) ? drafts.draftArgs(model) : []),
      // An embedding model (it turns text into numbers for search): the engine serves /v1/embeddings,
      // and a whole text up to the context length fits in one batch (embedding models read it at once).
      ...(model.embedding ? embeddingArgs(model.context) : []),
      // The engine log level (Settings › Models › Engines; the engine's default unless changed).
      // Only the two known forms pass, so nothing else can ever reach the engine's command line this way.
      ...(Array.isArray(model.logArgs) && model.logArgs.length === 2 && model.logArgs[0] === '-lv' && ['1', '4'].includes(model.logArgs[1]) ? model.logArgs : []),
    ], { windowsHide: true, stdio: ['ignore', log, log], env: engines.childEnv({ LLAMA_API_KEY: key }) }); } catch (e) {
      try { fs.closeSync(log); } catch { /* already closed */ }
      set({ status: 'error', phase: '', error: `The engine could not start: ${e.message}` });
      return state;
    }
    child = c;
    const orphans = require('./orphans.cjs');
    orphans.record(c.pid); // ended at the next start if LMZH itself ends without closing it
    let logClosed = false;
    const closeLog = () => { if (!logClosed) { logClosed = true; try { fs.closeSync(log); } catch { /* already closed */ } } };
    // A blocked or missing program (antivirus, permissions) reports here instead of crashing LMZH.
    c.on('error', (e) => {
      closeLog();
      if (child !== c) return;
      child = null;
      startError = `The engine could not start: ${e.message}`;
      if (token === loadToken) set({ status: 'error', phase: '', error: startError });
    });
    c.on('exit', (code) => {
      orphans.forget(c.pid);
      closeLog();
      if (child !== c) return; // unloaded on purpose
      child = null;
      if (state.status === 'ready') set({ status: 'error', error: reasonFromLog() || `The engine stopped (code ${code}).` });
    });

    try {
      await waitHealthy(port, key, token, Date.now() + LOAD_LIMIT_MS);
      if (token === loadToken) set({ status: 'ready', phase: '' });
    } catch (e) {
      if (token !== loadToken) { // another load or an unload took over: never leave this one running
        if (child !== c) c.kill();
        return state;
      }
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
        const r = await fetch(`http://127.0.0.1:${state.port}/slots`, { headers: { Authorization: `Bearer ${state.key}` }, signal: AbortSignal.timeout(1500) });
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

  return {
    load, unload, ensureStopped, freeForModelsMB,
    /** Self-test only: shows the freeze warning for `model` without loading anything. */
    testRisk: (model, risk) => set({ ...IDLE, status: 'risky', model: model.name, file: model.file, risk }),
    stop: () => { loadToken++; if (child) { child.kill(); child = null; } set({ ...IDLE }); },
    status: () => state,
    /** After an auto-unload: which model it was, so the next message loads it again. */
    markIdleUnloaded: (was) => { if (state.status === 'idle') set({ idleUnloaded: was }); },
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    /** The memory plan's system-memory share while it runs (MB). */
    hostMB: () => (state.status === 'ready' && state.plan ? state.plan.hostMB || 0 : 0),
  };
}

// The main engine: whichever instance holds the main place. Everyone asks this one; swapping
// with an extra model (slots.cjs) moves the main place without loading anything.
let current = createEngine('engine.log');
const mainListeners = new Set();
const hooked = new WeakSet();
function hook(inst) {
  if (hooked.has(inst)) return;
  hooked.add(inst);
  inst.onChange((st) => { if (inst === current) for (const fn of mainListeners) fn(st); });
}
hook(current);

module.exports = {
  createEngine, memoryArgs, ramRisk, embeddingArgs,
  load: (...a) => current.load(...a),
  unload: () => current.unload(),
  ensureStopped: (...a) => current.ensureStopped(...a),
  /** System memory free for a new main model: free now plus what the main model holds (it is unloaded first). */
  freeForModelsMB: () => current.freeForModelsMB(),
  testRisk: (...a) => current.testRisk(...a),
  stop: () => current.stop(),
  status: () => current.status(),
  markIdleUnloaded: (was) => current.markIdleUnloaded(was),
  onChange: (fn) => { mainListeners.add(fn); return () => mainListeners.delete(fn); },
  /** The main instance (for slots.cjs). */
  main: () => current,
  /** Puts `inst` in the main place and returns the one it replaces (for slots.cjs). */
  swap(inst) {
    const old = current;
    hook(inst);
    current = inst;
    for (const fn of mainListeners) fn(current.status());
    return old;
  },
};
