import { useCallback, useEffect, useRef, useState } from 'react';
import { useExtras } from './useExtras';
import { useMenuKeys } from '../components/menuKeys';
import type { EngineState } from '../lmzh';
import { IconChevron } from '../components/Icons';
import type { ModelsApi } from './useModels';
import { gb } from './vram';
import { speedText } from './FitBadge';
import { useAutoSwitch } from './AutoSwitchCard';
import { helperSub, useHelper } from './HelperCard';
import { usePrefsValue } from '../prefs';
import { pinnedFirst, shownName } from './library';

type Props = { engine: EngineState; api: ModelsApi; onManage: () => void; onSettings: () => void };

/** The model name in the chat's top bar; opens a list to switch models. */
export function ModelPicker({ engine, api, onManage, onSettings }: Props) {
  const auto = useAutoSwitch();
  const help = useHelper();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Settings › General › Chat options › Open the full loader instead of the quick list (off).
  const fullLoader = usePrefsValue().behave?.fullLoader === true;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => { document.removeEventListener('mousedown', close); };
  }, [open]);

  useMenuKeys(box, open, useCallback(() => setOpen(false), []));

  const label = engine.model || 'No model loaded';
  const extras = useExtras();
  // Settings › Models › Load anyway: holding Alt while choosing skips the memory question.
  const { modelOpts, modelLib } = usePrefsValue();
  const altLoads = modelOpts.loadAnyway === 'alt';
  const pick = (file: string, alt = false) => {
    setOpen(false);
    if (file !== engine.file || engine.status !== 'ready') window.lmzh.loadModel(file, altLoads && alt);
  };

  return (
    <div className="picker" ref={box}>
      <button className="model-picker" aria-haspopup="menu" aria-expanded={open} onClick={() => (fullLoader ? onManage() : setOpen((o) => !o))} title={engine.status === 'error' ? engine.error : engine.status === 'risky' ? (altLoads ? 'Needs more system memory than is free: hold Alt and choose it again to load it anyway, or open Models to decide' : 'Needs more system memory than is free: open Models to decide') : 'Choose a model'}>
        <span className={`dot ${engine.status}`} />{label}
        {engine.status === 'loading' && <span className="faint">{engine.phase === 'planning' ? 'planning…' : 'loading…'}</span>}
        {engine.status === 'risky' && <span className="faint">needs your OK</span>}
        <IconChevron />
      </button>
      {open && (
        <div className="menu" role="menu">
          {pinnedFirst(api.models, modelLib.pinned).map((m) => (
            <button key={m.file} className={`menu-item ${m.file === engine.file ? 'current' : ''}`} onClick={(e) => pick(m.file, e.altKey)}>
              <span className="menu-title">{shownName(m, modelLib.fileNames)}{extras.some((x) => x.file === m.file && x.status === 'ready') && <span className="loaded-tag">loaded</span>}</span>
              <span className="menu-sub" title={m.unsupported || undefined}>{m.unsupported
                ? [m.info?.sizeLabel, gb(m.size), 'Format not supported yet'].filter(Boolean).join(' · ')
                : <>{m.fit && <span className={`fit-dot ${m.fit.level}`} />}{[m.info?.sizeLabel, m.quant, gb(m.size), m.fit && speedText(m.fit)].filter(Boolean).join(' · ')}</>}</span>
            </button>
          ))}
          <div className="menu-sep" />
          <button className="menu-item quick-toggle helper-toggle" role="menuitemcheckbox" aria-checked={help.helper.on} disabled={!help.helper.installed}
            onClick={() => help.set(!help.helper.on)}>
            <span className="menu-title">Helper AI<span className={`mini-toggle ${help.helper.on ? 'on' : ''}`} aria-hidden="true"><span /></span></span>
            <span className="menu-sub">{helperSub(help.helper)}</span>
          </button>
          <button className="menu-item quick-toggle" role="menuitemcheckbox" aria-checked={auto.auto.on}
            onClick={() => { if (auto.ready) auto.set({ on: !auto.auto.on }); else { setOpen(false); onSettings(); } }}>
            <span className="menu-title">Auto switch<span className={`mini-toggle ${auto.auto.on ? 'on' : ''}`} aria-hidden="true"><span /></span></span>
            <span className="menu-sub">{auto.ready ? 'A quick or a strong model for each message' : 'Choose its two models in Settings'}</span>
          </button>
          <div className="menu-sep" />
          {engine.status !== 'idle' && <button className="menu-item" onClick={() => { setOpen(false); window.lmzh.unloadModel(); }}>Unload model</button>}
          <button className="menu-item" onClick={() => { setOpen(false); onManage(); }}>{engine.status === 'risky' ? 'Open Models to decide…' : 'Manage models…'}</button>
        </div>
      )}
    </div>
  );
}
