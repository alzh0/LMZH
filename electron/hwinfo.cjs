// Settings › Models › Hardware: what this PC has (processor, its instruction sets, memory, graphics
// cards), a live usage reading, and the hardware choices for the engine: which NVIDIA cards it may use
// and whether the conversation memory stays on the graphics card. Read from the PC's own tools only
// (Node's os module, nvidia-smi, Windows' processor feature list); nothing here goes online.
const { execFile } = require('node:child_process');
const os = require('node:os');
const fs = require('node:fs');
const { sysProgram } = require('./sysprog.cjs');
const settings = require('./settings.cjs');

const run = (cmd, args, ms = 8000) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: ms }, (err, out) => resolve(err ? '' : String(out)));
});

// The hardware choices. Each default is how LMZH worked before they existed.
const HW = {
  gpusOff: [],      // NVIDIA card numbers (nvidia-smi's index) the engine must not use
  kvOffload: true,  // keep the conversation memory (KV cache) on the graphics card
};

/** Keeps only known fields with sane values. */
function clean(x) {
  const out = { ...HW, gpusOff: [] };
  if (!x || typeof x !== 'object') return out;
  if (typeof x.kvOffload === 'boolean') out.kvOffload = x.kvOffload;
  if (Array.isArray(x.gpusOff)) out.gpusOff = [...new Set(x.gpusOff.filter((n) => Number.isInteger(n) && n >= 0 && n < 64))].sort((a, b) => a - b);
  return out;
}

const get = () => clean(settings.get().hw);
function set(patch) {
  settings.update({ hw: clean({ ...get(), ...(patch && typeof patch === 'object' ? patch : {}) }) });
  require('./hardware.cjs').forget(); // the fit estimate reads the cards again
  return get();
}
function reset() { settings.update({ hw: { ...HW } }); require('./hardware.cjs').forget(); return get(); }

/**
 * The environment the NVIDIA engine and its planner start with: the cards turned off are hidden from
 * CUDA. CUDA numbers cards fastest first unless told to use the bus order, which is nvidia-smi's order.
 */
function cudaEnv(h = get(), cards = lastCards) {
  if (!h.gpusOff.length || !cards.length) return {}; // no card list yet: nothing is hidden (refresh reads it first)
  const on = cards.map((c) => c.index).filter((i) => !h.gpusOff.includes(i));
  // "-1" hides every card: CUDA finds none and the engine runs on the processor.
  return { CUDA_DEVICE_ORDER: 'PCI_BUS_ID', CUDA_VISIBLE_DEVICES: on.length ? on.join(',') : '-1' };
}

let lastCards = []; // the NVIDIA cards from the last reading (for cudaEnv)

/** NVIDIA cards: [{ index, name, totalMB, driver, bus }] from nvidia-smi ([] without one). */
async function nvidiaCards() {
  const out = await run(sysProgram('nvidia-smi'), ['--query-gpu=index,name,memory.total,driver_version,pci.bus_id', '--format=csv,noheader,nounits'], 6000);
  const cards = out.split(/\r?\n/).map((l) => l.split(',').map((s) => s.trim())).filter((p) => p.length === 5 && /^\d+$/.test(p[0]))
    .map(([index, name, total, driver, bus]) => ({ index: Number(index), name, totalMB: Number(total) || 0, driver, bus }));
  if (cards.length) lastCards = cards;
  return cards;
}

/** Instruction sets the engine's processor code uses: AVX, AVX2, AVX-512 (x86 only). */
async function cpuFeatures() {
  if (process.arch !== 'x64' && process.arch !== 'ia32') return { avx: null, avx2: null, avx512: null };
  if (process.platform === 'linux') {
    let flags = '';
    try { flags = (fs.readFileSync('/proc/cpuinfo', 'utf8').match(/^flags\s*:\s*(.*)$/m) || [])[1] || ''; } catch { /* unknown */ }
    const has = (f) => (flags ? flags.split(/\s+/).includes(f) : null);
    return { avx: has('avx'), avx2: has('avx2'), avx512: has('avx512f') };
  }
  if (process.platform !== 'win32') return { avx: null, avx2: null, avx512: null };
  // Windows' own answer (IsProcessorFeaturePresent: 39 AVX, 40 AVX2, 41 AVX-512F).
  const out = await run(sysProgram('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
    "Add-Type -Namespace LmzhHw -Name K -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern bool IsProcessorFeaturePresent(int f);'; "
    + '39,40,41 | ForEach-Object { [LmzhHw.K]::IsProcessorFeaturePresent($_) }'], 15000);
  const v = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const b = (s) => (s === 'True' ? true : s === 'False' ? false : null);
  return { avx: b(v[0]), avx2: b(v[1]), avx512: b(v[2]) };
}

