import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChatSettingsPanel } from '../chat/ChatSettingsPanel';
import { PresetPicker } from '../chat/PresetPicker';
import type { PresetsApi } from '../chat/usePresets';
import type { ChatSettings } from '../chat/sampling';
import { IconArrowDown, IconSliders, LogoMark } from './Icons';
import { ModelPicker } from '../models/ModelPicker';
import { useAutoSwitch } from '../models/AutoSwitchCard';
import { ActivityBar } from '../chat/ActivityBar';
import { costText, usePowerPrice, whText } from '../models/PowerCard';
import { IconBolt } from './Icons';
import type { ModelsApi } from '../models/useModels';
import { Composer } from '../chat/Composer';
import { MessageView } from '../chat/MessageView';
import type { useChat } from '../chat/useChat';
import type { EngineState } from '../lmzh';
import { allStyles, type PrefsApi } from '../prefs';
import type { Attachment } from '../lmzh';
import { readDropped } from '../chat/attachments';

/** The greeting: "Hi Sam, how can I help you!", or without a name when LMZH has none. */
function greeting(name: string): string {
  const n = name.trim();
  return n ? `Hi ${n}, how can I help you!` : 'Hi, how can I help you!';
}

function hintFor(engine: EngineState): string {
  switch (engine.status) {
    case 'ready': return '';
    case 'loading': return engine.phase === 'planning' ? `Planning memory for ${engine.model}…` : `Loading ${engine.model}…`;
    case 'error': return engine.error;
    case 'risky': return `${engine.model} needs more system memory than is free. Open Models to load it anyway.`;
    default: return 'Choose a model to start.';
  }
}

type Props = {
  engine: EngineState; chat: ReturnType<typeof useChat>; models: ModelsApi;
  onManage: () => void; onModelSettings: () => void; onPrivacy: () => void; onSaveDefault: (s: ChatSettings) => Promise<void>; presets: PresetsApi; prefs: PrefsApi;
  project: { id: string; name: string } | null; onOpenProject: (id: string) => void; title: string;
};

export function ChatScreen({ engine, chat, models, onManage, onModelSettings, onPrivacy, onSaveDefault, presets, prefs, project, onOpenProject, title }: Props) {
  const [panel, setPanel] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  useEffect(() => { setAttachments([]); setNotice(''); }, [chat.chatId]);
  // Text files dropped anywhere on the chat become attachments (drag and drop).
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!e.dataTransfer.files.length) return;
    const { added, skipped } = await readDropped(e.dataTransfer.files);
    setAttachments((a) => [...a, ...added]);
    setNotice(skipped.length ? `Not attached: ${skipped.join(', ')}. Only text files up to 1 MB.` : '');
  };
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const empty = chat.messages.length === 0;

  const [away, setAway] = useState(false); // scrolled up from the newest message: show the ↓ button
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 120);
  };
  const toBottom = () => { const el = list.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); };
  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);
  useEffect(() => { stick.current = true; }, [chat.messages.length]);

  // Power and heat: this chat's electricity, from each reply's measured energy.
  const power = usePowerPrice();
  const chatWh = chat.messages.reduce((sum, m) => sum + (m.energyWh ?? 0), 0);
  // With the auto switch on, sending works with no model loaded: it loads the right one.
  const autoSw = useAutoSwitch();
  const autoReady = autoSw.auto.on && autoSw.ready && engine.status !== 'loading';
  // The message box, and under it a quiet note on the left and the model on the right.
  const composer = (
    <div className="composer-wrap">
      <ActivityBar engine={engine} chat={chat} />
      <Composer ready={engine.status === 'ready' || autoReady} busy={chat.busy} hint={engine.status !== 'ready' && autoReady ? 'Auto switch loads the right model when you send.' : hintFor(engine)} hintError={engine.status === 'error'}
        onSend={(t, a) => { setNotice(''); chat.send(t, a); }} onStop={chat.stop}
        attachments={attachments} onAttachments={setAttachments} notice={notice} placeholder={empty ? 'Type a message' : 'Write a reply'}
        thinking={prefs.prefs.thinking} onThinking={(on) => prefs.set({ thinking: on })}
        styles={allStyles(prefs.prefs)} style={prefs.prefs.style} onStyle={(id) => prefs.set({ style: id })} />
      <div className="composer-under">
        <button className="footnote privacy-link" onClick={onPrivacy} data-tip="See the proof: every connection LMZH makes">Runs on this PC only. Nothing leaves your computer.</button>
        <ModelPicker engine={engine} api={models} onManage={onManage} onSettings={onModelSettings} />
      </div>
    </div>
  );

  return (
    <div className="chat-wrap">
    <div className={`chat ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={onDrop}>
      {dragging && <div className="drop-hint">Drop text files to add them to your message</div>}
      <header className="topbar">
        {/* Where you are ("Project / chat") at the top left. */}
        <div className="where">
          {project && <button className="crumb project-pill" onClick={() => onOpenProject(project.id)} title="Open the project">{project.name}</button>}
          {project && !empty && <span className="sep">/</span>}
          {!empty && <span className="chat-name" title={title}>{title}</span>}
        </div>
        <div className="topbar-right">
          {power.price.show && chatWh > 0 && <span className="energy-pill" data-tip-pos="below" data-tip={`Electricity for this chat's replies (graphics card): ${whText(chatWh)} ≈ ${costText(chatWh, power.price)}`}><IconBolt />{costText(chatWh, power.price)}</span>}
          <PresetPicker settings={chat.settings} api={presets} onApply={chat.setSettings} onSaveDefault={onSaveDefault} />
          <button className={`icon-btn ${panel ? 'on' : ''}`} onClick={() => setPanel((p) => !p)} aria-label="Chat settings" data-tip="Chat settings" data-tip-pos="below-end"><IconSliders /></button>
        </div>
      </header>

      {empty ? (
        <div className="chat-empty">
          <div className="hello"><LogoMark size={34} /><h1>{greeting(prefs.prefs.name)}</h1></div>
          {composer}
        </div>
      ) : (
        <>
          <div className="messages" ref={list} onScroll={onScroll}>
            <div className="thread">{chat.messages.map((m, i) => (
              <MessageView key={m.id} m={m} a={{
                canAct: engine.status === 'ready' && !chat.busy,
                onRetry: () => chat.retry(i), onEdit: (t) => chat.edit(i, t), onVersion: (k) => chat.showVersion(i, k), showEnergy: power.price.show,
                onFiles: chat.answerFiles, onFileSetting: onPrivacy,
              }} />
            ))}</div>
          </div>
          <div className="dock">
            {away && <button className="to-bottom" onClick={toBottom} aria-label="Go to the newest message" data-tip="Newest message"><IconArrowDown /></button>}
            {composer}
          </div>
        </>
      )}
    </div>
    {panel && <ChatSettingsPanel settings={chat.settings} onChange={chat.setSettings} onSaveDefault={onSaveDefault} onSavePreset={(n, st) => presets.save(n, st)} onClose={() => setPanel(false)} />}
    </div>
  );
}
