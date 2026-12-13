// Settings › Models › Engines (a fold, closed at first): every llama.cpp engine LMZH knows, with its
// version, a search box and a "Works on this PC" filter; download, use, update or remove one; Check for
// updates (only on a click, only while Internet access is on; each file is checked against the sha256
// GitHub lists for it); Remove unused; and, in Advanced mode, the engine log level.
import { useEffect, useMemo, useState } from 'react';
import type { EngineId, EngineJob, EngineLogLevel, EnginesStatus } from '../lmzh';
import { IconChevron } from '../components/Icons';
import { useInternet } from '../useInternet';
import { usePrefsValue } from '../prefs';

const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1048576)} MB`);
const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const LEVELS: { id: EngineLogLevel; label: string }[] = [{ id: 'errors', label: 'Errors only' }, { id: 'normal', label: 'Normal' }, { id: 'detailed', label: 'Detailed' }];

export function EnginesFold({ open: forceOpen, onPrivacy }: { open?: boolean; onPrivacy?: () => void }) {
  const advanced = usePrefsValue().dev?.advanced === true;
  const internet = useInternet();
  const [open, setOpen] = useState(!!forceOpen);
  const [st, setSt] = useState<EnginesStatus | null>(null);
  const [job, setJob] = useState<EngineJob | null>(null);
  const [query, setQuery] = useState('');
  const [worksOnly, setWorksOnly] = useState(true);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    window.lmzh.engines.status().then((s) => { if (live) { setSt(s); setJob(s.job); } });
    const off = window.lmzh.engines.onProgress((j) => {
      if (j && j.kind && j.kind !== 'chat') return;
      setJob(j);
      if (j && j.state !== 'downloading' && j.state !== 'unpacking') window.lmzh.engines.status().then((s) => { if (live) setSt(s); });
    });
    return () => { live = false; off(); };
  }, [open]);

  const run = async (fn: () => Promise<EnginesStatus>) => {
    setError('');
    try { const s = await fn(); setSt(s); if (s.failed?.length) setError('Some engines are in use and were kept. Unload the models, then try again.'); } catch (e) { setError(clean(e)); }
  };
  const list = useMemo(() => {
    if (!st) return [];
    const q = query.trim().toLowerCase();
    return st.engines.filter((e) => (!worksOnly || e.works || e.installed) && (!q || `${e.label} ${e.version || ''}`.toLowerCase().includes(q)));
  }, [st, query, worksOnly]);
  const busy = !!job && (job.state === 'downloading' || job.state === 'unpacking');
  const updates = st?.updates;
  const updateFor = (id: EngineId) => updates?.engines.find((u) => u.id === id);
  const unused = st ? st.engines.filter((e) => e.downloaded && e.id !== st.using) : [];
  const label = (id: EngineId) => st?.engines.find((e) => e.id === id)?.label || id;

  return (
    <details className="card fold settings-fold" id="setting-engines" open={open || undefined}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <div><div className="row-title">Engines</div><div className="row-sub">The llama.cpp builds that run your models: versions, downloads and updates.</div></div>
        <span className="fold-chev" aria-hidden="true"><IconChevron /></span>
      </summary>
      <div className="fold-body">
        {!st && <div className="row"><div className="row-sub">Reading the engines…</div></div>}
        {st && (
          <>
            <div className="row engines-tools">
              <input className="text-input engines-search" placeholder="Search engines" aria-label="Search engines" value={query} onChange={(e) => setQuery(e.target.value)} />
              <label className="check-label"><input type="checkbox" checked={worksOnly} onChange={(e) => setWorksOnly(e.target.checked)} /> Works on this PC</label>
            </div>
            <ul className="engine-list" aria-label="Engines">
              {list.map((e) => {
                const u = updateFor(e.id);
                const inUse = st.using === e.id;
                return (
                  <li key={e.id} className="engine-row">
                    <div className="engine-row-main">
                      <div className="row-title">{e.label}{e.beta ? ' (beta)' : ''} {inUse && <span className="pill">In use</span>}</div>
                      <div className="row-sub">
                        {e.installed ? `Version ${e.version}${e.updated ? ' (updated)' : e.downloaded ? ' (downloaded)' : ' (comes with LMZH)'}` : e.download ? `Not installed · ${mb(e.download)} download` : 'Not installed'}
                        {!e.works && ' · not for this PC\'s hardware'}
                      </div>
                    </div>
                    <div className="row-actions">
                      {!e.installed && e.download > 0 && (
                        <button className="btn" disabled={busy || !internet.on} title={!internet.on ? 'Needs Internet access' : ''}
                          onClick={() => run(() => window.lmzh.engines.download(e.id))}>Download</button>
                      )}
                      {e.installed && !inUse && <button className="btn" disabled={busy} onClick={() => run(() => window.lmzh.engines.set(e.id))}>Use</button>}
                      {u && <button className="btn primary" disabled={busy || !internet.on} onClick={() => run(() => window.lmzh.engines.update(e.id))}>Update ({mb(u.size)})</button>}
                      {e.downloaded && (!inUse || e.updated) && (
                        <button className="btn" disabled={busy} onClick={() => run(() => window.lmzh.engines.remove(e.id))}>{e.updated ? 'Remove update' : 'Remove'}</button>
                      )}
                    </div>
                  </li>
                );
              })}
              {!list.length && <li className="row-sub engine-row">No engine matches.</li>}
            </ul>
            {st.choice !== 'auto' && <div className="row-sub engine-note">You chose {label(st.using)} on the Models page. Choose Automatic there to let LMZH pick by your hardware again.</div>}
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
            {job?.state === 'done' && <div className="row-sub">Done. A new engine version is used from the next model load.</div>}
            {error && <div className="row-sub engine-error" role="alert">{error}</div>}

            <div className="row">
              <div>
                <div className="row-title">Check for updates</div>
                <div className="row-sub">
                  {internet.on
                    ? <>Looks at llama.cpp's official release list on GitHub, only when you click. Nothing downloads until you choose Update; each file must match the checksum GitHub lists for it.</>
                    : <>Needs Internet access, which is off. Turn it on in Settings <button className="link-btn" onClick={onPrivacy}>here</button>. LMZH never checks on its own.</>}
                  {updates && <> Last checked {new Date(updates.checkedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}: newest version {updates.tag}{updates.published ? ` (${updates.published})` : ''}. {updates.engines.length ? `Updates for ${updates.engines.map((u) => label(u.id)).join(', ')}.` : 'Your engines are up to date.'}</>}
                </div>
              </div>
              <button className="btn" id="engines-check" disabled={!internet.on || checking || busy}
                onClick={async () => { setChecking(true); await run(() => window.lmzh.engines.checkUpdates()); setChecking(false); }}>{checking ? 'Checking…' : 'Check for updates'}</button>
            </div>
            {updates && updates.notes && (
              <div className="engine-notes">
                <button className="link-btn" aria-expanded={notesOpen} onClick={() => setNotesOpen((o) => !o)}>{notesOpen ? 'Hide' : 'Show'} the release notes of {updates.tag}</button>
                {notesOpen && <pre className="engine-notes-text">{updates.notes}</pre>}
                <div className="row-sub">A new version can change how models load. If one stops loading, choose Remove update to go back.</div>
              </div>
            )}
            <div className="row">
              <div><div className="row-title">Remove unused engines</div>
                <div className="row-sub">{unused.length ? `Frees the space of downloaded engines and updates you are not using: ${unused.map((e) => e.label).join(', ')}.` : 'No downloaded engine is unused.'}</div></div>
              <button className="btn" id="engines-remove-unused" disabled={!unused.length || busy} onClick={() => run(() => window.lmzh.engines.removeUnused())}>Remove unused</button>
            </div>
            {advanced && (
              <div className="row">
                <div><div className="row-title">Engine log level</div>
                  <div className="row-sub">How much the engine writes to its log (Local server › Engine log). Detailed helps find a problem; it applies the next time a model loads.</div></div>
                <div className="segmented" role="radiogroup" aria-label="Engine log level">
                  {LEVELS.map((l) => (
                    <button key={l.id} role="radio" aria-checked={(st.logLevel || 'normal') === l.id} className={(st.logLevel || 'normal') === l.id ? 'on' : ''}
                      onClick={() => run(() => window.lmzh.engines.setLogLevel(l.id))}>{l.label}</button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}
