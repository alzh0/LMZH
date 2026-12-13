// Deleting for good: the file's bytes are overwritten with zeros and flushed to the disk before the
// file is removed, so a deleted chat, picture or recording is not left readable in the freed space.
// (On an SSD the drive may still keep old copies of a block for a while; Windows' TRIM tells it the
// space is free, and the drive erases it soon after. Overwriting first is still the best an app can do.)
const fs = require('node:fs');

const CHUNK = 1024 * 1024;
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** Waits `ms` without giving up the thread (these are short waits for antivirus or the indexer). */
function pause(ms) { const until = Date.now() + ms; while (Date.now() < until) { /* wait */ } }

/** Runs `fn`, trying again a few times while Windows briefly holds the file. */
function retry(fn) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (i >= 4 || !BUSY.has(e.code)) throw e;
      pause(40 * (i + 1));
    }
  }
}

/**
 * Overwrites an ordinary file's bytes with zeros through one open handle, then empties it. `seen` is the
 * lstat taken before: if the path was swapped for a link or another file in between, nothing is written.
 */
function zero(file, seen) {
  const fd = fs.openSync(file, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW || 0));
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return; // never write into a folder, pipe or device
    if (st.ino !== seen.ino || st.dev !== seen.dev) return; // not the file that was checked
    // A hard link: another name shares these bytes, so zeros would also empty that other file. Only
    // this name is removed (below); the bytes stay as long as the other name does.
    if (st.nlink > 1) return;
    const zeros = Buffer.alloc(Math.min(st.size, CHUNK));
    for (let at = 0; at < st.size; at += zeros.length) fs.writeSync(fd, zeros, 0, Math.min(zeros.length, st.size - at), at);
    fs.fsyncSync(fd);
    fs.ftruncateSync(fd, 0);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

/**
 * Deletes `file` for good: zeros, then removed. A missing file is fine (returns false). When the
 * zeros cannot be written (a read-only file, or one another program holds), the file is still removed.
 * A link is removed as a link: the file it points to is never touched.
 */
function wipeFile(file) {
  let st;
  try { st = fs.lstatSync(file); } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  if (st.isDirectory()) throw new Error('Not a file.');
  if (st.isFile()) { try { retry(() => zero(file, st)); } catch { /* removed below all the same */ } }
  try { retry(() => fs.unlinkSync(file)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return true;
}

module.exports = { wipeFile };
