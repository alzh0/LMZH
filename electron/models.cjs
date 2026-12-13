// Finds GGUF models in the user's model folders (read only: never moves, renames or deletes; Delete in
// a model's menu is electron/modelLib.cjs, and only on the user's confirmed click).
const fs = require('node:fs');
const path = require('node:path');
const { readGguf, modelInfo } = require('./gguf.cjs');

const MAX_DEPTH = 4;
const cache = new Map(); // file -> { mtimeMs, info }

function findGguf(dir, depth = 0, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && depth < MAX_DEPTH) findGguf(full, depth + 1, out);
    else if (e.isFile() && /\.gguf$/i.test(e.name) && !/mmproj/i.test(e.name)) out.push(full);
  }
  return out;
}

const SPLIT = /-(\d{5})-of-(\d{5})\.gguf$/i;

/** The size of every part of a split model, from its first part (missing parts count as 0). */
function splitTotal(first) {
  const m = path.basename(first).match(SPLIT);
  if (!m) return null;
  let total = 0;
  for (let i = 1; i <= Number(m[2]); i++) {
    const part = first.replace(SPLIT, `-${String(i).padStart(5, '0')}-of-${m[2]}.gguf`);
    try { total += fs.statSync(part).size; } catch { /* a missing part: shown by the engine when it loads */ }
  }
  return total;
}

/** Every part of a split model that is on the PC, from its first part. */
function splitParts(first) {
  const m = path.basename(first).match(SPLIT);
  if (!m) return [first];
  const out = [];
  for (let i = 1; i <= Number(m[2]); i++) {
    const part = first.replace(SPLIT, `-${String(i).padStart(5, '0')}-of-${m[2]}.gguf`);
    if (fs.existsSync(part)) out.push(part);
  }
  return out;
}

function quantOf(fileName) {
  fileName = fileName.replace(SPLIT, '.gguf'); // "Q4_K_M-00001-of-00003.gguf" is a Q4_K_M model
  // IQ4_XS, and the ternary TQ1_0 / PQ2_0 / PTQ1_0 when the letters start a word.
  const m = fileName.match(/((?<![a-z])(?:PT|P|T|I)Q\d(?:_[A-Z0-9]+)*|Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32)(?=\.gguf$)/i);
  return m ? m[1].toUpperCase() : '';
}

function details(file) {
  const st = fs.statSync(file);
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs) return { size: st.size, info: hit.info, changed: st.mtimeMs };
  let info = null;
  try { const g = readGguf(file); info = modelInfo(g.values, g.tensorTypes); } catch { /* unreadable: listed without details */ }
  cache.set(file, { mtimeMs: st.mtimeMs, info });
  return { size: st.size, info, changed: st.mtimeMs };
}

/**
 * The picture add-on (mmproj) that lets a model see images: an mmproj .gguf in the model's own folder.
 * With several, the full-precision one is preferred (F16, then BF16, then Q8, then any).
 */
function visionFor(file) {
  let names = [];
  try { names = fs.readdirSync(path.dirname(file)).filter((n) => /mmproj.*\.gguf$/i.test(n)); } catch { return ''; }
  if (!names.length) return '';
  // Words of the model's name (without its quant): an add-on whose name shares the family word fits it.
  const words = (n) => n.toLowerCase().replace(/\.gguf$/, '').replace(/mmproj/g, '').split(/[^a-z0-9.]+/).filter((w) => w.length >= 3 && !/^(i?q\d|f16|bf16|f32|gguf|model|ud|instruct|it)/.test(w));
  const mine = new Set(words(path.basename(file)));
  const fitting = names.filter((n) => words(n).some((w) => mine.has(w)));
  const allGguf = (() => { try { return fs.readdirSync(path.dirname(file)).filter((n) => /\.gguf$/i.test(n) && !/mmproj/i.test(n)).length; } catch { return 0; } })();
  if (fitting.length) names = fitting;
  else if (allGguf > 1) return ''; // several models share this folder: never guess which one the add-on belongs to
  const rank = (n) => (/f16/i.test(n) && !/bf16/i.test(n) ? 0 : /bf16/i.test(n) ? 1 : /q8/i.test(n) ? 2 : 3);
  names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return path.join(path.dirname(file), names[0]);
}

/** Every model in the folders, with its saved load settings. */
function list(settings) {
  const seen = new Set();
  const models = [];
  for (const folder of settings.modelFolders) {
    for (const file of findGguf(folder)) {
      const part = path.basename(file).match(SPLIT);
      if (part && part[1] !== '00001') continue; // the other parts belong to the first one
      let d;
      try { d = details(file); } catch { continue; } // gone since the folder was read (a drive removed)
      const { info } = d;
      // Picture models (Images) carry no architecture; they are listed on the Images page instead.
      if (!info?.arch && require('./imageKits.cjs').isImageGguf(file)) continue;
      const size = (part && splitTotal(file)) || d.size;
      const base = path.basename(file);
      // The same file twice (a copy in another folder) is listed once, from the first folder.
      const key = `${base.toLowerCase()}|${size}`;
      if (seen.has(key)) continue;
      seen.add(key);
      models.push({
        file, folder, size, quant: quantOf(base), changed: d.changed,
        // Every file of a split model (the first part is `file`), for Delete.
        parts: part ? splitParts(file) : [file],
        name: info?.name || base.replace(SPLIT, '').replace(/\.gguf$/i, ''),
        info,
        vision: visionFor(file),
        load: settings.models[file] || null,
      });
    }
  }
  return models.sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { list, visionFor, splitParts };
