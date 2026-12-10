// The Colibri section: giant mixture-of-experts models through the Colibri engine
// (github.com/JustVugg/colibri, Apache 2.0, in bin/colibri). Colibri keeps the hottest experts
// on the graphics card, warm ones in RAM, and reads the rest from the NVMe drive as needed.
// LMZH starts `coli serve` on 127.0.0.1 with a private key (like llama-server) and the chat
// talks to its OpenAI-style API. One model at a time: starting Colibri unloads llama.cpp's
// model and loading one there stops Colibri. Colibri's own web UI and downloads are never used.
const { spawn, execFile } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const settings = require('./settings.cjs');

const paths = require('./paths.cjs');
const DIR = path.join(paths.binDir(), 'colibri');
const COLI = path.join(DIR, 'coli');
const START_LIMIT_MS = 15 * 60 * 1000; // a giant model can take minutes to map and warm up
const PLAN_LIMIT_MS = 120000;
const IMPORT_LIMIT_MS = 30 * 60 * 1000;
const STOP_LIMIT_MS = 15000;
const TUNE_LIMIT_MS = 30 * 60 * 1000;
// Colibri keeps its measured tuning under %LOCALAPPDATA%\colibri; LMZH points that at its own
// data folder so nothing is written outside the project.
const ENV = () => ({ ...process.env, ...require('./engines.cjs').offlineEnv(), LOCALAPPDATA: path.join(paths.dataDir(), 'colibri') });

let child = null;
let token = 0;
const IDLE = { status: 'idle', phase: '', model: '', file: '', gpuLayers: 0, context: 0, port: 0, key: '',
  error: '', plan: null, risk: null, load: null, backend: 'colibri' };
let state = { ...IDLE };
const listeners = new Set();
function set(patch) { state = { ...state, ...patch }; for (const fn of listeners) fn(state); }

// Colibri's launcher needs only Python's standard library: LMZH's own Python (shipped with the skill
// scanner) runs it, so the user needs no Python of their own.
// On Windows only that Python (one the offline firewall rules cover), never another found on PATH: a
// missing one is reported as an error. A test Python (LMZH_PYTHON) only in a copy run from the project.
const python = () => {
  if (process.env.LMZH_PYTHON && !paths.packaged()) return process.env.LMZH_PYTHON;
  const own = process.platform === 'win32'
    ? path.join(paths.binDir(), 'skillspector', 'python', 'python.exe')
    : path.join(paths.binDir(), 'skillspector', 'python', 'bin', 'python3');
  return fs.existsSync(own) || process.platform === 'win32' ? own : 'python';
};
const installed = () => fs.existsSync(COLI) && fs.existsSync(path.join(DIR, 'colibri.exe'));
// The folder for Colibri models: the user's pick, else the project's own models/colibri (git-ignored).
// (An installed LMZH has no project folder: then it is empty until the user picks one.)
const folder = () => settings.get().colibriFolder || (paths.projectModels() ? path.join(paths.projectModels(), 'colibri') : '');

function version() {
  try { return (fs.readFileSync(path.join(DIR, 'README-CUDA.txt'), 'utf8').match(/colibri (v[\d.]+)/) || [])[1] || ''; }
  catch { return ''; }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

/** Runs a `coli` command to its end with a time limit; resolves { code, out }. */
function coli(args, limitMs) {
  return new Promise((resolve) => {
    execFile(python(), ['-I', COLI, ...args], { cwd: DIR, env: ENV(), windowsHide: true, timeout: limitMs, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, out: `${stdout}${stderr}` }));
  });
}

// The architectures Colibri can import, read once from its own importer's table (ARCHES in
// tools/gguf_import.py), so the list follows the Colibri that ships with LMZH.
let archList = null;
function arches() {
  if (archList) return archList;
  archList = new Set();
  try {
    if (!installed()) return archList;
    const src = fs.readFileSync(path.join(DIR, 'tools', 'gguf_import.py'), 'utf8');
    const table = /^ARCHES\s*=\s*\{([^}]*)\}/m.exec(src);
    if (table) for (const a of table[1].matchAll(/"([\w.-]+)"\s*:/g)) archList.add(a[1].toLowerCase());
  } catch { /* unreadable: nothing is offered for Colibri */ }
  return archList;
}
/** True when Colibri can import a GGUF of this architecture (general.architecture). */
const canImport = (arch) => !!arch && arches().has(String(arch).toLowerCase());

