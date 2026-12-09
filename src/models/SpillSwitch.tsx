// "Allow spilling to RAM": off by default, so models stay in graphics memory only (fast). On, a
// model too big for graphics memory runs partly from system memory, much slower. Shown on the
// Models page, in Settings, and as a button on any model that is too big.
import { useCallback, useEffect, useState } from 'react';

const listeners = new Set<(on: boolean) => void>();
/** Calls `fn` whenever the setting changes anywhere (the model list then checks "Will it fit?" again). */
export function onSpillChanged(fn: (on: boolean) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function useSpill() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    window.lmzh.spill.get().then((v) => { if (live) setOn(v); });
    listeners.add(setOn);
    return () => { live = false; listeners.delete(setOn); };
  }, []);
  const set = useCallback(async (v: boolean) => {
    const next = await window.lmzh.spill.set(v);
    for (const fn of listeners) fn(next);
    return next;
  }, []);
  return { on, set };
}

export const SPILL_NOTE = 'Off: models stay in graphics memory only, so they run at full speed; a model that is too big gets a shorter context or is not loaded. '
  + 'On: models too big for graphics memory run partly from system memory, which is much slower (often 3 to 10 times). '
  + 'Applies the next time a model loads.';

/** The switch with its note, for the Models page and Settings. `onChanged` refreshes fit verdicts. */
export function SpillRow({ onChanged }: { onChanged?: () => void }) {
  const { on, set } = useSpill();
  return (
    <div className="row spill-row" id="setting-spill">
      <div>
        <div className="row-title">Allow spilling to RAM</div>
        <div className="row-sub">{SPILL_NOTE}</div>
      </div>
      <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label="Allow spilling to RAM"
        onClick={async () => { await set(!on); onChanged?.(); }}><span /></button>
    </div>
  );
}

/** A one-click offer on a model that does not fit in graphics memory alone. */
export function SpillOffer({ onChanged, text }: { onChanged?: () => void; text: string }) {
  const { set } = useSpill();
  return (
    <div className="note spill-offer">
      <span>{text}</span>
      <button className="btn" onClick={async () => { await set(true); onChanged?.(); }}>Allow spilling to RAM</button>
    </div>
  );
}
