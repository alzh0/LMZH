// The extra models kept loaded alongside the main one, kept live.
import { useEffect, useState } from 'react';
import type { ExtraModel } from '../lmzh';

export function useExtras() {
  const [extras, setExtras] = useState<ExtraModel[]>([]);
  useEffect(() => {
    let live = true;
    window.lmzh.slots.list().then((l) => { if (live) setExtras(l); });
    const off = window.lmzh.slots.onChange(setExtras);
    return () => { live = false; off(); };
  }, []);
  return extras;
}
