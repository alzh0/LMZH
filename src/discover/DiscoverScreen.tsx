// Discover AI models: a live search of Hugging Face for models LMZH can run (.gguf only), with
// real sorting and filters, and downloads into a model folder. Every change of words, sort or
// filter asks Hugging Face again. Works only while Internet access is on; otherwise it says how
// to turn it on.
import { PictureKits } from '../images/PictureKits';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DiscoverFilters, DiscoverResult, DiscoverSort, DownloadJob, HubGroup, HubRepo } from '../lmzh';
import { useInternet } from '../useInternet';
import { FitBadge, MaxContextChip, ToolsBadge } from '../models/FitBadge';
import { gb } from '../models/vram';
import { Select } from '../components/Select';
import { IconChevron, IconSearch, IconX } from '../components/Icons';

const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const mbps = (bps: number) => `${(bps / 1e6).toFixed(0)} MB/s`;
const cleanErr = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const SORTS: { value: DiscoverSort; label: string }[] = [
  { value: 'downloads', label: 'Most downloaded' }, { value: 'likes', label: 'Most liked' },
  { value: 'newest', label: 'Newest' }, { value: 'updated', label: 'Recently updated' },
  { value: 'bestfit', label: 'Best fit on my PC' }, { value: 'fastest', label: 'Fastest on my PC' },
  { value: 'smallest', label: 'Smallest first' }, { value: 'largest', label: 'Largest first' },
];
const FILTERS: { key: keyof DiscoverFilters; label: string; options: { value: string; label: string }[] }[] = [
  { key: 'fit', label: 'Fit', options: [{ value: 'any', label: 'Any fit' }, { value: 'fits', label: 'Fits on my graphics card' }, { value: 'partly', label: 'Fits or partly' }, { value: 'colibri', label: 'Giants for Colibri' }] },
  { key: 'size', label: 'Size', options: [{ value: 'any', label: 'Any size' }, { value: 'lt5', label: 'Under 5 GB' }, { value: '5to15', label: '5 to 15 GB' }, { value: '15to40', label: '15 to 40 GB' }, { value: 'gt40', label: 'Over 40 GB' }] },
  { key: 'quant', label: 'Quality', options: [{ value: 'any', label: 'Any quality' }, { value: '2', label: 'Q2 (smallest)' }, { value: '3', label: 'Q3' }, { value: '4', label: 'Q4 (common)' }, { value: '5', label: 'Q5' }, { value: '6', label: 'Q6' }, { value: '8', label: 'Q8' }, { value: '16', label: '16-bit (full)' }] },
  { key: 'license', label: 'License', options: [{ value: 'any', label: 'Any license' }, { value: 'open', label: 'Open source (Apache, MIT, BSD)' }, { value: 'apache-2.0', label: 'Apache 2.0' }, { value: 'mit', label: 'MIT' }] },
  { key: 'family', label: 'Family', options: [{ value: 'any', label: 'Any family' }, { value: 'qwen', label: 'Qwen' }, { value: 'gemma', label: 'Gemma' }, { value: 'llama', label: 'Llama' }, { value: 'mistral', label: 'Mistral' }, { value: 'deepseek', label: 'DeepSeek' }, { value: 'phi', label: 'Phi' }, { value: 'gptoss', label: 'gpt-oss' }, { value: 'granite', label: 'Granite' }, { value: 'smollm', label: 'SmolLM' }] },
  { key: 'task', label: 'Task', options: [{ value: 'any', label: 'Any task' }, { value: 'chat', label: 'Chat' }, { value: 'code', label: 'Code' }, { value: 'vision', label: 'Vision (pictures)' }] },
  { key: 'type', label: 'Type', options: [{ value: 'any', label: 'Any type' }, { value: 'normal', label: 'Normal' }, { value: 'moe', label: 'Mixture of experts' }] },
];
// The filters most people use stay in view; the rest fold away under "More filters".
const MAIN = FILTERS.filter((f) => f.key === 'fit' || f.key === 'size');
const MORE = FILTERS.filter((f) => f.key !== 'fit' && f.key !== 'size');
const NO_FILTERS: DiscoverFilters = { fit: 'any', size: 'any', quant: 'any', license: 'any', family: 'any', task: 'any', type: 'any' };

