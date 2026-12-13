import { useEffect, useState } from 'react';
import type { EngineState, LoadSettings, MemoryPlan, ModelEntry, SpeedHelper, ImagesStatus } from '../lmzh';
import type { ModelsApi } from './useModels';
import { useGpu } from './useGpu';
import { gb, gbFromMB, splitEstimate } from './vram';
import { Select } from '../components/Select';
import { FitBadge, FitCheckCard, fitSentence, MaxContextChip, maxContextText, ToolsBadge } from './FitBadge';
import { SpillOffer, SpillRow } from './SpillSwitch';
import { PowerCard } from './PowerCard';
import { EngineCard } from './EngineCard';
import { useExtras } from './useExtras';
import type { ExtraModel } from '../lmzh';
import { MODEL_FILES_NOTE } from './fileNote';
import { DeleteDialog, ModelFooter, ModelMenu, ModelPanel, ModelTable, ModelToolbar, type ModelDefaultsApi } from './ModelLibrary';
import { filterModels, kindsOf, pinnedFirst, shownName, totals, type Kind } from './library';
import type { PrefsApi } from '../prefs';
import type { ChatSettings } from '../chat/sampling';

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
  const extras = useExtras();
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
          {engine.status === 'ready' && <>Loaded: <b>{engine.model}</b>{extras.filter((x) => x.status === 'ready').length > 0 && <> + {extras.filter((x) => x.status === 'ready').map((x) => x.name).join(', ')}</>}</>}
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

function ModelRow({ m, engine, api, totalMB, freeRamMB, extras, menu, name }: { m: ModelEntry; engine: EngineState; api: ModelsApi; totalMB: number; freeRamMB: number; extras: ExtraModel[]; menu: React.ReactNode; name: string }) {
  const [open, setOpen] = useState(false);
  const [extraErr, setExtraErr] = useState('');
  const extra = extras.find((x) => x.file === m.file);
  const alsoLoad = async () => {
    setExtraErr('');
    const r = await window.lmzh.slots.load(m.file).catch((e: unknown) => ({ status: 'error', error: String((e as Error).message || e) }));
    if (r.status !== 'ready') setExtraErr(`Could not keep it loaded too: ${r.error || 'it did not load'}`);
  };
  const isThis = engine.file === m.file;
  const loaded = isThis && engine.status === 'ready';
  const loading = isThis && engine.status === 'loading';
  const failed = isThis && engine.status === 'error';
  const risky = isThis && engine.status === 'risky' && !!engine.risk;
  const maxLayers = (m.info?.layers ?? 98) + 1;
  const moe = (m.info?.experts ?? 0) > 0;
  const L = m.load;
  const set = (patch: Partial<LoadSettings>) => api.setLoad(m.file, { ...L, ...patch });
  const used = engine.load;
  const changed = loaded && !!used && (['mode', 'gpuLayers', 'cpuMoe', 'context', 'kvCache', 'flashAttn', 'draft'] as const)
    .some((k) => used[k] !== L[k]);

  return (
    <div className={`model-row ${loaded ? 'is-loaded' : ''}`}>
      <div className="model-main">
        <button className="model-name" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          <span className="title">{name}</span>
        </button>
        <div className="chips">
          {m.info?.sizeLabel && <span className="chip">{m.info.sizeLabel}</span>}
          {m.quant && <span className="chip">{m.quant}</span>}
          {moe && <span className="chip" title="Mixture of experts: only a few experts work on each word">MoE</span>}
          {L.draft && <span className="chip draft-chip" data-tip={`Draft model: ${draftName(m, L.draft)}`} data-tip-pos="below-end">Draft</span>}
          {m.unsupported && <span className="chip warn-chip" data-tip={m.unsupported} data-tip-pos="below-end">Format not supported yet</span>}
          {m.vision && <span className="chip vision-chip" data-tip={`Sees pictures: its picture add-on (${m.vision.split(/[\\/]/).pop()}) is in the same folder`} data-tip-pos="below-end">Sees pictures</span>}
          <span className="chip plain">{gb(m.size)}</span>
          <FitBadge fit={m.fit} />
          <MaxContextChip fit={m.fit} />
          <ToolsBadge t={m.tools} />
        </div>
        <div className="model-actions">
          {loaded && changed && <button className="btn" onClick={() => window.lmzh.loadModel(m.file)}>Reload</button>}
          {extra ? (
            <>
              {extra.status === 'ready' && <button className="btn" onClick={() => window.lmzh.loadModel(m.file)} data-tip="Make it the model chats use (instant: it is already loaded)" data-tip-pos="below-end">Use for chat</button>}
              <button className="btn" onClick={() => window.lmzh.slots.unload(m.file)}>{extra.status === 'loading' ? 'Cancel' : 'Unload'}</button>
            </>
          ) : loaded || loading
            ? <button className="btn" onClick={() => window.lmzh.unloadModel()}>{loading ? 'Cancel' : 'Unload'}</button>
            : (
              <>
                {engine.status === 'ready' && <button className="btn" onClick={alsoLoad} data-tip="Keep it loaded next to the model in use, so switching is instant (needs room in graphics memory for both)" data-tip-pos="below-end">Also load</button>}
                <button className="btn" onClick={() => window.lmzh.loadModel(m.file)}>Load</button>
              </>
            )}
          {menu}
        </div>
      </div>
      <div className="model-path" title={m.file}>{m.file}</div>
      {!L.draft && (m.drafts?.length ?? 0) > 0 && !open && (
        <div className="note draft-tip">{m.draftInfo?.[0]?.type && m.draftInfo[0].type !== 'draft-simple' ? 'A speed-up helper made for this model can make it write faster' : 'A draft model can make it write faster'}: {draftName(m, m.drafts![0])}. <button className="link-btn" onClick={() => set({ draft: m.drafts![0] })}>Use it</button></div>
      )}
      {extra && <div className="note extra-note">{extra.status === 'loading' ? 'Loading alongside the model in use…' : extra.status === 'ready' ? `Loaded alongside the model in use${extra.context ? ` (context ${extra.context})` : ''}. The local server answers with it when asked by name.` : extra.error}</div>}
      {extraErr && <div className="note error" role="alert">{extraErr}</div>}
      {m.unsupported && !failed && <div className="note warn unsupported-note">{m.unsupported}</div>}
      {failed && !engine.needsSpill && <div className="note error" role="alert">{engine.error}</div>}
      {failed && engine.needsSpill && <SpillOffer onChanged={() => { api.refresh(); window.lmzh.loadModel(m.file); }} text={engine.error} />}
      {!isThis && m.fit?.needsSpill && <SpillOffer onChanged={api.refresh} text="Too big for your graphics memory alone." />}
      {loaded && !!engine.contextLowered && <div className="note">Context lowered to {ctxLabel(engine.contextLowered)} tokens so the model fits in graphics memory. Turn on "Allow spilling to RAM" for a longer one (slower).</div>}
      {risky && <RiskNote engine={engine} />}
      {loaded && engine.plan && <div className="note plan-note">{planText(engine.plan, maxLayers)}</div>}
      {open && <LoadForm m={m} engine={engine} api={api} totalMB={totalMB} freeRamMB={freeRamMB} />}
    </div>
  );
}

