// The microphone button in the message box (only once speech to text is downloaded): click to record,
// click again to stop; the words are written into the message box (nothing is sent by itself).
import { useEffect, useRef, useState } from 'react';
import { startRecording, type Recording } from './recorder';

export function MicButton({ onText, onError }: { onText: (t: string) => void; onError: (msg: string) => void }) {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<'idle' | 'listening' | 'writing'>('idle');
  const [level, setLevel] = useState(0);
  const rec = useRef<Recording | null>(null);
  useEffect(() => {
    let live = true;
    const look = () => window.lmzh.speech.status().then((s) => { if (live) setReady(s.ready); }).catch(() => {});
    look();
    // Downloads finish elsewhere (Settings): look again when one ends.
    const off = window.lmzh.engines.onProgress((j) => { if (j && j.kind === 'speech' && j.state === 'done') look(); });
    return () => { live = false; off(); rec.current?.cancel(); };
  }, []);
  if (!ready) return null;
  const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const click = async () => {
    if (state === 'writing') return;
    if (state === 'idle') {
      try { rec.current = await startRecording((v) => setLevel(v)); setState('listening'); } catch (e) {
        onError(/Permission|NotAllowed/i.test(String(e)) ? 'The microphone could not be opened. Check Windows Settings › Privacy › Microphone.' : clean(e));
      }
      return;
    }
    const r = rec.current;
    rec.current = null;
    if (!r) { setState('idle'); return; }
    setState('writing');
    try {
      const wav = await r.stop();
      const { text } = await window.lmzh.speech.transcribe(wav, 'auto');
      if (text) onText(text); else onError('No words were heard.');
    } catch (e) { onError(clean(e)); } finally { setState('idle'); setLevel(0); }
  };
  const label = state === 'listening' ? 'Stop and write the words' : state === 'writing' ? 'Writing the words…' : 'Speak instead of typing (on this PC)';
  return (
    <button className={`mic-btn ${state}`} onClick={click} disabled={state === 'writing'} aria-label={label} data-tip={label} aria-pressed={state === 'listening'}
      style={state === 'listening' ? { boxShadow: `0 0 0 ${Math.round(2 + Math.min(1, level * 4) * 5)}px color-mix(in srgb, var(--danger) 25%, transparent)` } : undefined}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}