function OfflineNote({ onOpenSetting }: { onOpenSetting: () => void }) {
  return (
    <section className="card discover-offline">
      <div className="row-title">Internet access is off</div>
      <p className="row-sub">
        LMZH is offline, so it cannot look for models on the internet. To browse and download models, turn on
        Internet access. You can turn it on, download the models you want, then turn it off again: the models stay
        on your PC and keep working fully offline.
      </p>
      <button className="btn primary" onClick={onOpenSetting}>Click here to open the Internet access setting</button>
    </section>
  );
}

const SAVE_KEY = 'lmzh.discover.saveTo';
const OTHER = '::other-folder::'; // the "Choose another folder…" entry (never a real path)
const ACTIVE = new Set<DownloadJob['state']>(['downloading', 'retrying', 'paused']);

/** Seconds until `at`, counted down once a second. */
function useCountdown(at: number) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!at) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : 0;
}

function JobRow({ j }: { j: DownloadJob }) {
  const pct = j.total > 0 ? Math.min(100, (j.received / j.total) * 100) : 0;
  const wait = useCountdown(j.state === 'retrying' ? j.retryAt : 0);
  const [err, setErr] = useState('');
  const act = (fn: () => Promise<unknown>) => { setErr(''); fn().catch((e) => setErr(cleanErr(e))); };
  const d = window.lmzh.discover;
  return (
    <div className={`job-row ${j.state}`}>
      <div className="job-top">
        <span className="job-name">{j.kind === 'image' ? `${j.repo} (${j.name.toLowerCase()})` : j.name}</span>
        <span className="row-sub">
          {j.state === 'downloading' && `${gb(j.received)} of ${gb(j.total)}${j.speed > 0 ? ` · ${mbps(j.speed)}` : ''}`}
          {j.state === 'retrying' && `${j.error} ${wait > 0 ? `Next try in ${wait} s.` : 'Trying now…'} ${gb(j.received)} of ${gb(j.total)} kept.`}
          {j.state === 'paused' && j.error}
          {j.state === 'done' && `Done: saved in ${j.folder}. It is on the ${j.kind === 'image' ? 'Images' : 'Models'} page now.`}
          {j.state === 'cancelled' && 'Cancelled.'}
          {j.state === 'error' && j.error}
        </span>
        <span className="job-actions">
          {j.state === 'retrying' && <button className="btn" onClick={() => act(() => d.resume(j.id))}>Try now</button>}
          {(j.state === 'downloading' || j.state === 'retrying') && <button className="btn" onClick={() => act(() => d.pause(j.id))}>Pause</button>}
          {j.state === 'paused' && <button className="btn primary" onClick={() => act(() => d.resume(j.id))}>Resume</button>}
          {j.state === 'error' && <button className="btn" onClick={() => act(() => d.resume(j.id))}>Try again</button>}
          {ACTIVE.has(j.state) && <button className="btn" onClick={() => act(() => d.cancel(j.id))}>Cancel</button>}
        </span>
      </div>
      {ACTIVE.has(j.state) && <div className={`meter ${j.state === 'downloading' ? '' : 'waiting'}`}><div style={{ width: `${pct}%` }} /></div>}
      {err && <div className="note error">{err}</div>}
    </div>
  );
}