/** A model's load settings (its row on the Models page, and the Load tab of its side panel). */
export function LoadForm({ m, engine, api, totalMB, freeRamMB }: { m: ModelEntry; engine: EngineState; api: ModelsApi; totalMB: number; freeRamMB: number }) {
  const maxLayers = (m.info?.layers ?? 98) + 1;
  const trained = m.info?.trainedContext || 4096;
  const moe = (m.info?.experts ?? 0) > 0;
  const L = m.load;
  const set = (patch: Partial<LoadSettings>) => api.setLoad(m.file, { ...L, ...patch });
  const split = splitEstimate(m, L, totalMB);
  const ramRisk = freeRamMB > 0 && split.system > (freeRamMB - 2048) * 1024 * 1024;
  const tooBig = L.mode === 'manual' && totalMB > 0 && split.card > (totalMB - 300) * 1024 * 1024;
  const loaded = engine.file === m.file && engine.status === 'ready';
  const used = engine.load;
  const changed = loaded && !!used && (['mode', 'gpuLayers', 'cpuMoe', 'context', 'kvCache', 'flashAttn', 'draft'] as const)
    .some((k) => used[k] !== L[k]);
  return (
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
        {(m.drafts?.length ?? 0) > 0 && (
          <div className="setting" id={`draft-${m.file}`}>
            <span className="setting-name">Draft model <span className="faint">a small model of the same family guesses ahead; this one checks the guesses. The same answers, often 1.5 to 2 times faster, using a little more graphics memory</span></span>
            <Select label="Draft model" value={L.draft ?? ''} onChange={(v) => set({ draft: v })}
              options={[{ value: '', label: 'None' }, ...(m.drafts ?? []).map((f) => ({ value: f, label: draftName(m, f) }))]} />
          </div>
        )}
        <div className="setting">
          <span className="setting-name">Flash attention <span className="faint">a faster, leaner way to read the chat; always on with compact memory</span></span>
          <Select label="Flash attention" value={L.kvCache !== 'f16' ? 'on' : L.flashAttn} disabled={L.kvCache !== 'f16'}
            onChange={(v) => set({ flashAttn: v })}
            options={[{ value: 'auto', label: 'Automatic' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
        </div>
        {m.fit && <div className="estimate fit-line">{fitSentence(m.fit)}</div>}
        {m.fit && maxContextText(m.fit) && <div className="estimate max-ctx">{maxContextText(m.fit)} with {KV_LABELS[L.kvCache].toLowerCase()} conversation memory.{L.kvCache === 'f16' ? ' Compact memory fits about twice as much, with a very small quality cost.' : ''}</div>}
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
  );
}

/** A draft's name for the model's Draft model list: its own name, else its file name. */
function draftName(m: ModelEntry, file: string) {
  return m.draftInfo?.find((d) => d.file === file)?.name ?? file.split(/[\\/]/).pop() ?? file;
}

/**
 * Speed-up helpers found in the model folders (DFlash, EAGLE-3 drafts). They are not chat models, so
 * they are listed here instead of with the models, with the model each one speeds up.
 */
function HelpersCard({ models }: { models: ModelEntry[] }) {
  const [helpers, setHelpers] = useState<SpeedHelper[]>([]);
  useEffect(() => { window.lmzh.listHelpers().then(setHelpers).catch(() => setHelpers([])); }, [models]);
  if (!helpers.length) return null;
  return (
    <>
      <h3 className="sub-head">Speed-up helpers</h3>
      <section className="card helpers-card">
        <div className="row"><div className="row-sub">These files are drafts made for one model each (speculative decoding). They are not chat models: choose one as the Draft model of the model it was made for.</div></div>
        {helpers.map((h) => (
          <div className="row" key={h.file}>
            <div>
              <div className="row-title">{h.name} <span className="faint">{gb(h.size)}</span></div>
              <div className="row-sub">{h.for.length ? `Speeds up ${h.for.join(', ')}` : 'The model it was made for is not in your model folders. Add that model to use this helper.'}</div>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

const PIC_FIT: Record<string, string> = { fits: 'Fits on your graphics card', partly: 'Partly in system memory (a little slower)', slow: 'Processor only (slow)', no: 'Too big for this PC' };

/** Picture models (Images, beta) found in the model folders: one row per kit (model, text reader and VAE together). */
function PictureModelsCard({ models, onOpenImages }: { models: ModelEntry[]; onOpenImages?: () => void }) {
  const [kits, setKits] = useState<ImagesStatus['kits']>([]);
  useEffect(() => { window.lmzh.images.status().then((s) => setKits(s.kits)).catch(() => setKits([])); }, [models]);
  if (!kits.length) return null;
  return (
    <>
      <h3 className="sub-head">Picture models <span className="beta-tag">Beta</span></h3>
      <section className="card picture-models-card">
        {kits.map((k) => (
          <div className="row" key={k.id}>
            <div className="grow">
              <div className="row-title">{k.label} <span className="faint">{gb(k.size)}</span> {!k.license.commercial && <span className="nc-badge">Non-commercial</span>}</div>
              <div className="row-sub">{k.missing.length ? `Needs its ${k.missing.join(' and ')} in the same folder.` : `${k.name} with its ${k.family === 'sdxl' ? 'VAE' : 'text reader and VAE'}`} · {k.license.name}: {k.license.summary}{k.fit ? ` · ${PIC_FIT[k.fit.level]}` : ''}</div>
              <div className="row-sub mono">{k.folder}</div>
            </div>
            {!k.missing.length && <button className="btn" onClick={onOpenImages}>Make pictures</button>}
          </div>
        ))}
      </section>
    </>
  );
}

type Props = {
  engine: EngineState; api: ModelsApi; onPrivacy?: () => void;
  prefs: PrefsApi; defaults: ModelDefaultsApi; usual: ChatSettings;
  /** Loads the model if needed and opens a new chat (its chat defaults apply). */
  onNewChat: (file: string) => void;
  /** Opens Images (picture models). */
  onOpenImages?: () => void;
};

export function ModelsScreen({ engine, api, onPrivacy, prefs, defaults, usual, onNewChat, onOpenImages }: Props) {
  const extras = useExtras();
  const mem = useGpu();
  const ram = useSystemMemory();
  const lib = prefs.prefs.modelLib;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [panel, setPanel] = useState<{ file: string; tab: 'info' | 'load' | 'chat' } | null>(null);
  const [deleting, setDeleting] = useState<ModelEntry | null>(null);
  const ordered = pinnedFirst(api.models, lib.pinned);
  const shown = filterModels(ordered, query, kind);
  const counts = { chat: 0, embeddings: 0, draft: 0, vision: 0 } as Record<Kind, number>;
  for (const m of api.models) for (const k of kindsOf(m, api.models)) counts[k]++;
  const sum = totals(api.models);
  const setPin = (file: string, on: boolean) => prefs.set({ modelLib: { ...lib, pinned: on ? [...lib.pinned.filter((f) => f !== file), file] : lib.pinned.filter((f) => f !== file) } });
  const menu = (m: ModelEntry) => (
    <ModelMenu m={m} pinned={lib.pinned.includes(m.file)} onPin={(on) => setPin(m.file, on)}
      onDetails={() => setPanel({ file: m.file, tab: 'info' })} onNewChat={() => onNewChat(m.file)} onDelete={() => setDeleting(m)} />
  );
  const open = panel ? api.models.find((m) => m.file === panel.file) : undefined;
  return (
    <div className="models-wrap">
    <div className="models-scroll">
    <div className="page wide">
      <div className="page-head">
        <h2>Models</h2>
        <button className="btn" onClick={api.refresh}>{api.scanning ? 'Looking…' : 'Look again'}</button>
      </div>
      <MemoryCard engine={engine} />
      <EngineCard onPrivacy={onPrivacy} onChanged={api.refresh} />
      <section className="card"><SpillRow onChanged={api.refresh} /></section>
      <PowerCard />
      <FitCheckCard />

      {api.models.length > 0 && <ModelToolbar view={lib.view} onView={(view) => prefs.set({ modelLib: { ...lib, view } })}
        query={query} onQuery={setQuery} kind={kind} onKind={setKind} counts={counts} />}
      {lib.view === 'table' && api.models.length > 0 ? (
        <section className="card table-card">
          <ModelTable list={shown} all={api.models} engine={engine} fileNames={lib.fileNames} pinned={lib.pinned} menu={menu}
            current={panel?.file ?? null} onOpen={(m) => setPanel({ file: m.file, tab: panel?.tab ?? 'info' })} />
          <ModelFooter count={sum.count} bytes={sum.bytes} folders={api.folders.length} shown={shown.length} />
        </section>
      ) : (
        <section className="card list-card">
          {api.models.length === 0 && (api.scanning
            ? <div className="empty-state">Looking for models…</div>
            : <div className="empty-state"><strong>No models found yet</strong>Add the folder where you keep your models below. {MODEL_FILES_NOTE}</div>)}
          {api.models.length > 0 && shown.length === 0 && <div className="empty-state">No models match.</div>}
          {shown.map((m) => <ModelRow key={m.file} m={m} engine={engine} api={api} totalMB={mem?.totalMB ?? 0} freeRamMB={ram?.freeMB ?? 0} extras={extras}
            menu={menu(m)} name={shownName(m, lib.fileNames)} />)}
          {api.models.length > 0 && <ModelFooter count={sum.count} bytes={sum.bytes} folders={api.folders.length} shown={shown.length} />}
        </section>
      )}

      <HelpersCard models={api.models} />
      <PictureModelsCard models={api.models} onOpenImages={onOpenImages} />

      <h3 className="sub-head">Model folders</h3>
      <section className="card">
        {api.folders.map((f) => (
          <div className="row" key={f}>
            <div className="row-sub mono">{f}</div>
            <button className="btn" onClick={() => api.removeFolder(f)} title="LMZH stops looking here. Your files are not touched.">Forget</button>
          </div>
        ))}
        <div className="row"><div className="row-sub">{MODEL_FILES_NOTE} LMZH only reads these folders. It never moves or deletes your files, except a model you move to the Recycle Bin from its … menu.</div>
          <button className="btn" onClick={api.addFolder}>Add folder</button></div>
      </section>
    </div>
    </div>
    {open && panel && <ModelPanel m={open} all={api.models} engine={engine} api={api} tab={panel.tab} onTab={(tab) => setPanel({ ...panel, tab })}
      onClose={() => setPanel(null)} onNewChat={() => onNewChat(open.file)} defaults={defaults} usual={usual}
      totalMB={mem?.totalMB ?? 0} freeRamMB={ram?.freeMB ?? 0} fileNames={lib.fileNames} />}
    {deleting && <DeleteDialog m={deleting} engine={engine} onCancel={() => setDeleting(null)}
      onDone={() => { setDeleting(null); if (panel?.file === deleting.file) setPanel(null); setPin(deleting.file, false); api.refresh(); }} />}
    </div>
  );
}
