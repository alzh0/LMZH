// The engine card on the Models page: which llama.cpp engine runs the models, the graphics chips
// found, and the optional AMD (ROCm) and Intel Arc (SYCL) engines to download.
import { useEffect, useState } from 'react';
import type { EngineId, EngineJob, EnginesStatus } from '../lmzh';
import { Select } from '../components/Select';
import { useInternet } from '../useInternet';

const mb = (b: number) => `${Math.round(b / 1048576)} MB`;
const VENDOR: Record<string, string> = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', other: '' };

export function EngineCard({ onPrivacy, onChanged }: { onPrivacy?: () => void; onChanged?: () => void }) {
  const [st, setSt] = useState<EnginesStatus | null>(null);
  const [job, setJob] = useState<EngineJob | null>(null);
  const [error, setError] = useState('');
  const internet = useInternet();
  useEffect(() => {
    let live = true;
    window.lmzh.engines.status().then((s) => { if (live) { setSt(s); setJob(s.job); } });
    const off = window.lmzh.engines.onProgress((j) => {
      if (j && j.kind && j.kind !== 'chat') return; // a picture engine or speech download (shown where it was started)
      setJob(j);
      if (j && j.state !== 'downloading' && j.state !== 'unpacking') window.lmzh.engines.status().then((s) => { setSt(s); onChanged?.(); });
    });
    return () => { live = false; off(); };
  }, []);
  if (!st) return null;

  const label = (id: EngineId) => {
    const e = st.engines.find((x) => x.id === id)!;
    return `${e.label}${e.beta ? ' (beta)' : ''}`;
  };
  const options = [
    { value: 'auto' as const, label: `Automatic: ${label(st.auto)}` },
    ...st.engines.filter((e) => e.installed).map((e) => ({ value: e.id, label: label(e.id) })),
  ];
  const chips = st.gpus.length
    ? st.gpus.map((g) => `${g.name}${g.integrated ? ' (built-in)' : ''}`).join(', ')
    : 'No graphics chip found: models run on the processor.';
  const offer = st.suggest ? st.engines.find((e) => e.id === st.suggest) : undefined;
  const downloaded = st.engines.filter((e) => e.downloaded);
  const busy = job && (job.state === 'downloading' || job.state === 'unpacking');
  const run = async (fn: () => Promise<EnginesStatus>) => {
    setError('');
    try { setSt(await fn()); onChanged?.(); } catch (e) { setError(String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  };
  const vendorOf = (id: EngineId) => (id === 'rocm' ? VENDOR.amd : id === 'sycl' ? 'Intel Arc' : id === 'cuda' || id === 'cuda12' ? VENDOR.nvidia : '');

  return (
    <section className="card engine-card" id="engine-card">
      <div className="row">
        <div>
          <div className="row-title">Engine</div>
          <div className="row-sub">Runs your models on: <b>{label(st.using)}</b>. Found: {chips}</div>
        </div>
        <Select label="Engine" value={st.choice} options={options} onChange={(v) => run(() => window.lmzh.engines.set(v))} />
      </div>
      {st.engines.find((e) => e.id === st.using)?.beta && (
        <div className="row-sub engine-note">Beta: this engine has not been tested on every graphics card yet. If a model does not load, choose Vulkan or Processor only.</div>
      )}
      {offer && !busy && (
        <div className="row engine-offer">
          <div className="row-sub">
            {offer.id === 'cuda12'
              ? <>Your NVIDIA driver is older than the built-in engine needs (CUDA 13 needs driver 580 or newer). Update the driver from NVIDIA, or use the <b>{label(offer.id)}</b> engine, a one-time {mb(offer.download)} download from llama.cpp's official release.</>
              : <>Your {vendorOf(offer.id)} graphics card can run models faster with the <b>{label(offer.id)}</b> engine, a one-time {mb(offer.download)} download from llama.cpp's official release.</>}
            {!internet.on && <> It needs Internet access: turn it on in Settings <button className="link-btn" onClick={onPrivacy}>here</button>.</>}
          </div>
          <button className="btn" disabled={!internet.on} onClick={() => run(() => window.lmzh.engines.download(offer.id))}>Download</button>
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
      {downloaded.map((e) => (
        <div className="row" key={e.id}>
          <div className="row-sub">{label(e.id)} is downloaded ({mb(e.download)}).</div>
          <button className="btn" disabled={st.using === e.id} title={st.using === e.id ? 'In use: choose another engine first.' : ''}
            onClick={() => run(() => window.lmzh.engines.remove(e.id))}>Remove</button>
        </div>
      ))}
    </section>
  );
}
