// A rough guess of the graphics memory a model needs, before loading it.
// Weights: the file's share for the layers on the GPU. Memory for the conversation
// (the "KV cache", 16-bit): grows with context length. Plus about 0.6 GB for the engine.
import type { LoadSettings, ModelEntry } from '../lmzh';

const GB = 1024 ** 3;

export function estimateBytes(m: ModelEntry, load: LoadSettings): number {
  const info = m.info;
  if (!info || !info.layers) return m.size + 0.6 * GB;
  const share = load.mode === 'auto' ? 1 : Math.min(1, load.gpuLayers / (info.layers + 1));
  if (share === 0) return 0;
  const weights = m.size * share;

  // Some layers only look at a short window of recent text (sliding window),
  // and some models use attention in only every Nth layer; both need far less memory.
  let fullLayers = info.layers;
  let swaLayers = 0;
  if (info.fullAttentionInterval > 0) fullLayers = Math.ceil(info.layers / info.fullAttentionInterval);
  else if (info.slidingWindow > 0) {
    const fullShare = info.arch === 'gemma2' ? 0.5 : 1 / 6;
    fullLayers = Math.ceil(info.layers * fullShare);
    swaLayers = info.layers - fullLayers;
  }
  const perToken = info.kvHeads * (info.keyLength + info.valueLength) * 2;
  const perTokenSwa = info.kvHeads * ((info.keyLengthSwa || info.keyLength) + (info.valueLengthSwa || info.valueLength)) * 2;
  const kvScale = load.kvCache === 'q8_0' ? 0.53 : load.kvCache === 'q4_0' ? 0.28 : 1;
  const kv = kvScale * (fullLayers * load.context * perToken
    + swaLayers * Math.min(load.context, info.slidingWindow) * perTokenSwa) * share;
  return weights + kv + 0.6 * GB;
}

export const gb = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;
export const gbFromMB = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;

/**
 * Where the model would go, roughly, before llama.cpp's own planner runs: what fits on the
 * card (keeping about 1.5 GB free for Windows) and the rest in system memory.
 */
export function splitEstimate(m: ModelEntry, load: LoadSettings, cardMB: number) {
  const need = estimateBytes({ ...m }, { ...load, mode: 'auto' });
  const room = Math.max(0, (cardMB - 1536) * 1024 * 1024);
  const card = load.mode === 'auto' ? Math.min(need, room) : estimateBytes(m, load);
  return { need, card, system: Math.max(0, need - card) };
}
