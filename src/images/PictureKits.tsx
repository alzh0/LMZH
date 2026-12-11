// Discover › Picture models (beta): the picture-model kits LMZH offers. Each shows its maker, its license
// (and every part's own license) before anything downloads; a download needs the user to accept them.
// Models whose maker gates them on Hugging Face are listed with a link only: LMZH never downloads them.
import { useEffect, useState } from 'react';
import type { DownloadJob, ImageCatalogKit } from '../lmzh';
import { gb } from '../models/vram';

const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const ROLE: Record<string, string> = { model: 'Picture model', text: 'Text reader', vae: 'VAE (turns the result into pixels)' };
const FIT: Record<string, string> = {
  fits: 'Fits on your graphics card',
  partly: 'Runs with part of it in system memory (a little slower)',
  slow: 'Runs on the processor only: minutes per picture',
  no: 'Too big for this PC',
};

function Version({ k, v, folder, jobs, online }: { k: ImageCatalogKit; v: ImageCatalogKit['versions'][number]; folder: string; jobs: DownloadJob[]; online: boolean }) {
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const job = jobs.find((j) => j.kind === 'image' && j.kit === k.id && j.name === v.label && ['downloading', 'retrying', 'paused'].includes(j.state));
  const start = async () => {
    setErr('');
    try { await window.lmzh.images.downloadKit(k.id, v.id, folder); setAsking(false); } catch (e) { setErr(clean(e)); }
  };
  return (
    <div className="kit-version">
      <div className="row">
        <div>
          <div className="row-title">{v.label} <span className="faint">· {gb(v.size)}</span></div>
          <div className={`row-sub fit-${v.fit.level}`}>{FIT[v.fit.level]}{v.downloaded ? ' · Downloaded' : ''}</div>
        </div>
        {!job && !v.downloaded && !asking && (
          <button className="btn" disabled={!online || !folder || v.fit.level === 'no'} title={!online ? 'Needs Internet access' : undefined} onClick={() => setAsking(true)}>Download</button>
        )}
        {job && <span className="pill">Downloading</span>}
      </div>
      {asking && (
        <div className="kit-licenses" role="group" aria-label={`Licenses of ${k.label}`}>
          <div className="row-sub">These files download from Hugging Face into <b>{folder}</b>. Each comes with its own license, and by downloading you accept them:</div>
          <ul>
            {v.parts.map((p) => (
              <li key={p.repo + p.file}>
                <b>{ROLE[p.role]}</b>: {p.file} ({gb(p.size)}) from {p.owner}. <span className="license-name">{p.license.name}</span>: {p.license.summary}.
                <span className="faint"> Full text on huggingface.co/{p.repo}</span>
              </li>
            ))}
          </ul>
          {k.rules && <div className="row-sub">{k.rules}</div>}
          <div className="row-sub">Pictures you make are yours to use under these licenses; you are responsible for what you make with them.</div>
          <div className="panel-actions">
            <button className="btn primary" onClick={start}>Accept the licenses and download</button>
            <button className="btn" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      )}
      {err && <div className="note error">{err}</div>}
    </div>
  );
}

/** The picture-model list in Discover. */
export function PictureKits({ folder, jobs, online, onOpenImages }: { folder: string; jobs: DownloadJob[]; online: boolean; onOpenImages?: () => void }) {
  const [kits, setKits] = useState<ImageCatalogKit[] | null>(null);
  const [copied, setCopied] = useState('');
  const doneCount = jobs.filter((j) => j.kind === 'image' && j.state === 'done').length;
  useEffect(() => { window.lmzh.images.catalog().then(setKits).catch(() => setKits([])); }, [doneCount, folder]);
  if (!kits) return null;
  return (
    <section className="card list-card picture-kits">
      <p className="row-sub kits-intro">Picture models for Images (beta). Each one is a kit of a few files that work together; LMZH downloads them
        together into one folder and checks every file. Pictures are made on this PC only.</p>
      {kits.map((k) => (
        <div className="kit" key={k.id}>
          <div className="kit-head">
            <div>
              <div className="kit-name">{k.label} {!k.commercial && <span className="nc-badge">Non-commercial</span>}</div>
              <div className="row-sub">{k.maker} · <span className="license-name">{k.license.name}</span>: {k.license.summary}</div>
            </div>
            {k.installed && <button className="btn" onClick={onOpenImages} title="Open Images">In your model folders</button>}
          </div>
          <div className="row-sub kit-blurb">{k.blurb}</div>
          {k.gated ? (
            <div className="note kit-gated">
              <span>{k.gated.note}</span>
              <button className="btn" onClick={() => window.lmzh.copy(k.gated!.page).then(() => { setCopied(k.id); setTimeout(() => setCopied(''), 2500); })}>
                {copied === k.id ? 'Link copied' : 'Copy the link'}
              </button>
            </div>
          ) : k.versions.map((v) => <Version key={v.id} k={k} v={v} folder={folder} jobs={jobs} online={online} />)}
        </div>
      ))}
    </section>
  );
}
