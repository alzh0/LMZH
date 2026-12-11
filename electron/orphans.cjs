// The engines LMZH started, by process id, kept in a small file in the data folder. If LMZH ends
// without closing them (a crash, or ended from Task Manager), the next start finds and ends them, so
// they do not keep holding graphics memory. Only llama.cpp's and stable-diffusion.cpp's own programs are ever ended.
const { app } = require('electron');
const { sysProgram } = require('./sysprog.cjs');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const NAMES = ['llama-server', 'llama-fit-params', 'sd-server', 'sd-cli'];
const file = () => path.join(app.getPath('userData'), 'engines-running.json');
const running = new Set();

function write() {
  try { fs.writeFileSync(file(), JSON.stringify([...running])); } catch { /* best effort */ }
}
function record(pid) { if (pid) { running.add(pid); write(); } }
function forget(pid) { if (running.delete(pid)) write(); }

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: 10000 }, (err, out) => resolve(err ? '' : String(out)));
});

/** The program name of a running process, or '' (gone). */
async function nameOf(pid) {
  if (process.platform === 'win32') {
    const out = await run(sysProgram('tasklist'), ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    const m = out.match(/^"([^"]+)"/m);
    return m ? m[1].replace(/\.exe$/i, '') : '';
  }
  try { return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim(); } catch { return ''; }
}

/** At start: ends the engines a previous LMZH left running. */
async function cleanup() {
  let pids = [];
  try { pids = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return 0; }
  let ended = 0;
  for (const pid of Array.isArray(pids) ? pids.filter(Number.isInteger) : []) {
    if (!NAMES.includes(await nameOf(pid))) continue; // gone, or the number now belongs to another program
    if (process.platform === 'win32') await run(sysProgram('taskkill'), ['/pid', String(pid), '/T', '/F']);
    else { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
    ended++;
  }
  try { fs.rmSync(file(), { force: true }); } catch { /* best effort */ }
  return ended;
}

module.exports = { record, forget, cleanup };
