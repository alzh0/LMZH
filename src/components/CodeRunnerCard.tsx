// Skills › Code runner (off by default): lets a model run short JavaScript in a sealed sandbox, after you
// allow it in the chat. The sandbox has no internet, no files and no access to LMZH.
import { useEffect, useState, type ReactElement } from 'react';
import type { CodeRunnerStatus } from '../lmzh';

type SwitchT = (p: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) => ReactElement;

export function CodeRunnerCard({ Switch }: { Switch: SwitchT }) {
  const [st, setSt] = useState<CodeRunnerStatus | null>(null);
  useEffect(() => { window.lmzh.code.status().then(setSt).catch(() => {}); }, []);
  if (!st) return null;
  return (
    <section className="card" id="code-runner-card">
      <div className="row">
        <div>
          <div className="row-title">Code runner</div>
          <div className="row-sub">{st.on
            ? `On. Models may ask to run short JavaScript to calculate or check something. Each chat asks you first (Allow once / Always allow in this chat / Don't allow). It runs in a sealed sandbox (QuickJS in WebAssembly): no internet, no files, at most ${st.limits.seconds} seconds and ${st.limits.memoryMB} MB.`
            : 'Off. Turn it on to let models run short JavaScript in a sealed sandbox, after asking you in the chat.'}</div>
        </div>
        <Switch on={st.on} label="Code runner" onChange={async (v) => setSt(await window.lmzh.code.set(v))} />
      </div>
    </section>
  );
}
