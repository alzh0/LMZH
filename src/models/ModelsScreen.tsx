import { useEffect, useState } from 'react';
import type { EngineState, LoadSettings, MemoryPlan, ModelEntry } from '../lmzh';
import type { ModelsApi } from './useModels';
import { useGpu } from './useGpu';
import { gb, gbFromMB, splitEstimate } from './vram';
import { Select } from '../components/Select';
import { FitBadge, FitCheckCard, fitSentence } from './FitBadge';
import { PowerCard } from './PowerCard';
import { MODEL_FILES_NOTE } from './fileNote';

const CONTEXTS = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144];
const ctxLabel = (n: number) => (n >= 1024 ? `${n / 1024}k` : String(n));

function useSystemMemory() {
  const [mem, setMem] = useState<{ totalMB: number; freeMB: number } | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => window.lmzh.systemMemory().then((m) => { if (live) setMem(m); });
    read();
    const t = setInterval(read, 2000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return mem;
}

/** In plain words: where the loaded model sits. */
export function planText(plan: MemoryPlan, layers: number): string {
  const all = plan.gpuLayers < 0 || plan.gpuLayers >= layers;
  const where = all ? `All ${layers} layers on the graphics card` : `${plan.gpuLayers} of ${layers} layers on the graphics card, the rest in system memory`;
  const experts = plan.splitLayers > 0 ? `; the experts of ${plan.splitLayers} layers in system memory` : '';
  return `${where}${experts}. About ${gbFromMB(plan.gpuMB)} on the card, ${gbFromMB(plan.hostMB)} in system memory.`;
}

function MemoryCard({ engine }: { engine: EngineState }) {
  const mem = useGpu();
  const ram = useSystemMemory();
  const pct = mem ? Math.min(100, (mem.usedMB / mem.totalMB) * 100) : 0;
  const ramUsed = ram ? ram.totalMB - ram.freeMB : 0;
  const ramPct = ram ? Math.min(100, (ramUsed / ram.totalMB) * 100) : 0;
  return (
    <section className="card gpu-card">
      <div className="row">
        <div>
          <div className="row-title">Graphics memory</div>
          <div className="row-sub">{mem ? `${gbFromMB(mem.usedMB)} of ${gbFromMB(mem.totalMB)} in use · ${mem.name}` : 'Reading…'}</div>
        </div>
        <div className="loaded-now">
          {engine.status === 'ready' && <>Loaded: <b>{engine.model}</b></>}
          {engine.status === 'loading' && <>{engine.phase === 'planning' ? 'Planning memory for' : 'Loading'} <b>{engine.model}</b>…</>}
          {(engine.status === 'idle' || engine.status === 'error' || engine.status === 'risky') && 'No model loaded'}
        </div>
      </div>
      <div className="meter"><div style={{ width: `${pct}%` }} /></div>
      <div className="row ram-row">
        <div>
          <div className="row-title">System memory</div>
          <div className="row-sub">{ram ? `${gbFromMB(ramUsed)} of ${gbFromMB(ram.totalMB)} in use · ${gbFromMB(ram.freeMB)} free` : 'Reading…'}</div>
        </div>
      </div>
      <div className={`meter ${ramPct > 90 ? 'hot' : ''}`}><div style={{ width: `${ramPct}%` }} /></div>
    </section>
  );
}

function RiskNote({ engine }: { engine: EngineState }) {
  const r = engine.risk!;
  return (
    <div className="risk">
      <div className="risk-title">This could freeze your PC</div>
      <div className="risk-text">
        {engine.model} needs about {gbFromMB(r.needMB)} of system memory, but only {gbFromMB(r.freeMB)} is free.
        Windows would have to keep swapping it from the disk, so the PC can become very slow or stop
        responding for a while. Close other programs first, or choose a shorter context or the compact
        conversation memory.
      </div>
      <div className="risk-actions">
        <button className="btn" onClick={() => window.lmzh.unloadModel()}>Cancel</button>
        <button className="btn danger" onClick={() => window.lmzh.loadModel(engine.file, true)}>Load anyway</button>
      </div>
    </div>
  );
}

const KV_LABELS: Record<LoadSettings['kvCache'], string> = { f16: 'Full (16-bit)', q8_0: 'Compact (8-bit)', q4_0: 'Smallest (4-bit)' };

function ModelRow({ m, engine, api, totalMB, freeRamMB }: { m: ModelEntry; engine: EngineState; api: ModelsApi; totalMB: number; freeRamMB: number }) {
  const [open, setOpen] = useState(false);
  const isThis = engine.file === m.file;
  const loaded = isThis && engine.status === 'ready';
  const loading = isThis && engine.status === 'loading';
  const failed = isThis && engine.status === 'error';
  const risky = isThis && engine.status === 'risky' && !!engine.risk;
  const maxLayers = (m.info?.layers ?? 98) + 1;
  const trained = m.info?.trainedContext || 4096;
  const moe = (m.info?.experts ?? 0) > 0;
  const L = m.load;
  const set = (patch: Partial<LoadSettings>) => api.setLoad(m.file, { ...L, ...patch });
  const split = splitEstimate(m, L, totalMB);
  const ramRisk = freeRamMB > 0 && split.system > (freeRamMB - 2048) * 1024 * 1024;
  const tooBig = L.mode === 'manual' && totalMB > 0 && split.card > (totalMB - 300) * 1024 * 1024;
  const used = engine.load;
  const changed = loaded && !!used && (['mode', 'gpuLayers', 'cpuMoe', 'context', 'kvCache', 'flashAttn'] as const)
    .some((k) => used[k] !== L[k]);

  return (
    <div className={`model-row ${loaded ? 'is-loaded' : ''}`}>
      <div className="model-main">
        <button className="model-name" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          <span className="title">{m.name}</span>
        </button>
        <div className="chips">
          {m.info?.sizeLabel && <span className="chip">{m.info.sizeLabel}</span>}
          {m.quant && <span className="chip">{m.quant}</span>}
          {moe && <span className="chip" title="Mixture of experts: only a few experts work on each word">MoE</span>}
          <span className="chip plain">{gb(m.size)}</span>
          <FitBadge fit={m.fit} />
        </div>
        <div className="model-actions">
          {loaded && changed && <button className="btn" onClick={() => window.lmzh.loadModel(m.file)}>Reload</button>}
          {loaded || loading
            ? <button className="btn" onClick={() => window.lmzh.unloadModel()}>{loading ? 'Cancel' : 'Unload'}</button>
            : <button className="btn" onClick={() => window.lmzh.loadModel(m.file)}>Load</button>}
        </div>
      </div>
      <div className="model-path" title={m.file}>{m.file}</div>
      {failed && <div className="note error" role="alert">{engine.error}</div>}
      {risky && <RiskNote engine={engine} />}
      {loaded && engine.plan && <div className="note plan-note">{planText(engine.plan, maxLayers)}</div>}
      {open && (
        <div className="load-settings">
          <div className="setting">
            <span className="setting-name">Memory plan <span className="faint">automatic fits as much as it can on the graphics card, the rest in system memory</span></span>
            <Select label="Memory plan" value={L.mode} onChange={(v) => set({ mode: v })}
              options={[{ value: 'auto', label: 'Automatic (recommended)' }, { value: 'manual', label: 'Manual: I choose' }]} />
          </div>
          {L.mode === 'manual' && (
            <label className="setting">
              <span className="setting-name">GPU layers <span className="faint">how much of the model runs on the graphics card</span></span>
              <span className="slider-row">
                <input type="range" min={0} max={maxLayers} value={L.gpuLayers} onChange={(e) => set({ gpuLayers: Number(e.target.value) })} />
                <span className="value">{L.gpuLayers >= maxLayers ? `All ${maxLayers}` : `${L.gpuLayers} of ${maxLayers}`}</span>
              </span>
            </label>
          )}
          {L.mode === 'manual' && moe && (
            <label className="setting">
              <span className="setting-name">Experts in system memory <span className="faint">keeps the experts of the first N layers off the card; the rest of each layer stays fast</span></span>
              <span className="slider-row">
                <input type="range" min={0} max={maxLayers} value={Math.min(L.cpuMoe, maxLayers)} onChange={(e) => set({ cpuMoe: Number(e.target.value) })} />
                <span className="value">{L.cpuMoe === 0 ? 'None' : L.cpuMoe >= maxLayers ? 'All' : `${L.cpuMoe} layers`}</span>
              </span>
            </label>
          )}
          <div className="setting">
            <span className="setting-name">Context length <span className="faint">how much of the chat it keeps in mind (trained up to {ctxLabel(trained)})</span></span>
            <Select label="Context length" value={L.context} onChange={(v) => set({ context: v })}
              options={CONTEXTS.filter((c) => c <= trained).map((c) => ({ value: c, label: `${ctxLabel(c)} tokens` }))} />
          </div>
          <div className="setting">
            <span className="setting-name">Conversation memory <span className="faint">compact uses about half the memory with almost no quality loss</span></span>
            <Select label="Conversation memory" value={L.kvCache} onChange={(v) => set({ kvCache: v })}
              options={(Object.keys(KV_LABELS) as LoadSettings['kvCache'][]).map((k) => ({ value: k, label: KV_LABELS[k] }))} />
          </div>
          <div className="setting">
            <span className="setting-name">Flash attention <span className="faint">a faster, leaner way to read the chat; always on with compact memory</span></span>
            <Select label="Flash attention" value={L.kvCache !== 'f16' ? 'on' : L.flashAttn} disabled={L.kvCache !== 'f16'}
              onChange={(v) => set({ flashAttn: v })}
              options={[{ value: 'auto', label: 'Automatic' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
          </div>
          {m.fit && <div className="estimate fit-line">{fitSentence(m.fit)}</div>}
          <div className={`estimate ${tooBig || ramRisk ? 'warn' : ''}`}>
            {L.mode === 'auto'
              ? <>About {gb(split.card)} on the graphics card{split.system > 0 ? ` and ${gb(split.system)} in system memory` : ''}. The exact plan is made when it loads.</>
              : <>Needs about {gb(split.card)} of graphics memory{totalMB ? ` (you have ${gbFromMB(totalMB)})` : ''}.</>}
            {split.system > 0 && ' Parts in system memory run slower.'}
            {tooBig && ' It may not fit: lower the GPU layers or the context length.'}
            {ramRisk && ' That is more system memory than is free: the PC could become very slow.'}
            {changed && ' Reload to use the new settings.'}
          </div>
        </div>
      )}
    </div>
  );
}

export function ModelsScreen({ engine, api }: { engine: EngineState; api: ModelsApi }) {
  const mem = useGpu();
  const ram = useSystemMemory();
  return (
    <div className="page wide">
      <div className="page-head">
        <h2>Models</h2>
        <button className="btn" onClick={api.refresh}>{api.scanning ? 'Looking…' : 'Look again'}</button>
      </div>
      <MemoryCard engine={engine} />
      <PowerCard />
      <FitCheckCard />

      <section className="card list-card">
        {api.models.length === 0 && (api.scanning
          ? <div className="empty-state">Looking for models…</div>
          : <div className="empty-state"><strong>No models found yet</strong>Add the folder where you keep your models below. {MODEL_FILES_NOTE}</div>)}
        {api.models.map((m) => <ModelRow key={m.file} m={m} engine={engine} api={api} totalMB={mem?.totalMB ?? 0} freeRamMB={ram?.freeMB ?? 0} />)}
      </section>

      <h3 className="sub-head">Model folders</h3>
      <section className="card">
        {api.folders.map((f) => (
          <div className="row" key={f}>
            <div className="row-sub mono">{f}</div>
            <button className="btn" onClick={() => api.removeFolder(f)} title="LMZH stops looking here. Your files are not touched.">Forget</button>
          </div>
        ))}
        <div className="row"><div className="row-sub">{MODEL_FILES_NOTE} LMZH only reads these folders. It never moves or deletes your files.</div>
          <button className="btn" onClick={api.addFolder}>Add folder</button></div>
      </section>
    </div>
  );
}
