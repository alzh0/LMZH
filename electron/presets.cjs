// Presets: named chat settings (system prompt + sampling), saved in data/settings.json.
// Two starters are added the first time; the user can change or delete them.
const crypto = require('node:crypto');
const settings = require('./settings.cjs');
const { cleanSettings } = require('./chats.cjs');

const STARTERS = [
  {
    id: 'coding', name: 'Coding',
    settings: {
      systemPrompt: 'You are a careful programming assistant. Explain briefly and put code in fenced code blocks.',
      temperature: 0.6, topP: 0.95, topK: 20, repeatPenalty: 1.0, maxTokens: 0,
    },
  },
  {
    id: 'creative', name: 'Creative',
    settings: { systemPrompt: '', temperature: 1.0, topP: 0.95, topK: 60, repeatPenalty: 1.05, maxTokens: 0 },
  },
];

function list() {
  const s = settings.get();
  if (!Array.isArray(s.presets)) {
    settings.update({ presets: STARTERS });
    return STARTERS;
  }
  return s.presets;
}

// Load settings a preset may keep (Settings › General › Developer options › "Presets keep load settings").
const KV = ['f16', 'q8_0', 'q4_0'];
const FA = ['auto', 'on', 'off'];
const CONTEXTS = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144];
/** A model's load settings, cleaned (null when there is nothing usable). No file path is kept. */
function cleanLoad(x) {
  if (!x || typeof x !== 'object') return null;
  const ctx = Number(x.context);
  return {
    mode: x.mode === 'manual' ? 'manual' : 'auto',
    gpuLayers: Number.isInteger(x.gpuLayers) ? Math.max(0, Math.min(999, x.gpuLayers)) : 999,
    cpuMoe: Number.isInteger(x.cpuMoe) ? Math.max(0, Math.min(999, x.cpuMoe)) : 0,
    context: CONTEXTS.includes(ctx) ? ctx : 16384,
    kvCache: KV.includes(x.kvCache) ? x.kvCache : 'f16',
    flashAttn: FA.includes(x.flashAttn) ? x.flashAttn : 'auto',
  };
}

/**
 * Adds a preset, or replaces the one with the same id. `load` (the loaded model's settings, given by the
 * main process, never by the window) is kept only when that option is on.
 */
function save(p, load = null) {
  const name = String(p?.name || '').trim().slice(0, 60);
  if (!name) throw new Error('A preset needs a name.');
  const all = list();
  const id = p.id && all.some((x) => x.id === p.id) ? p.id : crypto.randomUUID();
  const entry = { id, name, settings: cleanSettings(p.settings), ...(cleanLoad(load) ? { load: cleanLoad(load) } : {}) };
  const next = all.some((x) => x.id === id) ? all.map((x) => (x.id === id ? entry : x)) : [...all, entry];
  settings.update({ presets: next });
  return next;
}

function remove(id) {
  const next = list().filter((x) => x.id !== id);
  settings.update({ presets: next });
  return next;
}

module.exports = { list, save, remove, cleanLoad };
