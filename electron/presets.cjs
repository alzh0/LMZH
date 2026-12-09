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

/** Adds a preset, or replaces the one with the same id. */
function save(p) {
  const name = String(p?.name || '').trim().slice(0, 60);
  if (!name) throw new Error('A preset needs a name.');
  const all = list();
  const id = p.id && all.some((x) => x.id === p.id) ? p.id : crypto.randomUUID();
  const entry = { id, name, settings: cleanSettings(p.settings) };
  const next = all.some((x) => x.id === id) ? all.map((x) => (x.id === id ? entry : x)) : [...all, entry];
  settings.update({ presets: next });
  return next;
}

function remove(id) {
  const next = list().filter((x) => x.id !== id);
  settings.update({ presets: next });
  return next;
}

module.exports = { list, save, remove };
