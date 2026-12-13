// Settings › Models › Hardware (a fold, closed at first): what this PC has, a live reading of the
// processor, system memory and graphics memory, and the hardware choices for the engine. The card
// switches and "keep conversation memory on the graphics card" show only in Advanced mode.
import { useEffect, useState, type ReactNode } from 'react';
import type { HwChoices, HwInfo, HwLive } from '../lmzh';
import { IconChevron } from '../components/Icons';
import { usePrefsValue } from '../prefs';

type SwitchType = (p: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) => ReactNode;

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;
const yes = (v: boolean | null) => (v === null ? 'n/a' : v ? 'Yes' : 'No');

/** One bar of the live meter. */
function Bar({ label, pct, text }: { label: string; pct: number | null; text: string }) {
  const p = pct === null ? 0 : Math.max(0, Math.min(100, pct));
  return (
    <div className="hw-bar">
      <div className="hw-bar-top"><span>{label}</span><span className="faint">{text}</span></div>
      <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)}>
        <div style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

/** The live meter: a reading every 2 seconds while it is on screen. */
export function LiveMeter({ gpuToo = true }: { gpuToo?: boolean }) {
  const [v, setV] = useState<HwLive | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => window.lmzh.hw.live(gpuToo).then((x) => { if (live) setV(x); }).catch(() => {});
    read();
    const t = setInterval(read, 2000);
    return () => { live = false; clearInterval(t); };
  }, [gpuToo]);
  if (!v) return <div className="row-sub">Reading…</div>;
  return (
    <div className="hw-meter">
      <Bar label="Processor" pct={v.cpu} text={v.cpu === null ? '…' : `${v.cpu}%`} />
      <Bar label="System memory" pct={(v.ramUsedMB / v.ramTotalMB) * 100} text={`${gb(v.ramUsedMB)} of ${gb(v.ramTotalMB)}`} />
      {gpuToo && v.vramTotalMB !== null && v.vramUsedMB !== null && (
        <Bar label="Graphics memory" pct={(v.vramUsedMB / v.vramTotalMB) * 100} text={`${gb(v.vramUsedMB)} of ${gb(v.vramTotalMB)}`} />
      )}
    </div>
  );
}

export function HardwareCard({ Switch, open: forceOpen }: { Switch: SwitchType; open?: boolean }) {
  const advanced = usePrefsValue().dev?.advanced === true;
  const [open, setOpen] = useState(!!forceOpen);
  const [info, setInfo] = useState<HwInfo | null>(null);
  const [hw, setHw] = useState<HwChoices | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  useEffect(() => {
    if (!open || info) return;
    window.lmzh.hw.info().then((i) => { setInfo(i); setHw(i.hw); }).catch(() => {});
  }, [open, info]);
  const changed = !!hw && (hw.gpusOff.length > 0 || !hw.kvOffload);
  const save = async (patch: Partial<HwChoices>) => { setHw(await window.lmzh.hw.set(patch)); setNote('Saved. It applies the next time a model loads.'); };
  const f = info?.features;

  return (
    <details className="card fold settings-fold" id="setting-hardware" open={open || undefined}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <div><div className="row-title">Hardware</div><div className="row-sub">What this PC has, how busy it is, and what the engine may use.</div></div>
        <span className="fold-chev" aria-hidden="true"><IconChevron /></span>
      </summary>
      <div className="fold-body">
        {!info && <div className="row"><div className="row-sub">Reading this PC's hardware…</div></div>}
        {info && hw && (
          <>
            <div className="row">
              <div><div className="row-title">Processor</div><div className="row-sub hw-cpu">{info.cpu} · {info.threads} threads · {info.arch}</div></div>
            </div>
            {f && f.avx !== null && (
              <div className="row">
                <div><div className="row-title">Instruction sets</div>
                  <div className="row-sub">The engine runs faster on a processor with these. AVX2 is what most of its processor code needs.</div></div>
                <div className="hw-chips">
                  <span className={`pill ${f.avx ? '' : 'off'}`}>AVX {yes(f.avx)}</span>
                  <span className={`pill ${f.avx2 ? '' : 'off'}`}>AVX2 {yes(f.avx2)}</span>
                  <span className={`pill ${f.avx512 ? '' : 'off'}`}>AVX-512 {yes(f.avx512)}</span>
                </div>
              </div>
            )}
            <div className="row">
              <div><div className="row-title">System memory</div><div className="row-sub">{gb(info.ramMB)} (RAM)</div></div>
            </div>
            {info.nvidia.map((c) => (
              <div className="row" key={`n${c.index}`}>
                <div><div className="row-title">Graphics card{info.nvidia.length > 1 ? ` ${c.index + 1}` : ''}</div>
                  <div className="row-sub">{c.name} · {gb(c.totalMB)} graphics memory (VRAM) · driver {c.driver}{hw.gpusOff.includes(c.index) ? ' · turned off for LMZH' : ''}</div></div>
                {advanced && (
                  <Switch on={!hw.gpusOff.includes(c.index)} label={`Use ${c.name}`}
                    onChange={(v) => save({ gpusOff: v ? hw.gpusOff.filter((x) => x !== c.index) : [...hw.gpusOff, c.index] })} />
                )}
              </div>
            ))}
            {info.others.map((g, i) => (
              <div className="row" key={`o${i}`}>
                <div><div className="row-title">Graphics</div><div className="row-sub">{g.name}{g.integrated ? ' (built into the processor, shares system memory)' : ''}</div></div>
              </div>
            ))}
            {!info.nvidia.length && !info.others.length && (
              <div className="row"><div><div className="row-title">Graphics</div><div className="row-sub">No graphics card found: models run on the processor.</div></div></div>
            )}
            {advanced && info.nvidia.length > 0 && hw.gpusOff.length >= info.nvidia.length && (
              <div className="row-sub engine-note">Every graphics card is off, so models run on the processor only (much slower).</div>
            )}
            {advanced && (
              <div className="row">
                <div><div className="row-title">Keep conversation memory on the graphics card</div>
                  <div className="row-sub">{hw.kvOffload
                    ? 'On (usual). The conversation memory (KV cache) sits next to the model on the card: fastest.'
                    : 'Off. The conversation memory stays in system memory. More of the model fits on the card, but replies are slower.'}</div></div>
                <Switch on={hw.kvOffload} label="Keep conversation memory on the graphics card" onChange={(v) => save({ kvOffload: v })} />
              </div>
            )}
            {!advanced && changed && (
              <div className="row-sub engine-note">Some hardware choices differ from the usual ones. Turn on Advanced mode (Settings › General) to see them, or reset them below.</div>
            )}
            <div className="row">
              <div><div className="row-title">Live use</div><div className="row-sub">Read from this PC every 2 seconds while this is open.</div></div>
            </div>
            {open && <LiveMeter />}
            <div className="row">
              <div className="row-sub">{note || 'Copy hardware info puts this list on the clipboard, for a question or a bug report (Report a problem adds it too).'}</div>
              <div className="row-actions">
                <button className="btn" id="hw-copy" onClick={async () => { await window.lmzh.hw.copy(); setNote('Copied.'); setTimeout(() => setNote(''), 1600); }}>Copy hardware info</button>
                <button className="btn" id="hw-reset" disabled={!changed} onClick={async () => { setHw(await window.lmzh.hw.reset()); setNote('Back to the usual choices. It applies the next time a model loads.'); }}>Reset</button>
              </div>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
