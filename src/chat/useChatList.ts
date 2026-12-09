// The saved chats in the sidebar: search, rename, star, delete with Undo.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatSummary } from '../lmzh';

const UNDO_MS = 6000;

export function useChatList() {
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

  const shown = matches ? all.filter((c) => matches.has(c.id)) : all;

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
    await window.lmzh.chats.restore(deleted.id);
    setDeleted(null);
    await refresh();
  }, [deleted, refresh]);

  return {
    starred: shown.filter((c) => c.starred), recents: shown.filter((c) => !c.starred),
    all, query, setQuery, refresh, rename, star, remove, deleted, undo,
  };
}

export type ChatListApi = ReturnType<typeof useChatList>;
