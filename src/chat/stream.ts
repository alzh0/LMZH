// Streams one reply from the engine (llama-server's OpenAI-style API on 127.0.0.1).
import type { EngineState } from '../lmzh';
import { requestFields, type ChatSettings } from './sampling';

export type Turn = { role: 'user' | 'assistant' | 'system'; content: string };
export type Timings = { predicted_per_second?: number; predicted_n?: number };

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

export async function streamReply(
  engine: EngineState,
  turns: Turn[],
  settings: ChatSettings,
  extraSystem: string,
  thinking: boolean,
  signal: AbortSignal,
  onDelta: (kind: 'content' | 'reasoning', text: string) => void,
): Promise<Timings | undefined> {
  const res = await fetch(`http://127.0.0.1:${engine.port}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${engine.key}` },
    body: JSON.stringify({
      messages: withSystem(turns, settings.systemPrompt, extraSystem),
      stream: true,
      ...requestFields(settings, thinking),
      // Colibri needs the model's name, takes the Thinking switch at the top level and
      // sends no `timings`: ask it for the token count so the speed can be worked out here.
      ...(engine.backend === 'colibri' ? { model: engine.model, enable_thinking: thinking, stream_options: { include_usage: true } } : {}),
    }),
    signal,
  });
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
      if (data === '[DONE]') return timings;
      let chunk: any;
      try { chunk = JSON.parse(data); } catch { continue; }
      const delta = chunk.choices?.[0]?.delta;
      if (!firstToken && (delta?.reasoning_content || delta?.content)) firstToken = performance.now();
      if (delta?.reasoning_content) onDelta('reasoning', delta.reasoning_content);
      if (delta?.content) onDelta('content', delta.content);
      if (chunk.timings) timings = chunk.timings;
      // No `timings` (Colibri): the speed from its token count over the writing time.
      else if (chunk.usage?.completion_tokens && !timings) {
        const n = chunk.usage.completion_tokens;
        const secs = (performance.now() - (firstToken || started)) / 1000;
        timings = { predicted_n: n, predicted_per_second: secs > 0 ? n / secs : undefined };
      }
    }
  }
  return timings;
}
