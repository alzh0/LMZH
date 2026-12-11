// Picture models ("kits") in the user's model folders. A kit is every file one picture model needs:
// the picture model itself, often a text reader (a small language model that turns the prompt into
// numbers) and a VAE (turns the result into pixels). Read only: files are never moved or changed.
//
// Picture GGUFs carry no name or architecture, only tensors, so the family is told from a few tensor
// names and shapes. Single-file checkpoints (.safetensors) are told from their header's key names.
// Pickle files (.ckpt, .pt, .pth) are never read or offered: they can hold code.
const fs = require('node:fs');
const path = require('node:path');
const { readGguf, modelInfo } = require('./gguf.cjs');

const MAX_DEPTH = 4;
const MAX_HEADER = 64 * 1024 * 1024; // a safetensors header (SDXL's is about 200 KB)

// Each family: how LMZH runs it, its default settings, and its license as shown to the user.
const FAMILIES = {
  'z-image': {
    label: 'Z-Image', textDim: 2560, vaeChannels: 16, negative: false,
    defaults: { steps: 8, cfg: 1, sampler: 'euler', scheduler: 'discrete' },
    license: { id: 'apache-2.0', name: 'Apache 2.0', summary: 'Free, including commercial use', commercial: true },
  },
  'flux2-klein-4b': {
    label: 'FLUX.2 [klein] 4B', textDim: 2560, vaeChannels: 32, negative: false,
    defaults: { steps: 4, cfg: 1, sampler: 'euler', scheduler: 'flux2' },
    license: { id: 'apache-2.0', name: 'Apache 2.0', summary: 'Free, including commercial use', commercial: true },
  },
  'flux2-klein-9b': {
    label: 'FLUX.2 [klein] 9B', textDim: 4096, vaeChannels: 32, negative: false,
    defaults: { steps: 4, cfg: 1, sampler: 'euler', scheduler: 'flux2' },
    license: { id: 'flux-non-commercial', name: 'FLUX Non-Commercial License', summary: 'Non-commercial only', commercial: false },
  },
  'flux2-dev': {
    label: 'FLUX.2 [dev]', textDim: 5120, vaeChannels: 32, negative: false,
    defaults: { steps: 28, cfg: 1, sampler: 'euler', scheduler: 'flux2', distilled: 4 },
    license: { id: 'flux-non-commercial', name: 'FLUX Non-Commercial License', summary: 'Non-commercial only', commercial: false },
  },
  sdxl: {
    label: 'SDXL', textDim: 0, vaeChannels: 4, negative: true,
    defaults: { steps: 20, cfg: 7, sampler: 'euler_a', scheduler: 'discrete' },
    license: { id: 'openrail++', name: 'CreativeML Open RAIL++-M', summary: 'Free, with a list of uses that are not allowed', commercial: true },
  },
};

/** The family of a picture GGUF from its tensors ('' for anything else, chat models included). */
function ggufFamily(g) {
  if (!g || g.values['general.architecture']) return '';
  const names = g.tensorNames || [];
  const has = (p) => names.some((n) => n.startsWith(p));
  if (has('cap_embedder') || has('context_refiner')) {
    const dim = (g.tensorShapes['cap_embedder.1.weight'] || [])[0];
    return !dim || dim === 2560 ? 'z-image' : '';
  }
  if (has('double_blocks') && (g.tensorShapes['txt_in.weight'] || []).length) { // FLUX.2: its text width names the size
    const width = g.tensorShapes['txt_in.weight'][0];
    if (width === 7680) return 'flux2-klein-4b';
    if (width === 12288) return 'flux2-klein-9b';
    if (width === 15360) return 'flux2-dev';
  }
  return '';
}

/** True for a GGUF that is a picture model (so the chat model list leaves it out). */
function isImageGguf(file) {
  try {
    const g = readGguf(file);
    if (g.values['general.architecture']) return false;
    const names = g.tensorNames || [];
    return names.some((n) => /^(cap_embedder|context_refiner|double_blocks|single_blocks|joint_blocks|input_blocks|model\.diffusion_model)/.test(n));
  } catch { return false; }
}

/** The key names and a few shapes in a .safetensors header (never the weights). */
function readSafetensorsHeader(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(8);
    if (fs.readSync(fd, head, 0, 8, 0) !== 8) throw new Error('too short');
    const len = Number(head.readBigUInt64LE(0));
    if (!len || len > MAX_HEADER) throw new Error('header size');
    const buf = Buffer.alloc(len);
    if (fs.readSync(fd, buf, 0, len, 8) !== len) throw new Error('header cut');
    const json = JSON.parse(buf.toString('utf8'));
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('header');
    return json;
  } finally { fs.closeSync(fd); }
}

/** What a .safetensors file is: { kind: 'sdxl' | 'vae' | '', channels } (VAE latent channels). */
function safetensorsKind(file) {
  let h;
  try { h = readSafetensorsHeader(file); } catch { return { kind: '' }; }
  const keys = Object.keys(h);
  const has = (p) => keys.some((k) => k.startsWith(p));
  if (has('conditioner.embedders.1.') && has('model.diffusion_model.')) return { kind: 'sdxl' };
  // Upscalers (ESRGAN, MoSR and similar): their own layer names, no decoder or diffusion model.
  if (has('gblocks.') || has('conv_first.') || has('body.0.rdb') || (has('model.0.') && has('model.1.sub.'))) return { kind: 'upscaler' };
  const conv = h['decoder.conv_in.weight'];
  if (conv && Array.isArray(conv.shape) && conv.shape.length === 4 && has('encoder.')) return { kind: 'vae', channels: conv.shape[1] };
  return { kind: '' };
}