const ARCH = { x64: 'x86-64 (64-bit)', ia32: 'x86 (32-bit)', arm64: 'ARM64', arm: 'ARM (32-bit)' };

let infoCache = null;
/** Everything the Hardware fold shows that does not change while LMZH runs (read once, cards each time). */
async function info() {
  if (!infoCache) {
    const cpus = os.cpus();
    infoCache = {
      cpu: (cpus[0]?.model || 'Unknown processor').trim().replace(/\s+/g, ' '),
      threads: cpus.length,
      arch: ARCH[process.arch] || process.arch,
      archId: process.arch,
      features: await cpuFeatures(),
      ramMB: Math.round(os.totalmem() / 1048576),
    };
  }
  const engines = require('./engines.cjs');
  const [cards, all] = await Promise.all([nvidiaCards(), engines.gpus().catch(() => [])]);
  // Other graphics (AMD, Intel, built-in): listed without a switch; their memory comes from the engine.
  const others = all.filter((g) => g.vendor !== 'nvidia').map((g) => ({ name: g.name, integrated: g.integrated }));
  return { ...infoCache, nvidia: cards, others, hw: get() };
}

// The processor's busy share between two readings (os.cpus counts time per core since start).
let lastTimes = null;
function cpuPercent() {
  const t = os.cpus().reduce((a, c) => {
    const total = Object.values(c.times).reduce((x, y) => x + y, 0);
    return { idle: a.idle + c.times.idle, total: a.total + total };
  }, { idle: 0, total: 0 });
  const prev = lastTimes;
  lastTimes = t;
  if (!prev || t.total <= prev.total) return null;
  return Math.max(0, Math.min(100, Math.round(100 * (1 - (t.idle - prev.idle) / (t.total - prev.total)))));
}

/**
 * A live reading: processor busy %, system memory used and total, graphics memory used and total
 * (NVIDIA cards added up; null without nvidia-smi). `gpuToo` false skips nvidia-smi (the sidebar meter).
 */
async function live(gpuToo = true) {
  const ramTotal = Math.round(os.totalmem() / 1048576);
  const out = { cpu: cpuPercent(), ramUsedMB: ramTotal - Math.round(os.freemem() / 1048576), ramTotalMB: ramTotal, vramUsedMB: null, vramTotalMB: null };
  if (gpuToo) {
    const g = await run(sysProgram('nvidia-smi'), ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'], 4000);
    const rows = g.split(/\r?\n/).map((l) => l.split(',').map((s) => Number(s.trim()))).filter((p) => p.length === 2 && p.every(Number.isFinite));
    if (rows.length) { out.vramUsedMB = rows.reduce((a, r) => a + r[0], 0); out.vramTotalMB = rows.reduce((a, r) => a + r[1], 0); }
  }
  return out;
}

const yesNo = (v) => (v === true ? 'yes' : v === false ? 'no' : 'n/a');
/** The hardware as plain text, for Copy hardware info and Report a problem (no names or paths of the user). */
async function text(i) {
  const x = i || await info();
  const engines = require('./engines.cjs');
  const st = await engines.status().catch(() => null);
  const gb = (mb) => `${(mb / 1024).toFixed(1)} GB`;
  const lines = [
    `Processor: ${x.cpu} (${x.threads} threads), ${x.arch}`,
    `Instruction sets: AVX ${yesNo(x.features.avx)}, AVX2 ${yesNo(x.features.avx2)}, AVX-512 ${yesNo(x.features.avx512)}`,
    `System memory: ${gb(x.ramMB)}`,
    ...x.nvidia.map((c) => `Graphics ${c.index}: ${c.name}, ${gb(c.totalMB)}, driver ${c.driver}${x.hw.gpusOff.includes(c.index) ? ' (turned off in LMZH)' : ''}`),
    ...x.others.map((g) => `Graphics: ${g.name}${g.integrated ? ' (built-in)' : ''}`),
    `Conversation memory on the graphics card: ${x.hw.kvOffload ? 'yes' : 'no'}`,
    st ? `Engine: ${(st.engines.find((e) => e.id === st.using) || {}).label || st.using}, version ${st.versions?.[st.using] || 'unknown'}${st.choice === 'auto' ? ' (automatic)' : ''}` : '',
    `System: ${os.type()} ${os.release()} (${process.platform} ${process.arch})`,
  ];
  return lines.filter(Boolean).join('\n');
}

module.exports = { HW, clean, get, set, reset, cudaEnv, nvidiaCards, cpuFeatures, info, live, text, cpuPercent };
