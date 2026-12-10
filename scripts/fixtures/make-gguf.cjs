// Writes small GGUF files for tests: a header with the given values and tensor list, then zeroed data.
const fs = require('node:fs');

const T = { U32: 4, F32: 6, BOOL: 7, STR: 8, ARR: 9 };

function str(s) {
  const b = Buffer.from(String(s), 'utf8');
  const n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length));
  return Buffer.concat([n, b]);
}
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };

function value(v) {
  if (typeof v === 'string') return Buffer.concat([u32(T.STR), str(v)]);
  if (typeof v === 'boolean') return Buffer.concat([u32(T.BOOL), Buffer.from([v ? 1 : 0])]);
  if (Array.isArray(v)) { // a list of text (a vocabulary) or of numbers
    if (typeof v[0] === 'string') return Buffer.concat([u32(T.ARR), u32(T.STR), u64(v.length), ...v.map(str)]);
    return Buffer.concat([u32(T.ARR), u32(T.U32), u64(v.length), ...v.map(u32)]);
  }
  if (Number.isInteger(v)) return Buffer.concat([u32(T.U32), u32(v)]);
  const b = Buffer.alloc(4); b.writeFloatLE(v); return Buffer.concat([u32(T.F32), b]);
}

/**
 * Writes `file` with `values` ({ key: value }) and `tensors` ([{ name, dims, type }]). Each tensor gets
 * 32 zero bytes of data (enough for a header-only reader; not a runnable model).
 */
function makeGguf(file, values, tensors = []) {
  const parts = [Buffer.from('GGUF'), u32(3), u64(tensors.length), u64(Object.keys(values).length)];
  for (const [k, v] of Object.entries(values)) parts.push(str(k), value(v));
  tensors.forEach((t, i) => parts.push(str(t.name), u32(t.dims.length), ...t.dims.map(u64), u32(t.type), u64(i * 32)));
  let head = Buffer.concat(parts);
  const pad = (32 - (head.length % 32)) % 32;
  head = Buffer.concat([head, Buffer.alloc(pad), Buffer.alloc(32 * tensors.length)]);
  fs.writeFileSync(file, head);
  return file;
}

module.exports = { makeGguf };
