// Windows' own programs (PowerShell, taskkill, tasklist, net, netstat) by their full path in the
// Windows folder, so a file with the same name in the current folder or LMZH's folder is never
// started instead. NVIDIA's nvidia-smi is looked for where the driver installs it. Elsewhere (Linux)
// the name is returned as it is.
const fs = require('node:fs');
const path = require('node:path');

const cache = new Map();

/** The full path of a Windows program by its short name (powershell, taskkill, tasklist, net, netstat, nvidia-smi). */
function sysProgram(name) {
  if (process.platform !== 'win32') return name;
  if (cache.has(name)) return cache.get(name);
  const s32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  let out = {
    powershell: path.join(s32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    taskkill: path.join(s32, 'taskkill.exe'),
    tasklist: path.join(s32, 'tasklist.exe'),
    net: path.join(s32, 'net.exe'),
    netstat: path.join(s32, 'NETSTAT.EXE'),
  }[name];
  if (name === 'nvidia-smi') {
    const pf = process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files';
    out = [path.join(s32, 'nvidia-smi.exe'), path.join(pf, 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')]
      .find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } })
      || path.join(s32, 'nvidia-smi.exe'); // no NVIDIA driver: the call fails as "not found", never a look-alike
  }
  cache.set(name, out || name);
  return out || name;
}

module.exports = { sysProgram };