/** Every .gguf and .safetensors under `dir` (pickle formats are never listed). */
function findFiles(dir, depth = 0, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && depth < MAX_DEPTH) findFiles(full, depth + 1, out);
    else if (e.isFile() && /\.(gguf|safetensors)$/i.test(e.name)) out.push(full);
  }
  return out;
}

const cache = new Map(); // file -> { mtimeMs, size, what }
/** What one file is, read once per change: { type: 'model', family } | { type: 'text', dim, name } | { type: 'vae', channels } | null. */
function classify(file) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.what;
  let what = null;
  try {
    if (/\.gguf$/i.test(file)) {
      const g = readGguf(file);
      const fam = ggufFamily(g);
      if (fam) what = { type: 'model', family: fam };
      else if (g.values['general.architecture'] === 'qwen3' || g.values['general.architecture'] === 'mistral3' || g.values['general.architecture'] === 'llama') {
        const info = modelInfo(g.values, g.tensorTypes);
        what = { type: 'text', dim: info.embed, arch: info.arch, name: path.basename(file) };
      }
    } else {
      const k = safetensorsKind(file);
      if (k.kind === 'sdxl') what = { type: 'model', family: 'sdxl' };
      else if (k.kind === 'vae') what = { type: 'vae', channels: k.channels };
      else if (k.kind === 'upscaler') what = { type: 'upscaler' };
    }
  } catch { what = null; }
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, what });
  return what;
}

/**
 * The folders a kit's other parts may sit in: the model's own folder, its vae / text encoder subfolders,
 * and (the layout other apps use: models/diffusion_models, models/text_encoders, models/vae) its parent's.
 */
function partFolders(file) {
  const own = path.dirname(file);
  const up = path.dirname(own);
  const subs = ['vae', 'text_encoders', 'text_encoder', 'clip', 'llm'];
  return [own, ...subs.map((s) => path.join(own, s)), ...subs.map((s) => path.join(up, s))];
}

/** Text readers ranked for a family: the instruction-tuned Qwen3 4B suits Z-Image best. */
function rankText(family, t) {
  let r = 0;
  if (family === 'z-image' && /instruct/i.test(t.name)) r -= 2;
  if (/q8_0/i.test(t.name)) r -= 1;
  return r;
}

/**
 * Every picture-model kit in `folders`: [{ id, name, family, label, license, defaults, negative, model,
 * text, vae, missing: [] , size }]. A kit with a missing part is listed with what it still needs.
 */
function list(folders) {
  const files = [];
  const seen = new Set();
  for (const f of folders || []) for (const file of findFiles(f)) if (!seen.has(file.toLowerCase())) { seen.add(file.toLowerCase()); files.push(file); }
  const kits = [];
  for (const file of files) {
    const what = classify(file);
    if (!what || what.type !== 'model') continue;
    const fam = FAMILIES[what.family];
    const near = files.filter((f) => partFolders(file).some((d) => path.dirname(f).toLowerCase() === d.toLowerCase()));
    const name = path.basename(file).replace(/\.(gguf|safetensors)$/i, '');
    // Z-Image and Z-Image Turbo share their tensors; the Turbo one is distilled to a few steps.
    const turbo = what.family === 'z-image' && /turbo/i.test(name);
    const kit = {
      id: file, family: what.family, label: turbo ? 'Z-Image Turbo' : fam.label, name,
      license: fam.license, defaults: turbo || what.family !== 'z-image' ? fam.defaults : { ...fam.defaults, steps: 28, cfg: 4 },
      negative: fam.negative || (what.family === 'z-image' && !turbo), model: file, text: '', vae: '', missing: [],
    };
    if (fam.textDim) {
      const texts = near.map((f) => ({ f, w: classify(f) })).filter((x) => x.w && x.w.type === 'text' && x.w.dim === fam.textDim)
        .sort((a, b) => rankText(what.family, a.w) - rankText(what.family, b.w));
      if (texts.length) kit.text = texts[0].f; else kit.missing.push('text reader');
    }
    const vaes = near.map((f) => ({ f, w: classify(f) })).filter((x) => x.w && x.w.type === 'vae' && x.w.channels === fam.vaeChannels);
    if (vaes.length) kit.vae = vaes[0].f;
    else if (what.family !== 'sdxl') kit.missing.push('VAE'); // SDXL checkpoints carry their own
    kit.size = [kit.model, kit.text, kit.vae].filter(Boolean).reduce((a, f) => { try { return a + fs.statSync(f).size; } catch { return a; } }, 0);
    kits.push(kit);
  }
  return kits.sort((a, b) => a.label.localeCompare(b.label) || a.name.localeCompare(b.name));
}

/** The upscalers (picture enlargers) in `folders`: [{ file, name, size }], .safetensors only. */
function upscalers(folders) {
  const out = [];
  const seen = new Set();
  for (const f of folders || []) {
    for (const file of findFiles(f)) {
      if (!/\.safetensors$/i.test(file) || seen.has(file.toLowerCase())) continue;
      seen.add(file.toLowerCase());
      const what = classify(file);
      if (what && what.type === 'upscaler') { let size = 0; try { size = fs.statSync(file).size; } catch { /* gone */ } out.push({ file, name: path.basename(file).replace(/\.safetensors$/i, ''), size }); }
    }
  }
  return out;
}

/** The engine's arguments for a kit's files. */
function engineArgs(kit) {
  if (kit.family === 'sdxl') return ['-m', kit.model, ...(kit.vae ? ['--vae', kit.vae] : [])];
  return ['--diffusion-model', kit.model, '--llm', kit.text, '--vae', kit.vae];
}

module.exports = { FAMILIES, list, upscalers, classify, ggufFamily, isImageGguf, safetensorsKind, engineArgs, partFolders };
