import { useEffect, useState } from 'react';
import type { EngineState } from './lmzh';

const START: EngineState = { status: 'idle', phase: '', model: '', file: '', gpuLayers: 0, context: 0, port: 0, key: '', error: '', plan: null, risk: null, load: null };

/** The engine's live state (loading, ready, error), pushed from the app. */
export function useEngine(): EngineState {
  const [st, setSt] = useState<EngineState>(START);
  useEffect(() => {
    let live = true;
    window.lmzh.engineStatus().then((s) => { if (live) setSt(s); });
    const off = window.lmzh.onEngine(setSt);
    return () => { live = false; off(); };
  }, []);
  return st;
}
