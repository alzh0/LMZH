// Images (beta): make pictures on this PC with a picture model. A prompt box at the bottom (like the
// chat's), finished pictures above it (newest first, by day), and a settings panel on the right. The
// picture model loads only for a picture; the chat model can stay loaded when the card has room.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ImageKit, ImageProgress, ImageRequest, ImagesStatus, PictureRecord } from '../lmzh';
import { Select } from '../components/Select';
import { IconArrowUp, IconCopy, IconImage, IconRetry, IconSliders, IconStop, IconX } from '../components/Icons';
import { ConfirmButton } from '../components/ConfirmButton';
import { ImageEngineCard } from './ImagesSettings';

const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const SIZES = [
  { id: 'square', label: 'Square', w: 1024, h: 1024 },
  { id: 'portrait', label: 'Portrait', w: 832, h: 1216 },
  { id: 'landscape', label: 'Landscape', w: 1216, h: 832 },
] as const;
const FORM_KEY = 'lmzh.images.form';

type Form = { kit: string; size: string; width: number; height: number; steps: number; cfg: number; seed: number; lockSeed: boolean; count: number; negative: string; strength: number; styles: Record<string, number> };
/** A starting picture: a saved one (id) or one picked from the PC (data URL); never kept between visits. */
type Start = { id?: string; data?: string; src: string; width: number; height: number; mode: 'vary' | 'edit' };
const DEFAULT_FORM: Form = { kit: '', size: 'square', width: 1024, height: 1024, steps: 8, cfg: 1, seed: -1, lockSeed: false, count: 1, negative: '', strength: 0.6, styles: {} };

function loadForm(): Form {
  try {
    const saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}');
    if (saved && typeof saved.negative === 'string') { // saved by an older LMZH: the words are dropped
      delete saved.negative;
      localStorage.setItem(FORM_KEY, JSON.stringify(saved));
    }
    return { ...DEFAULT_FORM, ...saved, negative: '' };
  } catch { return DEFAULT_FORM; }
}

/** "Today", "Yesterday" or the date, for a picture's day heading. */
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const STAGES: Record<string, string> = {
  loading: 'Loading the picture model…', preparing: 'Reading your prompt…', sampling: 'Drawing', vae_decode: 'Finishing the picture…',
  encoding: 'Saving…', queued: 'Waiting…', generating: 'Drawing', upscaling: 'Enlarging the picture…',
};

/** One saved picture's thumbnail, fetched when it is first shown. */
function Thumb({ p, onOpen }: { p: PictureRecord; onOpen: () => void }) {
  const [src, setSrc] = useState('');
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((x) => x.isIntersecting)) { io.disconnect(); window.lmzh.images.thumb(p.id).then(setSrc).catch(() => {}); }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [p.id]);
  return (
    <button ref={box} className="pic-tile" onClick={onOpen} title={p.prompt} style={{ aspectRatio: `${p.width} / ${p.height}` }}>
      {src ? <img src={src} alt={p.prompt} draggable={false} /> : <span className="pic-wait" />}
    </button>
  );
}

