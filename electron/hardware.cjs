// What this PC's hardware can do, read once from the PC's own tools (nvidia-smi and Windows'
// memory list). Nothing here goes online. Used by the "Will it fit?" estimate.
const { execFile } = require('node:child_process');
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

let cached = null;
let tries = 0; // readings without a graphics card so far: kept only after a few, in case nvidia-smi only hiccupped

/** { gpu: { name, totalMB, memClockMHz, busBits, bandwidthGBs } | null, ram: { totalMB, mts, sticks, bandwidthGBs } } */
async function specs() {
  if (cached) return cached;
  const g = await run('nvidia-smi', ['--query-gpu=name,memory.total,clocks.max.memory', '--format=csv,noheader,nounits']);
  let gpu = null;
  if (g) {
    const [name, total, clock] = g.split('\n')[0].split(',').map((s) => s.trim());
    const totalMB = Number(total) || 0;
    const bits = busBits(name, totalMB);
    gpu = { name, totalMB, memClockMHz: Number(clock) || 0, busBits: bits, bandwidthGBs: gpuBandwidthGBs(Number(clock) || 0, bits) };
  }
  const r = process.platform === 'win32'
    ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_PhysicalMemory | ForEach-Object { "$($_.ConfiguredClockSpeed),$($_.Speed)" }'], 10000)
    : '';
  const sticks = r.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const mts = Math.max(0, ...sticks.map((l) => Number(l.split(',')[0]) || Number(l.split(',')[1]) || 0)) || 4800;
  const ram = { totalMB: Math.round(os.totalmem() / 1048576), mts, sticks: sticks.length || 2, bandwidthGBs: ramBandwidthGBs(mts, sticks.length || 2) };
  const result = { gpu, ram };
  if (gpu || ++tries >= 3) cached = result;
  return result;
}

module.exports = { specs, busBits, gpuBandwidthGBs, ramBandwidthGBs };
