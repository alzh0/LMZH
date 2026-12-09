// Graphics-card memory in use, from NVIDIA's own tool on this PC (no network).
const { execFile } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');

let lastTotalMB = 0; // the card's size from the last reading (0 before the first)

function memory() {
  return new Promise((resolve) => {
    execFile(sysProgram('nvidia-smi'), ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 4000 }, (err, out) => {
        if (err) return resolve(null);
        const [name, used, total] = String(out).split('\n')[0].split(',').map((s) => s.trim());
        lastTotalMB = Number(total) || lastTotalMB;
        resolve({ name, usedMB: Number(used), totalMB: Number(total) });
      });
  });
}

module.exports = { memory, totalMB: () => lastTotalMB };
