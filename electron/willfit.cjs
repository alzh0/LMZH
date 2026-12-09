// "Will it fit?": before a model is loaded, how well it fits on this PC and roughly how fast
// it will write. Writing speed is limited by how fast the weights can be read for each word:
// the part on the graphics card at the card's memory speed, the part in system memory at the
// much slower RAM speed. Mixture-of-experts models read only the few experts in use.
// Real speeds measured on this PC replace the estimate, and tune the estimate of the others.

const GB = 1e9;
const GIB = 1024 ** 3;
const CARD_KEEP_MB = 1536;  // graphics memory left free for Windows and the screen
const RAM_KEEP_MB = 2048;   // system memory left free so the PC stays responsive
const GPU_EFFICIENCY = 0.98; // share of the card's memory speed llama.cpp reaches (measured: 107 tok/s, 7.4 GB)
const TOKEN_OVERHEAD_S = 0.0015; // fixed work per word (launching the steps on the card); caps tiny models
const RAM_EFFICIENCY = 0.61; // the same for system memory (measured: Gemma 3 27B and Llama 70B)
const MOE_EFFICIENCY = 0.75; // MoE models lose some speed to routing (measured: Gemma 4 26B A4B)

/** Conversation memory (KV cache) for `context` tokens, in bytes; follows src/models/vram.ts. */
function kvBytes(raw, load) {
  if (!raw || !raw.layers) return 0;
  const info = { fullAttentionInterval: 0, slidingWindow: 0, kvHeads: 0, keyLength: 0, valueLength: 0, ...raw };
  let fullLayers = info.layers;
  let swaLayers = 0;
  if (info.fullAttentionInterval > 0) fullLayers = Math.ceil(info.layers / info.fullAttentionInterval);
  else if (info.slidingWindow > 0) {
    fullLayers = Math.ceil(info.layers * (info.arch === 'gemma2' ? 0.5 : 1 / 6));
    swaLayers = info.layers - fullLayers;
  }
  const per = info.kvHeads * (info.keyLength + info.valueLength) * 2;
  const perSwa = info.kvHeads * ((info.keyLengthSwa || info.keyLength) + (info.valueLengthSwa || info.valueLength)) * 2;
  const scale = load.kvCache === 'q8_0' ? 0.53 : load.kvCache === 'q4_0' ? 0.28 : 1;
  return scale * (fullLayers * load.context * per + swaLayers * Math.min(load.context, info.slidingWindow) * perSwa);
}

/** The share of the weights read for each word: 1 for a normal model, small for MoE. */
function activeShare(info, sizeLabel = '') {
  if (!info || !(info.experts > 0)) return 1;
  const m = String(sizeLabel || info.sizeLabel || '').match(/(\d+(?:\.\d+)?)B-A(\d+(?:\.\d+)?)B/i);
  if (m && Number(m[1]) > 0) return Math.min(1, Number(m[2]) / Number(m[1]));
  const used = info.expertsUsed || 8;
  const dense = 0.08; // attention and shared parts, typical of current MoE models
  return dense + (1 - dense) * Math.min(1, used / info.experts);
}

/**
 * Seconds per word for `weights` bytes, `cardWeights` of them on the card. For MoE the parts in
 * system memory are experts (llama.cpp moves experts off the card first), read only in part.
 */
function secondsPerToken({ weights, cardWeights, share, moe, gpuGBs, ramGBs }) {
  const sysWeights = Math.max(0, weights - cardWeights);
  let cardRead = cardWeights * share;
  let sysRead = sysWeights * share;
  if (moe) {
    // Up to 8% of the weights (attention, shared parts) are read for every word, and never more
    // than half of what is read in all; the rest are experts, read only in part.
    const denseShare = Math.min(0.08, share / 2);
    const used = denseShare < 1 ? (share - denseShare) / (1 - denseShare) : 1; // experts' share in use
    const dense = weights * denseShare;
    const experts = weights - dense;
    const sysExperts = Math.min(experts, sysWeights);
    sysRead = sysExperts * used;
    cardRead = dense + (experts - sysExperts) * used;
  }
  const t = cardRead / (gpuGBs * GPU_EFFICIENCY * GB) + sysRead / (ramGBs * RAM_EFFICIENCY * GB);
  return (moe ? t / MOE_EFFICIENCY : t) + TOKEN_OVERHEAD_S;
}

