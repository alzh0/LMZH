// "Ask the helper" in the sidebar footer: a small sparkle, shown only while the Helper AI is on. It
// opens a compact box above the footer to explain a word from LMZH in plain language. Quiet by
// design: no badge, no animation, closes with Escape or a click elsewhere.
import { useEffect, useRef, useState } from 'react';
import { useHelper } from '../models/HelperCard';

const IconSpark = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4.5c.6 3.6 1.9 4.9 5.5 5.5-3.6.6-4.9 1.9-5.5 5.5-.6-3.6-1.9-4.9-5.5-5.5 3.6-.6 4.9-1.9 5.5-5.5z" />
    <path d="M18.5 15.5c.2 1.2.7 1.7 1.9 1.9-1.2.2-1.7.7-1.9 1.9-.2-1.2-.7-1.7-1.9-1.9 1.2-.2 1.7-.7 1.9-1.9z" />
  </svg>
);

export function HelperAsk() {
  const { helper } = useHelper();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [answer, setAnswer] = useState('');
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  if (!helper.on) return null;
  const ready = helper.state === 'ready' || helper.state === 'off';
  const ask = async () => {
    if (!term.trim() || asking) return;
    setAsking(true); setAnswer('');
    setAnswer((await window.lmzh.helper.explain(term.trim()).catch(() => '')) || 'The helper could not answer just now. Try again in a moment.');
    setAsking(false);
  };
  return (
    <div className="helper-ask" ref={box}>
      <button className={`icon-btn helper-ask-btn ${open ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-label="Ask the helper" aria-expanded={open}
        data-tip={open ? undefined : 'Ask the helper'}><IconSpark /></button>
      {open && (
        <div className="helper-ask-pop" role="dialog" aria-label="Ask the helper">
          <div className="helper-ask-head">Ask the helper</div>
          <div className="helper-ask-row">
            <input autoFocus value={term} placeholder="A word from LMZH, e.g. context length" aria-label="Word to explain"
              onChange={(e) => { setTerm(e.target.value); setAnswer(''); }} onKeyDown={(e) => { if (e.key === 'Enter') ask(); }} />
            <button className="helper-ask-go" onClick={ask} disabled={!term.trim() || asking} aria-label="Explain">→</button>
          </div>
          {(asking || answer || !ready) && (
            <div className="helper-ask-answer" aria-live="polite">
              {asking ? <span className="faint">Thinking…</span> : answer || <span className="faint">{helper.state === 'starting' ? 'The helper is starting…' : helper.error || 'The helper is not ready.'}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
