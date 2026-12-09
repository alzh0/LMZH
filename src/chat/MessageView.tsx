import { useRef, useState, type KeyboardEvent } from 'react';
import { Markdown } from './Markdown';
import type { FileAnswer, Message } from './useChat';
import { versionCount, versionShown } from './versions';
import { sizeLabel } from './attachments';
import type { Attachment } from '../lmzh';
import { IconCheck, IconCopy, IconEdit, IconRetry } from '../components/Icons';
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
  canAct: boolean; // a model is ready and nothing is streaming
  onRetry: () => void;
  onEdit: (text: string) => void;
  onVersion: (k: number) => void;
  onFiles?: (a: FileAnswer) => void; // the answer to "read these files?"
  onFileSetting?: () => void; // opens Settings at Allow files reading
  showEnergy?: boolean; // the energy and cost setting (off by default)
};

/** "< 2 / 3 >" between the versions of this place in the conversation. */
function Versions({ m, a }: { m: Message; a: MessageActions }) {
  const n = versionCount(m);
  if (n < 2) return null;
  const k = versionShown(m);
  return (
    <span className="versions">
      <button disabled={!a.canAct || k === 0} onClick={() => a.onVersion(k - 1)} title="Previous version" aria-label="Previous version">‹</button>
      <span>{k + 1} / {n}</span>
      <button disabled={!a.canAct || k === n - 1} onClick={() => a.onVersion(k + 1)} title="Next version" aria-label="Next version">›</button>
    </span>
  );
}

/** The cards for a sent message's attachments; one opens to show its text. */
function AttachmentCards({ list }: { list: Attachment[] }) {
  const [open, setOpen] = useState(-1);
  return (
    <div className="sent-attachments">
      <div className="attach-row">
        {list.map((f, i) => (
          <button className={`attach-card ${open === i ? 'on' : ''}`} key={`${f.name}-${i}`} onClick={() => setOpen(open === i ? -1 : i)}>
            <span className="attach-name">{f.name}</span><span className="attach-size">{sizeLabel(f.text)}</span>
          </button>
        ))}
      </div>
      {open >= 0 && list[open] && <pre className="attach-preview">{list[open].text.slice(0, 20000)}</pre>}
    </div>
  );
}

function UserMessage({ m, a }: { m: Message; a: MessageActions }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.content);
  const box = useRef<HTMLTextAreaElement>(null);
  const save = () => { if (text.trim() && a.canAct) { setEditing(false); a.onEdit(text); } };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); save(); }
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
      {m.attachments?.length ? <AttachmentCards list={m.attachments} /> : null}
      {m.content && <div className="bubble">{m.content}</div>}
      <div className="user-actions">
        <Versions m={m} a={a} />
        <Act label="Edit" icon={<IconEdit />} disabled={!a.canAct} onClick={() => { setText(m.content); setEditing(true); }} />
        <Act label="Copy" icon={<IconCopy />} onClick={() => window.lmzh.copy(m.content)} />
      </div>
    </div>
  );
}

function Thinking({ m }: { m: Message }) {
  const [open, setOpen] = useState(false);
  if (!m.reasoning) return null;
  const live = m.status === 'streaming' && !m.content;
  const label = live ? 'Thinking…' : m.thinkMs ? `Thought for ${Math.max(1, Math.round(m.thinkMs / 1000))} s` : 'Thoughts';
  return (
    <div className={`thinking ${open ? 'open' : ''}`}>
      <button className={`think-toggle ${live ? 'live' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {label}<span className="chev" aria-hidden="true">›</span>
      </button>
      {open && <div className="think-body">{m.reasoning}</div>}
    </div>
  );
}

export function MessageView({ m, a }: { m: Message; a: MessageActions }) {
  const [copied, setCopied] = useState(false);

  if (m.role === 'user') return <UserMessage m={m} a={a} />;

  const copy = () => window.lmzh.copy(m.content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); });
  const waiting = m.status === 'streaming' && !m.content && !m.reasoning && !m.permission;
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
      {waiting && m.switching && <div className="note switching">{m.switching}</div>}
      {waiting && <div className="dots"><span /><span /><span /></div>}
      {m.content && <Markdown text={m.content} />}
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
          {m.tokensPerSec ? <span>{m.tokensPerSec.toFixed(0)} tokens/s · {m.tokens} tokens{m.energyWh && a.showEnergy ? ` · ${energyText(m.energyWh)}` : ''}</span> : null}
          {m.auto && m.model ? <span className="auto-tag" data-tip={m.auto}>Auto · {m.model}</span> : null}
        </div>
      )}
    </div>
  );
}
