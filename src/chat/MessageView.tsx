import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Markdown } from './Markdown';
import type { FileAnswer, Message } from './useChat';
import { versionCount, versionShown } from './versions';
import { attachmentSize } from './attachments';
import type { Attachment, ToolUse } from '../lmzh';
import { IconBranch, IconCheck, IconCopy, IconDots, IconEdit, IconPin, IconRetry } from '../components/Icons';
import { usePrefsValue } from '../prefs';
import { whText as energyText } from '../models/PowerCard';

/**
 * A small icon button with a tooltip, for the actions under a message. The word stays in the
 * button (hidden, for screen readers and the self-test), so `textContent` is still "Copy" or "Edit".
 */
function Act({ label, tip, icon, onClick, disabled, className = '' }: {
  label: string; tip?: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean; className?: string;
}) {
  return (
    <button className={`act ${className}`} data-tip={tip ?? label} aria-label={tip ?? label} disabled={disabled} onClick={onClick}>
      {icon}{label}
    </button>
  );
}

export type MessageActions = {
  canAct: boolean; // a reply can be asked for (a model is ready or loads on demand) and nothing is streaming
  free: boolean; // nothing is streaming (versions and Branch need no model)
  onRetry: () => void;
  onEdit: (text: string) => void;
  onVersion: (k: number) => void;
  onFiles?: (a: FileAnswer) => void; // the answer to "read these files?"
  onFileSetting?: () => void; // opens Settings at Allow files reading
  onTool?: (a: FileAnswer, edited?: string) => void; // the answer to "use this tool?" (and an edited picture prompt)
  onOpenImages?: () => void; // opens the Images page
  showEnergy?: boolean; // the energy and cost setting (off by default)
  pinned?: string[]; // the skills pinned in this chat
  onPin?: (skill: string, on: boolean) => void; // pins or unpins a skill for the whole chat
  onBranch?: () => void; // a new chat with everything up to this answer
  last?: boolean; // the newest message (Settings › Appearance › Reply info: "last reply only")
};

const TOOL_STATE: Record<ToolUse['status'], string> = { asking: 'Waiting for your OK', running: 'Running…', done: 'Done', denied: 'Not allowed', error: 'Failed' };

