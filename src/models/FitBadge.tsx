// "Will it fit?": a small badge with the verdict and the expected writing speed, and a
// card to check a model before downloading it.
import { useEffect, useState } from 'react';
import type { FitVerdict, HardwareSpecs, ToolsRating } from '../lmzh';
import { gb } from './vram';

const WORDS: Record<FitVerdict['level'], string> = {
  fits: 'Fits on your graphics card',
  partly: 'Partly on your graphics card',
  slow: 'Mostly in system memory',
  no: 'Too big for this PC',
};

export const speedText = (f: FitVerdict) =>
  `${f.measured ? '' : '~'}${f.tokensPerSec >= 10 ? Math.round(f.tokensPerSec) : f.tokensPerSec.toFixed(1)} tokens/s`;

/** One sentence that explains the verdict in plain words. */
const ctxText = (n: number) => (n >= 1024 ? `${n / 1024}k` : String(n));

/** The longest context that fits in graphics memory, in words. */
export function maxContextText(f: FitVerdict): string {
  if (f.maxContext === undefined) return '';
  return f.maxContext > 0 ? `Max context on the graphics card: ${ctxText(f.maxContext)} tokens` : 'Does not fit on the graphics card even with a short context';
}

/** A short chip: the longest context that fits on the graphics card. */
export function MaxContextChip({ fit, estimate }: { fit?: FitVerdict; estimate?: boolean }) {
  if (!fit || !fit.maxContext) return null;
  const tip = `${maxContextText(fit)}${estimate ? ' (an estimate from the model size)' : ''}, with full 16-bit conversation memory unless you chose compact. Compact memory fits about twice as much.`;
  return <span className="chip ctx-chip" data-tip={tip} data-tip-pos="below-end">{ctxText(fit.maxContext)} context</span>;
}

export function fitSentence(f: FitVerdict): string {
  if (f.needsSpill) {
    return `Needs about ${gb(f.needBytes)}: more than your graphics memory holds. Turn on "Allow spilling to RAM" to run it partly from system memory (much slower), or pick a smaller version.`;
  }
  const where = f.systemBytes > 0
    ? `${gb(f.cardBytes)} on the graphics card and ${gb(f.systemBytes)} in system memory`
    : `${gb(f.needBytes)}, all on the graphics card`;
  const speed = f.measured ? `Measured on your PC: ${speedText(f)}.` : `Expected speed: about ${speedText(f).slice(1)}.`;
  const tip = f.level === 'no' ? ' Not enough free system memory for the rest: the PC would freeze. Pick a smaller version (a lower Q number).'
    : f.level === 'slow' ? ' Most of it runs from system memory, so replies come slowly.'
      : f.level === 'partly' ? ' The part in system memory slows it down.' : '';
  return `Needs about ${where}. ${speed}${tip}`;
}

export function FitBadge({ fit }: { fit?: FitVerdict }) {
  if (!fit) return null;
  if (fit.needsSpill) {
    return (
      <span className="fit-badge no" data-tip={fitSentence(fit)} aria-label="Too big for your graphics memory">
        <span className="fit-dot" />Too big for your graphics card
      </span>
    );
  }
  return (
    <span className={`fit-badge ${fit.level}`} data-tip={fitSentence(fit)} aria-label={`${WORDS[fit.level]}, ${speedText(fit)}`}>
      <span className="fit-dot" />{WORDS[fit.level]} · {speedText(fit)}
    </span>
  );
}

const TOOL_WORDS: Record<ToolsRating['level'], string> = {
  good: 'Skills and tools: good', ok: 'Skills and tools: OK', weak: 'Skills and tools: weak', none: 'No tool support', unknown: '',
};

/** How well the model can use skills and tools, with the reason in its tooltip. */
export function ToolsBadge({ t }: { t?: ToolsRating }) {
  if (!t || t.level === 'unknown') return null;
  return <span className={`tools-badge ${t.level}`} data-tip={t.note} data-tip-pos="below-end" aria-label={`${TOOL_WORDS[t.level]}. ${t.note}`}>{TOOL_WORDS[t.level]}</span>;
}

/** Check a model you are thinking of downloading: its file size (and, for MoE, its total and active size). */
export function FitCheckCard() {
  const [size, setSize] = useState('');
  const [moe, setMoe] = useState(false);
  const [total, setTotal] = useState('');
  const [active, setActive] = useState('');
  const [hw, setHw] = useState<HardwareSpecs | null>(null);
  const [fit, setFit] = useState<FitVerdict | null>(null);
  useEffect(() => { window.lmzh.hardware().then(setHw); }, []);
  useEffect(() => {
    const n = Number(size.replace(',', '.'));
    if (!(n > 0)) { setFit(null); return; }
    let live = true;
    window.lmzh.checkFit(n, moe ? Number(total) : 0, moe ? Number(active) : 0).then((f) => { if (live) setFit(f); }, () => { if (live) setFit(null); });
    return () => { live = false; };
  }, [size, moe, total, active]);

  return (
    <section className="card fit-card">
      <div className="row">
        <div>
          <div className="row-title">Will it fit?</div>
          <div className="row-sub">Before you download a model, type its file size to see how it would run here.
            {hw?.gpu && <> Your PC: {hw.gpu.name.replace(/^NVIDIA GeForce /, '')}, {Math.round(hw.gpu.bandwidthGBs)} GB/s graphics memory; {Math.round(hw.ram.totalMB / 1024)} GB system memory at {Math.round(hw.ram.bandwidthGBs)} GB/s.</>}</div>
        </div>
      </div>
      <div className="fit-inputs">
        <label className="fit-field"><span>File size</span>
          <input className="text-input" inputMode="decimal" aria-label="File size in GB" placeholder="e.g. 9.5" value={size} onChange={(e) => setSize(e.target.value)} /><span className="faint">GB</span></label>
        <label className="fit-check"><input type="checkbox" checked={moe} onChange={(e) => setMoe(e.target.checked)} /> Mixture of experts (a name like 30B-A3B)</label>
        {moe && <>
          <label className="fit-field"><span>Total</span><input className="text-input small" inputMode="decimal" aria-label="Total size in billions" placeholder="30" value={total} onChange={(e) => setTotal(e.target.value)} /><span className="faint">B</span></label>
          <label className="fit-field"><span>Active</span><input className="text-input small" inputMode="decimal" aria-label="Active size in billions" placeholder="3" value={active} onChange={(e) => setActive(e.target.value)} /><span className="faint">B</span></label>
        </>}
      </div>
      {fit && <div className="fit-result"><FitBadge fit={fit} /><div className="row-sub">{fitSentence(fit)}</div></div>}
    </section>
  );
}
