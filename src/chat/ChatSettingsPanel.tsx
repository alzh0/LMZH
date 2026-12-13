import { usePrefsValue } from '../prefs';
import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, moreOptionsChanged, parsedSchema, STOP_LEN, STOP_MAX, type ChatSettings, type Overflow } from './sampling';
import { Select } from '../components/Select';
import { IconX } from '../components/Icons';
import { countTokens } from './tokens';
import type { EngineState } from '../lmzh';

type Props = {
  settings: ChatSettings;
  onChange: (s: ChatSettings) => void;
  onSaveDefault: (s: ChatSettings) => Promise<void>;
  onSavePreset: (name: string, s: ChatSettings, id?: string) => Promise<void>;
  /** The saved presets (for "Ask before saving a preset": a preset of the same name is replaced after asking). */
  presetList?: { id: string; name: string }[];
  onClose: () => void;
  /** The loaded model, to count the system prompt's tokens with its own tokenizer. */
  engine?: EngineState;
};

type NumKey = 'temperature' | 'topP' | 'topK' | 'repeatPenalty' | 'maxTokens' | 'minP' | 'presencePenalty' | 'thinkingBudget';
type Num = { key: NumKey; label: string; help: string; min: number; max: number; step: number; show?: (v: number) => string };

export const NUMBERS: Num[] = [
  { key: 'temperature', label: 'Temperature', help: 'Higher is more creative, lower is more focused. Thinking models can think in circles below about 0.3.', min: 0, max: 2, step: 0.05 },
  { key: 'topP', label: 'Top P', help: 'Only words that make up this share of the likely choices.', min: 0, max: 1, step: 0.01 },
  { key: 'topK', label: 'Top K', help: 'Only the K likeliest next words. 0 means no limit.', min: 0, max: 200, step: 1, show: (v) => (v === 0 ? 'Off' : String(v)) },
  { key: 'repeatPenalty', label: 'Repeat penalty', help: 'Above 1 makes it repeat itself less.', min: 0.8, max: 2, step: 0.01 },
  { key: 'maxTokens', label: 'Max reply length', help: 'Longest reply in tokens, thinking included. 0 means no limit.', min: 0, max: 32768, step: 128, show: (v) => (v === 0 ? 'No limit' : `${v} tokens`) },
];

/** The "More options" fold: less common settings, each at the engine's own default until changed. */
const MORE: Num[] = [
  { key: 'minP', label: 'Min P', help: 'Leaves out words less likely than this share of the likeliest word. 0 turns it off; 0.05 is the usual.', min: 0, max: 1, step: 0.01, show: (v) => (v === 0 ? 'Off' : String(v)) },
  { key: 'presencePenalty', label: 'Presence penalty', help: 'Above 0 nudges it towards new topics; below 0 lets it stay on one.', min: -2, max: 2, step: 0.05 },
  { key: 'thinkingBudget', label: 'Thinking limit', help: 'Longest thinking in tokens before it must answer (models that think). 0 means no limit.', min: 0, max: 16384, step: 256, show: (v) => (v === 0 ? 'No limit' : `${v} tokens`) },
];

const OVERFLOW: { value: Overflow; label: string; sub: string }[] = [
  { value: 'stop', label: 'Stop and say so', sub: 'The reply stops with a message (as before)' },
  { value: 'middle', label: 'Leave out the middle', sub: 'Keeps the first exchange and the newest messages' },
  { value: 'oldest', label: 'Leave out the oldest', sub: 'Keeps the newest messages' },
];

export function Slider({ n, v, onChange }: { n: Num; v: number; onChange: (v: number) => void }) {
  return (
    <label className="setting">
      <span className="setting-line">
        <span className="setting-name">{n.label}</span>
        <span className="value">{n.show ? n.show(v) : v}</span>
      </span>
      <input type="range" min={n.min} max={n.max} step={n.step} value={v} aria-label={n.label}
        onChange={(e) => onChange(Number(e.target.value))} />
      <span className="faint small">{n.help}</span>
    </label>
  );
}

/** A stop string as shown on its chip: line breaks and tabs made visible. */
const chipText = (s: string) => s.replace(/\n/g, '↵').replace(/\t/g, '⇥');

