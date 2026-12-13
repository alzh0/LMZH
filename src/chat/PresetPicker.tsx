import { useCallback, useEffect, useRef, useState } from 'react';
import { useMenuKeys } from '../components/menuKeys';
import { IconChevron } from '../components/Icons';
import { sameSettings, type ChatSettings } from './sampling';
import type { PresetsApi } from './usePresets';
import { usePrefsValue } from '../prefs';

type Props = {
  settings: ChatSettings;
  api: PresetsApi;
  onApply: (s: ChatSettings) => void;
  onSaveDefault: (s: ChatSettings) => Promise<void>;
};

/** The preset name in the chat's top bar; picks a preset for this chat. */
export function PresetPicker({ settings, api, onApply, onSaveDefault }: Props) {
  const [open, setOpen] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const current = api.presets.find((p) => sameSettings(p.settings, settings));
  const keepLoad = usePrefsValue().dev?.presetLoad === true;
  const [loadNote, setLoadNote] = useState('');

  useEffect(() => {
    if (!open) { setConfirmId(''); return; }
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => { document.removeEventListener('mousedown', close); };
  }, [open]);

  useMenuKeys(box, open, useCallback(() => setOpen(false), []));

  return (
    <div className="picker" ref={box}>
      <button className="preset-picker" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Choose a preset">
        <span className="faint">Preset</span> {current ? current.name : 'Custom'} <IconChevron />
      </button>
      {loadNote && <div className="preset-load-note" role="status">{loadNote}</div>}
      {open && (
        <div className="menu" role="menu">
          {api.presets.length === 0 && <div className="menu-sub pad">No presets yet. Save one from Chat settings.</div>}
          {api.presets.map((p) => (
            <div key={p.id} className={`menu-row ${current?.id === p.id ? 'current' : ''}`}>
              <button className="menu-item grow" onClick={async () => {
                onApply(p.settings); setOpen(false);
                // A preset that keeps load settings (only with that developer option on): the model takes them.
                if (keepLoad && p.load) {
                  const r = await window.lmzh.presets.applyLoad(p.id);
                  setLoadNote(r.reloading ? "Loading the model again with the preset's load settings…" : r.applied ? '' : r.reason === 'no-model' ? "Load a model to use the preset's load settings." : '');
                  setTimeout(() => setLoadNote(''), 4000);
                }
              }}>
                <span className="menu-title">{p.name}</span>
                <span className="menu-sub">
                  Temperature {p.settings.temperature}{p.settings.systemPrompt ? ' · has a system prompt' : ''}
                  {keepLoad && p.load ? ` · load settings (context ${Math.round(p.load.context / 1024)}k)` : ''}
                </span>
              </button>
              <button className="menu-x" title="Delete preset" aria-label={confirmId === p.id ? `Delete ${p.name} now` : `Delete ${p.name}`}
                onClick={() => { if (confirmId === p.id) { api.remove(p.id); setConfirmId(''); } else setConfirmId(p.id); }}>
                {confirmId === p.id ? 'Delete?' : '✕'}
              </button>
            </div>
          ))}
          <div className="menu-sep" />
          <button className="menu-item" onClick={async () => { await onSaveDefault(settings); setNote('Saved'); setTimeout(() => setNote(''), 1400); }}>
            {note || `Use ${current ? `“${current.name}”` : 'these settings'} for new chats`}
          </button>
        </div>
      )}
    </div>
  );
}
