// Auto model switch: the setting (off by default) and the quick and strong models it uses.
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { AutoSwitch, ModelEntry } from '../lmzh';
import { Select } from '../components/Select';
import { speedText } from './FitBadge';

const listeners = new Set<(a: AutoSwitch) => void>();

/** The auto switch setting, shared by Settings and the model menu. */
export function useAutoSwitch() {
  const [auto, setAuto] = useState<AutoSwitch>({ on: false, quick: '', strong: '' });
  useEffect(() => {
    window.lmzh.auto.get().then(setAuto);
    listeners.add(setAuto);
    return () => { listeners.delete(setAuto); };
  }, []);
  const set = useCallback(async (patch: Partial<AutoSwitch>) => {
    const next = await window.lmzh.auto.set(patch);
    for (const fn of listeners) fn(next);
  }, []);
  const ready = !!auto.quick && !!auto.strong;
  return { auto, set, ready };
}

/**
 * Models that can chat: not embedding or reranking models (they turn text into numbers and cannot
 * answer), and not the small extra parts that some models come with.
 */
export function chatModel(m: ModelEntry): boolean {
  const arch = (m.info?.arch || '').toLowerCase();
  const name = `${m.name} ${m.file.split(/[\\/]/).pop() ?? ''}`.toLowerCase(); // the file's own name, not its folders
  if (/bert|t5encoder|clip|siglip/.test(arch)) return false;
  return !/embed|rerank|mmproj|draft|[-_\s]mtp[-_\s.]|^mtp-/.test(name);
}

/** A quick model is the fastest that fits; a strong one the biggest that still writes at a usable speed. */
export function suggestPair(models: ModelEntry[]): { quick: string; strong: string } {
  const usable = models.filter((m) => m.fit && m.fit.level !== 'no' && m.info?.layers && chatModel(m));
  const bySize = [...usable].sort((a, b) => a.size - b.size);
  const quick = bySize.find((m) => m.fit!.level === 'fits')?.file ?? bySize[0]?.file ?? '';
  const strong = [...bySize].reverse().find((m) => m.file !== quick && m.fit!.tokensPerSec >= 8)?.file ?? '';
  return { quick, strong };
}

export function AutoSwitchCard({ Switch }: { Switch: (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactElement }) {
  const { auto, set, ready } = useAutoSwitch();
  const [models, setModels] = useState<ModelEntry[]>([]);
  useEffect(() => { window.lmzh.listModels().then(setModels); }, []);
  const options = [{ value: '', label: 'Choose a model' },
    ...models.filter((m) => m.info?.layers && chatModel(m)).map((m) => ({ value: m.file, label: `${m.name}${m.fit ? ` · ${speedText(m.fit)}` : ''}` }))];
  const turnOn = (v: boolean) => {
    if (v && !ready) {
      const pair = suggestPair(models);
      set({ on: true, quick: auto.quick || pair.quick, strong: auto.strong || pair.strong });
    } else set({ on: v });
  };
  return (
    <div className="card" id="setting-auto-switch">
      <div className="row">
        <div>
          <div className="row-title">Auto model switch</div>
          <div className="row-sub">Picks a model for each message: the quick one for short, simple messages, the strong one for code,
            maths, files and harder questions. Switching loads the other model first, which takes a few seconds.</div>
        </div>
        <Switch on={auto.on} label="Auto model switch" onChange={turnOn} />
      </div>
      <div className="setting">
        <span className="setting-name">Quick model <span className="faint">small and fast</span></span>
        <Select label="Quick model" value={auto.quick} onChange={(v) => set({ quick: v })} options={options} />
      </div>
      <div className="setting">
        <span className="setting-name">Strong model <span className="faint">bigger and smarter, slower</span></span>
        <Select label="Strong model" value={auto.strong} onChange={(v) => set({ strong: v })} options={options} />
      </div>
    </div>
  );
}
