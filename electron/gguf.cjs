// Reads the details stored at the start of a GGUF model file (read only, never writes).
// Only plain values are kept; long lists (the tokenizer's words) are skipped.
const fs = require('node:fs');

const T = { U8: 0, I8: 1, U16: 2, I16: 3, U32: 4, I32: 5, F32: 6, BOOL: 7, STR: 8, ARR: 9, U64: 10, I64: 11, F64: 12 };
const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

const MAX_STR = 1 << 20;     // one text value: 1 MB (real ones are far shorter)
const MAX_LIST = 20000000;   // a list's items (vocabularies have up to a few hundred thousand)
const MAX_NESTED = 100000;   // lists of lists, read item by item
const MAX_KEYS = 100000;     // values in the header
const MAX_TENSORS = 1000000; // tensors listed in the header (big models have a few thousand)
const MAX_DIMS = 8;          // a tensor's dimensions (ggml uses at most 4)

// Tensor formats (ggml types) the bundled llama.cpp engine can load: 0-43 without the removed ones.
// A file with any other type (another build's own format) fails in the engine with "invalid ggml type".
const ENGINE_TYPE_COUNT = 44;
const REMOVED_TYPES = new Set([4, 5, 31, 32, 33, 36, 37, 38]);
// Names of formats only other builds know, so the message can say which one a file needs.
const OTHER_TYPES = { 142: 'PQ2_0', 143: 'PTQ1_0' };
const typeSupported = (t) => Number.isInteger(t) && t >= 0 && t < ENGINE_TYPE_COUNT && !REMOVED_TYPES.has(t);
const typeName = (t) => OTHER_TYPES[t] || `type ${t}`;

// Speed-up helpers, not chat models: they read the hidden states of the model they were trained
// for, so they only run beside it (speculative decoding), never on their own.
const HELPER_ARCHS = { dflash: 'draft-dflash', eagle3: 'draft-eagle3' };

class Reader {
  constructor(fd) { this.fd = fd; this.pos = 0; this.buf = Buffer.alloc(0); this.bufStart = 0; }
  ensure(n) {
    const off = this.pos - this.bufStart;
    if (off + n <= this.buf.length) return off;
    const size = Math.max(n, 1 << 20);
    const b = Buffer.alloc(size);
    const got = fs.readSync(this.fd, b, 0, size, this.pos);
    if (got < n) throw new Error('GGUF file ended early');
    this.buf = b.subarray(0, got); this.bufStart = this.pos;
    return 0;
  }
  take(n) { const o = this.ensure(n); this.pos += n; return o; }
  u32() { const o = this.take(4); return this.buf.readUInt32LE(o); }
  u64() { const o = this.take(8); return Number(this.buf.readBigUInt64LE(o)); }
  // Limits keep a damaged or hostile file from freezing LMZH or filling its memory.
  str() { const n = this.u64(); if (n > MAX_STR) throw new Error('GGUF text too long'); const o = this.take(n); return this.buf.toString('utf8', o, o + n); }
  skip(n) { this.pos += n; }
  value(type) {
    switch (type) {
      case T.U8: { const o = this.take(1); return this.buf.readUInt8(o); }
      case T.I8: { const o = this.take(1); return this.buf.readInt8(o); }
      case T.U16: { const o = this.take(2); return this.buf.readUInt16LE(o); }
      case T.I16: { const o = this.take(2); return this.buf.readInt16LE(o); }
      case T.U32: return this.u32();
      case T.I32: { const o = this.take(4); return this.buf.readInt32LE(o); }
      case T.F32: { const o = this.take(4); return this.buf.readFloatLE(o); }
      case T.BOOL: { const o = this.take(1); return this.buf.readUInt8(o) !== 0; }
      case T.STR: return this.str();
      case T.U64: return this.u64();
      case T.I64: { const o = this.take(8); return Number(this.buf.readBigInt64LE(o)); }
      case T.F64: { const o = this.take(8); return this.buf.readDoubleLE(o); }
      case T.ARR: {
        const itemType = this.u32();
        const count = this.u64();
        if (count > MAX_LIST) throw new Error('GGUF list too long');
        if (itemType === T.STR) { for (let i = 0; i < count; i++) this.skip(this.u64()); }
        else if (SIZE[itemType]) this.skip(SIZE[itemType] * count);
        else if (count > MAX_NESTED) throw new Error('GGUF list too deep');
        else for (let i = 0; i < count; i++) this.value(itemType);
        return { array: count };
      }
      default: throw new Error(`Unknown GGUF value type ${type}`);
    }
  }
}

/**
 * Returns { version, values, tensorTypes }: every plain key/value, and the distinct tensor formats
 * (ggml type numbers) the file uses. Throws if not GGUF.
 */
function readGguf(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const r = new Reader(fd);
    const o = r.take(4);
    if (r.buf.toString('latin1', o, o + 4) !== 'GGUF') throw new Error('Not a GGUF file');
    const version = r.u32();
    const tensorCount = r.u64();
    const kvCount = r.u64();
    if (kvCount > MAX_KEYS) throw new Error('Too many GGUF values');
    const values = {};
    for (let i = 0; i < kvCount; i++) {
      const key = r.str();
      const v = r.value(r.u32());
      if (typeof v !== 'object') values[key] = v;
      else if (v && typeof v.array === "number") values[`${key}#count`] = v.array; // the size of a list (the vocabulary, say)
    }
    // The tensor list follows the values: name, dimensions, type, offset. Only the types are kept.
    // A damaged list keeps the values but no types (half-read entries would be guesses): the engine
    // then gives its own reason when it loads.
    let types = new Set();
    const names = { sample: [], shapes: {} };
    try { readTensorTypes(r, tensorCount, types, names); } catch { types = new Set(); }
    return { version, values, tensorTypes: [...types].sort((a, b) => a - b), tensorCount, tensorNames: names.sample, tensorShapes: names.shapes };
  } finally {
    fs.closeSync(fd);
  }
}

