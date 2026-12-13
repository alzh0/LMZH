// Streams one reply from the engine (llama-server's OpenAI-style API on 127.0.0.1).
import type { EngineState } from '../lmzh';
import { requestFields, responseFormat, type ChatSettings } from './sampling';

export type ToolCall = { id: string; name: string; arguments: string };
export type Turn = {
  role: 'user' | 'assistant' | 'system' | 'tool';
  /** Text, or (a user message with pictures) text and picture parts. */
  content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[];
  /** An assistant turn that asked for tools, and a tool's answer to one of them. */
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};
export type Timings = { predicted_per_second?: number; predicted_n?: number;
  /** llama-server's other numbers (shown by Developer options › Debug info under replies). */
  prompt_n?: number; prompt_ms?: number; predicted_ms?: number; cache_n?: number };
/** What one request ended with: its speed, and the tools the model asked for (none: the reply is complete). */
export type StreamEnd = { timings?: Timings; toolCalls: ToolCall[] };

/**
 * The system message: the chat's own system prompt, then what applies to every chat (your
 * name, preferences and the chosen style). None when all are empty.
 */
export function withSystem(turns: Turn[], chatPrompt: string, extra: string): Turn[] {
  const system = [chatPrompt.trim(), extra.trim()].filter(Boolean).join('\n\n');
  return system ? [{ role: 'system', content: system }, ...turns] : turns;
}

/** Plain words for why a reply failed: the engine's HTTP answer, or a lost connection. */
export function friendlyError(status: number, body: string): string {
  const b = body.toLowerCase();
  if (b.includes('context') && (b.includes('exceed') || b.includes('too long') || b.includes('size'))) {
    return 'This chat is longer than the model can keep in mind (its context length). Start a new chat, or raise Context length on the Models screen and load the model again.';
  }
  if (status === 401 || status === 403) return 'The model refused the request. Load the model again from the Models screen.';
  if (status === 503) return 'The model is still loading. Wait a moment and send again.';
  if (status >= 500) return `The model hit an error while answering (${status}). Try Retry; if it keeps failing, load the model again.`;
  return `The model could not answer (${status}).`;
}

/** Turns any thrown error into a sentence for the chat. */
export function errorText(e: unknown): string {
  const msg = String((e as Error)?.message || e);
  if (/failed to fetch|networkerror|err_connection|load failed/i.test(msg)) {
    return 'Lost the connection to the model: it may have stopped. Check the Models screen and load it again.';
  }
  return msg;
}

/**
 * One request to the loaded model's own server on this PC (127.0.0.1), with its private key. The chat
 * and the token count both go through here; nothing else in the window talks to the engine.
 */
export function engineRequest(engine: EngineState, path: '/v1/chat/completions' | '/tokenize', body: unknown, signal?: AbortSignal): Promise<Response> {
  return fetch(`http://127.0.0.1:${engine.port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${engine.key}` },
    body: JSON.stringify(body),
    signal,
  });
}

export async function streamReply(
  engine: EngineState,
  turns: Turn[],
  settings: ChatSettings,
  extraSystem: string,
  thinking: boolean,
  signal: AbortSignal,
  onDelta: (kind: 'content' | 'reasoning', text: string) => void,
  tools: unknown[] = [],
): Promise<StreamEnd> {
  const res = await engineRequest(engine, '/v1/chat/completions', {
      messages: withSystem(turns, settings.systemPrompt, extraSystem),
      stream: true,
      ...requestFields(settings, thinking),
      // A JSON answer format and tool calls do not mix: with a format set, no tools are offered.
      ...(tools.length && !responseFormat(settings) ? { tools } : {}),
      // Colibri needs the model's name, takes the Thinking switch at the top level and
      // sends no `timings`: ask it for the token count so the speed can be worked out here.
      ...(engine.backend === 'colibri' ? { model: engine.model, enable_thinking: thinking, stream_options: { include_usage: true } } : {}),
  }, signal);
  const started = performance.now();
  let firstToken = 0;
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new Error(friendlyError(res.status, body));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let timings: Timings | undefined;
  // Tool calls arrive in pieces: the name first, then the arguments a few characters at a time.
  const calls: { id: string; name: string; arguments: string }[] = [];
  const end = (): StreamEnd => ({ timings, toolCalls: calls.filter((c) => c.name).map((c, i) => ({ ...c, id: c.id || `call_${i}` })) });
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return end();
      let chunk: any;
      try { chunk = JSON.parse(data); } catch { continue; }
      if (chunk?.error) throw new Error(friendlyError(500, JSON.stringify(chunk.error)));
      const delta = chunk.choices?.[0]?.delta;
      if (!firstToken && (delta?.reasoning_content || delta?.content)) firstToken = performance.now();
      if (delta?.reasoning_content) onDelta('reasoning', delta.reasoning_content);
      if (delta?.content) onDelta('content', delta.content);
      for (const tc of delta?.tool_calls ?? []) {
        const i = typeof tc.index === 'number' ? tc.index : calls.length;
        calls[i] = calls[i] ?? { id: '', name: '', arguments: '' };
        if (tc.id) calls[i].id = tc.id;
        if (tc.function?.name) calls[i].name += tc.function.name;
        if (tc.function?.arguments) calls[i].arguments += tc.function.arguments;
      }
      if (chunk.timings) timings = chunk.timings;
      // No `timings` (Colibri): the speed from its token count over the writing time.
      else if (chunk.usage?.completion_tokens && !timings) {
        const n = chunk.usage.completion_tokens;
        const secs = (performance.now() - (firstToken || started)) / 1000;
        timings = { predicted_n: n, predicted_per_second: secs > 0 ? n / secs : undefined };
      }
    }
  }
  return end();
}
