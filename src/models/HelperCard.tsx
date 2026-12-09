// The built-in helper AI: a tiny model on the processor (on by default, can be turned off). It writes chat titles,
// helps the auto switch judge messages and explains app words in plain language.
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { HelperStatus } from '../lmzh';

const listeners = new Set<(h: HelperStatus) => void>();
const OFF: HelperStatus = { on: false, installed: false, state: 'off', error: '' };

/** The helper's switch, shared by the model menu, Settings and the welcome screen. */
export function useHelper() {
  const [h, setH] = useState<HelperStatus>(OFF);
  useEffect(() => {
    let live = true;
    const read = () => window.lmzh.helper.status().then((s) => { if (live) setH(s); });
    read();
    listeners.add(setH);
    // While it starts, check again until it is ready.
    const t = setInterval(read, 2500);
    return () => { live = false; listeners.delete(setH); clearInterval(t); };
  }, []);
  const set = useCallback(async (on: boolean) => {
    const next = await window.lmzh.helper.set(on);
    for (const fn of listeners) fn(next);
  }, []);
  return { helper: h, set };
}

export function helperSub(h: HelperStatus): string {
  if (!h.installed) return 'Not installed in this copy of LMZH';
  if (!h.on) return 'Titles, auto switch help, explanations';
  if (h.state === 'starting') return 'Starting on the processor…';
  if (h.state === 'error') return h.error || 'Could not start';
  return 'On: runs on the processor, not the graphics card';
}

export function HelperCard({ Switch }: { Switch: (p: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) => ReactElement }) {
  const { helper, set } = useHelper();
  const [term, setTerm] = useState('');
  const [answer, setAnswer] = useState('');
  const [asking, setAsking] = useState(false);
  const explain = async () => {
    if (!term.trim() || asking) return;
    setAsking(true); setAnswer('');
    try {
      setAnswer((await window.lmzh.helper.explain(term.trim())) || 'The helper could not answer just now. Try again in a moment.');
    } catch { setAnswer('The helper could not answer just now. Try again in a moment.'); } finally { setAsking(false); }
  };
  return (
    <div className="card">
      <div className="row">
        <div>
          <div className="row-title">Helper AI</div>
          <div className="row-sub">A tiny AI built into LMZH (Qwen3.5 0.8B, about 0.5 GB). It runs on the processor, so your chat model keeps
            all the graphics memory. When on, it writes chat titles, helps the auto switch judge messages and explains app words.
            {' '}{helperSub(helper)}.</div>
        </div>
        <Switch on={helper.on} disabled={!helper.installed} label="Helper AI" onChange={(v) => { if (helper.installed) set(v); }} />
      </div>
      {helper.on && helper.installed && (
        <div className="setting">
          <span className="setting-name">Explain a word <span className="faint">any word from LMZH, e.g. context length, quantization, GPU layers</span></span>
          <div className="explain-row">
            <input className="text-input" aria-label="Word to explain" value={term} placeholder="context length"
              onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') explain(); }} />
            <button className="btn" onClick={explain} disabled={asking || !term.trim()}>{asking ? 'Thinking…' : 'Explain'}</button>
          </div>
          {answer && <div className="explain-answer">{answer}</div>}
        </div>
      )}
    </div>
  );
}