/**
 * The models in the Colibri folder: model directories (`*.colibri`, made by `coli import`)
 * and GGUF first parts not imported yet. Read only.
 */
function models() {
  const dir = folder();
  if (!dir || !fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory() && /\.colibri$/i.test(e.name)) out.push({ kind: 'model', name: e.name.replace(/\.colibri$/i, ''), path: full });
      else if (e.isDirectory() && depth < 3) walk(full, depth + 1);
      else if (e.isFile() && /\.gguf$/i.test(e.name) && !/mmproj|^mtp-/i.test(e.name)
        && (!/-\d{5}-of-\d{5}\.gguf$/i.test(e.name) || /-00001-of-\d{5}\.gguf$/i.test(e.name))) {
        const base = e.name.replace(/(-00001-of-\d{5})?\.gguf$/i, '');
        const entry = { kind: 'gguf', name: base, path: full };
        // Its architecture, read from the file's header (only on this PC's own drives): Colibri runs only some.
        try {
          if (require('./fileaccess.cjs').localPath(full)) {
            const arch = String(require('./gguf.cjs').readGguf(full).values['general.architecture'] || '');
            if (arch) { entry.arch = arch; entry.supported = canImport(arch); }
          }
        } catch { /* not readable: Prepare says why */ }
        out.push(entry);
      }
    }
  };
  walk(dir, 0);
  const imported = new Set(out.filter((m) => m.kind === 'model').map((m) => m.name.toLowerCase()));
  return out.filter((m) => m.kind === 'model' || !imported.has(m.name.toLowerCase()));
}

/** Turns a GGUF into a Colibri model directory beside it (links, no copy, no conversion). */
async function importGguf(file) {
  const mtp = path.join(path.dirname(path.dirname(file)), 'mtp-Qwen3.8-Flash-Next-Q8_0.gguf');
  const args = ['import', file, '--mode', 'link'];
  if (fs.existsSync(mtp)) args.push('--mtp', mtp);
  return coli(args, IMPORT_LIMIT_MS);
}

const unsupportedText = (arch) => `Colibri cannot run this model: its design (${arch}) is not one Colibri knows. Colibri runs `
  + 'giant mixture-of-experts models such as Qwen 3.5 and 3.8 MoE, Qwen3-Coder, DeepSeek V4, GLM 5, MiMo and OLMoE. '
  + 'Open it on the Models page instead.';

/**
 * Why Colibri cannot prepare `file`, in plain words (null when it can). A file in a network or
 * shared folder (\\server\share, a mapped network drive, a virtual machine's shared folder) is
 * refused: LMZH never hands such paths to Colibri, and Colibri reads the model from the drive all
 * the time, which a network share is far too slow for.
 */
function fileProblem(file) {
  const fileaccess = require('./fileaccess.cjs');
  const s = path.normalize(String(file || ''));
  if (!/\.gguf$/i.test(s)) return { text: 'Choose a .gguf file.', network: false };
  if (s.startsWith('\\\\') || (/^[A-Za-z]:\\/.test(s) && !fileaccess.localPath(s))) {
    return { network: true, text: 'LMZH cannot prepare a file in a network or shared folder (this one is on '
      + `${s.startsWith('\\\\') ? s.split('\\').slice(0, 4).join('\\') : s.slice(0, 2)}). Colibri reads the model from the drive all the `
      + 'time, so it needs the file on a drive of this PC. Copy it to this PC (the button below does it), then prepare the copy.' };
  }
  if (!/^[A-Za-z]:\\.+\.gguf$/i.test(s)) return { text: 'Choose a .gguf file on a drive of this PC.', network: false };
  if (!fs.existsSync(s)) return { text: 'That file is no longer there. Press Look again.', network: false };
  let arch = '';
  try { arch = String(require('./gguf.cjs').readGguf(s).values['general.architecture'] || ''); } catch { /* Colibri gives its own reason */ }
  if (arch && !canImport(arch)) return { network: false, unsupported: true, text: unsupportedText(arch) };
  return null;
}

/**
 * Copies a GGUF (and the other parts of a split model) from wherever it is (a network or shared
 * folder) into `dest` on this PC, as `.part` first and renamed when complete. A file of the same name
 * and size already there is kept; a different one is never replaced. Returns the copied paths.
 */
