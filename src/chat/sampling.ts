// How the model picks its words, per chat. Defaults follow llama.cpp's own.
export type Overflow = 'stop' | 'middle' | 'oldest';
export type ChatSettings = {
  systemPrompt: string;
  temperature: number;   // randomness: 0 = always the likeliest word
  topP: number;          // only words in the top P share of likelihood
  topK: number;          // only the K likeliest words (0 = no limit)
  repeatPenalty: number; // above 1 discourages repeating itself
  maxTokens: number;     // longest reply, counting thinking (0 = no limit)
  /** Answer format: normal text, any valid JSON, or JSON that follows `jsonSchema` (llama.cpp enforces it). */
  answerFormat: 'text' | 'json' | 'schema';
  jsonSchema: string;
  // "More options" in Chat settings. Each default is the engine's own, so nothing changes until set.
  minP: number;            // drop words less likely than this share of the likeliest one
  presencePenalty: number; // above 0 nudges it towards new topics
  stop: string[];          // the reply ends where one of these appears
  thinkingBudget: number;  // longest thinking in tokens (0 = no limit)
  /** When the chat is longer than the model can keep in mind: stop with a message (as before), or leave out older messages. */
  overflow: Overflow;
  seed: number;            // -1 = a new random start each time; any other number repeats the same reply
};

export const DEFAULT_SETTINGS: ChatSettings = {
  systemPrompt: '', temperature: 0.8, topP: 0.95, topK: 40, repeatPenalty: 1.0, maxTokens: 0,
  answerFormat: 'text', jsonSchema: '',
  minP: 0.05, presencePenalty: 0, stop: [], thinkingBudget: 0, overflow: 'stop', seed: -1,
};

/** At most this many stop strings, each this long. */
export const STOP_MAX = 8;
export const STOP_LEN = 40;

/** The JSON schema in `s`, parsed, or null when it is not a valid JSON object. */
export function parsedSchema(s: ChatSettings): Record<string, unknown> | null {
  try {
    const v = JSON.parse(s.jsonSchema);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

/** llama-server's response_format for the chat's answer format (none for normal text). */
export function responseFormat(s: ChatSettings): Record<string, unknown> | null {
  if (s.answerFormat === 'json') return { type: 'json_object' };
  if (s.answerFormat === 'schema') {
    const schema = parsedSchema(s);
    return schema ? { type: 'json_schema', json_schema: { name: 'answer', schema } } : { type: 'json_object' };
  }
  return null;
}

export function withDefaults(s: Partial<ChatSettings> | null | undefined, base = DEFAULT_SETTINGS): ChatSettings {
  const merged = { ...base, ...(s || {}) };
  return { ...merged, stop: Array.isArray(merged.stop) ? merged.stop : [] };
}

/**
 * The request fields for llama-server's chat API. The "More options" fields are sent only when they
 * differ from the engine's own defaults, so a chat that never touched them sends what it always did.
 */
export function requestFields(s: ChatSettings, thinking = true) {
  const d = DEFAULT_SETTINGS;
  const stop = (s.stop ?? []).filter((x) => x.length > 0);
  return {
    temperature: s.temperature, top_p: s.topP, top_k: s.topK, repeat_penalty: s.repeatPenalty,
    ...(s.maxTokens > 0 ? { max_tokens: s.maxTokens } : {}),
    ...(s.minP !== undefined && Math.round(s.minP * 1000) !== Math.round(d.minP * 1000) ? { min_p: s.minP } : {}),
    ...(s.presencePenalty ? { presence_penalty: s.presencePenalty } : {}),
    ...(stop.length ? { stop } : {}),
    ...(Number.isInteger(s.seed) && s.seed >= 0 ? { seed: s.seed } : {}),
    // llama.cpp ends the thinking after this many tokens and lets the model answer.
    ...(thinking !== false && s.thinkingBudget > 0 ? { thinking_budget_tokens: s.thinkingBudget } : {}),
    // Off: the chat template is told not to think (Qwen, Gemma 4 and others honour it).
    ...(thinking === false ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(responseFormat(s) ? { response_format: responseFormat(s) } : {}),
  };
}

/** True when a "More options" field differs from its default (the fold then says how many). */
export function moreOptionsChanged(s: ChatSettings): number {
  const d = DEFAULT_SETTINGS;
  return [
    Math.round((s.minP ?? d.minP) * 1000) !== Math.round(d.minP * 1000),
    (s.presencePenalty ?? 0) !== 0,
    (s.stop ?? []).length > 0,
    (s.thinkingBudget ?? 0) > 0,
    (s.overflow ?? 'stop') !== 'stop',
    (s.seed ?? -1) >= 0,
  ].filter(Boolean).length;
}

/** True when two settings are the same (numbers compared after rounding). */
export function sameSettings(a: ChatSettings, b: ChatSettings): boolean {
  const n = (x: number) => Math.round((x ?? 0) * 1000);
  const d = DEFAULT_SETTINGS;
  return a.systemPrompt.trim() === b.systemPrompt.trim() && n(a.temperature) === n(b.temperature)
    && n(a.topP) === n(b.topP) && a.topK === b.topK && n(a.repeatPenalty) === n(b.repeatPenalty)
    && a.maxTokens === b.maxTokens && (a.answerFormat ?? 'text') === (b.answerFormat ?? 'text')
    && (a.jsonSchema ?? '').trim() === (b.jsonSchema ?? '').trim()
    && n(a.minP ?? d.minP) === n(b.minP ?? d.minP) && n(a.presencePenalty) === n(b.presencePenalty)
    && (a.stop ?? []).join('\u0001') === (b.stop ?? []).join('\u0001')
    && (a.thinkingBudget ?? 0) === (b.thinkingBudget ?? 0) && (a.overflow ?? 'stop') === (b.overflow ?? 'stop')
    && (a.seed ?? -1) === (b.seed ?? -1);
}