/**
 * The verdict for a model of `size` bytes (with its GGUF `info`, may be null) and `load` settings.
 * `hw` from hardware.specs(); `freeRamMB` now. Returns
 * { level: 'fits' | 'partly' | 'slow' | 'no', cardBytes, systemBytes, needBytes, tokensPerSec, measured }.
 */
const CONTEXT_STEPS = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144];

/**
 * The longest context (from the usual steps) whose model and conversation memory fit on the
 * graphics card alone, with the given conversation-memory type; capped at what the model was
 * trained for. 0 when even the shortest does not fit (or there is no graphics card).
 */
function maxContext(size, info, kvCache, hw) {
  const cardMB = hw?.gpu?.totalMB || 0;
  if (!cardMB || !info?.layers) return 0;
  const room = Math.max(0, (cardMB - CARD_KEEP_MB) * 1048576);
  const limit = info.trainedContext > 0 ? info.trainedContext : 262144;
  let best = 0;
  for (const context of CONTEXT_STEPS) {
    if (context > limit) break;
    if (size + kvBytes(info, { context, kvCache: kvCache || 'f16' }) + 0.6 * GIB <= room) best = context;
  }
  return best;
}

/**
 * `spill` is the "Allow spilling to RAM" setting: when off, a model that does not fit on the
 * graphics card alone is 'no' (with `needsSpill`), since LMZH will not put any of it in system memory.
 */
function estimate(size, info, load, hw, freeRamMB, measuredTps = 0, calibration = 1, spill = true) {
  const cardMB = hw?.gpu?.totalMB || 0;
  const kv = kvBytes(info, load || { context: 4096, kvCache: 'f16' });
  const need = size + kv + 0.6 * GIB;
  if (!(size > 0) || !Number.isFinite(need)) return { level: 'no', needBytes: 0, cardBytes: 0, systemBytes: 0, tokensPerSec: 0, measured: false, needsSpill: false, maxContext: 0 };
  const room = Math.max(0, (cardMB - CARD_KEEP_MB) * 1048576);
  const card = Math.min(need, room);
  const system = Math.max(0, need - card);
  // The weights' share on the card: what is left after the conversation memory and the engine.
  const cardWeights = Math.max(0, Math.min(size, card - kv - 0.6 * GIB));
  const share = activeShare(info);
  const moe = !!(info && info.experts > 0);
  const raw = 1 / secondsPerToken({
    weights: size, cardWeights, share, moe,
    gpuGBs: hw?.gpu?.bandwidthGBs || 300, ramGBs: hw?.ram?.bandwidthGBs || 60,
  });
  const tokensPerSec = measuredTps > 0 ? measuredTps : raw * calibration;
  const ramFree = Math.max(0, (freeRamMB - RAM_KEEP_MB) * 1048576);
  let level = 'fits';
  const needsSpill = !spill && cardMB > 0 && system > 0.25 * GIB;
  if (system > ramFree && Number.isFinite(freeRamMB)) level = 'no';
  else if (needsSpill) level = 'no';
  else if (system > 0.5 * GIB) level = tokensPerSec < 8 ? 'slow' : 'partly';
  return { level, needBytes: need, cardBytes: card, systemBytes: system, tokensPerSec, measured: measuredTps > 0,
    needsSpill, maxContext: maxContext(size, info, load?.kvCache, hw) };
}

/**
 * How far real speeds on this PC differ from the plain estimate: the middle of
 * measured / estimated over the models measured so far, kept between 0.6 and 1.4.
 */
function calibrate(pairs) {
  const r = pairs.filter((p) => p.measured > 0 && p.estimated > 0).map((p) => p.measured / p.estimated).sort((a, b) => a - b);
  if (!r.length) return 1;
  const mid = r[Math.floor(r.length / 2)];
  return Math.min(1.4, Math.max(0.6, mid));
}

module.exports = { estimate, calibrate, activeShare, kvBytes, secondsPerToken, maxContext, CONTEXT_STEPS };
