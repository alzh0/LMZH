// Discover AI models: a live search of Hugging Face for models LMZH can run (.gguf only), with
// real sorting and filters, and downloads into a model folder. Every change of words, sort or
// filter asks Hugging Face again. Works only while Internet access is on; otherwise it says how
// to turn it on.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DiscoverFilters, DiscoverResult, DiscoverSort, DownloadJob, HubGroup, HubRepo } from '../lmzh';
import { useInternet } from '../useInternet';
import { FitBadge, MaxContextChip, ToolsBadge } from '../models/FitBadge';
import { gb } from '../models/vram';
import { Select } from '../components/Select';
import { IconSearch } from '../components/Icons';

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

function JobRow({ j }: { j: DownloadJob }) {
  const pct = j.total > 0 ? Math.min(100, (j.received / j.total) * 100) : 0;
  return (
    <div className={`job-row ${j.state}`}>
      <div className="job-top">
        <span className="job-name">{j.name}</span>
        <span className="row-sub">
          {j.state === 'downloading' && `${gb(j.received)} of ${gb(j.total)} · ${mbps(j.speed)}`}
          {j.state === 'done' && `Done: saved in ${j.folder}. It is on the Models page now.`}
          {j.state === 'cancelled' && 'Cancelled.'}
          {j.state === 'error' && j.error}
        </span>
        {j.state === 'downloading' && <button className="btn" onClick={() => window.lmzh.discover.cancel(j.id)}>Cancel</button>}
      </div>
      {j.state === 'downloading' && <div className="meter"><div style={{ width: `${pct}%` }} /></div>}
    </div>
  );
}

function GroupRow({ g, repo, gated, folder, busy }: { g: HubGroup; repo: string; gated: boolean; folder: string; busy: boolean }) {
  const [err, setErr] = useState('');
  const [starting, setStarting] = useState(false); // a click is being handled: a second click does nothing
  const start = async () => {
    if (starting) return;
    setErr(''); setStarting(true);
    try { await window.lmzh.discover.download(repo, g, folder); } catch (e) { setErr(cleanErr(e)); }
    setStarting(false);
  };
  const tooBig = g.fit?.level === 'no' && !g.fit?.needsSpill && !g.colibri; // needing RAM is allowed: the switch can be turned on later
  return (
    <div className="hub-group">
      <div className="hub-group-main">
        <span className="hub-file" title={g.files.map((f) => f.name).join('\n')}>{g.name}</span>
        <div className="chips">
          {g.quant && <span className="chip">{g.quant}</span>}
          {g.files.length > 1 && <span className="chip" title="A big model split into parts; LMZH downloads all of them">{g.files.length} parts</span>}
          <span className="chip plain">{gb(g.size)}</span>
          {g.colibri
            ? <span className="chip colibri-chip" data-tip="Too big for your card and memory together, but a mixture of experts: the Colibri page can run it, slowly.">For Colibri</span>
            : <FitBadge fit={g.fit} />}
          {!g.colibri && <MaxContextChip fit={g.fit} estimate />}
        </div>
        <button className="btn" disabled={gated || busy || starting || !folder || tooBig} onClick={start}
          title={!folder ? 'Choose a folder to save models in first (above the list)' : tooBig ? 'Too big for this PC' : busy ? 'A version of this model is downloading: wait for it to finish'
            : gated ? 'This model asks you to accept its terms on Hugging Face first' : 'Download into your model folder'}>Download</button>
      </div>
      {err && <div className="note error">{err}</div>}
    </div>
  );
}

