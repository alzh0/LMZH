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
  return ['-fa', fa, '-ctk', kv, '-ctv', kv];
}

/** Splits the planner's one-line answer into engine arguments (its regexes keep their quotes off). */
function splitArgs(line) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

/** Reads the plan's numbers from the planner's log: the last trial that fitted. */
function parseLog(text) {
  const lines = text.split(/\r?\n/);
  let pick = null;
  for (let i = 0; i < lines.length; i++) {
    const d = lines[i].match(/- (?:CUDA|Vulkan|ROCm|SYCL)0 .*\|\s*(\d+) = +(-?\d+) \+ \( *(\d+) = +(\d+) \+ +(\d+) \+ +(\d+)\)/);
    if (!d) continue;
    const [free, self] = [Number(d[2]), Number(d[3])];
    const h = (lines[i + 1] || '').match(/- Host\s*\|\s*(\d+) = +(\d+) \+ +(\d+) \+ +(\d+)/);
    if (self <= free - TARGET_MB || !pick) {
      pick = { freeMB: free, gpuMB: self, gpuContextMB: Number(d[5]), hostMB: h ? Number(h[1]) : 0 };
    }
  }
  const layers = [...text.matchAll(/(\d+) layers \(\s*(\d+) overflowing\)/g)].pop();
  if (pick && layers) { pick.gpuLayers = Number(layers[1]); pick.splitLayers = Number(layers[2]); }
  return pick;
}

/**
 * Plans `model` = { file, context, kvCache, flashAttn }. Resolves to
 * { args, gpuLayers, splitLayers, gpuMB, hostMB, freeMB } or throws with a plain reason.
 */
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
    const logFile = path.join(logDir, 'plan.log');
    const log = fs.openSync(logFile, 'w');
    let stdout = '';
    const c = spawn(FIT, [
      '-v', '-m', model.file, '-c', String(model.context), '--parallel', '1',
      // The planner does not know the picture add-on: room for it (and its work) is kept free.
      '--fit-target', String(TARGET_MB + mmprojMB(model)), ...memoryFlags(model),
    ], { windowsHide: true, stdio: ['ignore', 'pipe', log] });
    const timer = setTimeout(() => c.kill(), FIT_LIMIT_MS);
    c.stdout.on('data', (b) => { stdout += b; });
    c.on('error', (e) => { clearTimeout(timer); fs.closeSync(log); reject(e); });
    c.on('exit', (code) => {
      clearTimeout(timer);
      fs.closeSync(log);
      const line = stdout.split(/\r?\n/).find((l) => l.startsWith('-c ')) || '';
      if (code !== 0 || !line) return reject(new Error(`The planner could not plan this model (code ${code}). See logs/plan.log.`));
      const numbers = parseLog(fs.readFileSync(logFile, 'utf8')) || {};
      const args = splitArgs(line);
      const ngl = Number(args[args.indexOf('-ngl') + 1]);
      resolve({ args, gpuLayers: numbers.gpuLayers ?? ngl, splitLayers: numbers.splitLayers ?? 0,
        gpuMB: numbers.gpuMB ?? 0, hostMB: numbers.hostMB ?? 0, freeMB: numbers.freeMB ?? 0 });
    });
  });
}

module.exports = { plan, memoryFlags, splitArgs, parseLog, TARGET_MB };
