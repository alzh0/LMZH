import { useEffect, useRef, useState } from 'react';
import type { ChatSummary } from '../lmzh';
import { usePrefsValue } from '../prefs';

/** "1.2k" for the chat list's token count. */
export function tokensShort(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(n / 1000)}k`;
}

type Props = {
  chat: ChatSummary;
  active: boolean;
  onOpen: () => void;
  onRename: (title: string) => void;
  onStar: () => void;
  onDelete: () => void;
};

/** One chat in the sidebar, with its ⋯ menu (Star, Rename, Delete). */
export function ChatItem({ chat, active, onOpen, onRename, onStar, onDelete }: Props) {
  const [menu, setMenu] = useState(false);
  const [up, setUp] = useState(false); // near the bottom of the window: the menu opens upward
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const box = useRef<HTMLDivElement>(null);
  const { dblRename, listTokens } = usePrefsValue().behave; // Settings › General › Chat options

  useEffect(() => setTitle(chat.title), [chat.title]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const done = useRef(false); // finished once: a blur after Escape changes nothing
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    if (save && title.trim() && title.trim() !== chat.title) onRename(title.trim());
    else setTitle(chat.title);
  };

  return (
    <div className={`chat-item ${active ? 'active' : ''} ${menu ? 'menu-open' : ''}`} ref={box}>
      {editing ? (
        <input className="rename" value={title} autoFocus onChange={(e) => setTitle(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); }} />
      ) : (
        <button className="chat-title" onClick={onOpen} title={chat.title}
          onDoubleClick={() => { if (dblRename) { done.current = false; setEditing(true); } }}>
          {chat.title}
          {listTokens && chat.tokens ? <span className="chat-tokens" aria-label={`about ${chat.tokens} tokens`}>{tokensShort(chat.tokens)}</span> : null}
        </button>
      )}
      {!editing && <button className="more" onClick={(e) => { setUp(e.currentTarget.getBoundingClientRect().bottom > window.innerHeight - 140); setMenu((m) => !m); }} title="More" aria-label={`More for ${chat.title}`} aria-expanded={menu}>⋯</button>}
      {menu && (
        <div className={`menu small ${up ? 'up' : ''}`}>
          <button className="menu-item" onClick={() => { setMenu(false); onStar(); }}>{chat.starred ? 'Unstar' : 'Star'}</button>
          <button className="menu-item" onClick={() => { setMenu(false); done.current = false; setEditing(true); }}>Rename</button>
          <button className="menu-item danger" onClick={() => { setMenu(false); onDelete(); }}>Delete</button>
        </div>
      )}
    </div>
  );
}
