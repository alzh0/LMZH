import { useEffect, useRef, useState } from 'react';
import type { ChatSummary } from '../lmzh';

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
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setTitle(chat.title), [chat.title]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const finish = (save: boolean) => {
    setEditing(false);
    if (save && title.trim() && title.trim() !== chat.title) onRename(title.trim());
    else setTitle(chat.title);
  };

  return (
    <div className={`chat-item ${active ? 'active' : ''} ${menu ? 'menu-open' : ''}`} ref={box}>
      {editing ? (
        <input className="rename" value={title} autoFocus onChange={(e) => setTitle(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); }} />
      ) : (
        <button className="chat-title" onClick={onOpen} title={chat.title}>{chat.title}</button>
      )}
      {!editing && <button className="more" onClick={() => setMenu((m) => !m)} title="More">⋯</button>}
      {menu && (
        <div className="menu small">
          <button className="menu-item" onClick={() => { setMenu(false); onStar(); }}>{chat.starred ? 'Unstar' : 'Star'}</button>
          <button className="menu-item" onClick={() => { setMenu(false); setEditing(true); }}>Rename</button>
          <button className="menu-item danger" onClick={() => { setMenu(false); onDelete(); }}>Delete</button>
        </div>
      )}
    </div>
  );
}
