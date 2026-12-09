import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { IconArrowUp, IconStop } from '../components/Icons';
import { Select } from '../components/Select';
import type { Attachment, ChatStyle } from '../lmzh';
import { isLongPaste, pastedAttachment, sizeLabel } from './attachments';

type Props = {
  ready: boolean; busy: boolean; hint: string; hintError?: boolean; onSend: (t: string, a: Attachment[]) => void; onStop: () => void;
  attachments: Attachment[]; onAttachments: (a: Attachment[]) => void; notice: string;
  thinking: boolean; onThinking: (on: boolean) => void;
  styles: ChatStyle[]; style: string; onStyle: (id: string) => void; placeholder?: string;
};

export function Composer({ ready, busy, hint, hintError, onSend, onStop, thinking, onThinking, styles, style, onStyle, attachments, onAttachments, notice, placeholder = 'Message LMZH…' }: Props) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);

  const grow = () => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  };

  const send = () => {
    if (!ready || busy || (!text.trim() && !attachments.length)) return;
    onSend(text, attachments);
    setText('');
    onAttachments([]);
    requestAnimationFrame(grow);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  // A long paste becomes an attachment card.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text/plain');
    if (!isLongPaste(pasted)) return;
    e.preventDefault();
    onAttachments([...attachments, pastedAttachment(pasted)]);
  };

  return (
    <div className="composer">
      {attachments.length > 0 && (
        <div className="attach-row">
          {attachments.map((a, i) => (
            <span className="attach-card" key={`${a.name}-${i}`} title={a.text.slice(0, 400)}>
              <span className="attach-name">{a.name}</span><span className="attach-size">{sizeLabel(a.text)}</span>
              <button aria-label={`Remove ${a.name}`} onClick={() => onAttachments(attachments.filter((_, j) => j !== i))}>×</button>
            </span>
          ))}
        </div>
      )}
      {notice && <div className="note attach-notice">{notice}</div>}
      <textarea
        ref={box}
        rows={1}
        value={text}
        autoFocus
        placeholder={placeholder}
        id="composer-box"
        onChange={(e) => { setText(e.target.value); grow(); }}
        onKeyDown={onKey}
        onPaste={onPaste}
      />
      <div className="composer-row">
        <div className="composer-tools">
          <button className={`tool-pill ${thinking ? 'on' : ''}`} onClick={() => onThinking(!thinking)} aria-pressed={thinking}
            title={thinking ? 'Thinking is on: models that can think, think before they answer' : 'Thinking is off: faster, direct answers'}>
            Thinking {thinking ? 'on' : 'off'}
          </button>
          <Select className="tool-pill style-select" value={style} onChange={onStyle} label="Writing style for every chat" up
            options={styles.map((st) => ({ value: st.id, label: st.name }))}
            display={style === 'normal' ? 'Style: Normal' : undefined} />
        </div>
        <span className={`hint ${hintError ? 'error' : ''}`} role={hintError ? 'alert' : undefined} title={hint}>{hint}</span>
        {busy
          ? <button className="send stop" onClick={onStop} title="Stop" aria-label="Stop"><IconStop /></button>
          : <button className="send" onClick={send} disabled={!ready || (!text.trim() && !attachments.length)} title="Send (Enter)" aria-label="Send"><IconArrowUp /></button>}
      </div>
    </div>
  );
}
