// How the model picks its words, per chat. Defaults follow llama.cpp's own.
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
};

export const DEFAULT_SETTINGS: ChatSettings = {
  systemPrompt: '', temperature: 0.8, topP: 0.95, topK: 40, repeatPenalty: 1.0, maxTokens: 0,
  answerFormat: 'text', jsonSchema: '',
};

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
  return { ...base, ...(s || {}) };
}

/** The request fields for llama-server's chat API. */
export function requestFields(s: ChatSettings, thinking = true) {
  return {
    temperature: s.temperature, top_p: s.topP, top_k: s.topK, repeat_penalty: s.repeatPenalty,
    ...(s.maxTokens > 0 ? { max_tokens: s.maxTokens } : {}),
    // Off: the chat template is told not to think (Qwen, Gemma 4 and others honour it).
    ...(thinking === false ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(responseFormat(s) ? { response_format: responseFormat(s) } : {}),
  };
}

/** True when two settings are the same (numbers compared after rounding). */
export function sameSettings(a: ChatSettings, b: ChatSettings): boolean {
  const n = (x: number) => Math.round(x * 1000);
  return a.systemPrompt.trim() === b.systemPrompt.trim() && n(a.temperature) === n(b.temperature)
    && n(a.topP) === n(b.topP) && a.topK === b.topK && n(a.repeatPenalty) === n(b.repeatPenalty)
    && a.maxTokens === b.maxTokens && (a.answerFormat ?? 'text') === (b.answerFormat ?? 'text')
    && (a.jsonSchema ?? '').trim() === (b.jsonSchema ?? '').trim();
}
