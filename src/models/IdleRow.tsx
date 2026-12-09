// "Unload the model when idle": frees the graphics card after a quiet while (off by default). The
// next message loads the same model again.
import { useEffect, useState } from 'react';
import { Select } from '../components/Select';

const MINUTES = [5, 15, 30, 60, 120];
const label = (m: number) => (m >= 60 ? `${m / 60} hour${m > 60 ? 's' : ''}` : `${m} minutes`);

export function IdleRow() {
  const [cfg, setCfg] = useState<{ on: boolean; minutes: number }>({ on: false, minutes: 30 });
  useEffect(() => { window.lmzh.idle.get().then(setCfg); }, []);
  const set = async (p: { on?: boolean; minutes?: number }) => setCfg(await window.lmzh.idle.set(p));
  return (
    <div className="row idle-row" id="setting-idle">
      <div>
        <div className="row-title">Unload the model when idle</div>
        <div className="row-sub">Frees the graphics card for games and other apps when you have not used the model for a while. Your next message loads it again (a few seconds).</div>
      </div>
      <div className="idle-controls">
        {cfg.on && <Select label="Idle time" value={cfg.minutes} onChange={(v) => set({ minutes: v })}
          options={MINUTES.map((m) => ({ value: m, label: `After ${label(m)}` }))} />}
        <button className={`toggle ${cfg.on ? 'on' : ''}`} role="switch" aria-checked={cfg.on} aria-label="Unload the model when idle"
          onClick={() => set({ on: !cfg.on })}><span /></button>
      </div>
    </div>
  );
}
