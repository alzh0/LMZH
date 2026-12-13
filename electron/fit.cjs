// The memory plan for a model: asks llama.cpp's own planner (llama-fit-params, a dry run
// that loads nothing) how to split the model between the graphics card and system memory
// for the chosen context and conversation-memory type. It reads the free graphics memory
// at that moment, so it is run with no model loaded. On this PC, nothing here goes online.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const engines = require('./engines.cjs');
const FIT_LIMIT_MS = 60000;
const TARGET_MB = 1024; // graphics memory the plan leaves free for Windows and the screen

/**
 * Graphics memory the planner does not know about: the picture add-on and the draft model (each its
 * file and about a fifth more to work, the draft also its own conversation memory).
 */
function mmprojMB(model) {
  const mb = (f, extra) => { try { return f ? Math.round((fs.statSync(f).size / 1048576) * 1.2) + extra : 0; } catch { return 0; } };
  return mb(model.mmproj, 128) + mb(model.draft, 256 + Math.round((model.context || 4096) / 32));
}

/** The engine flags every plan and every load share (flash attention, cache type). */
function memoryFlags(load) {
  const kv = load.kvCache || 'f16';
  // A compact (quantized) conversation memory needs flash attention.
  const fa = kv !== 'f16' ? 'on' : (load.flashAttn || 'auto');
  // "Keep conversation memory on the graphics card" off (Settings › Models › Hardware): it stays in system memory.
  return ['-fa', fa, '-ctk', kv, '-ctv', kv, ...(load.kvOffload === false ? ['-nkvo'] : [])];
}

/** Splits the planner's one-line answer into engine arguments (its regexes keep their quotes off). */
function splitArgs(line) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

/**
 * Reads the plan's numbers from the planner's log: the last trial that fitted. A trial lists one line
 * per graphics card (CUDA0, CUDA1...) and then a Host line; with several cards their numbers add up.
 */
function parseLog(text, targetMB = TARGET_MB) {
  const lines = text.split(/\r?\n/);
  const DEV = /- (?:CUDA|Vulkan|ROCm|SYCL)\d+ .*\|\s*(\d+) = +(-?\d+) \+ \( *(\d+) = +(\d+) \+ +(\d+) \+ +(\d+)\)/;
  const HOST = /- Host\s*\|\s*(\d+) = +(\d+) \+ +(\d+) \+ +(\d+)/;
  let pick = null;
  let devs = [];
  for (const line of lines) {
    const d = line.match(DEV);
    if (d) { devs.push({ free: Number(d[2]), self: Number(d[3]), ctx: Number(d[5]) }); continue; }
    const h = line.match(HOST);
    if (!h || !devs.length) continue;
    const sum = (k) => devs.reduce((a, x) => a + x[k], 0);
    const fits = devs.every((x) => x.self <= x.free - targetMB);
    if (fits || !pick) pick = { freeMB: sum('free'), gpuMB: sum('self'), gpuContextMB: sum('ctx'), hostMB: Number(h[1]) };
    devs = [];
  }
  // Layers per card ("CUDA0 (name): 31 layers ( 8 overflowing)"): the last line of each card, added up.
  const perCard = new Map();
  for (const m of text.matchAll(/- (?:CUDA|Vulkan|ROCm|SYCL)(\d+) \([^)]*\): +(\d+) layers \(\s*(\d+) overflowing\)/g)) {
    perCard.set(m[1], [Number(m[2]), Number(m[3])]);
  }
  if (pick && perCard.size) {
    pick.gpuLayers = [...perCard.values()].reduce((a, x) => a + x[0], 0);
    pick.splitLayers = [...perCard.values()].reduce((a, x) => a + x[1], 0);
  } else {
    const layers = [...text.matchAll(/(\d+) layers \(\s*(\d+) overflowing\)/g)].pop();
    if (pick && layers) { pick.gpuLayers = Number(layers[1]); pick.splitLayers = Number(layers[2]); }
  }
  return pick;
}

/**
 * A plain reason for the planner's known failures, from its log, or '' for any other failure:
 * a tensor format the engine does not know, or a speed-up helper that cannot run on its own.
 */
const gbText = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/**
 * The plain-words reason in a planner log, or '' when there is none. `pc` (optional) = { modelBytes,
 * ramBytes, freeBytes } for the "does not fit" message's numbers.
 */
function failureReason(text, pc = {}) {
  const t = String(text || '');
  // llama-fit-params: "was unable to fit model into system memory" / "failed to fit ... to free memory".
  if (/unable to fit model into (system|device) memory|failed to fit (CLI arguments|params) to free (device )?memory/i.test(t)) {
    const need = pc.modelBytes > 0 ? ` It needs about ${gbText(pc.modelBytes * 1.1)} of memory` : ' It needs more memory than is free';
    const have = pc.ramBytes > 0 ? `, and this PC has ${gbText(pc.ramBytes)} of system memory${pc.freeBytes > 0 ? ` (${gbText(pc.freeBytes)} free now)` : ''}` : '';
    return `This model is too big for this PC's memory, even with the shortest context.${need}${have}. `
      + 'Pick a smaller version (a lower Q number, or a model with fewer billions of parameters), or close other programs and try again.';
  }
  const bad = [...t.matchAll(/invalid ggml type (\d+)/g)].map((m) => Number(m[1]));
  if (bad.length) {
    const { unsupportedTypes, unsupportedMessage } = require('./gguf.cjs');
    return unsupportedMessage(unsupportedTypes(bad).length ? unsupportedTypes(bad) : bad.map((n) => `type ${n}`));
  }
  if (/requires ctx_other|unknown model architecture: '(dflash|eagle3)'/.test(t)) {
    return 'This file is a speed-up helper (a draft for speculative decoding), not a chat model. Load the model it was made for and choose this helper as its draft model.';
  }
  return '';
}

