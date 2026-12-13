// The saved chats in the sidebar: search, rename, star, delete with Undo.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatBehave, ChatSummary } from '../lmzh';

// Undo shows for a little under the 10 seconds the main process keeps a deleted chat before wiping it
// (electron/chats.cjs UNDO_MS), so a click on Undo always arrives in time.
const UNDO_MS = 9500;

/**
 * The chat list's order (Settings › General › Chat options): last used (the default, newest first),
 * created, or name; either way round.
 */
export function sortChats(list: ChatSummary[], sort: ChatBehave['sort'] = 'used', dir: ChatBehave['sortDir'] = 'desc'): ChatSummary[] {
  const by = sort === 'name'
    ? (a: ChatSummary, b: ChatSummary) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base', numeric: true })
    : sort === 'created'
      ? (a: ChatSummary, b: ChatSummary) => a.createdAt - b.createdAt
      : (a: ChatSummary, b: ChatSummary) => a.updatedAt - b.updatedAt;
  // Names read A to Z when "up"; dates newest first when "down".
  const k = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => by(a, b) * k || b.updatedAt - a.updatedAt);
}

export function useChatList(order?: Pick<ChatBehave, 'sort' | 'sortDir'>) {
  const [all, setAll] = useState<ChatSummary[]>([]);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Set<string> | null>(null);
  const [deleted, setDeleted] = useState<ChatSummary | null>(null);
  const undoTimer = useRef(0);

  const refresh = useCallback(async () => setAll(await window.lmzh.chats.list()), []);
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!query.trim()) { setMatches(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      const found = await window.lmzh.chats.search(query).catch(() => []);
      if (live) setMatches(new Set(found));
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [query, all]);

  const shown = sortChats(matches ? all.filter((c) => matches.has(c.id)) : all, order?.sort, order?.sortDir);

  const rename = useCallback(async (id: string, title: string) => {
    await window.lmzh.chats.update(id, { title }); await refresh();
  }, [refresh]);
  const star = useCallback(async (id: string, starred: boolean) => {
    await window.lmzh.chats.update(id, { starred }); await refresh();
  }, [refresh]);
  const remove = useCallback(async (c: ChatSummary) => {
    await window.lmzh.chats.remove(c.id);
    setDeleted(c);
    clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setDeleted(null), UNDO_MS);
    await refresh();
  }, [refresh]);
  const undo = useCallback(async () => {
    if (!deleted) return;
    clearTimeout(undoTimer.current);
    await window.lmzh.chats.restore(deleted.id); // false when it was already wiped: nothing comes back
    setDeleted(null);
    await refresh();
  }, [deleted, refresh]);

  return {
    starred: shown.filter((c) => c.starred), recents: shown.filter((c) => !c.starred),
    all, query, setQuery, refresh, rename, star, remove, deleted, undo,
  };
}

export type ChatListApi = ReturnType<typeof useChatList>;