/** Stop strings: typed one at a time, each shown as a chip with an ×. "\n" types a line break. */
function StopChips({ list, onChange }: { list: string[]; onChange: (l: string[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    const v = text.replace(/\\n/g, '\n').replace(/\\t/g, '\t').slice(0, STOP_LEN);
    if (!v || list.includes(v) || list.length >= STOP_MAX) return;
    onChange([...list, v]);
    setText('');
  };
  return (
    <div className="setting">
      <span className="setting-name">Stop at</span>
      {list.length > 0 && (
        <div className="chips" aria-label="Stop strings">
          {list.map((s) => (
            <span className="chip" key={s}><span className="mono">{chipText(s)}</span>
              <button className="chip-x" onClick={() => onChange(list.filter((x) => x !== s))} aria-label={`Remove ${chipText(s)}`}><IconX /></button>
            </span>
          ))}
        </div>
      )}
      <input className="text-input" value={text} disabled={list.length >= STOP_MAX} aria-label="Add a stop string"
        placeholder={list.length >= STOP_MAX ? `Up to ${STOP_MAX}` : 'Type a word or sign, then Enter'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }}
        onBlur={add} />
      <span className="faint small">The reply ends where one of these appears. Type \n for a line break.</span>
    </div>
  );
}

/** Seed: empty means a new random start each time; a number repeats the same reply. */
function SeedBox({ seed, onChange }: { seed: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(seed >= 0 ? String(seed) : '');
  useEffect(() => setText(seed >= 0 ? String(seed) : ''), [seed]);
  return (
    <div className="setting">
      <span className="setting-name">Seed</span>
      <div className="seed-row">
        {/* Digits only, in Western numerals whatever Windows' language (a number box would draw Windows' own). */}
        <input className="text-input" type="text" inputMode="numeric" lang="en" dir="ltr" aria-label="Seed" placeholder="Random"
          value={text} onChange={(e) => {
            const d = e.target.value.replace(/[^0-9]/g, '').slice(0, 10);
            setText(d);
            const n = d ? Math.min(2147483647, Number(d)) : -1;
            onChange(n);
          }} />
        <button className="btn" disabled={seed < 0} onClick={() => onChange(-1)}>Random</button>
      </div>
      <span className="faint small">The same number, settings and message give the same reply again. Empty means a new reply each time.</span>
    </div>
  );
}

/** About how many tokens the system prompt uses, counted with the loaded model when there is one. */
function useTokenCount(text: string, engine?: EngineState) {
  const [count, setCount] = useState<{ n: number; exact: boolean } | null>(null);
  const live = engine?.status === 'ready' ? `${engine.port}` : '';
  useEffect(() => {
    if (!text.trim()) { setCount(null); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      const eng = engine ?? ({ status: 'idle' } as EngineState);
      countTokens(eng, text, ctrl.signal).then((c) => { if (!ctrl.signal.aborted) setCount(c); }).catch(() => {});
    }, 400);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [text, live]); // eslint-disable-line react-hooks/exhaustive-deps
  return count;
}

/** The right-hand panel with this chat's settings. */
export function ChatSettingsPanel({ settings, onChange, onSaveDefault, onSavePreset, onClose, engine, presetList = [] }: Props) {
  const [saved, setSaved] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  // Settings › General › Chat options › Ask before saving a preset (off: saved at once, as before).
  const ask = usePrefsValue().behave?.askPresetSave === true;
  const [confirming, setConfirming] = useState(false);
  const same = presetList.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const savePreset = async () => {
    if (!name.trim()) return;
    if (ask && !confirming) { setConfirming(true); return; }
    await onSavePreset(name.trim(), settings, ask && same ? same.id : undefined);
    setNaming(false); setName(''); setConfirming(false);
  };
  const set = (patch: Partial<ChatSettings>) => onChange({ ...settings, ...patch });
  const tokens = useTokenCount(settings.systemPrompt, engine);
  const changed = moreOptionsChanged(settings);

  return (
    <aside className="side-panel" aria-label="Chat settings">
      <div className="panel-head">
        <h3>Chat settings</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close chat settings" data-tip="Close" data-tip-pos="below-end"><IconX /></button>
      </div>

      <label className="setting">
        <span className="setting-name">System prompt</span>
        <span className="faint small">Instructions the model follows for this whole chat.</span>
        <textarea className="prompt-box" rows={5} value={settings.systemPrompt}
          placeholder="For example: You are a patient teacher. Explain simply."
          onChange={(e) => set({ systemPrompt: e.target.value })} />
        {tokens && <span className="faint small token-count" data-tip={tokens.exact ? 'Counted by the loaded model' : 'An estimate: load a model for the exact count'}>
          {tokens.exact ? '' : 'About '}{tokens.n.toLocaleString('en-GB')} {tokens.n === 1 ? 'token' : 'tokens'}
        </span>}
      </label>

      {NUMBERS.map((n) => <Slider key={n.key} n={n} v={settings[n.key]} onChange={(v) => set({ [n.key]: v } as Partial<ChatSettings>)} />)}

      <div className="setting">
        <span className="setting-name">Answer format <span className="faint">(advanced)</span></span>
        <Select label="Answer format" value={settings.answerFormat ?? 'text'} onChange={(v) => set({ answerFormat: v })}
          options={[{ value: 'text', label: 'Normal text' }, { value: 'json', label: 'JSON (any)' }, { value: 'schema', label: 'JSON following a schema' }]} />
        <span className="faint small">
          {(settings.answerFormat ?? 'text') === 'text'
            ? 'Choose JSON when other programs will read the answers.'
            : 'The model can only write valid JSON. Skills and tools are not offered meanwhile.'}
        </span>
        {settings.answerFormat === 'schema' && (
          <>
            <textarea className="prompt-box mono" rows={7} value={settings.jsonSchema ?? ''} spellCheck={false}
              placeholder={'{\n  "type": "object",\n  "properties": { "name": { "type": "string" }, "age": { "type": "integer" } },\n  "required": ["name", "age"]\n}'}
              onChange={(e) => set({ jsonSchema: e.target.value })} />
            <span className={`small ${settings.jsonSchema?.trim() && !parsedSchema(settings) ? 'error-text' : 'faint'}`}>
              {settings.jsonSchema?.trim() && !parsedSchema(settings) ? 'This is not valid JSON yet: any JSON is used until it is.' : 'A JSON Schema: the answer always matches it.'}
            </span>
          </>
        )}
      </div>

      <details className="fold panel-fold" open={changed > 0 ? true : undefined}>
        <summary><span>More options</span>{changed > 0 && <span className="fold-count">{changed} changed</span>}</summary>
        <div className="fold-inner">
        {MORE.map((n) => <Slider key={n.key} n={n} v={settings[n.key] ?? DEFAULT_SETTINGS[n.key]} onChange={(v) => set({ [n.key]: v } as Partial<ChatSettings>)} />)}
        <StopChips list={settings.stop ?? []} onChange={(stop) => set({ stop })} />
        <div className="setting">
          <span className="setting-name">When the chat is too long</span>
          <Select label="When the chat is too long" value={settings.overflow ?? 'stop'} onChange={(v) => set({ overflow: v })} options={OVERFLOW} />
          <span className="faint small">What happens when the chat no longer fits in the model's context (what it can keep in mind at once).</span>
        </div>
        <SeedBox seed={settings.seed ?? -1} onChange={(seed) => set({ seed })} />
        </div>
      </details>

      <div className="panel-actions">
        <button className="btn" onClick={() => onChange({ ...DEFAULT_SETTINGS, systemPrompt: settings.systemPrompt, answerFormat: settings.answerFormat ?? 'text', jsonSchema: settings.jsonSchema ?? '' })}>Reset sliders</button>
        <button className="btn" onClick={async () => { await onSaveDefault(settings); setSaved(true); setTimeout(() => setSaved(false), 1600); }}>
          {saved ? 'Saved' : 'Use for new chats'}
        </button>
      </div>
      {naming ? (
        <div className="preset-name">
          <input autoFocus placeholder="Preset name, for example Coding" value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') savePreset(); if (e.key === 'Escape') setNaming(false); }} />
          <button className="btn primary" onClick={savePreset} disabled={!name.trim()}>Save</button>
          <button className="btn" onClick={() => { setNaming(false); setConfirming(false); }}>Cancel</button>
          {confirming && (
            <div className="preset-confirm" role="alertdialog" aria-label="Save this preset?">
              <div className="row-sub">{same ? `This replaces your preset “${same.name}” with:` : `Save “${name.trim()}” with:`} temperature {settings.temperature}, top P {settings.topP}, top K {settings.topK}{settings.maxTokens ? `, at most ${settings.maxTokens} tokens` : ''}{settings.systemPrompt ? ', and the system prompt' : ''}.</div>
              <div className="row-actions">
                <button className="btn primary" onClick={savePreset}>{same ? 'Replace it' : 'Save it'}</button>
                <button className="btn" onClick={() => setConfirming(false)}>Not now</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button className="btn save-preset" onClick={() => setNaming(true)}>Save as preset…</button>
      )}
      <p className="faint small">These apply to the next reply. Each chat keeps its own.</p>
    </aside>
  );
}