async function copyLocal(file, dest, onProgress = () => {}) {
  const dir = path.dirname(file);
  const base = path.basename(file);
  const split = base.match(/^(.*)-00001-of-(\d{5})\.gguf$/i);
  const names = split
    ? Array.from({ length: Number(split[2]) }, (_, i) => `${split[1]}-${String(i + 1).padStart(5, '0')}-of-${split[2]}.gguf`)
    : [base];
  const sizes = names.map((n) => fs.statSync(path.join(dir, n)).size);
  const total = sizes.reduce((a, b) => a + b, 0);
  try {
    const st = fs.statfsSync(dest);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < total + 1024 ** 3) throw new Error(`Not enough free space there: the model needs ${(total / 1e9).toFixed(1)} GB, ${(free / 1e9).toFixed(1)} GB are free.`);
  } catch (e) { if (/free space/.test(String(e.message))) throw e; }
  let done = 0;
  const out = [];
  for (let i = 0; i < names.length; i++) {
    const to = path.join(dest, names[i]);
    if (fs.existsSync(to)) {
      if (fs.statSync(to).size === sizes[i]) { done += sizes[i]; out.push(to); continue; }
      throw new Error(`A different file named ${names[i]} is already in ${dest}. LMZH does not replace your files: choose another folder.`);
    }
    const part = `${to}.part`;
    try {
      await new Promise((resolve, reject) => {
        const rs = fs.createReadStream(path.join(dir, names[i]));
        const ws = fs.createWriteStream(part);
        let last = 0;
        rs.on('data', (d) => {
          done += d.length;
          if (Date.now() - last > 300) { last = Date.now(); onProgress({ done, total }); }
        });
        rs.on('error', reject); ws.on('error', reject); ws.on('finish', resolve);
        rs.pipe(ws);
      });
      if (fs.statSync(part).size !== sizes[i]) throw new Error('The copy came out shorter than the file. Try again.');
      fs.renameSync(part, to);
    } catch (e) {
      fs.rmSync(part, { force: true }); // no half copies left behind
      throw e;
    }
    out.push(to);
  }
  onProgress({ done: total, total });
  return out;
}

/** Measures this PC with the model and saves Colibri's fastest safe settings (minutes). */
async function tune(model, ctx) {
  return coli(['tune', '--model', model, '--ctx', String(ctx)], TUNE_LIMIT_MS);
}

/** Colibri's own plan for this PC: what goes on the card, in RAM and on the disk. */
async function plan(model, ctx) {
  const r = await coli(['plan', '--model', model, '--ctx', String(ctx), '--json'], PLAN_LIMIT_MS);
  try { return { ok: r.code === 0, plan: JSON.parse(r.out.slice(r.out.indexOf('{'))), text: '' }; }
  catch { return { ok: r.code === 0, plan: null, text: r.out.slice(-4000) }; }
}

const GB = 1024 ** 3;
const BUDGET_SHARE = 0.88; // Colibri plans with 88% of the free memory (resource_plan.py)

/**
 * Whether Colibri's plan leaves room for at least one expert slot per layer in memory (it
 * refuses to start otherwise), and how much free memory that takes. Plain numbers, in MB.
 */
function memoryNeed(p) {
  const ram = p?.tiers?.ram ?? {};
  const fixed = (p?.model?.dense_bytes ?? 0) + (ram.runtime_bytes ?? 0) + (p?.model?.per_cap_bytes ?? 0);
  const needMB = Math.ceil(fixed / BUDGET_SHARE / 1048576);
  const freeMB = Math.floor((p?.memory?.available_bytes ?? 0) / 1048576);
  const slots = ram.cache_slots_per_layer;
  return { needMB, freeMB, ok: Number.isInteger(slots) ? slots >= 1 : freeMB >= needMB };
}

const gbText = (mb) => `${(mb / 1024).toFixed(1)} GB`;

function noMemoryText(m) {
  return `Not enough free memory to start Colibri: it needs about ${gbText(m.needMB)} of free memory (RAM) `
    + `and only ${gbText(m.freeMB)} is free now. Close other programs (a game, Unity, many browser tabs) `
    + 'and press Start again.';
}

