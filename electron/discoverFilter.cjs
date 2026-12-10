// Discover AI models: the sorting and filters. Everything here works on real data read from
// Hugging Face (downloads, likes, dates, license, task) and on each file's real size with LMZH's
// own "Will it fit?" verdict. Pure functions, so they are tested without the internet.

const OPEN_LICENSES = ['apache-2.0', 'mit', 'bsd', 'bsd-2-clause', 'bsd-3-clause'];
const FAMILIES = {
  qwen: /qwen|qwq/i, gemma: /gemma/i, llama: /llama/i, mistral: /mistral|mixtral|ministral|devstral|magistral/i,
  deepseek: /deepseek/i, phi: /\bphi[-_ ]?\d/i, gptoss: /gpt-oss/i, granite: /granite/i, smollm: /smollm/i,
};
const FIT_RANK = { fits: 0, partly: 1, slow: 2, no: 3 };
const GB = 1024 ** 3; // the same GB the screen shows on each version

/** The quantization's bits from a name such as Q4_K_M, IQ3_XXS, UD-Q5_K_XL, BF16 (0 if unknown). */
function quantBits(q) {
  const s = String(q || '').toUpperCase();
  if (/BF16|F16/.test(s)) return 16;
  if (/F32/.test(s)) return 32;
  if (/MXFP4/.test(s)) return 4;
  const m = s.match(/I?Q(\d)/);
  return m ? Number(m[1]) : 0;
}

function matchesSize(size, range) {
  switch (range) {
    case 'lt5': return size < 5 * GB;
    case '5to15': return size >= 5 * GB && size < 15 * GB;
    case '15to40': return size >= 15 * GB && size < 40 * GB;
    case 'gt40': return size >= 40 * GB;
    default: return true;
  }
}

function matchesQuant(q, want) {
  if (!want || want === 'any') return true;
  const b = quantBits(q);
  if (want === '16') return b >= 16;
  return b === Number(want);
}

function matchesFit(v, want) {
  if (!want || want === 'any') return true;
  if (want === 'colibri') return !!v.colibri;
  if (!v.fit) return false;
  if (want === 'fits') return v.fit.level === 'fits';
  if (want === 'partly') return v.fit.level === 'fits' || v.fit.level === 'partly';
  return true;
}

function matchesLicense(lic, want) {
  const l = String(lic || '').toLowerCase();
  if (!want || want === 'any') return true;
  if (want === 'open') return OPEN_LICENSES.includes(l);
  return l === want;
}

function matchesTask(repo, want) {
  if (!want || want === 'any') return true;
  const id = repo.id || '';
  if (want === 'code') return /coder|code|devstral|starcoder/i.test(id);
  if (want === 'vision') return repo.task === 'image-text-to-text' || repo.addons > 0 || /vl\b|vision|-vl-/i.test(id);
  if (want === 'chat') return ['text-generation', 'image-text-to-text', ''].includes(repo.task) && !/embed|rerank|tts|whisper/i.test(id);
  return true;
}

// GGUF is used for other kinds of models too (speech, pictures, embeddings, wake words). LMZH only
// runs chat models, so those are never shown.
const NOT_CHAT_TASKS = new Set(['automatic-speech-recognition', 'text-to-speech', 'text-to-audio', 'audio-to-audio', 'audio-classification',
  'voice-activity-detection', 'text-to-image', 'image-to-image', 'image-to-video', 'text-to-video', 'feature-extraction',
  'sentence-similarity', 'text-classification', 'token-classification', 'zero-shot-classification', 'image-classification',
  'object-detection', 'image-segmentation', 'depth-estimation', 'fill-mask', 'translation', 'unconditional-image-generation']);
const NOT_CHAT_NAME = /whisper|tts|wake-?word|vad|audio|embed|rerank|stable-?diffusion|flux|sdxl|clip|bge-|e5-|kokoro|piper|vits|wan2|ltx-?video|hunyuan-?video|controlnet|upscal/i;
const MIN_MODEL_BYTES = 50e6; // smaller .gguf files are add-ons or tests, not chat models

/** True for repos LMZH can chat with: not speech, picture or embedding models. */
function isChatRepo(repo) {
  return !NOT_CHAT_TASKS.has(repo.task) && !NOT_CHAT_NAME.test(repo.id || '');
}

