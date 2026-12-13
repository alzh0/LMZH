// Token counts (for the number under the system prompt) and fitting a long chat into the model's
// context (Chat settings › More options › When the chat is too long).
import type { EngineState } from '../lmzh';
import type { Overflow } from './sampling';
import { engineRequest, type Turn } from './stream';

/** About four characters a token: used when the engine cannot count (Colibri, no model loaded). */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);
/** A picture costs about this many tokens in most vision models. */
const PICTURE_TOKENS = 768;

/**
 * Counts `text` with the loaded model's own tokenizer (llama-server's /tokenize on 127.0.0.1), or
 * estimates it. `exact` says which.
 */
export async function countTokens(engine: EngineState, text: string, signal?: AbortSignal): Promise<{ n: number; exact: boolean }> {
  if (!text) return { n: 0, exact: true };
  if (engine.status !== 'ready' || !engine.port || engine.backend === 'colibri') return { n: estimateTokens(text), exact: false };
  try {
    const res = await engineRequest(engine, '/tokenize', { content: text, add_special: false }, signal);
    const j = await res.json();
    if (res.ok && Array.isArray(j?.tokens)) return { n: j.tokens.length, exact: true };
  } catch { /* an estimate below */ }
  return { n: estimateTokens(text), exact: false };
}

/** The text of a turn, and its pictures' rough cost, for counting. */
function turnText(t: Turn): { text: string; pictures: number } {
  if (typeof t.content === 'string') return { text: t.content, pictures: 0 };
  return {
    text: t.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n'),
    pictures: t.content.filter((p) => p.type === 'image_url').length,
  };
}

/**
 * Leaves out older turns until the chat fits `budget` tokens. `perChar` turns characters into tokens
 * (measured on this chat, so it follows the model's tokenizer). The newest user message always stays.
 * 'oldest' drops from the start; 'middle' keeps the first exchange (it usually sets up the task) and
 * drops what comes after it. A kept chat never starts with the model's reply.
 * Returns the turns to send and how many were left out.
 */
export function fitTurns(turns: Turn[], systemTokens: number, budget: number, mode: Overflow, perChar: number): { turns: Turn[]; dropped: number } {
  if (mode === 'stop' || budget <= 0) return { turns, dropped: 0 };
  const cost = (t: Turn) => { const x = turnText(t); return Math.ceil(x.text.length * perChar) + x.pictures * PICTURE_TOKENS + 4; };
  const total = (ts: Turn[]) => systemTokens + ts.reduce((s, t) => s + cost(t), 0);
  if (total(turns) <= budget) return { turns, dropped: 0 };
  // The newest question and everything after it (a tool round's request and answers) always stay whole.
  const lastUser = turns.map((t) => t.role).lastIndexOf('user');
  const tailStart = lastUser >= 0 ? lastUser : turns.length - 1;
  // The first exchange that 'middle' keeps: the first user turn and the reply after it.
  const head = mode === 'middle' && turns[0]?.role === 'user' ? Math.min(turns[1]?.role === 'assistant' ? 2 : 1, tailStart) : 0;
  const first = turns.slice(0, head);
  const body = turns.slice(head, tailStart);
  const tail = turns.slice(tailStart);
  let dropped = 0;
  while (body.length && total([...first, ...body, ...tail]) > budget) {
    body.shift();
    dropped++;
    // What is kept after the first exchange starts with a question, never with a lone reply.
    while (body.length && body[0].role !== 'user') { body.shift(); dropped++; }
  }
  return { turns: [...first, ...body, ...tail], dropped };
}

/**
 * Fits the chat into the model's context before a reply. Counts once with the model's tokenizer (when
 * it can), then trims with that measured rate. Nothing changes when the mode is 'stop' (the engine then
 * answers with its own "too long" error, as before) or when the chat already fits.
 */
export async function fitContext(engine: EngineState, turns: Turn[], system: string, mode: Overflow, maxTokens: number): Promise<{ turns: Turn[]; dropped: number }> {
  if (mode === 'stop' || !engine.context) return { turns, dropped: 0 };
  // Room for the reply: its own limit when set, else a quarter of the context (at most 4096 tokens).
  const reserve = maxTokens > 0 ? Math.min(maxTokens, Math.floor(engine.context / 2)) : Math.min(4096, Math.floor(engine.context / 4));
  const budget = engine.context - reserve;
  const texts = turns.map(turnText);
  const chars = system.length + texts.reduce((s, x) => s + x.text.length, 0);
  // A chat far under the budget even at one token a character needs no count at all.
  if (chars + texts.reduce((s, x) => s + x.pictures * PICTURE_TOKENS, 0) < budget * 0.9) return { turns, dropped: 0 };
  const all = [system, ...texts.map((x) => x.text)].join('\n');
  const counted = await countTokens(engine, all);
  // The measured rate; an estimate is made a little careful (3 characters a token).
  const perChar = counted.exact && all.length ? counted.n / all.length : 1 / 3;
  return fitTurns(turns, Math.ceil(system.length * perChar), budget, mode, perChar);
}