/** Colibri's own words for why it stopped, from the end of its log, in plain words where known. */
function reasonFromLog(file) {
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch { /* no log */ }
  const text = lines.slice(-30).join('\n');
  if (/RAM budget cannot hold|out of memory|cannot allocate|MemoryError/i.test(text)) {
    return 'Not enough free memory to start Colibri. Close other programs (a game, Unity, many browser tabs) and press Start again.';
  }
  if (/address already in use|port/i.test(text) && /in use/i.test(text)) return 'Colibri could not open its port on this PC. Press Start again.';
  if (/cuda|nvidia|driver/i.test(text) && /error|fail/i.test(text)) return `The graphics card refused Colibri: ${lines.at(-1)}`;
  const last = lines.filter((l) => !/QuickEdit/i.test(l)).at(-1);
  return last ? `Colibri stopped while starting: ${last.slice(0, 300)}` : 'Colibri stopped while starting.';
}

async function waitReady(port, key, my, deadline, logFile) {
  while (Date.now() < deadline) {
    if (my !== token) throw new Error('cancelled');
    if (!child) throw new Error(reasonFromLog(logFile));
    try {
      const r = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) });
      if (r.ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Colibri did not finish starting within 15 minutes.');
}

/** Stops Colibri and its engine (the whole process tree), and waits until it is gone. */
function stop() {
  token++;
  const c = child;
  child = null;
  set({ ...IDLE });
  if (!c) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, STOP_LIMIT_MS);
    c.once('exit', () => { clearTimeout(t); resolve(); });
    // The launcher starts the engine as its own child: end the tree by process id.
    execFile(sysProgram('taskkill'), ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }, () => {});
  });
}

/** Starts `model` (a Colibri model directory) with `ctx` tokens of context. */
async function start(logDir, model, ctx = 8192) {
  await stop();
  const my = ++token;
  if (!installed()) { set({ status: 'error', error: 'Colibri is not installed (bin/colibri).' }); return state; }
  if (!fs.existsSync(model)) { set({ status: 'error', error: `Model not found: ${model}` }); return state; }
  const port = await freePort();
  const key = crypto.randomBytes(24).toString('hex');
  const name = path.basename(model).replace(/\.colibri$/i, '');
  // First Colibri's plan: it refuses to start without room for one expert slot per layer in
  // memory, so say so in plain words (with the numbers) instead of starting and failing.
  set({ status: 'loading', phase: 'planning', model: name, file: model, context: ctx, port, key, error: '' });
  const p = await plan(model, ctx);
  if (my !== token) return state;
  if (p.plan) {
    const m = memoryNeed(p.plan);
    if (!m.ok) { set({ status: 'error', phase: '', error: noMemoryText(m) }); return state; }
  }
  set({ phase: 'loading' });
  const logFile = path.join(logDir, 'colibri.log');
  let log;
  try { fs.mkdirSync(logDir, { recursive: true }); log = fs.openSync(logFile, 'w'); } catch (e) {
    set({ status: 'error', phase: '', error: `LMZH could not write its log file: ${e.message}` });
    return state;
  }
  const c = spawn(python(), ['-I', COLI, 'serve', '--model', model, '--host', '127.0.0.1', '--port', String(port),
    '--api-key', key, '--ctx', String(ctx), '--auto-tier', '--cors-origin', 'app://lmzh', '--model-id', name],
  { cwd: DIR, env: ENV(), windowsHide: true, stdio: ['ignore', log, log] });
  child = c;
  let logClosed = false;
  const closeLog = () => { if (!logClosed) { logClosed = true; try { fs.closeSync(log); } catch { /* closed */ } } };
  // Python could not be started: an error on the Colibri page, never a crash of LMZH.
  c.on('error', (e) => {
    closeLog();
    if (child !== c) return;
    child = null;
    set({ status: 'error', phase: '', error: `Colibri could not start: ${e.message}` });
  });
  c.on('exit', (code) => {
    closeLog();
    if (child !== c) return;
    child = null;
    set({ status: 'error', error: reasonFromLog(logFile) });
  });
  try {
    await waitReady(port, key, my, Date.now() + START_LIMIT_MS, logFile);
    if (my === token) set({ status: 'ready', phase: '' });
  } catch (e) {
    if (my !== token) return state;
    const msg = (/could not start/.test(state.error) && state.error) || e.message; // the program's own start error first
    await stop();
    set({ status: 'error', model: name, file: model, error: msg });
  }
  return state;
}

module.exports = {
  installed, version, folder, models, importGguf, copyLocal, fileProblem, canImport, plan, tune, start, stop, memoryNeed, reasonFromLog,
  active: () => state.status !== 'idle',
  status: () => state,
  onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
