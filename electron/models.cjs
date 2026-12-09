// Finds GGUF models in the user's model folders (read only: never moves, renames or deletes).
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

function quantOf(fileName) {
  const m = fileName.match(/(I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32)(?=\.gguf$)/i);
  return m ? m[1].toUpperCase() : '';
}

function details(file) {
  const st = fs.statSync(file);
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs) return { size: st.size, info: hit.info };
  let info = null;
  try { info = modelInfo(readGguf(file).values); } catch { /* unreadable: listed without details */ }
  cache.set(file, { mtimeMs: st.mtimeMs, info });
  return { size: st.size, info };
}

/**
 * The picture add-on (mmproj) that lets a model see images: an mmproj .gguf in the model's own folder.
 * With several, the full-precision one is preferred (F16, then BF16, then Q8, then any).
 */
function visionFor(file) {
  let names = [];
  try { names = fs.readdirSync(path.dirname(file)).filter((n) => /mmproj.*\.gguf$/i.test(n)); } catch { return ''; }
  if (!names.length) return '';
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
      const { size, info } = details(file);
      const base = path.basename(file);
      // The same file twice (a copy in another folder) is listed once, from the first folder.
      const key = `${base.toLowerCase()}|${size}`;
      if (seen.has(key)) continue;
      seen.add(key);
      models.push({
        file, folder, size, quant: quantOf(base),
        name: info?.name || base.replace(/\.gguf$/i, ''),
        info,
        vision: visionFor(file),
        load: settings.models[file] || null,
      });
    }
  }
  return models.sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { list, visionFor };
