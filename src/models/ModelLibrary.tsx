// The Models page's library parts: the toolbar (cards or table, filter, kinds), the table, each model's
// "…" menu, its side panel (Info, Load, Chat defaults), the Delete question and the footer.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EngineState, ModelEntry } from '../lmzh';
import type { ModelsApi } from './useModels';
import { DEFAULT_SETTINGS, withDefaults, type ChatSettings } from '../chat/sampling';
import { NUMBERS, Slider } from '../chat/ChatSettingsPanel';
import { IconDots, IconSearch, IconX } from '../components/Icons';
import { fileName, KIND_LABELS, kindsOf, mainKind, makerOf, shownName, type Kind } from './library';
import { useInternet } from '../useInternet';
import { LoadForm } from './ModelsScreen';
import { FitBadge, ToolsBadge } from './FitBadge';

/** A file size in plain words: KB, MB or GB. */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
const dateText = (ms?: number) => (ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Per-model chat defaults: used for new chats while that model is loaded. */
export function useModelChatDefaults() {
  const [all, setAll] = useState<Record<string, ChatSettings>>({});
  useEffect(() => { window.lmzh.models.chatDefaults().then(setAll).catch(() => {}); }, []);
  const save = useCallback(async (file: string, s: ChatSettings | null) => { setAll(await window.lmzh.models.setChatDefaults(file, s)); }, []);
  return { all, save };
}
export type ModelDefaultsApi = ReturnType<typeof useModelChatDefaults>;

/** Cards or table, the filter box (Ctrl+F) and the kind chips. */
export function ModelToolbar({ view, onView, query, onQuery, kind, onKind, counts }: {
  view: 'cards' | 'table'; onView: (v: 'cards' | 'table') => void; query: string; onQuery: (q: string) => void;
  kind: Kind | 'all'; onKind: (k: Kind | 'all') => void; counts: Record<Kind, number>;
}) {
  const box = useRef<HTMLInputElement>(null);
  // Ctrl+F on the Models page goes to the filter box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && !document.querySelector('.settings-modal, .dialog')) {
        e.preventDefault(); box.current?.focus(); box.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Only kinds that some model has, so an empty choice never shows.
  const kinds = (Object.keys(KIND_LABELS) as Kind[]).filter((k) => counts[k] > 0);
  return (
    <div className="model-toolbar">
      <label className="model-filter" title="Filter models (Ctrl+F)">
        <IconSearch />
        <input ref={box} value={query} placeholder="Filter models" aria-label="Filter models"
          onChange={(e) => onQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); onQuery(''); } }} />
      </label>
      {kinds.length > 1 && (
        <div className="kind-chips" role="radiogroup" aria-label="Kind of model">
          <button role="radio" aria-checked={kind === 'all'} className={`kind-chip ${kind === 'all' ? 'on' : ''}`} onClick={() => onKind('all')}>All</button>
          {kinds.map((k) => (
            <button key={k} role="radio" aria-checked={kind === k} className={`kind-chip ${kind === k ? 'on' : ''}`} onClick={() => onKind(k)}>{KIND_LABELS[k]} <span className="faint">{counts[k]}</span></button>
          ))}
        </div>
      )}
      <div className="segmented view-toggle" role="radiogroup" aria-label="Show models as">
        <button data-view="cards" role="radio" aria-checked={view === 'cards'} className={view === 'cards' ? 'on' : ''} onClick={() => onView('cards')}>Cards</button>
        <button data-view="table" role="radio" aria-checked={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => onView('table')}>Table</button>
      </div>
    </div>
  );
}

/** A model's "…" menu. */
export function ModelMenu({ m, pinned, onPin, onDetails, onNewChat, onDelete }: {
  m: ModelEntry; pinned: boolean; onPin: (on: boolean) => void; onDetails: () => void; onNewChat: () => void; onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 1600); return () => clearTimeout(t); }, [note]);
  const act = (fn: () => void) => () => { setOpen(false); fn(); };
  const copy = (text: string, what: string) => act(() => { window.lmzh.copy(text).then(() => setNote(`${what} copied`)).catch(() => {}); });
  return (
    <div className="model-more" ref={box}>
      <button className="icon-btn more" aria-label={`More for ${m.name}`} aria-expanded={open} data-tip="More" data-tip-pos="below-end"
        onClick={(e) => { e.stopPropagation(); setUp(e.currentTarget.getBoundingClientRect().bottom > window.innerHeight - 320); setOpen((o) => !o); }}><IconDots /></button>
      {note && <span className="copied-note" role="status">{note}</span>}
      {open && (
        <div className={`menu small model-menu ${up ? 'up' : ''}`} role="menu" onClick={(e) => e.stopPropagation()}>
          <button className="menu-item" role="menuitem" onClick={act(onDetails)}>Details and chat defaults</button>
          <button className="menu-item" role="menuitem" onClick={act(onNewChat)}>Start a new chat with it</button>
          <div className="menu-sep" />
          <button className="menu-item" role="menuitem" onClick={act(() => onPin(!pinned))}>{pinned ? 'Unpin' : 'Pin to top'}</button>
          <button className="menu-item" role="menuitem" onClick={act(() => { window.lmzh.models.reveal(m.file).catch(() => {}); })}>Show in folder</button>
          <button className="menu-item" role="menuitem" onClick={copy(m.name, 'Name')}>Copy name</button>
          <button className="menu-item" role="menuitem" onClick={copy(m.file, 'File path')}>Copy file path</button>
          {m.hf && <button className="menu-item" role="menuitem" onClick={copy(m.hf, 'Hugging Face link')}>Copy Hugging Face link</button>}
          <div className="menu-sep" />
          <button className="menu-item danger" role="menuitem" onClick={act(onDelete)}>Move to Recycle Bin…</button>
        </div>
      )}
    </div>
  );
}

