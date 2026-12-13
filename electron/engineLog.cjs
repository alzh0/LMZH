// The raw engine log for the Local server page: the end of llama-server's own log files in LMZH's logs
// folder (engine.log for the main model, engine-extra-N.log for models kept loaded alongside). Read
// only; only those file names are ever opened, whatever the window asks for.
const fs = require('node:fs');
const path = require('node:path');

const NAME = /^engine(-extra-\d{1,4})?\.log$/;
const MAX_READ = 256 * 1024; // the most sent to the window at once

/** The engine logs that exist now, main first. */
function files(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => NAME.test(n)); } catch { return []; }
  const num = (n) => Number((n.match(/-(\d+)\.log$/) || [0, 0])[1]);
  return names.sort((a, b) => num(a) - num(b)).map((n) => ({ name: n, label: n === 'engine.log' ? 'Main model' : `Model alongside ${num(n)}` }));
}

/**
 * The log `name` from byte `from` on (the last 256 KB at most). `from` past the end means the engine
 * started again and wrote a new log: it is read from the start (`reset`).
 */
function read(dir, name, from = -1) {
  const n = String(name || '');
  if (!NAME.test(n)) throw new Error('Not an engine log.');
  const file = path.join(dir, n);
  // One open handle for the size and the read, so both see the same ordinary file.
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { text: '', size: 0, reset: true }; }
  let size = 0;
  let start = 0;
  let reset = true;
  let buf = Buffer.alloc(0);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return { text: '', size: 0, reset: true };
    size = st.size;
    const f = Number(from);
    reset = !(Number.isInteger(f) && f >= 0 && f <= size);
    start = reset ? 0 : f;
    if (size - start > MAX_READ) start = size - MAX_READ;
    if (start >= size) return { text: '', size, reset };
    buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
  } finally { fs.closeSync(fd); }
  let text = buf.toString('utf8');
  if (start > 0 && reset) text = text.slice(text.indexOf('\n') + 1); // starts at a whole line
  return { text, size, reset };
}

module.exports = { files, read, NAME };
