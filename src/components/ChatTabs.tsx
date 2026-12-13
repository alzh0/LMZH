// Chat tabs (Settings › General › Chat options, off by default): each chat opened shows as a tab above the
// conversation; a click switches to it and × closes the tab (the chat itself stays in the list). The open
// tabs are remembered on this PC between starts.
import { useEffect, useState } from 'react';
import type { ChatSummary } from '../lmzh';
import { t } from '../text';

const KEY = 'lmzh.chatTabs';
const load = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 30) : []; } catch { return []; } };

/** The open tabs: adds the open chat, drops deleted chats, remembers the list. */
export function useChatTabs(on: boolean, openId: string | null, all: ChatSummary[]) {
  const [tabs, setTabs] = useState<string[]>(load);
  useEffect(() => { if (on && openId) setTabs((ts) => (ts.includes(openId) ? ts : [...ts, openId].slice(-30))); }, [on, openId]);
  useEffect(() => { if (all.length) setTabs((ts) => ts.filter((id) => all.some((c) => c.id === id) || id === openId)); }, [all, openId]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(tabs)); } catch { /* full */ } }, [tabs]);
  return { tabs, close: (id: string) => { const i = tabs.indexOf(id); const next = tabs.filter((x) => x !== id); setTabs(next); return next[Math.min(i, next.length - 1)] ?? null; } };
}

export function ChatTabs({ tabs, openId, all, onOpen, onClose }: { tabs: string[]; openId: string | null; all: ChatSummary[]; onOpen: (id: string) => void; onClose: (id: string) => void }) {
  if (!tabs.length) return null;
  const title = (id: string) => all.find((c) => c.id === id)?.title || t('tabs.untitled', 'New chat');
  return (
    <div className="chat-tabs" role="tablist" aria-label={t('tabs.label', 'Open chats')}>
      {tabs.map((id) => (
        <div key={id} role="tab" aria-selected={id === openId} tabIndex={0} className={`chat-tab ${id === openId ? 'on' : ''}`}
          onClick={() => { if (id !== openId) onOpen(id); }} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(id); }}
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onClose(id); } }} title={title(id)}>
          <span className="tab-title">{title(id)}</span>
          <button className="tab-x" aria-label={t('tabs.close', 'Close the tab {name}', { name: title(id) })} onClick={(e) => { e.stopPropagation(); onClose(id); }}>×</button>
        </div>
      ))}
    </div>
  );
}
