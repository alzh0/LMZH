import { MicButton } from './MicButton';
import { ToolsPill } from './ToolsPill';
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { IconArrowUp, IconStop } from '../components/Icons';
import { Select } from '../components/Select';
import type { Attachment, ChatStyle } from '../lmzh';
import { attachmentSize, isLongPaste, pastedAttachment, readDropped } from './attachments';
import { COMMANDS as BUILT_IN, isCommand } from './commands';
import { usePrefsValue } from '../prefs';

type Props = {
  ready: boolean; busy: boolean; hint: string; hintError?: boolean; onSend: (t: string, a: Attachment[]) => void; onStop: () => void;
  attachments: Attachment[]; onAttachments: (a: Attachment[] | ((old: Attachment[]) => Attachment[])) => void; notice: string;
  thinking: boolean; onThinking: (on: boolean) => void;
  styles: ChatStyle[]; style: string; onStyle: (id: string) => void; placeholder?: string;
  /** One of LMZH's own "/" commands, typed or picked from the menu (never sent to the model). */
  onCommand?: (name: string, arg: string) => void;
};

/** One line of the "/" menu: a skill to use for this message, or one of LMZH's own commands. */
type Slash = { name: string; about: string; kind: 'skill' | 'command'; arg?: string };
const COMMANDS: Slash[] = BUILT_IN.map((c) => ({ name: c.name, about: c.about, kind: 'command' as const, arg: c.arg }));