/** A picture made in the chat: its thumbnail, and the picture at full size on a click. */
function ChatPicture({ id, onOpenImages }: { id: string; onOpenImages?: () => void }) {
  const [src, setSrc] = useState('');
  const [full, setFull] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { window.lmzh.images.thumb(id).then(setSrc).catch(() => setNote('This picture was deleted.')); }, [id]);
  useEffect(() => {
    if (!full) return;
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setFull(''); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [full]);
  if (note) return <div className="row-sub">{note}</div>;
  return (
    <>
      <button className="chat-picture" onClick={() => window.lmzh.images.full(id).then(setFull)} aria-label="Open the picture">
        {src ? <img src={src} alt="A picture made in this chat" /> : <span className="pic-wait" />}
      </button>
      {full && (
        <div className="dialog-backdrop pic-viewer-backdrop" onMouseDown={() => setFull('')}>
          <div className="chat-picture-full" role="dialog" aria-modal="true" aria-label="Picture" onMouseDown={(e) => e.stopPropagation()}>
            <img src={full} alt="A picture made in this chat" />
            <div className="panel-actions">
              <button className="btn" onClick={() => window.lmzh.images.copy(id)}><IconCopy /> Copy</button>
              <button className="btn" onClick={() => window.lmzh.images.saveAs(id)}>Save as…</button>
              {onOpenImages && <button className="btn" onClick={() => { setFull(''); onOpenImages(); }}>Open Images</button>}
              <button className="btn" onClick={() => setFull('')}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** A picture the model wants to make: the prompt, which the user may change, then Make it / Always / No. */
function ImageAsk({ t, a }: { t: ToolUse; a: MessageActions }) {
  const [prompt, setPrompt] = useState(t.args);
  return (
    <div className="files-ask tool-ask image-ask" role="group" aria-label="Make this picture?">
      <div className="files-ask-title">Make this picture?</div>
      <textarea className="prompt-box" rows={4} value={prompt} maxLength={4000} aria-label="Picture prompt" onChange={(e) => setPrompt(e.target.value)} />
      <div className="row-sub">The picture is made on this PC with your picture model, which loads only for it. You can change the words first.
        A file, page or tool answer the model has read can steer it into asking, so choose "Always" only in a chat you trust.</div>
      <div className="files-ask-actions">
        <button className="btn primary" disabled={!prompt.trim()} onClick={() => a.onTool?.('once', prompt)}>Make it</button>
        <button className="btn" disabled={!prompt.trim()} onClick={() => a.onTool?.('always', prompt)}>Always make pictures in this chat</button>
        <button className="btn" onClick={() => a.onTool?.('deny')}>Don't make it</button>
      </div>
    </div>
  );
}

/** One skill read or tool use in a reply: a question card while it waits for the user, then a line with its answer folded away. */
function ToolRow({ t, a }: { t: ToolUse; a: MessageActions }) {
  const [open, setOpen] = useState(false);
  if (t.kind === 'image') {
    if (t.status === 'asking') return <ImageAsk t={t} a={a} />;
    return (
      <div className={`tool-use image-use ${t.status}`}>
        <div className="tool-line static">
          <span className="tool-dot" aria-hidden="true" />
          <span className="tool-label">{t.label}</span>
          <span className="faint">{t.status === 'running' ? (t.progress || 'Working…') : t.status === 'error' ? `Failed: ${t.result ?? ''}` : t.status === 'denied' ? (t.result || 'Not made') : t.result}</span>
        </div>
        <div className="row-sub image-prompt">{t.args}</div>
        {t.pictures?.map((id) => <ChatPicture key={id} id={id} onOpenImages={a.onOpenImages} />)}
      </div>
    );
  }
  if (t.status === 'asking' && t.name === 'save_skill') {
    // skill-maker wants to save the skill it wrote: the user sees all of it and says yes or no.
    return (
      <div className="files-ask tool-ask" role="group" aria-label="Save the new skill">
        <div className="files-ask-title">{t.label}?</div>
        <pre className="tool-args mono">{t.args}</pre>
        <div className="row-sub">It is saved in your skills and checked by the NVIDIA skill scanner first. Skills are text: LMZH never runs anything from them.</div>
        <div className="files-ask-actions">
          <button className="btn primary" onClick={() => a.onTool?.('once')}>Save the skill</button>
          <button className="btn" onClick={() => a.onTool?.('deny')}>Don't save</button>
        </div>
      </div>
    );
  }
  if (t.status === 'asking' && t.name === 'run_javascript') {
    // The code runner: the code itself, and what the sandbox can and cannot do.
    return (
      <div className="files-ask tool-ask" role="group" aria-label="Allow running this code">
        <div className="files-ask-title">Run this JavaScript in the sandbox?</div>
        <pre className="tool-args mono">{t.args}</pre>
        <div className="row-sub">It runs sealed off inside LMZH: no internet, no files, nothing on your PC, and it stops after 5 seconds.
          Only what it prints goes back to the model.</div>
        <div className="files-ask-actions">
          <button className="btn primary" onClick={() => a.onTool?.('once')}>Allow this once</button>
          <button className="btn" onClick={() => a.onTool?.('always')}>Always allow in this chat</button>
          <button className="btn" onClick={() => a.onTool?.('deny')}>Don't allow</button>
        </div>
      </div>
    );
  }
  if (t.status === 'asking') {
    return (
      <div className="files-ask tool-ask" role="group" aria-label="Allow this tool">
        <div className="files-ask-title">Use the tool {t.label}?</div>
        <pre className="tool-args mono">{t.args}</pre>
        <div className="row-sub">The model asks to use this tool with what is shown above. The tool runs as a program on this PC. A file or
          page the model has read can steer it into asking, so "Always allow" only tools that cannot do harm.</div>
        <div className="files-ask-actions">
          <button className="btn primary" onClick={() => a.onTool?.('once')}>Allow this once</button>
          <button className="btn" onClick={() => a.onTool?.('always')}>Always allow this tool in this chat</button>
          <button className="btn" onClick={() => a.onTool?.('deny')}>Don't allow</button>
        </div>
      </div>
    );
  }
  return (
    <div className={`tool-use ${t.status} ${t.quiet ? 'quiet' : ''}`}>
      <button className="tool-line" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="tool-dot" aria-hidden="true" />
        <span className="tool-label">{t.label}</span>
        {!t.quiet && <span className="faint">{TOOL_STATE[t.status]}</span>}
        {t.result !== undefined && <span className="chev" aria-hidden="true">{open ? '⌄' : '›'}</span>}
      </button>
      {open && t.result !== undefined && <pre className="tool-result mono">{t.result}</pre>}
    </div>
  );
}

/** "< 2 / 3 >" between the versions of this place in the conversation. */
function Versions({ m, a }: { m: Message; a: MessageActions }) {
  const n = versionCount(m);
  if (n < 2) return null;
  const k = versionShown(m);
  return (
    <span className="versions">
      <button disabled={!a.free || k === 0} onClick={() => a.onVersion(k - 1)} title="Previous version" aria-label="Previous version">‹</button>
      <span>{k + 1} / {n}</span>
      <button disabled={!a.free || k === n - 1} onClick={() => a.onVersion(k + 1)} title="Next version" aria-label="Next version">›</button>
    </span>
  );
}

/** The cards for a sent message's attachments; one opens to show its text. */
function AttachmentCards({ list, a }: { list: Attachment[]; a?: MessageActions }) {
  const [open, setOpen] = useState(-1);
  return (
    <div className="sent-attachments">
      <div className="attach-row">
        {list.map((f, i) => (
          <button className={`attach-card ${open === i ? 'on' : ''} ${f.image ? 'picture' : ''}`} key={`${f.name}-${i}`} onClick={() => setOpen(open === i ? -1 : i)}>
            {f.image && <img className="attach-thumb" src={f.image} alt="" />}
            <span className="attach-name">{f.name}</span><span className="attach-size">{attachmentSize(f)}</span>
          </button>
        )).flatMap((card, i) => {
          // A skill sent with "/name": a pin keeps it on for every message of this chat.
          const skill = list[i].name.match(/^Skill: ([\w.-]+)$/)?.[1];
          if (!skill || !a?.onPin) return [card];
          const on = !!a.pinned?.includes(skill);
          return [card, (
            <button key={`pin-${i}`} className={`pin-btn ${on ? 'on' : ''}`} onClick={() => a.onPin!(skill, !on)} aria-pressed={on}
              aria-label={on ? `Unpin ${skill}` : `Pin ${skill} for this chat`}
              data-tip={on ? 'Pinned: used for every message in this chat. Click to unpin.' : 'Pin: use this skill for every message in this chat'}>
              <IconPin />
            </button>
          )];
        })}
      </div>
      {open >= 0 && list[open] && (list[open].image
        ? <img className="attach-picture" src={list[open].image} alt={list[open].name} />
        : <pre className="attach-preview">{list[open].text.slice(0, 20000)}</pre>)}
    </div>
  );
}

function UserMessage({ m, a }: { m: Message; a: MessageActions }) {
  const { dblEdit, sendKey } = usePrefsValue().behave; // Settings › General › Chat options
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.content);
  const box = useRef<HTMLTextAreaElement>(null);
  const save = () => { if (text.trim() && a.canAct) { setEditing(false); a.onEdit(text); } };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && e.shiftKey === (sendKey === 'shift-enter') && !e.nativeEvent.isComposing) { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); setText(m.content); }
  };
  if (editing) {
    return (
      <div className="msg user editing">
        <div className="edit-box">
          <textarea ref={box} value={text} autoFocus rows={Math.min(10, text.split('\n').length + 1)}
            onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
          <div className="edit-actions">
            <button className="btn" onClick={() => { setEditing(false); setText(m.content); }}>Cancel</button>
            <button className="btn primary" disabled={!a.canAct || !text.trim()} onClick={save}>Save</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="msg user">
      {m.attachments?.length ? <AttachmentCards list={m.attachments} a={a} /> : null}
      {m.content && <div className="bubble" onDoubleClick={() => { if (dblEdit && a.canAct) { setText(m.content); setEditing(true); } }}>{m.content}</div>}
      <div className="user-actions">
        <Versions m={m} a={a} />
        <Act label="Edit" icon={<IconEdit />} disabled={!a.canAct} onClick={() => { setText(m.content); setEditing(true); }} />
        <Act label="Copy" icon={<IconCopy />} onClick={() => window.lmzh.copy(m.content)} />
      </div>
    </div>
  );
}

function Thinking({ m }: { m: Message }) {
  const look = usePrefsValue().look;
  const [open, setOpen] = useState(look.thinkingOpen);
  // Opened by default when the setting says so (also for a reply that started thinking before it changed).
  useEffect(() => { if (look.thinkingOpen) setOpen(true); }, [look.thinkingOpen]);
  const body = useRef<HTMLDivElement>(null);
  // With the fade edge on, long thoughts follow their newest line while they are written.
  useLayoutEffect(() => {
    const el = body.current;
    if (el && look.thinkingFade && m.status === 'streaming') el.scrollTop = el.scrollHeight;
  }, [m.reasoning, look.thinkingFade, m.status]);
  if (!m.reasoning) return null;
  const live = m.status === 'streaming' && !m.content;
  const label = live ? 'Thinking…' : m.thinkMs ? `Thought for ${Math.max(1, Math.round(m.thinkMs / 1000))} s` : 'Thoughts';
  return (
    <div className={`thinking ${open ? 'open' : ''}`}>
      <button className={`think-toggle ${live ? 'live' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {label}<span className="chev" aria-hidden="true">›</span>
      </button>
      {open && <div className="think-body" ref={body}>{m.reasoning}</div>}
    </div>
  );
}

/** The "…" under a reply: how this one reply is shown (as plain text or formatted). */
function MoreMenu({ plain, onPlain }: { plain: boolean; onPlain: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  // A div, not a span: tests read the first span under a reply as its speed line.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="msg-more" ref={box}>
      <Act label="More" tip="More" icon={<IconDots />} className="more-act" onClick={() => setOpen((o) => !o)} />
      {open && (
        <div className="menu small up msg-menu" role="menu">
          <button className="menu-item" role="menuitem" onClick={() => { setOpen(false); onPlain(!plain); }}>
            {plain ? 'Show formatted' : 'Show as plain text'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Developer options › Debug info under replies: the engine's own numbers for this reply, in one small line. */
function DebugLine({ m }: { m: Message }) {
  const d = m.debug;
  if (!d) return null;
  const ms = (v?: number) => (v === undefined ? '?' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
  const parts = [
    m.model ? `model ${m.model}` : '', d.engine ? `engine ${d.engine}` : '',
    `prompt ${d.promptTokens ?? '?'} tokens in ${ms(d.promptMs)}${d.cached ? ` (${d.cached} from cache)` : ''}`,
    `reply ${m.tokens ?? '?'} tokens in ${ms(d.genMs)}${m.tokensPerSec ? ` (${m.tokensPerSec.toFixed(1)}/s)` : ''}`,
    d.rounds && d.rounds > 1 ? `${d.rounds} rounds (tools)` : '', d.totalMs ? `total ${ms(d.totalMs)}` : '', `status ${m.status}`,
  ].filter(Boolean);
  return <div className="debug-line mono" aria-label="Debug info">{parts.join(' · ')}</div>;
}

export function MessageView({ m, a }: { m: Message; a: MessageActions }) {
  const [copied, setCopied] = useState(false);
  const allPrefs = usePrefsValue();
  const look = allPrefs.look;
  const debugOn = allPrefs.dev?.debugInfo === true;
  // Plain text for this reply: the setting for every reply, or this reply's own choice from its "…".
  const [ownPlain, setOwnPlain] = useState<boolean | null>(null);
  const plain = ownPlain ?? look.plainText;

  if (m.role === 'user') return <UserMessage m={m} a={a} />;
  const info = look.replyInfo === 'all' || (look.replyInfo === 'last' && a.last);

  const copy = () => window.lmzh.copy(m.content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {});
  const waiting = m.status === 'streaming' && !m.content && !m.reasoning && !m.permission && !m.tools?.some((t) => t.status === 'asking');
  const where = (m.asked ?? []).map((f) => f.path);

  return (
    <div className="msg assistant">
      <Thinking m={m} />
      {m.permission && (
        <div className="files-ask" role="group" aria-label="Allow LMZH to read files">
          <div className="files-ask-title">Read {where.length > 1 ? 'these' : 'this'} on your PC?</div>
          <ul className="files-list">{(m.asked ?? []).map((f) => <li key={f.path}><span className="faint">{f.kind === 'folder' ? 'Folder' : 'File'}</span> <span className="mono">{f.path}</span></li>)}</ul>
          <div className="row-sub">LMZH reads the text and gives it to the model with your message. Nothing leaves this PC.</div>
          <div className="files-ask-actions">
            <button className="btn primary" onClick={() => a.onFiles?.('once')}>Allow this once</button>
            <button className="btn" onClick={() => a.onFiles?.('always')}>Always allow in this chat</button>
            <button className="btn" onClick={() => a.onFiles?.('deny')}>Don't allow</button>
          </div>
        </div>
      )}
      {m.notice === 'files-off' && (
        <div className="files-off" role="note">
          <div>LMZH can't open {where.length > 1 ? 'those files' : 'that file'} because <b>Allow files reading</b> is off. You can turn it on in Settings; LMZH will then ask you in the chat before it reads anything.</div>
          <button className="btn" onClick={() => a.onFileSetting?.()}>Click here to open the setting</button>
        </div>
      )}
      {m.notice === 'files-denied' && <div className="note">Not read: you chose not to allow it.</div>}
      {m.skipped?.length ? <div className="note">Not read: {m.skipped.join('; ')}.</div> : null}
      {m.tools?.length ? <div className="tool-uses">{m.tools.map((t) => <ToolRow key={t.id} t={t} a={a} />)}</div> : null}
      {waiting && m.switching && <div className="note switching">{m.switching}</div>}
      {waiting && <div className="dots"><span /><span /><span /></div>}
      {m.docSearch ? <div className="note doc-search-note">Searched the attached text with {m.docSearch.model}: sent the {m.docSearch.parts} most related of {m.docSearch.total} parts (Settings › Models › Document search).</div> : null}
      {m.trimmed ? <div className="note trimmed-note">The chat was longer than the model can keep in mind, so {m.trimmed === 1 ? '1 earlier message was' : `${m.trimmed} earlier messages were`} left out of this reply (Chat settings › More options).</div> : null}
      {m.content && (plain ? <div className="plain-reply">{m.content}</div> : <Markdown text={m.content} />)}
      {m.status === 'streaming' && m.content && <span className="caret" />}
      {m.status === 'stopped' && <div className="note">Stopped.</div>}
      {m.status === 'done' && !m.content && m.reasoning && (
        <div className="note">It only thought and gave no answer: it reached the reply length limit. Open its thoughts above, or raise Max reply length in Chat settings.</div>
      )}
      {m.status === 'error' && <div className="note error" role="alert">{m.error || 'Something went wrong.'}</div>}
      {m.status !== 'streaming' && (
        <div className="msg-actions">
          <Versions m={m} a={a} />
          {m.content && <Act label={copied ? 'Copied' : 'Copy'} icon={copied ? <IconCheck /> : <IconCopy />} onClick={copy} className={copied ? 'done' : ''} />}
          <Act label="Retry" tip="Retry: ask again for a new version" icon={<IconRetry />} className="retry" disabled={!a.canAct} onClick={a.onRetry} />
          {a.onBranch && <Act label="Branch" tip="Branch from here: a new chat with everything up to this answer (this chat stays as it is)" icon={<IconBranch />} className="branch" disabled={!a.free} onClick={a.onBranch} />}
          {m.content && <MoreMenu plain={plain} onPlain={setOwnPlain} />}
          {info && m.tokensPerSec ? <span>{m.tokensPerSec.toFixed(0)} tokens/s · {m.tokens} tokens{m.energyWh && a.showEnergy ? ` · ${energyText(m.energyWh)}` : ''}</span> : null}
          {m.auto && m.model ? <span className="auto-tag" data-tip={m.auto}>Auto · {m.model}</span> : null}
        </div>
      )}
      {debugOn && m.status !== 'streaming' && <DebugLine m={m} />}
    </div>
  );
}