/** A picture at full size, with what made it and what to do with it. */
function Viewer({ p, onClose, onReuse, onDeleted, onUpscale, onStart, upscaler, busy }: { p: PictureRecord; onClose: () => void; onReuse: (p: PictureRecord) => void; onDeleted: (id: string) => void;
  onUpscale: (p: PictureRecord, f: 2 | 4) => void; onStart: (p: PictureRecord, src: string) => void; upscaler: string; busy: boolean }) {
  const [src, setSrc] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { window.lmzh.images.full(p.id).then(setSrc).catch((e) => setNote(clean(e))); }, [p.id]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(''), 2500); };
  return (
    <div className="dialog-backdrop pic-viewer-backdrop" onMouseDown={onClose}>
      <div className="pic-viewer" role="dialog" aria-modal="true" aria-label="Picture" onMouseDown={(e) => e.stopPropagation()}>
        <div className="pic-viewer-img">{src && <img src={src} alt={p.prompt} />}</div>
        <aside className="pic-viewer-side">
          <div className="panel-head"><h3>Picture</h3><button className="icon-btn" onClick={onClose} aria-label="Close picture" data-tip="Close (Esc)" data-tip-pos="below-end"><IconX /></button></div>
          <p className="pic-prompt">{p.prompt}</p>
          {p.negative && <p className="row-sub">Avoid: {p.negative}</p>}
          <dl className="pic-facts">
            <dt>Model</dt><dd>{p.kit.label}</dd>
            <dt>License</dt><dd>{p.kit.license}</dd>
            <dt>Size</dt><dd>{p.width} × {p.height}</dd>
            <dt>Steps</dt><dd>{p.steps}</dd>
            <dt>Guidance</dt><dd>{p.cfg}</dd>
            <dt>Seed</dt><dd>{p.seed}</dd>
            <dt>Time</dt><dd>{(p.ms / 1000).toFixed(1)} s</dd>
            {p.upscaled && <><dt>Enlarged</dt><dd>{p.upscaled}</dd></>}
            {p.started && <><dt>Started from</dt><dd>{p.started === 'edit' ? 'a picture (edited)' : 'a picture (varied)'}</dd></>}
            {p.styles?.length ? <><dt>Styles</dt><dd>{p.styles.join(', ')}</dd></> : null}
          </dl>
          <p className="row-sub small">Marked as AI-generated inside the file.{p.promptInFile ? ' The prompt is saved inside the file too.' : ' The prompt is not in the file.'}</p>
          <div className="panel-actions">
            <button className="btn" onClick={() => window.lmzh.images.copy(p.id).then(() => flash('Copied.'))}><IconCopy /> Copy</button>
            <button className="btn" onClick={() => window.lmzh.images.saveAs(p.id).then((r) => r.saved && flash('Saved.'))}>Save as…</button>
            <button className="btn" onClick={() => { onReuse(p); onClose(); }}><IconRetry /> Reuse settings</button>
            <button className="btn" disabled={!src} onClick={() => { onStart(p, src); onClose(); }}>Start from this picture</button>
            {upscaler
              ? <>
                  <button className="btn" disabled={busy || p.width * 2 > 8192} onClick={() => { onUpscale(p, 2); onClose(); }}>Enlarge 2×</button>
                  <button className="btn" disabled={busy || p.width * 4 > 8192} onClick={() => { onUpscale(p, 4); onClose(); }}>Enlarge 4×</button>
                </>
              : <span className="row-sub small">To enlarge pictures, get the upscaler in Discover › Picture models.</span>}
            <ConfirmButton label="Delete" ask="Delete it?" onConfirm={() => window.lmzh.images.remove(p.id).then(() => { onDeleted(p.id); onClose(); })} />
          </div>
          {note && <div className="row-sub" role="status">{note}</div>}
        </aside>
      </div>
    </div>
  );
}

