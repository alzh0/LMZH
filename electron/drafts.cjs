// Draft models for speculative decoding: a small model guesses a few words ahead and the big model
// checks all the guesses at once, so replies come out the same, only faster.
// Two kinds:
// - plain drafts: any much smaller chat model with the very same vocabulary;
// - speed-up helpers (DFlash, EAGLE-3): made for one model only. They read that model's hidden states,
//   so they cannot run on their own and are never offered as chat models.
const path = require('node:path');

const SPLIT = /-\d{5}-of-\d{5}\.gguf$/i;
const NOT_A_DRAFT = /embed|rerank|mmproj|^mtp-|[-_]mtp[-_.]/i;

/** True for a speed-up helper file (DFlash, EAGLE-3), which only runs beside its own model. */
const isHelper = (m) => !!m?.info?.helper;
// A helper's own name inside the file is often a short code ("Df2_Hf"): its file name says more.
const helperName = (h) => path.basename(h.file).replace(SPLIT, '').replace(/\.gguf$/i, '');

// Words of a file or model name that say which family it belongs to ("qwen4", "35b", "a3b").
function nameWords(s) {
  return String(s || '').toLowerCase().replace(/\.gguf$/, '')
    .split(/[^a-z0-9.]+/)
    .filter((w) => w.length >= 3 && !/^(i?q\d|f16|bf16|f32|gguf|dflash\d*|eagle\d*|draft|model|instruct|it|ud|k_m|k_s)$/.test(w));
}

/**
 * Whether helper `h` was made for model `m`: the same vocabulary (it inherits the model's own) and,
 * when the helper names it, the same hidden size. A helper without a vocabulary must also share the
 * model's name words, so it is never paired by size alone. It must be smaller than the model.
 */
function helperFits(h, m) {
  if (!isHelper(h) || isHelper(m) || !m.info || h.file === m.file) return false;
  if (!(h.size > 0) || !(h.size < m.size)) return false;
  if (h.info.targetHidden && m.info.embed && h.info.targetHidden !== m.info.embed) return false;
  if (h.info.vocab) return h.info.vocab === m.info.vocab;
  if (!h.info.targetHidden || h.info.targetHidden !== m.info.embed) return false;
  const mine = new Set([...nameWords(m.name), ...nameWords(path.basename(m.file))]);
  return [...nameWords(h.name), ...nameWords(path.basename(h.file))].some((w) => mine.has(w));
}

/**
 * The drafts for chat model `m`: its own speed-up helpers first (trained for it, the fastest), then
 * plain drafts (same vocabulary, at most a third of its size, not split in parts), smallest first.
 * Returns [{ file, name, type }] where type is the engine's speculative type.
 */
function draftsFor(m, chat, helpers) {
  if (!m.info || isHelper(m)) return [];
  const own = helpers.filter((h) => helperFits(h, m)).sort((a, b) => a.size - b.size)
    .map((h) => ({ file: h.file, name: helperName(h), type: h.info.helper }));
  const plain = !m.info.vocab ? [] : chat.filter((d) => d.file !== m.file && d.info?.vocab === m.info.vocab && d.size > 0 && d.size * 3 <= m.size
    && !SPLIT.test(d.file) && !NOT_A_DRAFT.test(path.basename(d.file)) && !d.info?.unsupported?.length)
    .sort((a, b) => a.size - b.size).map((d) => ({ file: d.file, name: d.name, type: 'draft-simple' }));
  return [...own, ...plain];
}

/** Every speed-up helper found, with the names of the models in the folders it can speed up. */
function helperList(helpers, chat) {
  return helpers.map((h) => ({
    file: h.file, name: helperName(h), size: h.size, type: h.info.helper,
    for: chat.filter((m) => helperFits(h, m)).map((m) => m.name),
  }));
}

const HELPER_TYPES = new Set(['draft-dflash', 'draft-eagle3']);

/**
 * The engine arguments for a draft model: it guesses ahead and the model checks the guesses, so the
 * answers stay the same, only written faster. A plain draft guesses up to 16 words, each only while it
 * is fairly sure (measured: 27B 55 -> 97 tokens/s). A DFlash helper writes a whole block at once (the
 * engine caps 16 at the helper's block size, and reads its head: DFlash2, DSpark, LiliCorr); an EAGLE-3
 * helper keeps the engine's own settings.
 */
function draftArgs(model) {
  const type = HELPER_TYPES.has(model.draftType) ? model.draftType : 'draft-simple';
  const base = ['--spec-type', type, '--spec-draft-model', model.draft, '--spec-draft-ngl', '999'];
  if (type === 'draft-simple') return [...base, '--spec-draft-n-max', '16', '--spec-draft-p-min', '0.6'];
  if (type === 'draft-dflash') return [...base, '--spec-draft-n-max', '16'];
  return base;
}

module.exports = { isHelper, helperFits, draftsFor, helperList, draftArgs };

