// How the model picks its words, per chat. Defaults follow llama.cpp's own.
export type ChatSettings = {
  systemPrompt: string;
  temperature: number;   // randomness: 0 = always the likeliest word
  topP: number;          // only words in the top P share of likelihood
  topK: number;          // only the K likeliest words (0 = no limit)
  repeatPenalty: number; // above 1 discourages repeating itself
  maxTokens: number;     // longest reply, counting thinking (0 = no limit)
};

export const DEFAULT_SETTINGS: ChatSettings = {
  systemPrompt: '', temperature: 0.8, topP: 0.95, topK: 40, repeatPenalty: 1.0, maxTokens: 0,
};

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
  };
}

/** True when two settings are the same (numbers compared after rounding). */
export function sameSettings(a: ChatSettings, b: ChatSettings): boolean {
  const n = (x: number) => Math.round(x * 1000);
  return a.systemPrompt.trim() === b.systemPrompt.trim() && n(a.temperature) === n(b.temperature)
    && n(a.topP) === n(b.topP) && a.topK === b.topK && n(a.repeatPenalty) === n(b.repeatPenalty)
    && a.maxTokens === b.maxTokens;
}
