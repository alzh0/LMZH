// The downloads button at the top right of the chat: shown only once something has been downloading in this
// visit (models from Discover, engines, speech to text), so the top bar looks as before otherwise. It opens a
// small list with progress, Pause / Resume / Cancel. "Open the downloads list when a download starts"
// (Settings › General › Chat options, off) opens it by itself.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DownloadJob, EngineJob } from '../lmzh';
import { usePrefsValue } from '../prefs';
import { useMenuKeys } from './menuKeys';
import { t } from '../text';

const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const ACTIVE = new Set(['downloading', 'retrying', 'unpacking']);
const KIND: Record<string, string> = { chat: 'Engine', image: 'Picture engine', speech: 'Speech to text' };

export function DownloadsButton() {
  const autoOpen = usePrefsValue().behave?.openDownloads === true;
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [engineJob, setEngineJob] = useState<EngineJob | null>(null);
  const [open, setOpen] = useState(false);
  const seen = useRef<Set<number>>(new Set());
  const first = useRef(true);
  const box = useRef<HTMLDivElement>(null);
  const read = useCallback(() => window.lmzh.discover.jobs().then((list) => {
    setJobs(list);
    const fresh = list.some((j) => !seen.current.has(j.id) && ACTIVE.has(j.state));
    for (const j of list) seen.current.add(j.id);
    if (fresh && autoOpen && !first.current) setOpen(true);
    first.current = false;
  }).catch(() => {}), [autoOpen]);
  useEffect(() => {
    read();
    const offD = window.lmzh.discover.onProgress(() => { read(); });
    const offE = window.lmzh.engines.onProgress((j) => {
      setEngineJob(j);
      if (j && j.state === 'downloading' && j.received === 0 && autoOpen) setOpen(true);
    });
    return () => { offD(); offE(); };
  }, [read, autoOpen]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useMenuKeys(box, open, useCallback(() => setOpen(false), []));
  const active = jobs.filter((j) => ACTIVE.has(j.state)).length + (engineJob && ACTIVE.has(engineJob.state) ? 1 : 0);
  if (!jobs.length && !engineJob) return null;
  const pct = (r: number, total: number) => (total ? Math.min(100, (r / total) * 100) : 0);
  return (
    <div className="picker downloads-picker" ref={box}>
      <button className={`icon-btn downloads-btn ${active ? 'busy' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        aria-label={t('downloads.button', 'Downloads')} data-tip={active ? t('downloads.active', `${active} downloading`, { n: active }) : t('downloads.button', 'Downloads')} data-tip-pos="below-end">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
        </svg>
        {active > 0 && <span className="downloads-count">{active}</span>}
      </button>
      {open && (
        <div className="menu downloads-menu" role="menu" aria-label={t('downloads.button', 'Downloads')}>
          <div className="menu-sub pad downloads-title">{t('downloads.title', 'Downloads in this visit')}</div>
          {engineJob && (
            <div className="download-row">
              <div className="download-name">{KIND[engineJob.kind || 'chat'] || 'Engine'}</div>
              <div className="menu-sub">{engineJob.state === 'unpacking' ? t('downloads.unpacking', 'Unpacking…') : engineJob.state === 'done' ? t('downloads.done', 'Done') : engineJob.state === 'error' ? engineJob.error : `${mb(engineJob.received)} of ${mb(engineJob.total)}`}</div>
              {ACTIVE.has(engineJob.state) && <div className="meter"><div style={{ width: `${pct(engineJob.received, engineJob.total)}%` }} /></div>}
            </div>
          )}
          {jobs.map((j) => (
            <div className="download-row" key={j.id}>
              <div className="download-name" title={j.repo}>{j.name}</div>
              <div className="menu-sub">
                {j.state === 'done' ? t('downloads.done', 'Done') : j.state === 'paused' ? t('downloads.paused', 'Paused') : j.state === 'cancelled' ? t('downloads.cancelled', 'Cancelled')
                  : j.state === 'error' ? j.error : j.state === 'retrying' ? t('downloads.retrying', 'Trying again soon…') : `${mb(j.received)} of ${mb(j.total)}${j.speed ? ` · ${mb(j.speed)}/s` : ''}`}
              </div>
              {ACTIVE.has(j.state) && <div className="meter"><div style={{ width: `${pct(j.received, j.total)}%` }} /></div>}
              <div className="download-actions">
                {j.state === 'downloading' && <button className="btn small" onClick={() => window.lmzh.discover.pause(j.id).then(read)}>{t('downloads.pause', 'Pause')}</button>}
                {(j.state === 'paused' || j.state === 'error') && <button className="btn small" onClick={() => window.lmzh.discover.resume(j.id).then(read)}>{t('downloads.resume', 'Resume')}</button>}
                {ACTIVE.has(j.state) || j.state === 'paused' ? <button className="btn small" onClick={() => window.lmzh.discover.cancel(j.id).then(read)}>{t('downloads.cancel', 'Cancel')}</button> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