/**
 * Plans `model` = { file, context, kvCache, flashAttn }. Resolves to
 * { args, gpuLayers, splitLayers, gpuMB, hostMB, freeMB } or throws with a plain reason.
 */
const busyLogs = new Set(); // the plan logs being written right now

function plan(logDir, model) {
  return new Promise((resolve, reject) => {
    // The processor-only engine has nothing to split: the whole model sits in system memory.
    if (engines.using() === 'cpu') {
      let size = 0; try { size = fs.statSync(model.file).size; } catch { /* checked by the caller */ }
      const hostMB = Math.round(size / 1048576) + Math.round(model.context / 16);
      return resolve({ args: ['-c', String(model.context), '-ngl', '0'], gpuLayers: 0, splitLayers: 0, gpuMB: 0, hostMB, freeMB: 0 });
    }
    const FIT = engines.fitTool();
    if (!fs.existsSync(FIT)) return reject(new Error('The planner is missing (llama-fit-params).'));
    fs.mkdirSync(logDir, { recursive: true });
    let slot = 1;
    while (busyLogs.has(slot)) slot++;
    const logFile = path.join(logDir, slot === 1 ? 'plan.log' : `plan-${slot}.log`);
    let log;
    try { log = fs.openSync(logFile, 'w'); } catch (e) { reject(new Error(`LMZH could not write the plan log: ${e.message}`)); return; }
    busyLogs.add(slot);
    let stdout = '';
    const c = spawn(FIT, [
      '-v', '-m', model.file, '-c', String(model.context), '--parallel', '1',
      // The planner does not know the picture add-on: room for it (and its work) is kept free.
      '--fit-target', String(TARGET_MB + mmprojMB(model)), ...memoryFlags(model),
    ], { windowsHide: true, stdio: ['ignore', 'pipe', log], env: engines.childEnv() });
    const timer = setTimeout(() => c.kill(), FIT_LIMIT_MS);
    try { require('./orphans.cjs').record(c.pid); } catch { /* best effort */ }
    c.once('exit', () => { try { require('./orphans.cjs').forget(c.pid); } catch { /* best effort */ } });
    c.stdout.on('data', (b) => { stdout += b; });
    c.on('error', (e) => { clearTimeout(timer); fs.closeSync(log); busyLogs.delete(slot); reject(e); });
    c.on('exit', (code) => {
      clearTimeout(timer);
      fs.closeSync(log);
      busyLogs.delete(slot);
      const line = stdout.split(/\r?\n/).find((l) => l.startsWith('-c ')) || '';
      if (code !== 0 || !line) {
        let text = '';
        try { text = fs.readFileSync(logFile, 'utf8'); } catch { /* no log: the general reason below */ }
        // The model's size on disk (every part of a split model), for the plain "too big" message.
        let modelBytes = 0;
        try {
          const split = /-00001-of-(\d{5})\.gguf$/i.exec(model.file);
          const files = split ? Array.from({ length: Number(split[1]) }, (_, i) => model.file.replace(/-00001-of-/i, `-${String(i + 1).padStart(5, '0')}-of-`)) : [model.file];
          modelBytes = files.reduce((a, f) => a + fs.statSync(f).size, 0);
        } catch { /* no size: the message says less */ }
        const os = require('node:os');
        return reject(new Error(failureReason(text, { modelBytes, ramBytes: os.totalmem(), freeBytes: os.freemem() })
          || `The planner could not plan this model (code ${code}). See logs/plan.log.`));
      }
      let numbers = {};
      try { numbers = parseLog(fs.readFileSync(logFile, 'utf8'), TARGET_MB + mmprojMB(model)) || {}; } catch { /* the plan line alone is enough */ }
      const args = splitArgs(line);
      const at = args.indexOf('-ngl');
      const ngl = at >= 0 ? Number(args[at + 1]) : NaN;
      if (numbers.gpuLayers === undefined && !Number.isFinite(ngl)) return reject(new Error('The planner gave no graphics-card layers. See logs/plan.log.'));
      resolve({ args, gpuLayers: numbers.gpuLayers ?? ngl, splitLayers: numbers.splitLayers ?? 0,
        gpuMB: numbers.gpuMB ?? 0, hostMB: numbers.hostMB ?? 0, freeMB: numbers.freeMB ?? 0 });
    });
  });
}

module.exports = { plan, memoryFlags, splitArgs, parseLog, failureReason, TARGET_MB };