/** The table view: one row per model; a click opens its side panel. */
export function ModelTable({ list, all, engine, fileNames, pinned, menu, onOpen, current }: {
  list: ModelEntry[]; all: ModelEntry[]; engine: EngineState; fileNames: boolean; pinned: string[];
  menu: (m: ModelEntry) => React.ReactNode; onOpen: (m: ModelEntry) => void; current: string | null;
}) {
  return (
    <div className="model-table-wrap">
      <table className="model-table">
        <thead>
          <tr><th>Name</th><th>Kind</th><th>Size</th><th>Maker</th><th>Quant</th><th className="num">File</th><th>Changed</th><th aria-label="Actions" /></tr>
        </thead>
        <tbody>
          {list.map((m) => {
            const loaded = engine.file === m.file && engine.status === 'ready';
            return (
              <tr key={m.file} className={`${current === m.file ? 'current' : ''} ${loaded ? 'is-loaded' : ''}`} onClick={() => onOpen(m)}>
                <td className="name-cell" title={m.file}>
                  {pinned.includes(m.file) && <span className="pin-dot" aria-label="Pinned" data-tip="Pinned to the top" />}
                  {loaded && <span className="dot ready" aria-label="Loaded" />}
                  <span className="name-text">{shownName(m, fileNames)}</span>
                </td>
                <td>{mainKind(m, all)}{kindsOf(m, all).includes('vision') && <span className="faint"> · sees pictures</span>}</td>
                <td>{m.info?.sizeLabel ?? ''}</td>
                <td>{makerOf(m)}</td>
                <td>{m.quant}</td>
                <td className="num">{sizeText(m.size)}</td>
                <td>{dateText(m.changed)}</td>
                <td className="actions-cell" onClick={(e) => e.stopPropagation()}>{menu(m)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {list.length === 0 && <div className="empty-state">No models match.</div>}
    </div>
  );
}

/** "Move to Recycle Bin?" naming the file(s) and the size; unloads the model first. */
export function DeleteDialog({ m, engine, onCancel, onDone }: { m: ModelEntry; engine: EngineState; onCancel: () => void; onDone: (models: ModelEntry[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const parts = m.parts?.length ? m.parts : [m.file];
  const loaded = engine.file === m.file && engine.status !== 'idle';
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onCancel(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [busy, onCancel]);
  const go = async () => {
    setBusy(true); setError('');
    try { const r = await window.lmzh.models.trash(m.file); onDone(r.models); } catch (e) {
      setError(String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      setBusy(false);
    }
  };
  return (
    <div className="dialog-backdrop" onMouseDown={() => { if (!busy) onCancel(); }}>
      <div className="dialog delete-dialog" role="alertdialog" aria-modal="true" aria-label="Move the model to the Recycle Bin" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head"><h3>Move this model to the Recycle Bin?</h3></div>
        <div className="delete-file mono">{fileName(m.file)}</div>
        <p className="row-sub">
          {sizeText(m.size)}{parts.length > 1 ? `, in ${parts.length} files` : ''}, in {m.folder}.
          {loaded ? ' It is loaded now: LMZH unloads it first.' : ''} You can bring it back from the Recycle Bin until you empty it.
        </p>
        {error && <div className="note error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="btn danger" onClick={go} disabled={busy} autoFocus>{busy ? 'Moving…' : 'Move to Recycle Bin'}</button>
        </div>
      </div>
    </div>
  );
}

type Tab = 'info' | 'load' | 'chat';

/** The side panel for one model: Info, Load and Chat defaults, and "Start a new chat with it". */
export function ModelPanel({ m, all, engine, api, tab, onTab, onClose, onNewChat, defaults, usual, totalMB, freeRamMB, fileNames }: {
  m: ModelEntry; all: ModelEntry[]; engine: EngineState; api: ModelsApi; tab: Tab; onTab: (t: Tab) => void; onClose: () => void;
  onNewChat: () => void; defaults: ModelDefaultsApi; usual: ChatSettings; totalMB: number; freeRamMB: number; fileNames: boolean;
}) {
  const net = useInternet();
  const own = defaults.all[m.file];
  const [draft, setDraft] = useState<ChatSettings>(withDefaults(own ?? usual));
  const [saved, setSaved] = useState(false);
  useEffect(() => { setDraft(withDefaults(defaults.all[m.file] ?? usual)); setSaved(false); }, [m.file, defaults.all, usual]);
  const info: [string, string][] = [
    ['File', fileName(m.file)], ['Folder', m.folder], ['Size on disk', sizeText(m.size)], ['Changed', dateText(m.changed)],
    ['Kind', mainKind(m, all)], ['Parameters', m.info?.sizeLabel ?? ''], ['Quantization', m.quant], ['Architecture', m.info?.arch ?? ''],
    ['Layers', m.info?.layers ? String(m.info.layers) : ''], ['Trained context', m.info?.trainedContext ? `${Math.round(m.info.trainedContext / 1024)}k tokens` : ''],
    ['Experts', m.info?.experts ? `${m.info.experts}${m.info.expertsUsed ? `, ${m.info.expertsUsed} at a time` : ''}` : ''],
    ['Sees pictures', m.vision ? `Yes (${fileName(m.vision)})` : ''], ['Maker', makerOf(m)],
  ].filter(([, v]) => v) as [string, string][];
  return (
    <aside className="side-panel model-panel" aria-label={`${m.name}: details`}>
      <div className="panel-head">
        <h3 title={m.file}>{shownName(m, fileNames)}</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close details" data-tip="Close" data-tip-pos="below-end"><IconX /></button>
      </div>
      <button className="btn primary new-chat-with" onClick={onNewChat}>Start a new chat with it</button>
      <div className="segmented tabs" role="tablist" aria-label="Model details">
        {([['info', 'Info'], ['load', 'Load'], ['chat', 'Chat defaults']] as [Tab, string][]).map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => onTab(t)}>{label}</button>
        ))}
      </div>
      {tab === 'info' && (
        <div className="model-info">
          <div className="chips"><FitBadge fit={m.fit} /><ToolsBadge t={m.tools} /></div>
          <dl>{info.map(([k, v]) => <div className="info-row" key={k}><dt>{k}</dt><dd className={k === 'Folder' || k === 'File' ? 'mono' : ''}>{v}</dd></div>)}</dl>
          {m.hf && (
            <div className="info-row hf-row">
              <dt>Came from</dt>
              <dd><span className="mono">{m.hf.replace('https://', '')}</span>
                <button className="link-btn" onClick={() => window.lmzh.copy(m.hf!)}>Copy link</button>
                {!net.on && <span className="faint small"> Paste it in your browser; LMZH stays offline.</span>}
              </dd>
            </div>
          )}
        </div>
      )}
      {tab === 'load' && <LoadForm m={m} engine={engine} api={api} totalMB={totalMB} freeRamMB={freeRamMB} />}
      {tab === 'chat' && (
        <div className="model-chat-defaults">
          <p className="faint small">New chats started while this model is loaded begin with these. {own ? 'This model has its own.' : 'It uses the usual defaults now (Chat settings › Use for new chats).'}</p>
          <label className="setting">
            <span className="setting-name">System prompt</span>
            <textarea className="prompt-box" rows={4} value={draft.systemPrompt} placeholder="For example: You are a careful coding assistant."
              onChange={(e) => { setDraft({ ...draft, systemPrompt: e.target.value }); setSaved(false); }} />
          </label>
          {NUMBERS.map((n) => <Slider key={n.key} n={n} v={draft[n.key]} onChange={(v) => { setDraft({ ...draft, [n.key]: v }); setSaved(false); }} />)}
          <div className="panel-actions">
            <button className="btn primary" onClick={async () => { await defaults.save(m.file, draft); setSaved(true); }}>{saved ? 'Saved' : 'Save for this model'}</button>
            <button className="btn" disabled={!own} onClick={async () => { await defaults.save(m.file, null); setDraft(withDefaults(usual ?? DEFAULT_SETTINGS)); }}>Use the usual defaults</button>
          </div>
        </div>
      )}
    </aside>
  );
}

/** "5 models, 82.4 GB on disk, in 2 folders". */
export function ModelFooter({ count, bytes, folders, shown }: { count: number; bytes: number; folders: number; shown: number }) {
  return (
    <div className="model-footer">
      {count} {count === 1 ? 'model' : 'models'}, {sizeText(bytes)} on disk, in {folders} {folders === 1 ? 'folder' : 'folders'}
      {shown !== count && <span className="faint"> · {shown} shown</span>}
    </div>
  );
}
