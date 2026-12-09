import { useCallback, useEffect, useState } from 'react';
import type { LoadSettings, ModelEntry } from '../lmzh';
import { onSpillChanged } from './SpillSwitch';

/** The models in the user's folders, and their load settings. */
export function useModels() {
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [scanning, setScanning] = useState(true);

  const refresh = useCallback(async () => {
    setScanning(true);
    try {
      const [m, f] = await Promise.all([window.lmzh.listModels(), window.lmzh.modelFolders()]);
      setModels(m); setFolders(f);
    } catch { /* the list stays as it was */ } finally { setScanning(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  // "Allow spilling to RAM" changed (Models page or Settings): the fit verdicts are checked again.
  useEffect(() => onSpillChanged(() => { refresh(); }), [refresh]);
  // A model finished downloading in Discover: it shows here and in the model menu at once.
  useEffect(() => window.lmzh.discover.onProgress((j) => { if (j.state === 'done') refresh(); }), [refresh]);

  const setLoad = useCallback(async (file: string, load: LoadSettings) => {
    setModels(await window.lmzh.setModelLoad(file, load));
  }, []);
  const addFolder = useCallback(async () => { await window.lmzh.addModelFolder(); await refresh(); }, [refresh]);
  const removeFolder = useCallback(async (f: string) => { await window.lmzh.removeModelFolder(f); await refresh(); }, [refresh]);

  return { models, folders, scanning, refresh, setLoad, addFolder, removeFolder };
}

export type ModelsApi = ReturnType<typeof useModels>;
