// Settings › Help: the version, Check for LMZH updates (only on a click, only with Internet access on; it
// shows the newest version, its notes and a link to copy, and opens nothing), Stable or Beta, the logs folder
// and the data folder's path.
import { useEffect, useState } from 'react';
import { useInternet } from '../useInternet';
import { t } from '../text';

type Info = Awaited<ReturnType<typeof window.lmzh.help.info>>;
type Found = Awaited<ReturnType<typeof window.lmzh.help.check>>;
const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function HelpCard({ onPrivacy }: { onPrivacy?: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const net = useInternet();
  useEffect(() => { window.lmzh.help.info().then(setInfo).catch(() => {}); }, []);
  if (!info) return null;
  const flash = (s: string) => { setNote(s); setTimeout(() => setNote(''), 2500); };
  const check = async () => { setBusy(true); setError(''); try { setFound(await window.lmzh.help.check()); } catch (e) { setError(clean(e)); } finally { setBusy(false); } };
  return (
    <div className="card" id="setting-help-updates">
      <div className="row">
        <div><div className="row-title">{t('help.version', 'Version')}</div><div className="row-sub">LM Manager LMZH {info.version}</div></div>
      </div>
      <div className="row">
        <div>
          <div className="row-title">{t('help.updates', 'Check for LMZH updates')}</div>
          <div className="row-sub">
            {net.on
              ? t('help.updatesOn', 'Looks at LMZH\'s releases on GitHub, only when you click. Nothing is downloaded or installed: you get the version, its notes and the download link.')
              : <>{t('help.updatesOff', 'Needs Internet access, which is off. Turn it on in Settings')} <button className="link-btn" onClick={onPrivacy}>{t('help.here', 'here')}</button>. {t('help.never', 'LMZH never checks on its own.')}</>}
          </div>
        </div>
        <button className="btn" id="help-check" disabled={!net.on || busy} onClick={check}>{busy ? t('help.checking', 'Checking…') : t('help.check', 'Check now')}</button>
      </div>
      <div className="row">
        <div><div className="row-title">{t('help.channel', 'Which versions')}</div>
          <div className="row-sub">{info.channel === 'beta' ? t('help.beta', 'Beta: also test versions, which come sooner and may have rough edges.') : t('help.stable', 'Stable: only finished versions (usual).')}</div></div>
        <div className="segmented" role="radiogroup" aria-label={t('help.channel', 'Which versions')}>
          {(['stable', 'beta'] as const).map((c) => (
            <button key={c} role="radio" aria-checked={info.channel === c} className={info.channel === c ? 'on' : ''}
              onClick={async () => { const r = await window.lmzh.help.setChannel(c); setInfo({ ...info, channel: r.channel }); setFound(null); }}>
              {c === 'stable' ? t('help.stableName', 'Stable') : t('help.betaName', 'Beta')}
            </button>
          ))}
        </div>
      </div>
      {error && <div className="row-sub engine-error" role="alert">{error}</div>}
      {found && (
        <div className="help-found" role="status">
          {!found.latest ? <div className="row-sub">{t('help.none', 'No release was found on GitHub.')}</div>
            : found.newer ? (
              <>
                <div className="row-title">{t('help.newer', 'LMZH {v} is available', { v: found.latest })}{found.beta ? ' (beta)' : ''}{found.published ? ` · ${found.published}` : ''}</div>
                <div className="row-sub">{t('help.youHave', 'You have {v}. Copy the link, open it in your browser and download the installer there.', { v: found.current })}</div>
                <div className="row-actions">
                  <button className="btn primary" onClick={async () => { if (await window.lmzh.help.copyLink(found.link)) flash(t('help.copied', 'Link copied.')); }}>{t('help.copyLink', 'Copy download link')}</button>
                  {found.notes && <button className="link-btn" aria-expanded={notesOpen} onClick={() => setNotesOpen((o) => !o)}>{notesOpen ? t('help.hideNotes', 'Hide what\'s new') : t('help.showNotes', 'What\'s new')}</button>}
                </div>
                {notesOpen && <pre className="engine-notes-text">{found.notes}</pre>}
              </>
            ) : <div className="row-sub">{t('help.upToDate', 'You have the newest version ({v}).', { v: found.current })}</div>}
        </div>
      )}
      <div className="row">
        <div><div className="row-title">{t('help.logs', 'Logs')}</div><div className="row-sub">{t('help.logsSub', 'The engine and app logs, for finding a problem. They stay on this PC.')}</div></div>
        <button className="btn" id="help-logs" onClick={() => window.lmzh.help.openLogs()}>{t('help.openLogs', 'Open the logs folder')}</button>
      </div>
      <div className="row">
        <div><div className="row-title">{t('help.data', 'Data folder')}</div><div className="row-sub">{note || t('help.dataSub', 'Where LMZH keeps your chats, settings and downloads.')}</div></div>
        <button className="btn" id="help-copy-data" onClick={async () => { await window.lmzh.help.copyDataPath(); flash(t('help.pathCopied', 'Path copied.')); }}>{t('help.copyPath', 'Copy the path')}</button>
      </div>
    </div>
  );
}
