import { useState } from 'react';
import { DEFAULT_SETTINGS, parsedSchema, type ChatSettings } from './sampling';
import { Select } from '../components/Select';
import { IconX } from '../components/Icons';

type Props = {
  settings: ChatSettings;
  onChange: (s: ChatSettings) => void;
  onSaveDefault: (s: ChatSettings) => Promise<void>;
  onSavePreset: (name: string, s: ChatSettings) => Promise<void>;
  onClose: () => void;
};

type Num = { key: 'temperature' | 'topP' | 'topK' | 'repeatPenalty' | 'maxTokens'; label: string; help: string; min: number; max: number; step: number; show?: (v: number) => string };

const NUMBERS: Num[] = [
  { key: 'temperature', label: 'Temperature', help: 'Higher is more creative, lower is more focused. Thinking models can think in circles below about 0.3.', min: 0, max: 2, step: 0.05 },
  { key: 'topP', label: 'Top P', help: 'Only words that make up this share of the likely choices.', min: 0, max: 1, step: 0.01 },
  { key: 'topK', label: 'Top K', help: 'Only the K likeliest next words. 0 means no limit.', min: 0, max: 200, step: 1, show: (v) => (v === 0 ? 'Off' : String(v)) },
  { key: 'repeatPenalty', label: 'Repeat penalty', help: 'Above 1 makes it repeat itself less.', min: 0.8, max: 2, step: 0.01 },
  { key: 'maxTokens', label: 'Max reply length', help: 'Longest reply in tokens, thinking included. 0 means no limit.', min: 0, max: 32768, step: 128, show: (v) => (v === 0 ? 'No limit' : `${v} tokens`) },
];

/** The right-hand panel with this chat's settings. */
export function ChatSettingsPanel({ settings, onChange, onSaveDefault, onSavePreset, onClose }: Props) {
  const [saved, setSaved] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const savePreset = async () => {
    if (!name.trim()) return;
    await onSavePreset(name.trim(), settings);
    setNaming(false); setName('');
  };
  const set = (patch: Partial<ChatSettings>) => onChange({ ...settings, ...patch });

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
      </label>

      {NUMBERS.map((n) => {
        const v = settings[n.key];
        return (
          <label className="setting" key={n.key}>
            <span className="setting-line">
              <span className="setting-name">{n.label}</span>
              <span className="value">{n.show ? n.show(v) : v}</span>
            </span>
            <input type="range" min={n.min} max={n.max} step={n.step} value={v}
              onChange={(e) => set({ [n.key]: Number(e.target.value) } as Partial<ChatSettings>)} />
            <span className="faint small">{n.help}</span>
          </label>
        );
      })}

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
          <button className="btn" onClick={() => setNaming(false)}>Cancel</button>
        </div>
      ) : (
        <button className="btn save-preset" onClick={() => setNaming(true)}>Save as preset…</button>
      )}
      <p className="faint small">These apply to the next reply. Each chat keeps its own.</p>
    </aside>
  );
}
