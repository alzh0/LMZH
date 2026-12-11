import { Fragment, useState, type ReactNode } from 'react';
import { IconBug, IconChevron, IconCompose, IconGear, IconPanel, IconSearch, LogoMark } from './Icons';
import { ChatItem } from './ChatItem';
import type { ChatListApi } from '../chat/useChatList';
import type { ChatSummary, SidebarLayout, SidebarTab } from '../lmzh';
import { TAB_INFO } from './SidebarCard';
import { useInternet } from '../useInternet';
import { NetInfo } from './NetInfo';
import { HelperAsk } from './HelperAsk';

export type Screen = 'chat' | 'images' | 'projects' | 'models' | 'discover' | 'skills' | 'colibri' | 'server';

type Props = {
  screen: Screen;
  onPrivacy: () => void; // opens Settings at Privacy (the Internet access setting)
  onScreen: (s: Screen) => void;
  collapsed: boolean;
  onToggle: () => void;
  onNewChat: () => void;
  onSearch: () => void;
  onSettings: () => void;
  settingsOpen: boolean;
  name: string;
  list: ChatListApi;
  openId: string | null;
  onOpen: (id: string) => void;
  onRenamed: (id: string, title: string) => void;
  onDeleted: (id: string) => void;
  /** The places shown and their order (Settings › Appearance › Sidebar). */
  layout: SidebarLayout;
  /** Opens Settings at the sidebar's own setting (a right-click on a place). */
  onCustomize: () => void;
  /** Opens Report a problem. */
  onReport: () => void;
};

/**
 * The sidebar: New chat, Search and the places at the top, then Starred
 * and Recents; the whole middle scrolls as one, so a short window still shows the chats. You (and
 * Settings) sit at the bottom.
 */
export function Sidebar(p: Props) {
  const { screen, onScreen, collapsed, onToggle, onNewChat, list } = p;
  const net = useInternet();
  const nav = (s: Screen, label: string, icon: ReactNode, beta = false) => (
    <button className={`side-item ${screen === s && !p.settingsOpen ? 'active' : ''}`} onClick={() => onScreen(s)} title={beta ? `${label} (beta)` : label}>
      {icon}<span className="label">{label}</span>{beta && !collapsed && <span className="beta-tag">Beta</span>}
    </button>
  );
  // One place of the sidebar's top part, in the order chosen in Settings › Appearance › Sidebar.
  const place = (t: SidebarTab) => {
    if (t === 'newchat') {
      return <button className="side-item new-chat" onClick={onNewChat} title="New chat"><IconCompose /><span className="label">New chat</span></button>;
    }
    if (t === 'search') {
      return collapsed
        ? <button className="side-item" onClick={p.onSearch} title="Search chats (Ctrl+K)"><IconSearch /></button>
        : (
          <label className="search" title="Search chats (Ctrl+K)">
            <IconSearch />
            <input placeholder="Search" aria-label="Search chats" value={list.query} onChange={(e) => list.setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { list.setQuery(''); e.currentTarget.blur(); } }} />
          </label>
        );
    }
    return nav(t, TAB_INFO[t].label, TAB_INFO[t].icon, t === 'images');
  };
  const item = (c: ChatSummary) => (
    <ChatItem key={c.id} chat={c} active={screen === 'chat' && p.openId === c.id}
      onOpen={() => p.onOpen(c.id)}
      onRename={(t) => { list.rename(c.id, t); p.onRenamed(c.id, t); }}
      onStar={() => list.star(c.id, !c.starred)}
      onDelete={() => { list.remove(c); p.onDeleted(c.id); }} />
  );
  const searching = list.query.trim().length > 0;
  const none = list.starred.length + list.recents.length === 0;
  const who = p.name.trim();
  // Starred and Recents fold away with a click on their label.
  const [folded, setFolded] = useState({ starred: false, recents: false });
  const section = (key: 'starred' | 'recents', label: string) => (
    <button className={`side-section ${folded[key] && !searching ? 'folded' : ''}`} aria-expanded={!folded[key] || searching}
      onClick={() => setFolded((f) => ({ ...f, [key]: !f[key] }))}>{label}<IconChevron /></button>
  );

  return (
    <aside className="sidebar">
      <div className="side-head">
        {!collapsed && <div className="brand"><LogoMark /><span>LMZH</span></div>}
        <button className="icon-btn" onClick={onToggle} data-tip={collapsed ? undefined : 'Close sidebar'} data-tip-pos="below-end" title={collapsed ? 'Open sidebar (Ctrl+.)' : undefined} aria-label={collapsed ? 'Open sidebar (Ctrl+.)' : 'Close sidebar (Ctrl+.)'}>
          <IconPanel />
        </button>
      </div>

      <div className="side-scroll">
        <div className="side-places" onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return; // the search box keeps its own menu (paste)
          e.preventDefault(); p.onCustomize();
        }}>
          {p.layout.order.filter((t) => !p.layout.hidden.includes(t)).map((t) => <Fragment key={t}>{place(t)}</Fragment>)}
        </div>

        {!collapsed && (
          <div className="chat-list">
            {list.starred.length > 0 && section('starred', 'Starred')}
            {(searching || !folded.starred) && list.starred.map(item)}
            {(list.recents.length > 0 || none) && section('recents', searching ? 'Results' : 'Recents')}
            {(searching || !folded.recents) && list.recents.map(item)}
            {none && <div className="side-empty">{searching ? 'No chats match.' : 'Your chats will appear here.'}</div>}
          </div>
        )}
      </div>

      <div className={`side-foot ${p.settingsOpen ? 'active' : ''}`}>
        <button className={`side-item profile ${p.settingsOpen ? 'active' : ''}`} onClick={p.onSettings} title="Settings">
          <span className="avatar" aria-hidden="true">{(Array.from(who)[0] || 'Y').toUpperCase()}</span>
          <span className="profile-name">{who || 'You'}</span>
          {net.on
            ? <span className="offline-badge online">Online</span>
            : <span className="offline-badge">Offline</span>}
        </button>
        {!collapsed && <NetInfo on={net.on} onOpen={p.onPrivacy} />}
        {!collapsed && <HelperAsk />}
        {!collapsed && <button className="icon-btn report-btn" onClick={p.onReport} aria-label="Report a problem" data-tip="Report a problem"><IconBug /></button>}
        {!collapsed && <button className="icon-btn gear-btn" onClick={p.onSettings} aria-label="Settings" data-tip="Settings"><IconGear /></button>}
      </div>

      {list.deleted && (
        <div className="toast" role="status">
          Chat deleted<button onClick={list.undo}>Undo</button>
        </div>
      )}
    </aside>
  );
}
