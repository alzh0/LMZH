// The sidebar's processor and memory meter (Settings › Appearance, off by default): one small line,
// read from this PC every 2 seconds. It skips the graphics card reading to stay light.
import { useEffect, useState } from 'react';
import type { HwLive } from '../lmzh';

export function SideMeter() {
  const [v, setV] = useState<HwLive | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => window.lmzh.hw.live(false).then((x) => { if (live) setV(x); }).catch(() => {});
    read();
    const t = setInterval(read, 2000);
    return () => { live = false; clearInterval(t); };
  }, []);
  if (!v) return null;
  const ram = Math.round((v.ramUsedMB / v.ramTotalMB) * 100);
  return (
    <div className="side-meter" aria-label="Processor and memory use" title="Processor and system memory in use">
      <span>CPU {v.cpu ?? '…'}%</span>
      <span className="side-meter-bar" aria-hidden="true"><span style={{ width: `${v.cpu ?? 0}%` }} /></span>
      <span>RAM {(v.ramUsedMB / 1024).toFixed(1)}/{Math.round(v.ramTotalMB / 1024)} GB</span>
      <span className="side-meter-bar" aria-hidden="true"><span style={{ width: `${ram}%` }} /></span>
    </div>
  );
}
