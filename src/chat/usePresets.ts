import { useCallback, useEffect, useState } from 'react';
import type { Preset } from '../lmzh';
import type { ChatSettings } from './sampling';

/** The user's presets: named chat settings. */
export function usePresets() {
  const [presets, setPresets] = useState<Preset[]>([]);
  useEffect(() => { window.lmzh.presets.list().then(setPresets); }, []);
  const save = useCallback(async (name: string, settings: ChatSettings, id?: string) => {
    setPresets(await window.lmzh.presets.save({ id, name, settings }));
  }, []);
  const remove = useCallback(async (id: string) => setPresets(await window.lmzh.presets.remove(id)), []);
  return { presets, save, remove };
}

export type PresetsApi = ReturnType<typeof usePresets>;
