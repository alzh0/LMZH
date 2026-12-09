import { useEffect, useState } from 'react';
import type { GpuMemory } from '../lmzh';

/** Graphics memory in use, read every 2 seconds while shown. */
export function useGpu(): GpuMemory {
  const [mem, setMem] = useState<GpuMemory>(null);
  useEffect(() => {
    let live = true;
    const read = () => window.lmzh.gpuMemory().then((m) => { if (live) setMem(m); });
    read();
    const t = setInterval(read, 2000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return mem;
}
