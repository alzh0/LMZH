// Reads an ordinary file through one open handle: the checks (is it a file, how big is it) and the read
// all look at the same file, so it cannot be swapped for another one between the check and the read.
// The file is opened non-blocking where the system has that flag, so a named pipe or a device fails the
// "ordinary file" check instead of hanging the read.
const fs = require('node:fs');

const FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0);

/**
 * Calls `use({ size, read })` with the file open, then closes it. Returns `use`'s result, or
 * `notFile()` when the path is not an ordinary file. `read(max)` returns at most `max` bytes (the
 * whole file when `max` is left out). Throws when the file cannot be opened.
 */
function withFile(file, use, notFile = () => null) {
  const fd = fs.openSync(file, FLAGS);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return notFile();
    const read = (max = st.size) => {
      const buf = Buffer.alloc(Math.max(0, Math.min(max, st.size)));
      let n = 0;
      while (n < buf.length) {
        const got = fs.readSync(fd, buf, n, buf.length - n, n);
        if (!got) break;
        n += got;
      }
      return buf.subarray(0, n);
    };
    return use({ size: st.size, read });
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { withFile };