export function ImagesScreen({ onPrivacy, onDiscover }: { onPrivacy: () => void; onDiscover: () => void }) {
  const [st, setSt] = useState<ImagesStatus | null>(null);
  const [pics, setPics] = useState<PictureRecord[]>([]);
  const [form, setFormRaw] = useState<Form>(loadForm);
  const [prompt, setPrompt] = useState('');
  // Picture settings stay closed until the user opens them; choosing a starting picture opens them.
  const [panel, setPanel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImageProgress | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<PictureRecord | null>(null);
  const [ask, setAsk] = useState<{ freeGiB: number; model: string } | null>(null);
  const [lastSeed, setLastSeed] = useState<number | null>(null);
  const [start, setStart] = useState<Start | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(() => window.lmzh.images.status().then(setSt).catch(() => {}), []);
  useEffect(() => {
    refresh();
    window.lmzh.images.list().then(setPics).catch(() => {});
    const offJob = window.lmzh.engines.onProgress((j) => { if (j && j.kind === 'image') refresh(); });
    const offPic = window.lmzh.images.onProgress((ev) => {
      setProgress(ev);
      if (ev.preview) setPreview(ev.preview);
    });
    return () => { offJob(); offPic(); };
  }, [refresh]);

  const setForm = (patch: Partial<Form>) => setFormRaw((f) => {
    const next = { ...f, ...patch };
    // The settings are remembered between visits; the words typed (the negative prompt) are not.
    const { negative: _words, ...kept } = next;
    try { localStorage.setItem(FORM_KEY, JSON.stringify(kept)); } catch { /* full */ }
    return next;
  });

  const ready = (st?.kits || []).filter((k) => !k.missing.length);
  const kit: ImageKit | undefined = ready.find((k) => k.id === form.kit) || ready.find((k) => k.id === st?.config.kit) || ready[0];
  // A new model brings its own good settings (steps, guidance); the size and the rest stay.
  const pickKit = (k: ImageKit) => {
    setForm({ kit: k.id, steps: k.defaults.steps, cfg: k.defaults.cfg });
    window.lmzh.images.config({ kit: k.id });
  };
  useEffect(() => {
    if (kit && form.kit !== kit.id) setForm({ kit: kit.id, steps: kit.defaults.steps, cfg: kit.defaults.cfg });
  }, [kit?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (unloadChat = false) => {
    if (!kit || busy || !prompt.trim()) return;
    setError(''); setAsk(null); setBusy(true); setPreview(''); setProgress({ state: 'starting', stage: 'loading', step: 0, total: form.steps });
    const req: ImageRequest = {
      kit: kit.id, prompt, negative: kit.negative ? form.negative : '', width: form.width, height: form.height,
      steps: form.steps, cfg: form.cfg, seed: form.lockSeed && form.seed >= 0 ? form.seed : -1, count: form.count, unloadChat,
      ...(start ? { start: start.id ? { id: start.id } : { data: start.data }, startMode: start.mode, strength: form.strength } : {}),
      loras: Object.entries(form.styles).filter(([n]) => st?.loras.some((l) => l.name === n)).map(([name, weight]) => ({ name, weight })),
    };
    try {
      const r = await window.lmzh.images.generate(req);
      if (r.needsUnload) { setAsk(r.needsUnload); return; }
      if (r.pictures.length) {
        setPics((old) => [...[...r.pictures].reverse(), ...old]);
        setLastSeed(r.pictures[0].seed);
        if (form.lockSeed) setForm({ seed: r.pictures[0].seed });
      }
    } catch (e) { setError(clean(e)); } finally { setBusy(false); setProgress(null); refresh(); }
  };
  const stop = () => window.lmzh.images.stop();
  const always = async () => { await window.lmzh.images.config({ unloadChat: 'always' }); go(true); };

  const upscale = async (p: PictureRecord, f: 2 | 4) => {
    if (busy) return;
    setError(''); setBusy(true); setPreview(''); setProgress({ state: 'starting', stage: 'upscaling', step: 0, total: 1 });
    try {
      const r = await window.lmzh.images.upscale(p.id, f);
      if (r.pictures.length) setPics((old) => [...r.pictures, ...old]);
    } catch (e) { setError(clean(e)); } finally { setBusy(false); setProgress(null); }
  };
  /** A starting picture: its size becomes the new picture's size (rounded to what the engine takes). */
  const fit64 = (n: number) => Math.min(2048, Math.max(256, Math.round(n / 64) * 64));
  const useStart = (s: Omit<Start, 'mode'>) => {
    const scale = Math.min(1, 1536 / Math.max(s.width, s.height));
    setStart({ ...s, mode: kit?.family.startsWith('flux2') ? 'edit' : 'vary' });
    setForm({ size: 'custom', width: fit64(s.width * scale), height: fit64(s.height * scale) });
    setPanel(true);
  };
  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setError('That picture is bigger than 20 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result || '');
      const img = new Image();
      img.onload = () => useStart({ data, src: data, width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => setError('That file is not a picture LMZH can read (PNG, JPEG or WebP).');
      img.src = data;
    };
    reader.readAsDataURL(f);
  };

  const reuse = (p: PictureRecord) => {
    const k = ready.find((x) => x.family === p.kit.family && x.name === p.kit.name) || kit;
    const preset = SIZES.find((s) => s.w === p.width && s.h === p.height);
    setForm({ kit: k?.id || form.kit, size: preset ? preset.id : 'custom', width: p.width, height: p.height, steps: p.steps, cfg: p.cfg, seed: p.seed, lockSeed: true, negative: p.negative });
    setPrompt(p.prompt);
    requestAnimationFrame(() => box.current?.focus());
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? pics.filter((p) => p.prompt.toLowerCase().includes(q)) : pics;
  }, [pics, query]);
  const days = useMemo(() => {
    const out: { label: string; list: PictureRecord[] }[] = [];
    for (const p of shown) {
      const l = dayLabel(p.created);
      if (!out.length || out[out.length - 1].label !== l) out.push({ label: l, list: [] });
      out[out.length - 1].list.push(p);
    }
    return out;
  }, [shown]);

  if (!st) return <div className="chat-wrap" />;
  const noEngine = !st.engine.using;
  const noKit = !ready.length;
  const sampling = progress && progress.stage === 'sampling' && progress.step && progress.total;
  const eta = sampling && progress.elapsedMs && progress.step
    ? Math.max(0, Math.round(((progress.elapsedMs / progress.step) * (progress.total! - progress.step)) / 1000)) : null;

  return (
    <div className="chat-wrap images-wrap">
      <div className="chat images">
        <header className="topbar">
          <div className="where"><span className="chat-name">Images</span><span className="beta-tag">Beta</span></div>
          <div className="topbar-right">
            {pics.length > 0 && (
              <label className="search images-search">
                <input placeholder="Search prompts" aria-label="Search pictures by prompt" value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }} />
              </label>
            )}
            <button className={`icon-btn ${panel ? 'on' : ''}`} onClick={() => setPanel((v) => !v)} aria-label="Picture settings" data-tip="Picture settings" data-tip-pos="below-end"><IconSliders /></button>
          </div>
        </header>

        <div className="images-scroll">
          {(noEngine || noKit) && (
            <div className="images-start">
              <div className="hello"><IconImage /><h1>Make pictures on this PC</h1></div>
              <p className="row-sub">Images is new (beta). Pictures and prompts never leave your computer, and every picture is marked as AI-generated inside its file.</p>
              {noEngine && <ImageEngineCard st={st} onChanged={refresh} onPrivacy={onPrivacy} compact />}
              {noKit && (
                <div className="card starter-card">
                  <div className="row">
                    <div>
                      <div className="row-title">Get a starter picture model</div>
                      <div className="row-sub">Discover › Picture models downloads one of these with all its parts, after showing each part's license.</div>
                      <ul className="starter-list">
                        <li><b>FLUX.2 [klein] 4B</b>: fast (a few seconds a picture), Apache 2.0, free including commercial use. About 9 GB with its parts.</li>
                        <li><b>Z-Image Turbo</b>: strong photos and text in pictures, Apache 2.0, free including commercial use. About 11 GB.</li>
                        <li><b>SDXL 1.0</b>: older, with thousands of styles, CreativeML Open RAIL++-M (free, with a list of uses that are not allowed). About 7 GB.</li>
                      </ul>
                      {st.kits.filter((k) => k.missing.length).map((k) => (
                        <div className="row-sub engine-error" key={k.id}>{k.label} ({k.name}) is missing its {k.missing.join(' and ')}: put it in the same folder.</div>
                      ))}
                    </div>
                    <button className="btn" onClick={onDiscover}>Open Discover</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {busy && progress && (
            <div className="pic-working" role="status" aria-live="polite">
              <div className="pic-preview" style={{ aspectRatio: `${form.width} / ${form.height}` }}>
                {preview ? <img src={preview} alt="Preview of the picture being made" /> : <span className="pic-wait" />}
              </div>
              <div className="pic-progress">
                <div className="row-sub">
                  {STAGES[progress.stage || ''] || 'Working…'}
                  {sampling ? ` step ${progress.step} of ${progress.total}` : ''}
                  {(progress.count || 1) > 1 && progress.pass ? `, picture ${progress.pass} of ${progress.count}` : ''}
                  {eta !== null ? ` · about ${eta} s left` : ''}
                </div>
                <div className="meter"><div style={{ width: `${sampling ? Math.min(100, (progress.step! / progress.total!) * 100) : progress.stage === 'vae_decode' || progress.stage === 'encoding' ? 100 : 4}%` }} /></div>
              </div>
            </div>
          )}

          {days.map((d) => (
            <section className="pic-day" key={d.label}>
              <h3 className="sub-head">{d.label}</h3>
              <div className="pic-grid">{d.list.map((p) => <Thumb key={p.id} p={p} onOpen={() => setOpen(p)} />)}</div>
            </section>
          ))}
          {query && !shown.length && <div className="side-empty">No pictures match.</div>}
        </div>

        <div className="dock">
        <div className="composer-wrap">
          {ask && (
            <div className="cmd-note" role="alertdialog" aria-label="Unload the chat model?">
              <div className="cmd-note-head"><span className="cmd-note-title">Unload {ask.model} while making pictures?</span></div>
              <div className="cmd-note-line">Your graphics card has only {ask.freeGiB} GB free. Unloading the chat model makes room; it loads again when you send your next chat message.</div>
              <div className="cmd-note-actions">
                <button className="btn primary" onClick={() => go(true)}>Unload and make it</button>
                <button className="btn" onClick={always}>Always unload</button>
                <button className="btn" onClick={() => setAsk(null)}>Cancel</button>
              </div>
            </div>
          )}
          {error && <div className="cmd-note error" role="alert"><div className="cmd-note-head"><span className="cmd-note-title">The picture was not made</span><button className="pinned-x" onClick={() => setError('')} aria-label="Close"><IconX /></button></div><div className="cmd-note-line">{error}</div></div>}
          <div className="composer images-composer">
            <textarea ref={box} id="images-box" value={prompt} rows={2} disabled={noEngine || noKit}
              placeholder={noEngine || noKit ? 'Get the picture engine and a picture model first' : 'Describe the picture you want'}
              maxLength={st.limits.maxPrompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }} />
            <div className="composer-row">
              <span className="hint">{kit ? `${kit.label} · ${form.width} × ${form.height}${form.count > 1 ? ` · ${form.count} pictures` : ''}` : ''}</span>
              {busy
                ? <button className="send stop" onClick={stop} aria-label="Stop" data-tip="Stop"><IconStop /></button>
                : <button className="send" disabled={!kit || noEngine || !prompt.trim()} onClick={() => go()} aria-label="Make the picture" data-tip="Make the picture (Enter)"><IconArrowUp /></button>}
            </div>
          </div>
          <div className="composer-under"><span className="footnote"><span className="footnote-text">Made on this PC only. Every picture is marked as AI-generated.</span></span></div>
        </div>
        </div>
      </div>

      {panel && st && (
        <aside className="side-panel images-panel" aria-label="Picture settings">
          <div className="panel-head"><h3>Picture settings</h3><button className="icon-btn" onClick={() => setPanel(false)} aria-label="Close picture settings" data-tip="Close" data-tip-pos="below-end"><IconX /></button></div>
          <div className="setting">
            <span className="setting-name">Picture model</span>
            {ready.length
              ? <Select label="Picture model" value={kit?.id || ''} onChange={(v) => { const k = ready.find((x) => x.id === v); if (k) pickKit(k); }}
                  options={ready.map((k) => ({ value: k.id, label: k.label, sub: `${k.name}${k.license.commercial ? '' : ' · Non-commercial'}${k.fit && k.fit.level !== 'fits' ? ' · partly in system memory' : ''}` }))} />
              : <span className="faint small">None yet.</span>}
            {kit && (
              <span className="faint small">
                {!kit.license.commercial && <span className="nc-badge">Non-commercial</span>} {kit.license.name}: {kit.license.summary}.
              </span>
            )}
          </div>
          <div className="setting">
            <span className="setting-name">Size</span>
            <div className="segmented">
              {SIZES.map((s) => <button key={s.id} className={form.size === s.id ? 'on' : ''} onClick={() => setForm({ size: s.id, width: s.w, height: s.h })}>{s.label}</button>)}
              <button className={form.size === 'custom' ? 'on' : ''} onClick={() => setForm({ size: 'custom' })}>Custom</button>
            </div>
            {form.size === 'custom' && (
              <div className="pic-size">
                <label>Width <input type="text" inputMode="numeric" lang="en" dir="ltr" value={form.width}
                  onChange={(e) => setForm({ width: Number(e.target.value.replace(/\D/g, '')) || 0 })} onBlur={() => setForm({ width: Math.min(st.limits.maxSide, Math.max(st.limits.minSide, Math.round(form.width / 64) * 64)) })} /></label>
                <label>Height <input type="text" inputMode="numeric" lang="en" dir="ltr" value={form.height}
                  onChange={(e) => setForm({ height: Number(e.target.value.replace(/\D/g, '')) || 0 })} onBlur={() => setForm({ height: Math.min(st.limits.maxSide, Math.max(st.limits.minSide, Math.round(form.height / 64) * 64)) })} /></label>
              </div>
            )}
            <span className="faint small">{form.width} × {form.height} pixels. Bigger pictures take longer and need more graphics memory.</span>
          </div>
          <label className="setting">
            <span className="setting-line"><span className="setting-name">Steps</span><span className="value">{form.steps}</span></span>
            <input type="range" min={1} max={kit && kit.defaults.steps <= 8 ? 16 : 60} step={1} value={form.steps} onChange={(e) => setForm({ steps: Number(e.target.value) })} />
            <span className="faint small">How many clean-up rounds. {kit ? `${kit.label} is made for ${kit.defaults.steps}.` : ''}</span>
          </label>
          <label className="setting">
            <span className="setting-line"><span className="setting-name">Guidance</span><span className="value">{form.cfg}</span></span>
            <input type="range" min={0} max={kit && kit.defaults.cfg <= 1 ? 5 : 15} step={0.5} value={form.cfg} onChange={(e) => setForm({ cfg: Number(e.target.value) })} />
            <span className="faint small">How closely it follows your words. {kit ? `${kit.label} is made for ${kit.defaults.cfg}.` : ''}</span>
          </label>
          <div className="setting">
            <span className="setting-line"><span className="setting-name">Seed</span><span className="value">{form.lockSeed ? 'Locked' : 'Random'}</span></span>
            <div className="seed-row">
              {/* A text box, not type=number: Chromium shows a number box's digits in Windows' own script (Arabic-Indic here). */}
              <input type="text" inputMode="numeric" lang="en" dir="ltr" value={form.lockSeed ? form.seed : (lastSeed ?? '')} placeholder="Random"
                aria-label="Seed" onChange={(e) => setForm({ seed: Math.min(2147483646, Number(e.target.value.replace(/\D/g, '').slice(0, 10)) || 0), lockSeed: true })} />
              <button className={`btn ${form.lockSeed ? 'on' : ''}`} onClick={() => setForm({ lockSeed: !form.lockSeed, seed: form.lockSeed ? -1 : (lastSeed ?? Math.floor(Math.random() * 2147483646)) })}>
                {form.lockSeed ? 'Unlock' : 'Lock'}
              </button>
            </div>
            <span className="faint small">The same seed and settings give the same picture. Random makes a new one each time.</span>
          </div>
          <div className="setting">
            <span className="setting-name">Pictures at once</span>
            <div className="segmented">
              {[1, 2, 3, 4].map((n) => <button key={n} className={form.count === n ? 'on' : ''} onClick={() => setForm({ count: n })}>{n}</button>)}
            </div>
          </div>
          <div className="setting">
            <span className="setting-name">Start from a picture <span className="faint">(optional)</span></span>
            {start ? (
              <div className="start-pic">
                <img src={start.src} alt="The starting picture" />
                <div className="start-pic-side">
                  <div className="segmented">
                    <button className={start.mode === 'vary' ? 'on' : ''} onClick={() => setStart({ ...start, mode: 'vary' })}>Vary</button>
                    <button className={start.mode === 'edit' ? 'on' : ''} disabled={!kit?.family.startsWith('flux2')} title={kit?.family.startsWith('flux2') ? undefined : 'Editing needs FLUX.2 [klein]'}
                      onClick={() => setStart({ ...start, mode: 'edit' })}>Edit</button>
                  </div>
                  <button className="link-btn" onClick={() => setStart(null)}>Remove</button>
                </div>
              </div>
            ) : (
              <div className="panel-actions">
                <button className="btn" onClick={() => file.current?.click()}>Choose a picture…</button>
                <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
            )}
            {start?.mode === 'vary' && (
              <label className="setting">
                <span className="setting-line"><span className="setting-name">How much to change</span><span className="value">{Math.round(form.strength * 100)}%</span></span>
                <input type="range" min={0.1} max={1} step={0.05} value={form.strength} onChange={(e) => setForm({ strength: Number(e.target.value) })} />
              </label>
            )}
            <span className="faint small">{start ? (start.mode === 'edit'
              ? 'Edit: describe the change ("make it night", "add a red hat"); the rest of the picture stays.'
              : 'Vary: a new picture that starts from this one. Less change keeps it closer.')
              : 'Or open a picture below and choose "Start from this picture".'}</span>
          </div>
          {st.config.loraFolder || st.loras.length ? (
            <div className="setting">
              <span className="setting-name">Styles <span className="faint">(LoRA)</span></span>
              {st.loras.length ? st.loras.map((l) => {
                const on = l.name in form.styles;
                return (
                  <div className="style-row" key={l.name}>
                    <label className="style-pick"><input type="checkbox" checked={on} onChange={() => {
                      const next = { ...form.styles };
                      if (on) delete next[l.name]; else next[l.name] = 1;
                      setForm({ styles: next });
                    }} /> {l.name}</label>
                    {on && <input type="range" min={0} max={1.5} step={0.05} value={form.styles[l.name]} aria-label={`Strength of ${l.name}`}
                      onChange={(e) => setForm({ styles: { ...form.styles, [l.name]: Number(e.target.value) } })} />}
                  </div>
                );
              }) : <span className="faint small">No .safetensors styles in your styles folder.</span>}
              <span className="faint small">A style must be made for this picture model's family, or it does nothing (or spoils the picture).</span>
            </div>
          ) : null}
          {kit?.negative && (
            <label className="setting">
              <span className="setting-name">Avoid <span className="faint">(negative prompt)</span></span>
              <textarea className="prompt-box" rows={3} value={form.negative} placeholder="For example: blurry, extra fingers, text"
                maxLength={st.limits.maxPrompt} onChange={(e) => setForm({ negative: e.target.value })} />
            </label>
          )}
          {kit && <button className="btn" onClick={() => setForm({ steps: kit.defaults.steps, cfg: kit.defaults.cfg })}>Back to the model's settings</button>}
        </aside>
      )}

      {open && <Viewer p={open} onClose={() => setOpen(null)} onReuse={reuse} onDeleted={(id) => setPics((l) => l.filter((x) => x.id !== id))}
        onUpscale={upscale} onStart={(p, src) => useStart({ id: p.id, src, width: p.width, height: p.height })} upscaler={st.upscaler} busy={busy} />}
    </div>
  );
}