function RepoCard({ r, folder, jobs }: { r: HubRepo; folder: string; jobs: DownloadJob[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? r.versions : r.versions.slice(0, 4);
  const busy = jobs.some((j) => j.repo === r.id && j.state === 'downloading');
  return (
    <div className="hub-model">
      <div className="hub-head">
        <span className="title">{r.id}</span>
        {r.moe && <span className="chip">MoE</span>}
        <ToolsBadge t={r.tools} />
      </div>
      <div className="row-sub hub-meta">
        {count(r.downloads)} downloads · {count(r.likes)} likes · license: {r.license}
        {r.updated && ` · updated ${day(r.updated)}`}
      </div>
      {(!r.license || r.license === 'unknown' || r.license === 'other') && (
        <div className="note">Its license is not given here: read it on the model's Hugging Face page before you use the model.</div>
      )}
      {r.gated && <div className="note">This model asks you to accept its terms on Hugging Face's site first, so LMZH cannot download it.</div>}
      <div className="hub-files">
        {shown.map((g) => <GroupRow key={g.name} g={g} repo={r.id} gated={r.gated} folder={folder} busy={busy} />)}
        {r.versions.length > 4 && <button className="link-btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${r.versions.length} versions`}</button>}
        {(r.addons > 0 || r.skipped > 0) && (
          <div className="row-sub hub-hidden">
            {r.addons > 0 && `${r.addons} add-on file${r.addons > 1 ? 's' : ''} left out (picture add-ons, LoRA adapters, draft heads): they are not models on their own. `}
            {r.skipped > 0 && `${r.skipped} file${r.skipped > 1 ? 's' : ''} in other formats (.safetensors, .bin) left out: LMZH cannot run them.`}
          </div>
        )}
      </div>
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

export function DiscoverScreen({ onOpenSetting }: { onOpenSetting: () => void }) {
  const net = useInternet();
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

  useEffect(() => { window.lmzh.modelFolders().then((f) => { setFolders(f); setFolder((x) => x || f[0] || ''); }); }, []);
  useEffect(() => {
    window.lmzh.discover.jobs().then(setJobs);
    return window.lmzh.discover.onProgress((j) => setJobs((list) => [j, ...list.filter((x) => x.id !== j.id)]));
  }, []);

  // A fresh search on every change of words, sort or filter (a short pause first, so a quick
  // run of changes sends one request); only the newest answer is shown.
  useEffect(() => {
    if (!net.on) return;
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
  }, [net.on, query, sort, filters]);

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

  return (
    <div className="page wide discover-page">
      <div className="page-head">
        <div>
          <h2>Discover AI models</h2>
          <p className="row-sub">Chat models from the Hugging Face Hub that LMZH can run (.gguf files only), with how well each one fits your PC.
            Each model comes with its own license, shown with it: by downloading one you take on its license. LMZH is not
            affiliated with Hugging Face, and the models are their makers' work, not LMZH's.</p>
        </div>
        {net.on && <button className="btn turn-off-net" onClick={onOpenSetting} title="Opens Settings › Privacy">Turn off internet access</button>}
      </div>
      {!net.on && <OfflineNote onOpenSetting={onOpenSetting} />}
      {net.on && (
        <>
          <section className="card discover-search">
            <form className="discover-bar" onSubmit={(e) => { e.preventDefault(); setQuery(typed.trim()); }}>
              <label className="discover-input"><IconSearch />
                <input aria-label="Search models" placeholder="Search models, e.g. qwen, gemma, coder" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </label>
              <button className="btn primary" type="submit">Search</button>
            </form>
            <div className="discover-filters">
              <span className="discover-sort"><span className="row-sub">Sort</span>
                <Select label="Sort by" value={sort} onChange={setSort} options={SORTS} /></span>
              {FILTERS.map((f) => (
                <Select key={f.key} label={f.label} value={filters[f.key]} className={filters[f.key] !== 'any' ? 'filter-on' : ''}
                  onChange={(v) => setFilters((x) => ({ ...x, [f.key]: v }))} options={f.options} />
              ))}
              {active > 0 && <button className="link-btn" onClick={() => setFilters(NO_FILTERS)}>Clear filters ({active})</button>}
            </div>
            <div className="discover-options">
              <span className="row-sub discover-status" role="status">
                {loading ? 'Asking Hugging Face…' : res ? `Refreshed ${ago} from Hugging Face · ${res.repos.length} of ${res.checked} models checked match` : ''}
              </span>
              <span className="discover-folder"><span className="row-sub">Save to</span>
                <Select label="Save to folder" value={folder} onChange={setFolder}
                  options={folders.length ? folders.map((f) => ({ value: f, label: f })) : [{ value: '', label: 'Add a model folder on the Models page first' }]} /></span>
            </div>
            {!folders.length && (
              <div className="note discover-nofolder" role="alert">
                <span>Downloads need a folder to save models in. Choose one (it becomes one of your model folders), and the Download buttons turn on.</span>
                <button className="btn primary" onClick={async () => { const f = await window.lmzh.addModelFolder(); setFolders(f); setFolder((x) => x || f[0] || ''); }}>Choose a folder</button>
              </div>
            )}
            <p className="row-sub discover-net">Internet access is on. Turn it off in Settings › Privacy when you are done, if you want it off. Your downloaded models keep working offline.</p>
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
