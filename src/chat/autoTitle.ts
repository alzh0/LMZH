// Automatic chat titles: after the first reply, the loaded model writes a
// short title. Thinking off, a few words, quotes and full stops trimmed. On any trouble the
// title from the first message stays.
import type { EngineState } from '../lmzh';

const ASK = 'Write a short title of 2 to 6 words for this conversation. Reply with the title only: no quotes, no full stop.';
const LIMIT_MS = 30000;

export async function autoTitle(engine: EngineState, question: string, answer: string): Promise<string> {
  // The helper AI, when on, writes titles so the chat model stays free.
  const helper = await window.lmzh.helper.status().catch(() => null);
  if (helper?.on && helper.installed) {
    const t = cleanTitle(await window.lmzh.helper.title(question, answer).catch(() => ''));
    if (t) return t;
  }
  if (engine.status !== 'ready') return '';
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), LIMIT_MS);
  try {
    const r = await fetch(`http://127.0.0.1:${engine.port}/v1/chat/completions`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${engine.key}` },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: ASK },
          { role: 'user', content: `User: ${question.slice(0, 1500)}\n\nAssistant: ${answer.slice(0, 1500)}` },
        ],
        max_tokens: 24, temperature: 0.3, chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!r.ok) return '';
    const j = await r.json();
    return cleanTitle(String(j.choices?.[0]?.message?.content ?? ''));
  } catch { return ''; } finally { clearTimeout(t); }
}

export function cleanTitle(raw: string): string {
  const line = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim().split('\n')[0]
    .replace(/^(title|chat title)\s*:\s*/i, '').replace(/^["'“”*#\s]+|["'“”*.\s]+$/g, '').trim();
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
}