function GroupRow({ g, repo, gated, folder, busy, pick }: { g: HubGroup; repo: string; gated: boolean; folder: string; busy: boolean; pick?: string }) {
  const [err, setErr] = useState('');
  // Too big for this PC (not even with system memory): still allowed, after a warning that it may not run.
  const tooBig = g.fit?.level === 'no' && !g.fit?.needsSpill && !g.colibri;
  const [starting, setStarting] = useState(false); // a click is being handled: a second click does nothing
  const [warn, setWarn] = useState(false); // "too big for this PC": asked once before it downloads
  const start = async (sure = false) => {
    if (starting) return;
    if (tooBig && !sure) { setWarn(true); return; }
    setWarn(false); setErr(''); setStarting(true);
    try { await window.lmzh.discover.download(repo, g, folder); } catch (e) { setErr(cleanErr(e)); }
    setStarting(false);
  };
  return (
    <div className={`hub-group ${pick ? 'pick' : ''}`}>
      <div className="hub-group-main">
        <span className="hub-file" title={g.files.map((f) => f.name).join('\n')}>
          {pick && <span className="pick-label">{pick}</span>}{g.name}
        </span>
        <div className="chips">
          {g.quant && <span className="chip">{g.quant}</span>}
          {g.files.length > 1 && <span className="chip" title="A big model split into parts; LMZH downloads all of them">{g.files.length} parts</span>}
          <span className="chip plain">{gb(g.size)}</span>
          {g.colibri
            ? <span className="chip colibri-chip" data-tip="Too big for your card and memory together, but a mixture of experts: the Colibri page can run it, slowly.">For Colibri</span>
            : <FitBadge fit={g.fit} />}
          {!g.colibri && !pick && <MaxContextChip fit={g.fit} estimate />}
        </div>
        <button className="btn" disabled={gated || busy || starting || !folder} onClick={() => start()}
          title={!folder ? 'Choose a folder to save models in first (above the list)' : busy ? 'A version of this model is downloading: wait for it to finish'
            : tooBig ? 'Too big for this PC: you can still download it, after a warning'
            : gated ? 'This model asks you to accept its terms on Hugging Face first' : 'Download into your model folder'}>Download</button>
      </div>
      {warn && (
        <div className="note warn-note" role="alert">
          <span>This version is too big for this PC ({gb(g.size)}). It may not load at all, or run very slowly and make the PC
            hard to use while it does. Download it anyway?</span>
          <span className="row-actions">
            <button className="btn primary" onClick={() => start(true)}>Download anyway</button>
            <button className="btn" onClick={() => setWarn(false)}>Cancel</button>
          </span>
        </div>
      )}
      {err && <div className="note error">{err}</div>}
    </div>
  );
}

const FIT_ORDER = { fits: 0, partly: 1, slow: 2, no: 3 } as const;
/**
 * The one version to suggest: the best quality that still runs well here. It runs on the graphics card
 * if any does (else partly, else mostly in memory); among those, the biggest up to 8-bit (16-bit copies
 * are rarely worth their size). When nothing runs here, the smallest.
 */
function suggest(versions: HubGroup[]): HubGroup | null {
  if (!versions.length) return null;
  const bits = (q: string) => { const m = /(?:^|[^A-Z])I?Q(\d)/i.exec(q); return /BF16|F16|F32/i.test(q) ? 16 : m ? Number(m[1]) : 0; };
  const runs = versions.filter((v) => v.fit && v.fit.level !== 'no' && !v.fit.needsSpill && !v.colibri);
  if (!runs.length) return [...versions].sort((a, b) => a.size - b.size)[0];
  const best = Math.min(...runs.map((v) => FIT_ORDER[v.fit!.level]));
  const tier = runs.filter((v) => FIT_ORDER[v.fit!.level] === best);
  const sane = tier.filter((v) => bits(v.quant) <= 8);
  return [...(sane.length ? sane : tier)].sort((a, b) => b.size - a.size)[0];
}

