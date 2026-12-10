// The Colibri section: giant MoE models that do not fit in graphics memory and
// RAM together, run by the Colibri engine with their cold experts read from the NVMe drive.
// Starting one here unloads the llama.cpp model; the chat then talks to Colibri.
import { useCallback, useEffect, useState } from 'react';
import type { ColibriInfo, ColibriModel, EngineState } from '../lmzh';
import { Select } from '../components/Select';
import './colibri.css';
import { COLIBRI_FILES_NOTE } from '../models/fileNote';

const CONTEXTS = [4096, 8192, 16384, 32768];

const gbOf = (b: unknown) => (typeof b === 'number' ? `${(b / 1024 ** 3).toFixed(1)} GB` : '?');

/** Colibri's plan (coli plan --json) in plain words: where the model's parts will live. */
function PlanView({ plan }: { plan: unknown }) {
  if (!plan || typeof plan !== 'object') return null;
  const p = plan as any;
  const t = p.tiers ?? {};
  const rows: [string, string][] = [
    ['Model size', gbOf(p.model?.model_bytes)],
    ['Graphics card (busiest experts)', gbOf(t.vram?.hot_expert_bytes)],
    ['Memory (the rest of the model and warm experts)', `${gbOf(t.ram?.budget_bytes)}, of which experts ${gbOf(t.ram?.warm_expert_bytes)}`],
    ['Read from the drive when needed', gbOf(t.disk?.cold_expert_bytes)],
    ['Experts found in memory (expected)', typeof p.projected_hit_rate === 'number' ? `${Math.round(p.projected_hit_rate * 100)}%` : '?'],
    ['Slowest part', String(p.expected_bottleneck ?? '?')],
    ['Free memory needed to start', `about ${gbOf(((p.model?.dense_bytes ?? 0) + (t.ram?.runtime_bytes ?? 0) + (p.model?.per_cap_bytes ?? 0)) / 0.88)}, ${gbOf(p.memory?.available_bytes)} free now`],
  ];
  return (
    <dl className="colibri-plan">
      {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

function ModelRow({ m, engine, ctx, onChanged, onModels }: { m: ColibriModel; engine: EngineState; ctx: number; onChanged: () => void; onModels?: () => void }) {
  const [busy, setBusy] = useState('');
  const [out, setOut] = useState('');
  const [network, setNetwork] = useState(false); // the file is in a network or shared folder
  const [copied, setCopied] = useState('');
  const [plan, setPlan] = useState<unknown>(null);
  const running = engine.backend === 'colibri' && engine.file === m.path;
  const loading = running && engine.status === 'loading';
  const ready = running && engine.status === 'ready';

  const fail = (e: unknown) => setOut(String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  const doImport = async () => {
    setBusy('Preparing…');
    try {
      const r = await window.lmzh.colibri.importGguf(m.path);
      setNetwork(!!r.network);
      setOut(r.code === 0 ? '' : r.out.slice(-1500) || 'Prepare did not finish, and Colibri gave no reason.');
      if (r.code === 0) onChanged();
    } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doCopy = async () => {
    setBusy('Copying to this PC…');
    const off = window.lmzh.colibri.onCopyProgress((p) => setBusy(`Copying to this PC: ${(p.done / 1e9).toFixed(1)} of ${(p.total / 1e9).toFixed(1)} GB…`));
    try {
      const r = await window.lmzh.colibri.copyLocal(m.path);
      if (r.copied) {
        setOut(''); setNetwork(false);
        setCopied(`Copied to ${r.folder}. That folder is now the Colibri folder and one of your model folders: prepare the copy below, or open it on the Models page.`);
        onChanged();
      }
    } catch (e) { fail(e); } finally { off(); setBusy(''); }
  };
  const doTune = async () => {
    setBusy('Measuring this PC with the model to find its fastest safe settings. This takes several minutes…');
    try {
      const r = await window.lmzh.colibri.tune(m.path, ctx);
      setOut(r.code === 0 ? 'Saved: Colibri uses these settings from the next start.' : r.out.slice(-1500));
    } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doPlan = async () => {
    setBusy('Planning…');
    try {
      const r = await window.lmzh.colibri.plan(m.path, ctx);
      setPlan(r.plan);
      setOut(r.plan ? '' : r.text);
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  return (
    <div className={`model-row ${ready ? 'is-loaded' : ''}`}>
      <div className="model-main">
        <div className="model-name"><span className="title">{m.name}</span></div>
        <div className="chips">
          <span className={`chip ${m.supported === false ? 'warn' : ''}`}>{m.kind === 'model' ? 'Ready for Colibri' : m.supported === false ? 'Colibri cannot run this one' : 'GGUF, not prepared yet'}</span>
        </div>
        <div className="model-actions">
          {m.kind === 'gguf' && m.supported !== false && <button className="btn primary" disabled={!!busy} onClick={doImport}>Prepare</button>}
          {m.kind === 'gguf' && m.supported === false && onModels && <button className="btn" onClick={onModels}>Open the Models page</button>}
          {m.kind === 'model' && <button className="btn" disabled={!!busy} onClick={doPlan}>Plan</button>}
          {m.kind === 'model' && !running && <button className="btn" disabled={!!busy} onClick={doTune} title="Measure and save the fastest safe settings for this PC">Tune</button>}
          {m.kind === 'model' && (ready || loading
            ? <button className="btn" onClick={() => window.lmzh.colibri.stop()}>{loading ? 'Cancel' : 'Stop'}</button>
            : <button className="btn primary" disabled={!!busy} onClick={() => window.lmzh.colibri.start(m.path, ctx)}>Start</button>)}
        </div>
      </div>
      <div className="model-path" title={m.path}>{m.path}</div>
      {m.kind === 'gguf' && m.supported === false && (
        <div className="note">Colibri cannot run this model: its design ({m.arch}) is not one Colibri knows. Colibri runs giant mixture-of-experts models such as Qwen 3.5 and 3.8 MoE, Qwen3-Coder, DeepSeek V4, GLM 5, MiMo and OLMoE. Open it on the Models page instead.</div>
      )}
      {busy && <div className="note">{busy}</div>}
      {loading && <div className="note">Starting Colibri: mapping the model and warming the expert cache. A giant model can take a few minutes.</div>}
      {ready && <div className="note plan-note">Running. Open a new chat to talk to it.</div>}
      {running && engine.status === 'error' && <div className="note error">{engine.error}</div>}
      <PlanView plan={plan} />
      {plan && engine.backend !== 'colibri' && engine.status === 'ready' ? (
        <div className="note">A model is loaded on the Models screen now, so this plan counts only the memory it leaves. Start unloads it first, and Colibri then has more room.</div>
      ) : null}
      {out && (network
        ? (
          <div className="note error colibri-network" role="alert">
            <span>{out}</span>
            <span className="row-sub">Smaller models (most under about 40 GB) run much faster on the Models page: add this folder there to use the model as it is.</span>
            <span className="row-actions">
              <button className="btn primary" disabled={!!busy} onClick={doCopy}>Copy to this PC…</button>
              {onModels && <button className="btn" onClick={onModels}>Open the Models page</button>}
            </span>
          </div>
        )
        : <pre className="colibri-out">{out}</pre>)}
      {copied && <div className="note plan-note">{copied}</div>}
    </div>
  );
}

export function ColibriScreen({ engine, onModels }: { engine: EngineState; onModels?: () => void }) {
  const [info, setInfo] = useState<ColibriInfo | null>(null);
  const [ctx, setCtx] = useState(8192);
  const refresh = useCallback(async () => setInfo(await window.lmzh.colibri.info()), []);
  useEffect(() => { refresh(); }, [refresh]);
  if (!info) return <div className="page wide"><p className="row-sub">Loading…</p></div>;

  return (
    <div className="page wide colibri-page">
      <div className="page-head">
        <h2>Colibri</h2>
        <button className="btn" onClick={refresh}>Look again</button>
      </div>
      <section className="card">
        <div className="row-sub">
          For giant models that are bigger than your graphics card and memory together. Colibri keeps the
          busiest experts on the graphics card, others in memory, and reads the rest from your NVMe drive
          as it writes, so a giant model runs at a usable speed.
        </div>
        <div className="row">
          <div><div className="row-title">Engine</div>
            <div className="row-sub">{info.installed ? `Colibri ${info.version} with the NVIDIA add-on` : 'Not installed (bin/colibri)'}</div></div>
        </div>
        <div className="row">
          <div><div className="row-title">Models folder</div><div className="row-sub mono">{info.folder || 'Not chosen yet'}</div>
            <div className="row-sub">{COLIBRI_FILES_NOTE}</div></div>
          <button className="btn" onClick={async () => { await window.lmzh.colibri.pickFolder(); refresh(); }}>Choose…</button>
        </div>
        <div className="row">
          <div><div className="row-title">Context length</div><div className="row-sub">How much of the chat it keeps in mind</div></div>
          <Select label="Context length" value={ctx} onChange={setCtx} className="narrow"
            options={CONTEXTS.map((c) => ({ value: c, label: `${c / 1024}k tokens` }))} />
        </div>
      </section>

      <section className="card list-card">
        {info.models.length === 0 && <p className="row-sub">No models in the folder yet.</p>}
        {info.models.map((m) => <ModelRow key={m.path} m={m} engine={engine} ctx={ctx} onChanged={refresh} onModels={onModels} />)}
      </section>

      <p className="colibri-credit">
        Colibri is open source by JustVugg and contributors, under the Apache License 2.0
        (bin/colibri/LICENSE). LMZH runs it on this PC only.
      </p>
    </div>
  );
}
