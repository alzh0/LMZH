// Settings › General › Advanced mode (off by default: the most technical options stay hidden) and, only
// while it is on, Developer options (debug info under replies, presets that keep load settings).
// Settings › Appearance › Sidebar meter (off). Every default keeps LMZH as it was.
import type { ReactNode } from 'react';
import type { PrefsApi } from '../prefs';
import type { DevPrefs } from '../lmzh';

type SwitchType = (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactNode;

function Row({ title, sub, children }: { title: string; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div><div className="row-title">{title}</div><div className="row-sub">{sub}</div></div>
      {children}
    </div>
  );
}

export function AdvancedCard({ prefs, Switch }: { prefs: PrefsApi; Switch: SwitchType }) {
  const d = prefs.prefs.dev;
  const set = (patch: Partial<DevPrefs>) => prefs.set({ dev: { ...d, ...patch } });
  const hiddenOn = !d.advanced && (d.debugInfo || d.presetLoad);
  return (
    <>
      <div className="card" id="setting-advanced">
        <Row title="Advanced mode" sub={d.advanced
          ? 'On. Shows the most technical options: graphics card switches and conversation memory (Models › Hardware), the engine log level (Models › Engines) and the developer options below.'
          : `Off. The most technical options stay hidden, so Settings stays simple.${hiddenOn ? ' Some developer options are still on: turn this on to see them.' : ''}`}>
          <Switch on={d.advanced} label="Advanced mode" onChange={(v) => set({ advanced: v })} />
        </Row>
      </div>
      {d.advanced && (
        <div className="card" id="setting-developer">
          <Row title="Debug info under replies" sub="A small line under each reply with the engine's numbers: prompt and reply tokens, their times, tokens from the cache, tool rounds.">
            <Switch on={d.debugInfo} label="Debug info under replies" onChange={(v) => set({ debugInfo: v })} />
          </Row>
          <Row title="Presets keep load settings" sub={d.presetLoad
            ? 'On. Saving a preset also keeps the loaded model\'s load settings (context, memory split, conversation memory type). Choosing that preset gives them back to the loaded model and loads it again if they changed.'
            : 'Off. Presets keep chat settings only (system prompt and sampling), as before.'}>
            <Switch on={d.presetLoad} label="Presets keep load settings" onChange={(v) => set({ presetLoad: v })} />
          </Row>
        </div>
      )}
    </>
  );
}

/** Settings › Appearance: the processor and memory meter at the bottom of the sidebar. */
export function SidebarMeterRow({ prefs, Switch }: { prefs: PrefsApi; Switch: SwitchType }) {
  const d = prefs.prefs.dev;
  return (
    <div className="card" id="setting-sidebar-meter">
      <Row title="Processor and memory meter" sub="A small line at the bottom of the sidebar with how busy the processor is and how much system memory is used.">
        <Switch on={d.sidebarMeter} label="Processor and memory meter in the sidebar" onChange={(v) => prefs.set({ dev: { ...d, sidebarMeter: v } })} />
      </Row>
    </div>
  );
}