/** Repo-level checks: license, family, task, MoE or normal. */
function repoMatches(repo, f) {
  if (!isChatRepo(repo)) return false;
  if (!matchesLicense(repo.license, f.license)) return false;
  if (f.family && f.family !== 'any' && !(FAMILIES[f.family] || /$^/).test(repo.id)) return false;
  if (!matchesTask(repo, f.task)) return false;
  if (f.type === 'moe' && !repo.moe) return false;
  if (f.type === 'normal' && repo.moe) return false;
  return true;
}

/** Version-level checks: fit, size, quantization. */
function versionMatches(v, f) {
  return v.size >= MIN_MODEL_BYTES && matchesFit(v, f.fit) && matchesSize(v.size, f.size) && matchesQuant(v.quant, f.quant);
}

const best = (vs, fn, dir = 1) => vs.reduce((a, v) => (a === null || dir * (fn(v) - fn(a)) < 0 ? v : a), null);

/**
 * Applies the filters and the sort to `repos` = [{ id, downloads, likes, created, updated, license,
 * task, moe, addons, versions: [{ name, size, quant, fit, colibri }] }]. Returns the repos that still
 * have a matching version, each with only its matching versions, in the chosen order.
 */
function apply(repos, f = {}, sort = 'downloads') {
  const out = repos
    .filter((r) => repoMatches(r, f))
    .map((r) => ({ ...r, versions: r.versions.filter((v) => versionMatches(v, f)) }))
    .filter((r) => r.versions.length > 0);
  const smallest = (r) => best(r.versions, (v) => v.size).size;
  const largest = (r) => Math.max(...r.versions.map((v) => v.size));
  const fastest = (r) => best(r.versions, (v) => (v.fit ? v.fit.tokensPerSec : 0), -1)?.fit?.tokensPerSec || 0;
  const fitRank = (r) => Math.min(...r.versions.map((v) => (v.colibri ? 2.5 : FIT_RANK[v.fit?.level] ?? 4)));
  const by = {
    downloads: (a, b) => b.downloads - a.downloads,
    likes: (a, b) => b.likes - a.likes,
    newest: (a, b) => String(b.created).localeCompare(String(a.created)),
    updated: (a, b) => String(b.updated).localeCompare(String(a.updated)),
    smallest: (a, b) => smallest(a) - smallest(b),
    largest: (a, b) => largest(b) - largest(a), // by each model's biggest version, shown first on its card
    fastest: (a, b) => fastest(b) - fastest(a),
    bestfit: (a, b) => fitRank(a) - fitRank(b) || fastest(b) - fastest(a),
  }[sort] || ((a, b) => b.downloads - a.downloads);
  // Inside each model: the version order follows the sort too (fastest / smallest first).
  const inner = sort === 'fastest' || sort === 'bestfit'
    ? (a, b) => (FIT_RANK[a.fit?.level] ?? 4) - (FIT_RANK[b.fit?.level] ?? 4) || (b.fit?.tokensPerSec || 0) - (a.fit?.tokensPerSec || 0)
    : sort === 'largest' ? (a, b) => b.size - a.size : (a, b) => a.size - b.size;
  return out.sort(by).map((r) => ({ ...r, versions: [...r.versions].sort(inner) }));
}

/** Hugging Face's own sort for the search request (the client-side sorts start from downloads). */
function apiSort(sort) {
  return { likes: 'likes', newest: 'createdAt', updated: 'lastModified' }[sort] || 'downloads';
}

/**
 * True when a .gguf in a model's repo is far too small to be that model on its own: a speed-up helper,
 * a draft head, a patch or an old leftover (a 0.4 GB "Q8_0" next to a 27B model). Even 1.58-bit
 * ternary models need about 0.2 bytes per weight, so anything under 0.12 bytes per weight of the repo's
 * model is not the model. Also anything under a twentieth of the repo's biggest version (and under
 * 2 GB), for repos whose weight count is not given.
 */
function tooSmallForModel(size, params, biggest) {
  if (!(size > 0)) return true;
  if (params > 0 && size < params * 0.12) return true;
  return biggest > 0 && size < biggest / 20 && size < 2e9;
}

module.exports = { apply, apiSort, quantBits, repoMatches, versionMatches, isChatRepo, tooSmallForModel, FAMILIES, OPEN_LICENSES };
