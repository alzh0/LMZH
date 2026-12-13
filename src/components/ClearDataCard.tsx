// Settings › Privacy › Clear data: Delete all chats, and Clear all memories. Each opens a confirm that
// says exactly what goes, with counts, and offers Export first (the same export as Export your data).
// Nothing can be undone; nothing goes online.
import { useEffect, useState } from 'react';
import type { ClearCounts } from '../lmzh';

type Kind = 'chats' | 'memories';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Confirm({ kind, counts, onDone, onCancel }: { kind: Kind; counts: ClearCounts; onDone: (msg: string) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [exported, setExported] = useState('');
  const [error, setError] = useState('');
  const allows = counts.fileAllows + counts.toolAllows;
  const items = kind === 'chats'
    ? [
      plural(counts.chats, 'chat'),
      counts.deleted ? `${plural(counts.deleted, 'chat')} deleted just now (Undo still open)` : '',
      allows ? `${plural(allows, '"Always allow" answer')} given in chats (reading files, using tools)` : '',
    ].filter(Boolean)
    : [
      counts.name ? 'Your name (what LMZH calls you)' : '',
      counts.preferences ? 'Your personal preferences' : '',
      counts.serverConversations ? `${plural(counts.serverConversations, 'conversation')} the Local server remembers` : '',
      allows ? `${plural(allows, '"Always allow" answer')} given in chats (reading files, using tools)` : '',
    ].filter(Boolean);
  const keeps = kind === 'chats' ? 'Projects, models and settings stay.' : 'Chats, projects, models and settings stay.';
  const go = async () => {
    setBusy(true); setError('');
    try {
      if (kind === 'chats') {
        const r = await window.lmzh.privacy.deleteAllChats();
        onDone(r.left ? `Deleted ${plural(r.removed, 'chat')}; ${plural(r.left, 'chat')} could not be deleted (in use), try again.` : `Deleted ${plural(r.removed, 'chat')}.`);
      } else {
        await window.lmzh.privacy.clearMemories();
        onDone('LMZH has forgotten your name, preferences, remembered conversations and "Always allow" answers.');
      }
    } catch (e) { setError(String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); setBusy(false); }
  };
  const doExport = async () => {
    try { const r = await window.lmzh.exportData(); setExported(r.saved ? `Exported ${plural(r.chats ?? 0, 'chat')} and ${plural(r.projects ?? 0, 'project')} to ${r.file}` : ''); } catch (e) { setError(String((e as Error).message || e)); }
  };
  return (
    <div className="dialog-backdrop" onMouseDown={() => { if (!busy) onCancel(); }}>
      <div className="dialog clear-dialog" role="alertdialog" aria-modal="true" aria-label={kind === 'chats' ? 'Delete all chats' : 'Clear all memories'} onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head"><h3>{kind === 'chats' ? 'Delete all chats?' : 'Clear all memories?'}</h3></div>
        {items.length ? (
          <>
            <p className="row-sub">This deletes, for good:</p>
            <ul className="clear-list">{items.map((t) => <li key={t}>{t}</li>)}</ul>
          </>
        ) : <p className="row-sub">There is nothing to delete.</p>}
        <p className="row-sub">{keeps} Copies you exported or saved elsewhere are not touched. This cannot be undone. Export first to keep a copy.</p>
        {exported && <p className="row-sub">{exported}</p>}
        {error && <div className="note error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button className="btn" onClick={doExport} disabled={busy}>Export first</button>
          <span className="grow" />
          <button className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="btn danger" onClick={go} disabled={busy || !items.length} autoFocus>
            {busy ? 'Deleting…' : kind === 'chats' ? 'Delete all chats' : 'Clear all memories'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ClearDataCard({ onChatsChanged, onPrefsChanged }: { onChatsChanged?: () => void; onPrefsChanged?: () => void }) {
  const [counts, setCounts] = useState<ClearCounts | null>(null);
  const [asking, setAsking] = useState<Kind | null>(null);
  const [note, setNote] = useState('');
  const load = () => window.lmzh.privacy.clearCounts().then(setCounts).catch(() => {});
  useEffect(() => { load(); }, []);
  const open = async (k: Kind) => { await load(); setNote(''); setAsking(k); };
  return (
    <div className="card" id="setting-clear-data">
      <div className="row">
        <div><div className="row-title">Delete all chats</div>
          <div className="row-sub">Every chat, any deleted in the last 10 seconds too, and the "Always allow" answers given in them. Projects stay.</div></div>
        <button className="btn danger-outline" id="clear-chats" onClick={() => open('chats')}>Delete all chats</button>
      </div>
      <div className="row">
        <div><div className="row-title">Clear all memories</div>
          <div className="row-sub">What LMZH remembers about you: your name, personal preferences, the Local server's remembered conversations and every "Always allow" answer. Chats stay.</div></div>
        <button className="btn danger-outline" id="clear-memories" onClick={() => open('memories')}>Clear all memories</button>
      </div>
      {note && <div className="row-sub clear-note" role="status">{note}</div>}
      {asking && counts && (
        <Confirm kind={asking} counts={counts} onCancel={() => setAsking(null)}
          onDone={(msg) => {
            const kind = asking;
            setAsking(null); setNote(msg); load();
            if (kind === 'memories') { onPrefsChanged?.(); return; }
            // The open chat is gone too: the window starts again from what is saved, so it is never saved back.
            onChatsChanged?.();
            setTimeout(() => location.reload(), 1500);
          }} />
      )}
    </div>
  );
}
