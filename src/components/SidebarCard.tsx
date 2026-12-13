// Settings › Appearance › Sidebar: choose which places show in the sidebar and in what order.
// Up and down move a place; the switch shows it in the sidebar or puts it under the sidebar's More item;
// Reset brings back the usual sidebar. New chat is not in the list: it always shows, at the top.
import type { ReactNode } from 'react';
import type { PrefsApi } from '../prefs';
import { SIDEBAR_MORE, SIDEBAR_TABS } from '../prefs';
import type { SidebarTab } from '../lmzh';
import { IconBird, IconCompass, IconCube, IconFolder, IconSearch, IconServer, IconSliders, IconArrowUp, IconArrowDown, IconImage } from './Icons';

export const TAB_INFO: Record<SidebarTab, { label: string; icon: ReactNode }> = {
  search: { label: 'Search', icon: <IconSearch /> },
  images: { label: 'Images', icon: <IconImage /> },
  projects: { label: 'Projects', icon: <IconFolder /> },
  models: { label: 'Models', icon: <IconCube /> },
  discover: { label: 'Discover', icon: <IconCompass /> },
  skills: { label: 'Skills', icon: <IconSliders /> },
  colibri: { label: 'Colibri', icon: <IconBird /> },
  server: { label: 'Local server', icon: <IconServer /> },
};

export function SidebarCard({ prefs, Switch }: { prefs: PrefsApi; Switch: (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactNode }) {
  const { order, hidden } = prefs.prefs.sidebar;
  const save = (next: { order?: SidebarTab[]; hidden?: SidebarTab[] }) => prefs.set({ sidebar: { order: next.order ?? order, hidden: next.hidden ?? hidden } });
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    save({ order: next });
  };
  const usual = order.join() === SIDEBAR_TABS.join() && hidden.join() === SIDEBAR_MORE.join();
  return (
    <div className="card sidebar-card" id="setting-sidebar">
      <div className="row">
        <div>
          <div className="row-title">Sidebar</div>
          <div className="row-sub">Choose what the sidebar shows and in what order. A place you switch off moves under "More" at the end of the list. New chat always shows at the top, and Ctrl+K opens Search wherever it is. Right-click a place in the sidebar to come back here.</div>
        </div>
        <button className="btn" disabled={usual} onClick={() => save({ order: SIDEBAR_TABS, hidden: SIDEBAR_MORE })}>Reset</button>
      </div>
      <ol className="tab-order" aria-label="Sidebar places">
        {order.map((t, i) => (
          <li key={t} className={`tab-order-row ${hidden.includes(t) ? 'is-hidden' : ''}`}>
            <span className="tab-order-name">{TAB_INFO[t].icon}{TAB_INFO[t].label}</span>
            <span className="tab-order-actions">
              <button className="icon-btn small" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${TAB_INFO[t].label} up`} title="Move up"><IconArrowUp /></button>
              <button className="icon-btn small" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${TAB_INFO[t].label} down`} title="Move down"><IconArrowDown /></button>
              <Switch on={!hidden.includes(t)} label={`Show ${TAB_INFO[t].label} in the sidebar (off: under More)`}
                onChange={(v) => save({ hidden: v ? hidden.filter((x) => x !== t) : [...hidden, t] })} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
