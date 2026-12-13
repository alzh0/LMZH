// What this PC's hardware can do, read once from the PC's own tools (nvidia-smi and Windows'
// memory list). Nothing here goes online. Used by the "Will it fit?" estimate.
const { execFile } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');
const os = require('node:os');

const run = (cmd, args, ms = 6000) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: ms }, (err, out) => resolve(err ? '' : String(out)));
});

/**
 * The card's memory bus in bits. nvidia-smi does not report it, so it follows from the card's
 * memory size, as on nearly every GeForce card (8 GB 128-bit, 12 GB 192-bit, 16 GB 256-bit...).
 */
function busBits(name, totalMB) {
  const n = String(name);
  // Laptop chips have narrower buses than the desktop cards of the same name: they follow the
  // memory-size rule (a 16 GB laptop 4090 or 3080 Ti is 256-bit, as the rule gives).
  if (/laptop|max-q|mobile/i.test(n)) return bySize(totalMB);
  if (/4060 Ti|5060 Ti/i.test(n)) return 128; // 16 GB on a 128-bit bus
  if (/4070 Ti SUPER|4080|5070 Ti|5080/i.test(n)) return 256;
  if (/4090|3090/i.test(n)) return 384;
  if (/5090/i.test(n)) return 512;
  // 8-12 GB desktop cards with a wider bus than their memory size suggests.
  if (/3080 Ti/i.test(n)) return 384;
  if (/3080/i.test(n)) return totalMB > 11000 ? 384 : 320;
  if (/2080 Ti|1080 Ti/i.test(n)) return 352;
  if (/3060 Ti|3070|2060 SUPER|2070|2080|1070|1080/i.test(n)) return 256;
  if (/2060/i.test(n)) return 192;
  return bySize(totalMB);
}

function bySize(totalMB) {
  const gbs = totalMB / 1024;
  if (gbs >= 28) return 512;
  if (gbs >= 20) return 384;
  if (gbs >= 14) return 256;
  if (gbs >= 10) return 192;
  return 128;
}

/** nvidia-smi's memory clock is half the data rate per pin, for GDDR6, GDDR6X and GDDR7 alike. */
function gpuBandwidthGBs(memClockMHz, bits) {
  return (memClockMHz * 2 * bits) / 8 / 1000;
}

/** Desktop PCs run two memory channels (64 bits each) whatever the number of sticks. */
function ramBandwidthGBs(mts, sticks) {
  return (mts * 8 * Math.min(2, Math.max(1, sticks))) / 1000;
}

/**
 * Graphics memory speed for a card nvidia-smi cannot read (AMD, Intel): its bus from its memory
 * size, at 18 Gbps per pin (the usual GDDR6 speed). An estimate, refined by measured speeds.
 */
function guessBandwidthGBs(totalMB) {
  return (18000 * bySize(totalMB)) / 8 / 1000;
}

/**
 * The devices an engine sees, from its own list (`llama-server --list-devices`), such as
 * "  Vulkan0: AMD Radeon RX 7800 XT (16368 MiB, 15800 MiB free)". Returns [{ name, totalMB }].
 */
function parseDevices(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*(?:CUDA|Vulkan|ROCm|SYCL)\d+:\s*(.+?)\s*\((\d+) MiB,\s*\d+ MiB free\)/);
    if (m) out.push({ name: m[1], totalMB: Number(m[2]) });
  }
  return out;
}

/**
 * Several cards of the same kind: llama.cpp splits the model's layers over them, so their memory
 * adds up; each token still runs through every card in turn, so the speed is the slowest card's.
 */
function combine(cards) {
  if (!cards.length) return null;
  const totalMB = cards.reduce((a, c) => a + c.totalMB, 0);
  const slow = cards.reduce((a, c) => (c.bandwidthGBs < a.bandwidthGBs ? c : a));
  const name = cards.length > 1 ? `${cards[0].name} ×${cards.length}` : cards[0].name;
  return { ...slow, name, totalMB, cards: cards.length };
}

let cached = null;
let cachedFor = '';
let tries = 0; // readings without a graphics card so far: kept only after a few, in case nvidia-smi only hiccupped

/** The graphics memory the engine in use can fill, or null (processor only, or built-in graphics only). */
async function readGpu() {
  const engines = require('./engines.cjs');
  const id = engines.using();
  if (id === 'cpu') return null;
  const g = await run(sysProgram('nvidia-smi'), ['--query-gpu=name,memory.total,clocks.max.memory', '--format=csv,noheader,nounits']);
  const nvidia = g.split(/\r?\n/).map((l) => l.split(',').map((s) => s.trim())).filter((p) => p.length === 3 && p[0])
    .map(([name, total, clock]) => {
      const totalMB = Number(total) || 0;
      const bits = busBits(name, totalMB);
      return { name, totalMB, memClockMHz: Number(clock) || 0, busBits: bits, bandwidthGBs: gpuBandwidthGBs(Number(clock) || 0, bits) };
    });
  // Cards turned off in Settings › Models › Hardware are not counted (the engine cannot see them).
  const off = require('./hwinfo.cjs').get().gpusOff;
  // nvidia-smi lists cards in index order (0, 1, ...), the same order as the reading above.
  const usable = off.length ? nvidia.filter((_, n) => !off.includes(n)) : nvidia;
  if (id === 'cuda' || id === 'cuda12') return combine(usable);
  // Other engines: the cards they list, without built-in graphics (those share the system memory,
  // so the model runs at system-memory speed and the system-memory rules apply).
  const list = await engines.gpus();
  const same = (a, b) => a.toLowerCase().replace(/\s+/g, ' ').trim() === b.toLowerCase().replace(/\s+/g, ' ').trim();
  const devices = parseDevices(await run(engines.server(), ['--list-devices'], 15000))
    .filter((d) => !list.some((w) => w.integrated && same(w.name, d.name)));
  return combine(devices.map((d) => nvidia.find((n) => same(n.name, d.name))
    || { name: d.name, totalMB: d.totalMB, memClockMHz: 0, busBits: bySize(d.totalMB), bandwidthGBs: guessBandwidthGBs(d.totalMB) }));
}

/** { gpu: { name, totalMB, memClockMHz, busBits, bandwidthGBs, cards } | null, ram: { totalMB, mts, sticks, bandwidthGBs } } */
async function specs() {
  const engineId = await require('./engines.cjs').refresh();
  if (cached && cachedFor === engineId) return cached;
  const gpu = await readGpu();
  const r = process.platform === 'win32'
    ? await run(sysProgram('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_PhysicalMemory | ForEach-Object { "$($_.ConfiguredClockSpeed),$($_.Speed)" }'], 10000)
    : '';
  const sticks = r.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const mts = Math.max(0, ...sticks.map((l) => Number(l.split(',')[0]) || Number(l.split(',')[1]) || 0)) || 4800;
  const ram = { totalMB: Math.round(os.totalmem() / 1048576), mts, sticks: sticks.length || 2, bandwidthGBs: ramBandwidthGBs(mts, sticks.length || 2) };
  const result = { gpu, ram };
  if (gpu || engineId === 'cpu' || ++tries >= 3) { cached = result; cachedFor = engineId; }
  return result;
}

/** Reads the hardware again at the next look (after a card was turned on or off). */
function forget() { cached = null; cachedFor = ''; tries = 0; }

module.exports = { specs, forget, busBits, gpuBandwidthGBs, ramBandwidthGBs, parseDevices, combine, guessBandwidthGBs };
