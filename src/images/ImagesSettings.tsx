// Settings › Images (beta): the picture engine (Automatic or a chosen one, downloads), how long a
// picture model stays loaded, whether the prompt goes into saved files, the AI-generated mark (always
// on), what happens when the graphics card is too full, and the saved pictures.
import { useEffect, useState, type ReactNode } from 'react';
import type { ImageEngineId, ImagesStatus } from '../lmzh';
import { Select } from '../components/Select';
import { ConfirmButton } from '../components/ConfirmButton';
import { useInternet } from '../useInternet';

const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1048576)} MB`);
const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function Row({ title, sub, children }: { title: string; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div><div className="row-title">{title}</div><div className="row-sub">{sub}</div></div>
      {children}
    </div>
  );
}

/** The picture engine: which one runs, and the ones to download or remove. Also used on the Images page. */
export function ImageEngineCard({ st, onChanged, onPrivacy, compact }: { st: ImagesStatus; onChanged: () => void; onPrivacy?: () => void; compact?: boolean }) {
  const internet = useInternet();
  const [error, setError] = useState('');
  const e = st.engine;
  const job = e.job;
  const busy = !!job && (job.state === 'downloading' || job.state === 'unpacking');
  const label = (id: string) => {
    const x = e.engines.find((y) => y.id === id);
    return x ? `${x.label}${x.beta ? ' (beta)' : ''}` : id;
  };
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try { await fn(); onChanged(); } catch (err) { setError(clean(err)); }
  };
  const offer = e.suggest ? e.engines.find((x) => x.id === e.suggest) : undefined;
  const others = e.engines.filter((x) => !x.installed && x.id !== e.suggest);
  const installed = e.engines.filter((x) => x.installed);
  const options = [
    ...(e.auto ? [{ value: 'auto' as const, label: `Automatic: ${label(e.auto)}` }] : []),
    ...installed.map((x) => ({ value: x.id, label: label(x.id) })),
  ];
  const download = (id: ImageEngineId) => run(() => window.lmzh.images.downloadEngine(id));

  return (
    <div className={`card image-engine-card ${compact ? 'compact' : ''}`} id="image-engine-card">
      {e.using ? (
        <Row title="Picture engine" sub={<>Makes pictures on: <b>{label(e.using)}</b>. stable-diffusion.cpp, MIT license.</>}>
          <Select label="Picture engine" value={e.choice === 'auto' || !installed.some((x) => x.id === e.choice) ? (e.auto ? 'auto' : e.using) : e.choice}
            options={options} onChange={(v) => run(() => window.lmzh.images.setEngine(v as 'auto' | ImageEngineId))} />
        </Row>
      ) : (
        <Row title="Picture engine" sub="Images needs its engine, stable-diffusion.cpp (MIT license). It is a one-time download from its official GitHub release, checked against a fixed checksum." />
      )}
      {offer && !busy && (
        <div className="row engine-offer">
          <div className="row-sub">
            {e.using ? 'A faster engine for your graphics card: ' : 'Best for this PC: '}<b>{label(offer.id)}</b>, {mb(offer.download)}.
            {!internet.on && <> It needs Internet access: turn it on in Settings <button className="link-btn" onClick={onPrivacy}>here</button>.</>}
          </div>
          <button className="btn primary" disabled={!internet.on} onClick={() => download(offer.id)}>Download</button>
        </div>
      )}
      {busy && job && (
        <div className="engine-job">
          <div className="row">
            <div className="row-sub">{job.state === 'unpacking' ? `Unpacking ${label(job.id)}…` : `Downloading ${label(job.id)}: ${mb(job.received)} of ${mb(job.total)}`}</div>
            {job.state === 'downloading' && <button className="btn" onClick={() => window.lmzh.engines.cancel()}>Cancel</button>}
          </div>
          <div className="meter"><div style={{ width: `${job.total ? Math.min(100, (job.received / job.total) * 100) : 0}%` }} /></div>
        </div>
      )}
      {job?.state === 'error' && <div className="row-sub engine-error">{job.error}</div>}
      {error && <div className="row-sub engine-error">{error}</div>}
      {!compact && others.length > 0 && !busy && (
        <div className="row">
          <div className="row-sub">Other engines: {others.map((x) => `${label(x.id)} (${mb(x.download)})`).join(', ')}.</div>
          <Select label="Download another engine" value="" display="Download…" disabled={!internet.on}
            options={others.map((x) => ({ value: x.id, label: label(x.id), sub: mb(x.download) }))} onChange={(v) => download(v as ImageEngineId)} />
        </div>
      )}
      {!compact && installed.map((x) => (
        <div className="row" key={x.id}>
          <div className="row-sub">{label(x.id)} is downloaded ({mb(x.download)}).</div>
          <ConfirmButton label="Remove" ask="Remove it?" onConfirm={() => run(() => window.lmzh.images.removeEngine(x.id))} />
        </div>
      ))}
    </div>
  );
}

/** The whole Settings › Images section. */
export function ImagesSettings({ Switch, onPrivacy }: { Switch: (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactNode; onPrivacy?: () => void }) {
  const [st, setSt] = useState<ImagesStatus | null>(null);
  const [note, setNote] = useState('');
  const refresh = () => window.lmzh.images.status().then(setSt).catch(() => {});
  useEffect(() => {
    refresh();
    const off = window.lmzh.engines.onProgress((j) => { if (j && j.kind === 'image') refresh(); });
    return off;
  }, []);
  if (!st) return null;
  const c = st.config;
  const set = (patch: Partial<typeof c>) => window.lmzh.images.config(patch).then(refresh);
  return (
    <>
      <ImageEngineCard st={st} onChanged={refresh} onPrivacy={onPrivacy} />
      <div className="card">
        <Row title="Keep the picture model loaded" sub={c.keepLoaded ? 'It stays in graphics memory for a while after a picture, so the next one starts faster.' : 'It leaves graphics memory right after each picture, so chats keep their room.'}>
          <Select label="Keep the picture model loaded" value={c.keepLoaded} onChange={(v) => set({ keepLoaded: v })}
            options={[{ value: 0, label: 'Unload right after' }, { value: 120, label: '2 minutes' }, { value: 300, label: '5 minutes' }, { value: 600, label: '10 minutes' }]} />
        </Row>
        <Row title="Memory savers" sub="For a picture model bigger than the graphics memory it can use: its text reader runs on the processor and the picture is finished in tiles. A little slower, much less graphics memory.">
          <Select label="Memory savers" value={c.memorySavers} onChange={(v) => set({ memorySavers: v })}
            options={[{ value: 'auto', label: 'When needed' }, { value: 'on', label: 'Always' }, { value: 'off', label: 'Never' }]} />
        </Row>
        <Row title="When the graphics card is too full" sub="If a chat model leaves too little graphics memory for pictures, LMZH can unload it first. It loads again when you send your next message.">
          <Select label="When the graphics card is too full" value={c.unloadChat} onChange={(v) => set({ unloadChat: v })}
            options={[{ value: 'ask', label: 'Ask me' }, { value: 'always', label: 'Always unload the chat model' }]} />
        </Row>
      </div>
      <div className="card">
        <Row title="Pictures in chats" sub={c.chatPictures
          ? 'On. When you ask a chat model for a picture, it can offer to make one here. It always shows you the prompt first; /image makes one from your own words.'
          : 'Off. Chat models are not offered the picture tool; /image still works.'}>
          <Switch on={c.chatPictures} label="Pictures in chats" onChange={(v) => set({ chatPictures: v })} />
        </Row>
        {st.kits.filter((k) => !k.missing.length).length > 1 && (
          <Row title="Picture model for chats" sub="Used for pictures asked for in a chat and for /image.">
            <Select label="Picture model for chats" value={st.kits.some((k) => k.id === c.chatKit) ? c.chatKit : ''}
              options={[{ value: '', label: 'The one chosen on the Images page' }, ...st.kits.filter((k) => !k.missing.length).map((k) => ({ value: k.id, label: k.label, sub: k.name }))]}
              onChange={(v) => set({ chatKit: v })} />
          </Row>
        )}
      </div>
      <div className="card">
        <Row title="Styles (LoRA) folder" sub={c.loraFolder ? <>Styles come from <span className="mono">{c.loraFolder}</span> (.safetensors files only).</> : 'A folder of LoRA style files (.safetensors) made for your picture models. None chosen.'}>
          <div className="row-actions">
            <button className="btn" onClick={() => window.lmzh.images.pickLoraFolder().then(refresh)}>Choose…</button>
            {c.loraFolder && <button className="btn" onClick={() => set({ loraFolder: '' })}>Clear</button>}
          </div>
        </Row>
      </div>
      <div className="card">
        <Row title="Save the prompt inside picture files" sub={c.promptInFile
          ? 'On. Saved pictures include what you asked for, so anyone you share one with can read it.'
          : 'Off. Your prompt stays in LMZH\'s history only; a picture you share does not reveal it.'}>
          <Switch on={c.promptInFile} label="Save the prompt inside picture files" onChange={(v) => set({ promptInFile: v })} />
        </Row>
        <Row title="AI-generated mark" sub="Always on. Every picture carries a small hidden note that says it was made by AI, which apps and websites can read. The law in some places (such as the EU) asks for it." />
      </div>
      <div className="card">
        <Row title="Your pictures" sub={note || 'Kept in LMZH\'s data folder on this PC, and nowhere else.'}>
          <div className="row-actions">
            <button className="btn" onClick={() => window.lmzh.images.openFolder()}>Open folder</button>
            <ConfirmButton label="Delete all pictures" ask="Delete them all?" onConfirm={() => window.lmzh.images.removeAll().then((n) => setNote(`Deleted ${n} picture${n === 1 ? '' : 's'}.`))} />
          </div>
        </Row>
      </div>
    </>
  );
}