// Picture models (stable-diffusion.cpp's GGUFs) carry no values, only tensors: a few names and the
// shape of these tensors tell which model a file is (see imageKits.cjs).
const NAME_SAMPLE = 64;
const SHAPE_NAMES = new Set(['txt_in.weight', 'cap_embedder.1.weight', 'context_embedder.weight', 'img_in.weight']);

/**
 * Reads the tensor list's entries (name, dimensions, type, data offset) and keeps each type, the first
 * names and the shape of a few known tensors.
 */
function readTensorTypes(r, tensorCount, types, names = { sample: [], shapes: {} }) {
  if (tensorCount > MAX_TENSORS) throw new Error('Too many GGUF tensors');
  for (let i = 0; i < tensorCount; i++) {
    const n = r.u64();
    if (n > MAX_STR) throw new Error('GGUF tensor name too long');
    const o = r.take(n);
    const name = n <= 200 ? r.buf.toString('utf8', o, o + n) : '';
    if (names.sample.length < NAME_SAMPLE && name) names.sample.push(name);
    const dims = r.u32();
    if (dims > MAX_DIMS) throw new Error('GGUF tensor has too many dimensions');
    if (SHAPE_NAMES.has(name)) {
      const shape = [];
      for (let d = 0; d < dims; d++) shape.push(r.u64());
      names.shapes[name] = shape;
    } else r.skip(8 * dims);
    types.add(r.u32());
    r.skip(8);
  }
}

/**
 * The tensor formats in `tensorTypes` that the bundled engine cannot load, by name ('PTQ1_0'), or
 * [] when it can load them all.
 */
function unsupportedTypes(tensorTypes) {
  return (tensorTypes || []).filter((t) => !typeSupported(t)).map(typeName);
}

/** The details LMZH uses, from a GGUF's values (and its tensor formats, when read). */
function modelInfo(values, tensorTypes = []) {
  const arch = values['general.architecture'] || '';
  const get = (k) => values[`${arch}.${k}`];
  const unsupported = unsupportedTypes(tensorTypes);
  const heads = get('attention.head_count');
  const embed = get('embedding_length');
  const headDim = heads && embed ? embed / heads : undefined;
  return {
    arch,
    name: values['general.name'] || '',
    sizeLabel: values['general.size_label'] || '',
    layers: get('block_count') || 0,
    trainedContext: get('context_length') || 0,
    kvHeads: get('attention.head_count_kv') || heads || 0,
    keyLength: get('attention.key_length') || headDim || 0,
    valueLength: get('attention.value_length') || headDim || 0,
    experts: get('expert_count') || 0,
    expertsUsed: get('expert_used_count') || 0,
    fullAttentionInterval: get('full_attention_interval') || 0,
    slidingWindow: get('attention.sliding_window') || 0,
    keyLengthSwa: get('attention.key_length_swa') || 0,
    valueLengthSwa: get('attention.value_length_swa') || 0,
    // The vocabulary's fingerprint: a draft model must have the very same one as the model it helps.
    vocab: values['tokenizer.ggml.model'] && values['tokenizer.ggml.tokens#count']
      ? `${values['tokenizer.ggml.model']}|${values['tokenizer.ggml.pre'] || ''}|${values['tokenizer.ggml.tokens#count']}` : '',
    // Whether the chat template has tool calls (the template itself is long and stays out).
    toolTemplate: typeof values['tokenizer.chat_template'] === 'string' ? require('./toolfit.cjs').templateKnowsTools(values['tokenizer.chat_template']) : null,
    // A speed-up helper (DFlash, EAGLE-3): the engine's speculative type for it, and the hidden size
    // of the model it was trained for (its own embedding_length must be the same).
    helper: HELPER_ARCHS[arch] || '',
    targetHidden: HELPER_ARCHS[arch] ? Number(get('target_hidden_size')) || 0 : 0,
    embed: embed || 0,
    // Tensor formats the bundled engine cannot load (another build's own quantization).
    unsupported,
    // Who made it and where it came from (the Models table and its Hugging Face link), as text only.
    maker: String(values['general.organization'] || values['general.author'] || '').slice(0, 80),
    repo: String(values['general.source.huggingface.repository'] || values['general.source.url']
      || values['general.base_model.0.repo_url'] || values['general.url'] || '').slice(0, 300),
    // An embedding model (it turns text into numbers for search, it does not chat).
    embedding: get('pooling_type') !== undefined || /bert|t5encoder/i.test(arch),
  };
}

/** The plain-words reason a file cannot be loaded because of its formats, or '' when it can. */
function unsupportedMessage(unsupported) {
  if (!unsupported?.length) return '';
  const list = [...new Set(unsupported)].join(', ');
  return `This model uses a format LMZH's engine does not support yet (${list}). It needs a llama.cpp build that knows this format; download a standard version of the model (such as Q4_K_M) to use it now.`;
}

module.exports = { readGguf, modelInfo, unsupportedTypes, unsupportedMessage, HELPER_ARCHS };
