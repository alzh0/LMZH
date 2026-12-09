// What the AI is doing right now, live, with how long it has been at it and a Stop that always
// works: loading or planning a model, switching models, reading the message, thinking, writing,
// stopping. Shown above the message box while anything runs.
import { useEffect, useRef, useState } from 'react';
import type { EngineState } from '../lmzh';
import type { ChatApi } from './useChat';

type Activity = { key: string; label: string; stop: 'reply' | 'load' };

export function currentActivity(engine: EngineState, chat: ChatApi): Activity | null {
  const last = chat.messages[chat.messages.length - 1];
  if (chat.stopping) return { key: 'stopping', label: 'Stopping', stop: 'reply' };
  if (last?.role === 'assistant' && last.status === 'streaming') {
    if (last.permission) return { key: `ask-${last.id}`, label: 'Waiting for your OK to read files', stop: 'reply' };
    const tool = last.tools?.find((t) => t.status === 'asking' || t.status === 'running');
    if (tool?.status === 'asking') return { key: `tool-ask-${tool.id}`, label: 'Waiting for your OK to use a tool', stop: 'reply' };
    if (tool) return { key: `tool-${tool.id}`, label: tool.kind === 'skill' ? 'Reading a skill' : `Using ${tool.label}`, stop: 'reply' };
    if (last.switching) return { key: `switch-${last.switching}`, label: last.switching.replace(/…$/, ''), stop: 'reply' };
    if (engine.status === 'loading') return { key: `load-${engine.model}`, label: `Loading ${engine.model}`, stop: 'reply' };
    if (!last.content && !last.reasoning) return { key: `read-${last.id}`, label: 'Reading your message', stop: 'reply' };
    if (!last.content) return { key: `think-${last.id}`, label: 'Thinking', stop: 'reply' };
    return { key: `write-${last.id}`, label: 'Writing', stop: 'reply' };
  }
  if (engine.status === 'loading') {
    return { key: `load-${engine.phase}-${engine.model}`, label: engine.phase === 'planning' ? `Planning memory for ${engine.model}` : `Loading ${engine.model}`, stop: 'load' };
  }
  return null;
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

export function ActivityBar({ engine, chat }: { engine: EngineState; chat: ChatApi }) {
  const a = currentActivity(engine, chat);
  const since = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const [, tick] = useState(0);
  if (a && since.current.key !== a.key) since.current = { key: a.key, at: Date.now() };
  useEffect(() => {
    if (!a) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [!!a]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return null;
  const stop = () => (a.stop === 'load' ? window.lmzh.unloadModel() : chat.stop());
  return (
    <div className="activity-bar" role="status" aria-live="polite">
      <span className="activity-dots" aria-hidden="true"><span /><span /><span /></span>
      <span className="activity-label">{a.label}</span>
      <span className="activity-time" aria-hidden="true">{clock(Date.now() - since.current.at)}</span>
      {a.key !== 'stopping' && <button className="link-btn activity-stop" onClick={stop}>{a.stop === 'load' ? 'Cancel' : 'Stop'}</button>}
    </div>
  );
}