// Each maker gets a letter tile: its first letter on one of a few calm colours, always the same colour
// for the same maker. LMZH shows no makers' pictures or logos (nothing is fetched for them).
const TILE_COLOURS = ['#5b6ee1', '#3f8f7a', '#b0603a', '#8a5bb8', '#3d7fae', '#a8507a', '#6f7f3a', '#5a6578'];
function Avatar({ owner }: { owner: string }) {
  const n = [...owner.toLowerCase()].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const letter = (owner.match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase();
  return <span className="hub-avatar letter" aria-hidden="true" style={{ background: TILE_COLOURS[n % TILE_COLOURS.length] }}>{letter}</span>;
}

function RepoCard({ r, folder, jobs }: { r: HubRepo; folder: string; jobs: DownloadJob[] }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [owner, ...rest] = r.id.split('/');
  const name = rest.join('/');
  const pick = suggest(r.versions);
  const busy = jobs.some((j) => j.repo === r.id && ACTIVE.has(j.state));
  const shown = all ? r.versions : r.versions.slice(0, 6);
  const sizes = r.versions.map((v) => v.size);
  const range = sizes.length > 1 ? `${gb(Math.min(...sizes))} to ${gb(Math.max(...sizes))}` : sizes.length ? gb(sizes[0]) : '';
  const unknownLicense = !r.license || r.license === 'unknown' || r.license === 'other';
  return (
    <div className={`hub-model ${open ? 'open' : ''}`}>
      <button className="hub-head" aria-expanded={open} onClick={() => setOpen(!open)} title={open ? 'Show less' : 'Show every version and the details'}>
        <Avatar owner={owner} />
        <span className="hub-names">
          <span className="title">{name}</span>
          <span className="hub-owner">{owner}</span>
        </span>
        <span className="hub-badges">
          {r.moe && <span className="chip" data-tip-pos="below-end" data-tip="Mixture of experts: big, but only a small part works on each word, so it runs faster than its size suggests.">MoE</span>}
          <span className={`chip license-chip ${unknownLicense ? 'warn' : ''}`} data-tip-pos="below-end" data-tip="The model's own license: by downloading it you take it on.">{unknownLicense ? 'License not given' : r.license}</span>
        </span>
        <span className="hub-toggle"><IconChevron /></span>
      </button>
      {r.gated && <div className="note">This model asks you to accept its terms on Hugging Face's site first, so LMZH cannot download it.</div>}
      {pick && !open && (
        <div className="hub-files">
          <GroupRow g={pick} repo={r.id} gated={r.gated} folder={folder} busy={busy}
            pick={pick.fit && pick.fit.level !== 'no' && !pick.fit.needsSpill && !pick.colibri ? 'Suggested for your PC' : 'Smallest version'} />
          {r.versions.length > 1 && (
            <button className="link-btn hub-more" onClick={() => setOpen(true)}>
              {r.versions.length - 1} more version{r.versions.length > 2 ? 's' : ''} ({range}) and details
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="hub-details">
          <div className="row-sub hub-meta">
            {count(r.downloads)} downloads · {count(r.likes)} likes · license: {r.license}
            {r.updated && ` · updated ${day(r.updated)}`}
          </div>
          <div className="hub-detail-badges"><ToolsBadge t={r.tools} /></div>
          {unknownLicense && (
            <div className="note">Its license is not given here: read it on the model's Hugging Face page before you use the model.</div>
          )}
          <div className="hub-files">
            {shown.map((g) => <GroupRow key={g.name} g={g} repo={r.id} gated={r.gated} folder={folder} busy={busy} />)}
            {r.versions.length > 6 && <button className="link-btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${r.versions.length} versions`}</button>}
            {(r.addons > 0 || r.skipped > 0) && (
              <div className="row-sub hub-hidden">
                {r.addons > 0 && `${r.addons} add-on file${r.addons > 1 ? 's' : ''} left out (picture add-ons, LoRA adapters, speed-up helpers): they are not models on their own. `}
                {r.skipped > 0 && `${r.skipped} file${r.skipped > 1 ? 's' : ''} in other formats (.safetensors, .bin) left out: LMZH cannot run them.`}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** "just now", "12 s ago", "3 min ago": when the results last came from Hugging Face. */
function useAgo(at: number) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  if (!at) return '';
  const s = Math.round((Date.now() - at) / 1000);
  return s < 10 ? 'just now' : s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
}

export function DiscoverScreen({ onOpenSetting, mode: startMode = 'chat', onOpenImages }: { onOpenSetting: () => void; mode?: 'chat' | 'pictures'; onOpenImages?: () => void }) {
  const net = useInternet();
  // Chat models (a live Hugging Face search) or picture models for Images (LMZH's own list of kits).
  const [mode, setMode] = useState<'chat' | 'pictures'>(startMode);
  useEffect(() => setMode(startMode), [startMode]);
  const [query, setQuery] = useState('');
  const [typed, setTyped] = useState('');
  const [sort, setSort] = useState<DiscoverSort>('downloads');
  const [filters, setFilters] = useState<DiscoverFilters>(NO_FILTERS);
  const [res, setRes] = useState<DiscoverResult | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState('');
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const ask = useRef(0);
  const ago = useAgo(res?.at ?? 0);

  // The folder downloads go to: the one chosen last time (kept on this PC), else the first model folder.
  useEffect(() => {
    window.lmzh.modelFolders().then((f) => {
      setFolders(f);
      const last = localStorage.getItem(SAVE_KEY) || '';
      setFolder((x) => x || (f.includes(last) ? last : f[0] || ''));
    });
  }, []);
  const chooseFolder = (f: string) => { setFolder(f); if (f) localStorage.setItem(SAVE_KEY, f); };
  // A folder somewhere else: picked in Windows' folder box, it becomes one of the model folders and the one used.
  const pickFolder = async () => {
    const before = folders;
    const after = await window.lmzh.addModelFolder();
    setFolders(after);
    const added = after.find((f) => !before.includes(f));
    if (added) chooseFolder(added);
    else if (!folder && after[0]) chooseFolder(after[0]);
  };
  const [network, setNetwork] = useState(false);
  useEffect(() => {
    let live = true;
    if (!folder) { setNetwork(false); return; }
    window.lmzh.discover.folderInfo(folder).then((i) => { if (live) setNetwork(i.network); }, () => {});
    return () => { live = false; };
  }, [folder]);
  useEffect(() => {
    window.lmzh.discover.jobs().then(setJobs);
    return window.lmzh.discover.onProgress((j) => setJobs((list) => [j, ...list.filter((x) => x.id !== j.id)]));
  }, []);

  // A fresh search on every change of words, sort or filter (a short pause first, so a quick
  // run of changes sends one request); only the newest answer is shown.
  useEffect(() => {
    if (!net.on || mode === 'pictures') return;
    const n = ++ask.current;
    setLoading(true); setErr('');
    const t = setTimeout(async () => {
      try {
        const r = await window.lmzh.discover.query({ query, sort, filters });
        if (n === ask.current) setRes(r);
      } catch (e) { if (n === ask.current) setErr(cleanErr(e)); }
      if (n === ask.current) setLoading(false);
    }, 350);
    return () => clearTimeout(t);
  }, [net.on, query, sort, filters, mode]);

  // How many models the last "load more" added: after one that added none, more pages load only
  // with the button (strict filters would otherwise ask Hugging Face for page after page by itself).
  const added = useRef<number | null>(null);
  useEffect(() => { added.current = null; }, [query, sort, filters]);
  const loadMore = useCallback(async () => {
    if (!res?.more || loading) return;
    const n = ++ask.current;
    setLoading(true);
    try {
      const r = await window.lmzh.discover.query({ query, sort, filters, more: true, token: res.token });
      if (n === ask.current) { added.current = r.repos.length - res.repos.length; setRes(r); }
    } catch (e) {
      added.current = 0; // after an error (Hugging Face's limit, say) more loads only with the button
      if (n === ask.current) setErr(cleanErr(e));
    }
    if (n === ask.current) setLoading(false);
  }, [res, loading, query, sort, filters]);

  // More results load by themselves when the end of the list scrolls into view.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && added.current !== 0) loadMore(); });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  const active = (Object.keys(NO_FILTERS) as (keyof DiscoverFilters)[]).filter((k) => filters[k] !== 'any').length;
  const moreActive = MORE.filter((f) => filters[f.key] !== 'any').length;
  const [moreOpen, setMoreOpen] = useState(false);

  const folderPicker = (
    <span className="discover-folder"><span className="row-sub">Save to</span>
      <Select label="Save to folder" value={folder} onChange={(v) => (v === OTHER ? pickFolder() : chooseFolder(v))}
        options={[...(folders.length ? folders.map((f) => ({ value: f, label: f })) : [{ value: '', label: 'No folder yet' }]),
          { value: OTHER, label: 'Choose another folder…' }]} />
      <button className="btn" onClick={pickFolder} title="Pick any folder on this PC for downloads">Change…</button></span>
  );

  return (
    <div className="page wide discover-page">
      <div className="page-head">
        <div>
          <h2>Discover AI models</h2>
          {mode === 'chat' ? (
            <p className="row-sub">Chat models from the Hugging Face Hub that LMZH can run (.gguf files only), with how well each one fits your PC.
              Each model comes with its own license, shown with it: by downloading one you take on its license. LMZH is not
              affiliated with Hugging Face, and the models are their makers' work, not LMZH's.</p>
          ) : (
            <p className="row-sub">Picture models for Images, chosen by LMZH: each comes from its maker on the Hugging Face Hub with its own license,
              shown before it downloads. LMZH is not affiliated with Hugging Face or the makers, and the models are their work, not LMZH's.</p>
          )}
        </div>
        {net.on && <button className="btn turn-off-net" onClick={onOpenSetting} title="Opens Settings › Privacy">Turn off internet access</button>}
      </div>
      <div className="segmented discover-mode" role="tablist" aria-label="Kind of models">
        <button role="tab" aria-selected={mode === 'chat'} className={mode === 'chat' ? 'on' : ''} onClick={() => setMode('chat')}>Chat models</button>
        <button role="tab" aria-selected={mode === 'pictures'} className={mode === 'pictures' ? 'on' : ''} onClick={() => setMode('pictures')}>Picture models <span className="beta-tag">Beta</span></button>
      </div>
      {!net.on && <OfflineNote onOpenSetting={onOpenSetting} />}
      {mode === 'pictures' && (
        <>
          <section className="card discover-search"><div className="discover-options">
            <span className="row-sub discover-status">{net.on ? 'Downloads keep working offline once they are done.' : 'Turn on Internet access to download.'}</span>
            {folderPicker}
          </div></section>
          {jobs.some((j) => j.kind === 'image') && <section className="card jobs-card"><div className="row-title">Downloads</div>{jobs.filter((j) => j.kind === 'image').map((j) => <JobRow key={j.id} j={j} />)}</section>}
          <PictureKits folder={folder} jobs={jobs} online={net.on} onOpenImages={onOpenImages} />
        </>
      )}
      {net.on && mode === 'chat' && (
        <>
          <section className="card discover-search">
            <form className="discover-bar" onSubmit={(e) => { e.preventDefault(); setQuery(typed.trim()); }}>
              <label className="discover-input"><IconSearch />
                <input aria-label="Search models" placeholder="Search models, e.g. qwen, gemma, coder" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </label>
              <button className="btn primary" type="submit">Search</button>
            </form>
            <div className="discover-filters">
              <div className="discover-field"><span className="field-label">Sort by</span>
                <Select label="Sort by" value={sort} onChange={setSort} options={SORTS} /></div>
              {MAIN.map((f) => (
                <div key={f.key} className="discover-field"><span className="field-label">{f.label}</span>
                  <Select label={f.label} value={filters[f.key]} className={filters[f.key] !== 'any' ? 'filter-on' : ''}
                    onChange={(v) => setFilters((x) => ({ ...x, [f.key]: v }))} options={f.options} /></div>
              ))}
              <button className={`btn more-filters ${moreOpen ? 'on' : ''}`} aria-expanded={moreOpen} aria-controls="discover-more-filters"
                onClick={() => setMoreOpen(!moreOpen)}>
                More filters{moreActive > 0 && <span className="count-badge">{moreActive}</span>}<IconChevron />
              </button>
            </div>
            {moreOpen && (
              <div className="discover-more-filters" id="discover-more-filters">
                {MORE.map((f) => (
                  <div key={f.key} className="discover-field"><span className="field-label">{f.label}</span>
                    <Select label={f.label} value={filters[f.key]} className={filters[f.key] !== 'any' ? 'filter-on' : ''}
                      onChange={(v) => setFilters((x) => ({ ...x, [f.key]: v }))} options={f.options} /></div>
                ))}
              </div>
            )}
            {active > 0 && (
              <div className="filter-chips" aria-label="Filters in use">
                {FILTERS.filter((f) => filters[f.key] !== 'any').map((f) => (
                  <button key={f.key} className="filter-chip" onClick={() => setFilters((x) => ({ ...x, [f.key]: 'any' }))}
                    aria-label={`Remove filter ${f.label}: ${f.options.find((o) => o.value === filters[f.key])?.label}`}>
                    <span className="faint">{f.label}:</span> {f.options.find((o) => o.value === filters[f.key])?.label}<IconX />
                  </button>
                ))}
                <button className="link-btn" onClick={() => setFilters(NO_FILTERS)}>Clear all</button>
              </div>
            )}
            <div className="discover-options">
              <span className="row-sub discover-status" role="status">
                {loading ? 'Asking Hugging Face…' : res ? `Refreshed ${ago} from Hugging Face · ${res.repos.length} of ${res.checked} models checked match` : ''}
              </span>
              {folderPicker}
            </div>
            {network && (
              <div className="note warn-note" role="note">
                <span>This folder is on a network or shared drive. Downloads there are slower, models load slower, and Colibri cannot
                  use models in it. A folder on this PC's own drive works best.</span>
                <button className="btn" onClick={pickFolder}>Choose another folder</button>
              </div>
            )}
            {!folders.length && (
              <div className="note discover-nofolder" role="alert">
                <span>Downloads need a folder to save models in. Choose one (it becomes one of your model folders), and the Download buttons turn on.</span>
                <button className="btn primary" onClick={async () => { const f = await window.lmzh.addModelFolder(); setFolders(f); setFolder((x) => x || f[0] || ''); }}>Choose a folder</button>
              </div>
            )}
            <p className="row-sub discover-net">Internet access is on. Downloaded models keep working offline, so you can turn it off again when you are done.</p>
          </section>
          {jobs.length > 0 && <section className="card jobs-card"><div className="row-title">Downloads</div>{jobs.map((j) => <JobRow key={j.id} j={j} />)}</section>}
          {err && <div className="note error">{err}</div>}
          <section className={`card list-card ${loading ? 'is-loading' : ''}`}>
            {res && res.repos.length === 0 && !loading && (
              <div className="empty-state"><strong>No models match</strong>{res.more ? 'Scroll or press Load more to check more models.' : 'Try fewer filters or other words.'}</div>
            )}
            {res?.repos.map((r) => <RepoCard key={r.id} r={r} folder={folder} jobs={jobs} />)}
            {res?.more && <div ref={end} className="discover-more"><button className="btn" disabled={loading} onClick={loadMore}>{loading ? 'Loading…' : 'Load more'}</button></div>}
          </section>
        </>
      )}
    </div>
  );
}