export function Composer({ ready, busy, hint, hintError, onSend, onStop, thinking, onThinking, styles, style, onStyle, attachments, onAttachments, notice, placeholder = 'Message LMZH…', onCommand }: Props) {
  const [text, setText] = useState('');
  const [micNote, setMicNote] = useState(''); // a speech-to-text problem, shown where the hint is
  const box = useRef<HTMLTextAreaElement>(null);
  const { behave, modelOpts } = usePrefsValue();
  // Settings › General › Chat options: Enter sends (Shift+Enter for a new line), or the other way round.
  const shiftSends = behave.sendKey === 'shift-enter';

  // The "/" menu: shown while the message is just a "/word". Lists the skills in use and LMZH's commands.
  const [skills, setSkills] = useState<Slash[] | null>(null);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(false);
  const typed = text.match(/^\/([\w.-]*)$/);
  // The skills in use, read when the box opens and again whenever a new "/" is started, so the menu
  // and the send check always have a list ready (sending never waits for it).
  const starting = text === '/';
  useEffect(() => {
    let live = true;
    window.lmzh.skills.status().then((s) => { if (live) setSkills(s.on ? s.skills.filter((x) => x.enabled).map((x) => ({ name: x.name, about: x.description, kind: 'skill' as const })) : []); })
      .catch(() => { if (live) setSkills((old) => old ?? []); });
    return () => { live = false; };
  }, [starting]);
  useEffect(() => { if (!text.startsWith('/')) setClosed(false); }, [text]);
  const word = typed ? typed[1].toLowerCase() : '';
  // Commands first when the word starts their name, then skills; a skill named like a command is left
  // out (the command wins in the message box).
  // With just "/", the skills in use come first (they are what the user added), then every command;
  // the menu scrolls.
  const starts = (s: Slash) => !!word && s.name.toLowerCase().startsWith(word);
  const menu = typed && !closed
    ? [...COMMANDS.filter(starts), ...(skills ?? []).filter((s) => !isCommand(s.name)), ...COMMANDS.filter((s) => !starts(s))]
      .filter((s) => s.name.toLowerCase().includes(word)).slice(0, 40)
    : [];
  // A new word starts at the top match again.
  useEffect(() => { setPick(0); }, [word]);
  // The highlighted line stays in view as the arrow keys move through a long menu.
  useEffect(() => { document.querySelector('.slash-menu .menu-item.current')?.scrollIntoView({ block: 'nearest' }); }, [pick, menu.length]);
  const choose = (s: Slash) => {
    // A command that needs a word after it (a name, a size) waits for it; the others run now.
    if (s.kind === 'command' && !s.arg) { setText(''); onCommand?.(s.name, ''); return; }
    setText(`/${s.name} `);
    box.current?.focus();
  };

  const grow = () => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  };

  const send = async () => {
    // "/command words": runs in LMZH (even with no model ready), never sent.
    const cmd = text.trim().match(/^\/([\w.-]+)(?:\s+([\s\S]*))?$/);
    if (cmd && isCommand(cmd[1]) && onCommand) {
      const def = BUILT_IN.find((k) => k.name === cmd[1].toLowerCase());
      if (def && !def.arg && (cmd[2] ?? '').trim()) { onCommand('?words', cmd[1].toLowerCase()); return; }
      onCommand(cmd[1].toLowerCase(), (cmd[2] ?? '').trim());
      setText('');
      requestAnimationFrame(grow);
      return;
    }
    // A mistyped command or a skill that is not turned on: say so and keep the text, never send it.
    if (cmd && onCommand && !isCommand(cmd[1])) {
      const list = skills ?? await window.lmzh.skills.status()
        .then((st) => (st.on ? st.skills.filter((x) => x.enabled).map((x) => ({ name: x.name })) : [])).catch(() => null);
      if (list && !list.some((s) => s.name.toLowerCase() === cmd[1].toLowerCase())) { onCommand('?', cmd[1]); return; }
    }
    if (!ready || busy || (!text.trim() && !attachments.length)) return;
    onSend(text, attachments);
    setText('');
    onAttachments([]);
    requestAnimationFrame(grow);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu.length) {
      const at = Math.min(pick, menu.length - 1);
      if (e.key === 'ArrowDown') { e.preventDefault(); setPick((at + 1) % menu.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setPick((at - 1 + menu.length) % menu.length); return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); choose(menu[at]); setPick(0); return; }
      // Tab completes the name and never runs anything.
      if (e.key === 'Tab') { e.preventDefault(); setText(`/${menu[at].name} `); setPick(0); return; }
      if (e.key === 'Escape') { e.preventDefault(); setClosed(true); return; }
    }
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.shiftKey === shiftSends) { e.preventDefault(); send(); }
  };

  // A long paste becomes an attachment card.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    // A pasted picture (a screenshot, say) becomes a picture card.
    const pics = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (pics.length) {
      e.preventDefault();
      readDropped(pics, modelOpts.pictureMax).then(({ added }) => onAttachments((old) => [...old, ...added]));
      return;
    }
    const pasted = e.clipboardData.getData('text/plain');
    if (!isLongPaste(pasted)) return;
    e.preventDefault();
    onAttachments((old) => [...old, pastedAttachment(pasted)]);
  };

  return (
    <div className="composer">
      {attachments.length > 0 && (
        <div className="attach-row">
          {attachments.map((a, i) => (
            <span className={`attach-card ${a.image ? 'picture' : ''}`} key={`${a.name}-${i}`} title={a.image ? a.name : a.text.slice(0, 400)}>
              {a.image && <img className="attach-thumb" src={a.image} alt="" />}
              <span className="attach-name">{a.name}</span><span className="attach-size">{attachmentSize(a)}</span>
              <button aria-label={`Remove ${a.name}`} onClick={() => onAttachments(attachments.filter((_, j) => j !== i))}>×</button>
            </span>
          ))}
        </div>
      )}
      {notice && <div className="note attach-notice">{notice}</div>}
      {menu.length > 0 && (
        <div className="menu slash-menu" role="listbox" aria-label="Skills and commands">
          {menu.map((s, i) => (
            <button key={`${s.kind}-${s.name}`} className={`menu-item ${i === Math.min(pick, menu.length - 1) ? 'current' : ''}`} role="option"
              aria-selected={i === Math.min(pick, menu.length - 1)} onMouseDown={(e) => { e.preventDefault(); choose(s); }}>
              <span className="menu-title">/{s.name}{s.arg && <span className="slash-arg"> {s.arg}</span>}</span><span className="menu-sub">{s.kind === 'skill' ? `Skill: ${s.about}` : s.about}</span>
            </button>
          ))}
        </div>
      )}
      {typed && !closed && skills && !menu.length && <div className="menu slash-menu"><div className="menu-sub slash-empty">No skill or command named that. Skills you turn on in Skills show here.</div></div>}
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
          <ToolsPill />
        </div>
        <span className={`hint ${hintError || micNote ? 'error' : ''}`} role={hintError || micNote ? 'alert' : undefined} title={micNote || hint}>{micNote || hint}</span>
        <MicButton onText={(t) => { setText((x) => (x.trim() ? `${x.replace(/\s+$/, '')} ${t}` : t)); setMicNote(''); setTimeout(grow, 0); box.current?.focus(); }}
          onError={(m) => { setMicNote(m); setTimeout(() => setMicNote(''), 6000); }} />
        {busy
          ? <button className="send stop" onClick={onStop} title="Stop" aria-label="Stop"><IconStop /></button>
          : <button className="send" onClick={send} disabled={!(ready || /^\/[\w-]+/.test(text.trim())) || (!text.trim() && !attachments.length)} title={shiftSends ? 'Send (Shift+Enter)' : 'Send (Enter)'} aria-label="Send"><IconArrowUp /></button>}
      </div>
    </div>
  );
}
