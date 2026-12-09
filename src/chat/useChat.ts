// One chat's messages, sending, streaming and Stop; saved after each turn.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Attachment, EngineState, FoundPath, SavedMessage } from '../lmzh';
import { documents } from './attachments';
import { errorText, streamReply, type Turn } from './stream';
import { withDefaults, type ChatSettings } from './sampling';
import { startVersion, switchVersion } from './versions';
import { autoTitle } from './autoTitle';

export type Message = {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  error?: string;
  thinkMs?: number;
  tokensPerSec?: number;
  tokens?: number;
  /** Other versions of the conversation from this message on (reply versions). */
  alts?: Message[][];
  altIndex?: number;
  /** Pasted text and dropped files sent with this message. */
  attachments?: Attachment[];
  /** The model that wrote this reply, and why the auto switch chose it. */
  model?: string;
  auto?: string;
  /** While the auto switch loads another model. */
  switching?: string;
  /** The graphics card's energy for this reply, in watt-hours. */
  energyWh?: number;
  /** Allow files reading: the files this message named, a note instead of a reply, a question waiting. */
  asked?: FoundPath[];
  notice?: 'files-off' | 'files-denied';
  skipped?: string[];
  permission?: boolean;
};

export type FileAnswer = 'once' | 'always' | 'deny';

let nextId = 1;

/** A first title from the first message, until the automatic title arrives. */
function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ');
  return line.length > 48 ? `${line.slice(0, 46).trimEnd()}…` : line || 'New chat';
}

function toSaved(ms: Message[]): SavedMessage[] {
  // A reply still streaming is saved as stopped, so its place (and its versions) survive a crash;
  // the save at its end replaces it.
  return ms.map(({ id: _id, alts, switching: _s, permission: _p, ...m }) => ({
    ...m, status: m.status === 'streaming' ? 'stopped' : m.status,
    ...(alts?.length ? { alts: alts.map(toSaved) } : {}),
  }) as SavedMessage);
}

function fromSaved(ms: SavedMessage[]): Message[] {
  return ms.map((m) => ({ ...m, id: nextId++, alts: m.alts?.map(fromSaved) }) as Message);
}

/** What the model reads for a message: its attachments as documents, then its text. */
const contentFor = (m: Message) => [m.attachments?.length ? documents(m.attachments) : '', m.content].filter(Boolean).join('\n\n');

/**
 * The conversation as the model reads it. A question that got no reply text (files not read, a
 * model that did not load, an error) is left out together with its empty reply, and two turns of
 * the same role are joined: many chat templates refuse two user turns in a row.
 */
export function toTurns(ms: Message[]): Turn[] {
  const out: Turn[] = [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const next = ms[i + 1];
    if (m.role === 'user' && next?.role === 'assistant' && !contentFor(next)) { i++; continue; }
    const content = contentFor(m);
    if (!content) continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role) prev.content += `\n\n${content}`;
    else out.push({ role: m.role, content });
  }
  return out;
}
const newReply = (): Message => ({ id: nextId++, role: 'assistant', content: '', reasoning: '', status: 'streaming' });

/**
 * One send, retry or edit, from the click to the end of its reply. `gone` is set when it must not
 * touch the chat any more: another chat was opened, or Stop already ended it.
 */
type Run = { gone: boolean };

/** `everyChat`: what Settings adds to every chat (system text from name, preferences and style; Thinking). */
export function useChat(engine: EngineState, onSaved: () => void, defaults: ChatSettings, everyChat: { system: string; thinking: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const projectRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const runRef = useRef<Run | null>(null);
  const abort = useRef<AbortController | null>(null);
  const wroteRef = useRef(false); // the reply being streamed has received its first piece
  const deletedRef = useRef(new Set<string>()); // chats deleted in this session: never saved again
  const switchingRef = useRef(false); // the auto switch is loading a model
  const permissionRef = useRef<((a: FileAnswer) => void) | null>(null);
  const idRef = useRef<string | null>(null);
  const titleRef = useRef('New chat');
  const titledRef = useRef(false); // true once renamed or given its automatic title
  const modelRef = useRef(''); // the model that wrote the last reply, saved with the chat
  const everyRef = useRef(everyChat);
  everyRef.current = everyChat;
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const msgsRef = useRef<Message[]>([]);
  const [settings, setSettingsState] = useState<ChatSettings>(defaults);
  const settingsRef = useRef<ChatSettings>(defaults);
  // Saved defaults arrive a moment after start: a fresh, empty chat takes them.
  useEffect(() => {
    if (!idRef.current && msgsRef.current.length === 0) { settingsRef.current = defaults; setSettingsState(defaults); }
  }, [defaults]);

  const put = (fn: (ms: Message[]) => Message[]) => {
    msgsRef.current = fn(msgsRef.current);
    setMessages(msgsRef.current);
  };
  const patchLast = (fn: (m: Message) => Message) =>
    put((ms) => ms.map((m, i) => (i === ms.length - 1 ? fn(m) : m)));

  // Saves run one after another (two saves of a new chat at once would each make a new chat
  // file), and each saves the chat as it was when asked. `epoch` changes whenever another chat is
  // opened: a save that returns after that never touches the chat open now.
  const saving = useRef<Promise<void>>(Promise.resolve());
  const epoch = useRef(0);
  const epochIds = useRef(new Map<number, string>()); // the id a new chat got, per epoch
  const persist = useCallback(() => {
    const e = epoch.current;
    const snap = {
      id: idRef.current, title: titleRef.current, model: modelRef.current || engineRef.current.model,
      messages: toSaved(msgsRef.current), settings: settingsRef.current, projectId: projectRef.current,
    };
    const save = async () => {
      if (!snap.messages.length) return; // an empty new chat is never saved
      const id = epoch.current === e ? idRef.current : snap.id ?? epochIds.current.get(e) ?? null;
      if (id && deletedRef.current.has(id)) return; // deleted meanwhile: never written back
      const saved = await window.lmzh.chats.save({ ...snap, id: id ?? undefined });
      epochIds.current.set(e, saved.id);
      if (epoch.current === e && idRef.current !== saved.id) { idRef.current = saved.id; setChatId(saved.id); }
      onSaved();
    };
    const p = saving.current.then(save, save);
    saving.current = p.catch(() => {});
    return p;
  }, [onSaved]);

  const setBusyNow = (b: boolean) => { busyRef.current = b; setBusy(b); };
  /** Starts a run: busy at once, so Stop and a second Send see it from the very first moment. */
  const begin = (): Run | null => {
    if (busyRef.current) return null;
    const run: Run = { gone: false };
    runRef.current = run;
    setBusyNow(true);
    return run;
  };
  /** Ends a run (only if it is still the current one). */
  const end = (run: Run) => {
    if (runRef.current !== run) return;
    runRef.current = null;
    setBusyNow(false);
  };

  /** Streams a reply into the last message, answering `turns`. */
  const runReply = useCallback(async (turns: Turn[], run: Run, eng: EngineState, auto?: string) => {
    if (run.gone) return;
    persist(); // the chat shows in the sidebar at once
    const ctrl = new AbortController();
    abort.current = ctrl;
    wroteRef.current = false;
    const started = performance.now();
    const meter = await window.lmzh.power.begin().catch(() => 0);
    let thinkEnd = 0;
    let pending = { content: '', reasoning: '' };
    let frame = 0;
    const flush = () => {
      frame = 0;
      const add = pending;
      pending = { content: '', reasoning: '' };
      if (!run.gone) patchLast((m) => ({ ...m, content: m.content + add.content, reasoning: m.reasoning + add.reasoning }));
    };

    try {
      if (run.gone) throw new Error('gone');
      const timings = await streamReply(eng, turns, settingsRef.current, everyRef.current.system, everyRef.current.thinking, ctrl.signal, (kind, piece) => {
        if (kind === 'content' && !thinkEnd) thinkEnd = performance.now();
        wroteRef.current = true;
        pending[kind] += piece;
        if (!frame) frame = requestAnimationFrame(flush);
      });
      if (frame) { cancelAnimationFrame(frame); flush(); }
      if (!run.gone) {
        modelRef.current = eng.model;
        patchLast((m) => ({
          ...m, status: 'done',
          thinkMs: m.reasoning ? (thinkEnd || performance.now()) - started : undefined,
          tokensPerSec: timings?.predicted_per_second, tokens: timings?.predicted_n,
          model: eng.model, ...(auto ? { auto } : {}),
        }));
      }
      // Real speeds make "Will it fit?" exact for this model and tune it for the others.
      if (timings?.predicted_per_second && (timings.predicted_n ?? 0) >= 16 && eng.backend !== 'colibri') {
        window.lmzh.recordSpeed(eng.file, timings.predicted_per_second);
      }
    } catch (e) {
      if (frame) { cancelAnimationFrame(frame); flush(); }
      const stopped = ctrl.signal.aborted;
      if (!run.gone) {
        patchLast((m) => ({
          ...m, status: stopped ? 'stopped' : 'error',
          error: stopped ? undefined : errorText(e),
          thinkMs: m.reasoning ? (thinkEnd || performance.now()) - started : undefined,
        }));
      }
    } finally {
      const energy = meter ? await window.lmzh.power.end(meter).catch(() => null) : null;
      if (abort.current === ctrl) abort.current = null;
      if (!run.gone) {
        if (energy && energy.wh > 0) patchLast((m) => ({ ...m, energyWh: energy.wh }));
        end(run);
        await persist();
      }
    }
    if (run.gone) return;

    // The automatic title: after the first reply, unless renamed.
    const ms = msgsRef.current;
    if (!titledRef.current && ms.length >= 2 && ms[1].status === 'done' && ms[1].content && idRef.current) {
      titledRef.current = true;
      const id = idRef.current;
      const first = titleFrom(ms[0].content || ms[0].attachments?.[0]?.name || '');
      const title = await autoTitle(eng, ms[0].content || ms[0].attachments?.[0]?.name || '', ms[1].content);
      // Applied even if another chat is open by now, unless the chat was renamed meanwhile.
      const saved = title ? await window.lmzh.chats.get(id) : null;
      if (title && saved && saved.title === first) {
        if (idRef.current === id) titleRef.current = title;
        await window.lmzh.chats.update(id, { title });
        onSaved();
      }
    }
  }, [persist, onSaved]);

  /**
   * Allow files reading: when the message names files or folders on this PC, reads them (only if
   * the setting is on and the user allows it in this chat) and adds their text to the message.
   * With the setting off, a note says how to turn it on and the model still answers, without the
   * files. Returns false when the model should not be asked (the user said no, or the run ended).
   */
  const withNamedFiles = async (user: Message, run: Run): Promise<boolean> => {
    const found = await window.lmzh.files.find(user.content).catch(() => []);
    if (run.gone) return false;
    if (!found.length) return true;
    if (!(await window.lmzh.files.status()).on) {
      if (!run.gone) patchLast((m) => ({ ...m, notice: 'files-off', asked: found }));
      return !run.gone;
    }
    await persist(); // the chat needs its id: "Always allow" belongs to this chat only
    if (run.gone) return false;
    const id = idRef.current ?? '';
    let answer: FileAnswer = 'once';
    if (!(await window.lmzh.files.allowed(id))) {
      if (run.gone) return false;
      patchLast((m) => ({ ...m, asked: found, permission: true }));
      answer = await new Promise<FileAnswer>((res) => { permissionRef.current = res; });
      permissionRef.current = null;
      if (run.gone) return false;
      patchLast((m) => ({ ...m, permission: false }));
      if (answer === 'deny') {
        patchLast((m) => ({ ...m, status: 'done', notice: 'files-denied' }));
        await persist();
        return false;
      }
    }
    const r = await window.lmzh.files.read(found.map((f) => f.path), id, answer === 'always' ? 'always' : 'once').catch(() => null);
    if (run.gone) return false;
    if (!r) {
      patchLast((m) => ({ ...m, status: 'error', error: 'LMZH could not read those files.' }));
      await persist();
      return false;
    }
    // A file read before (an edited or retried message) is replaced by its fresh copy, never doubled.
    const fresh = new Set(r.files.map((f) => f.name));
    put((ms) => ms.map((m) => (m.id === user.id
      ? { ...m, attachments: [...(m.attachments ?? []).filter((a) => !fresh.has(a.name)), ...r.files] } : m)));
    patchLast((m) => ({ ...m, asked: found, ...(r.skipped.length ? { skipped: r.skipped } : {}) }));
    return true;
  };

  /** The answer to the files question in the chat: once, always (this chat only) or no. */
  const answerFiles = useCallback((a: FileAnswer) => permissionRef.current?.(a), []);

  /**
   * Auto model switch: loads the quick or the strong model for this message when it is not the
   * one running. Returns the engine to use and the reason, undefined to go on as is, or false when
   * the model could not be loaded (the reply then shows why) or the run ended.
   */
  const autoSwitchFor = async (text: string, files: number, run: Run): Promise<{ engine: EngineState; reason: string } | undefined | false> => {
    const pick = await window.lmzh.auto.pick(text, files).catch(() => null);
    if (run.gone) return false;
    if (!pick) return undefined;
    const live = await window.lmzh.engineStatus();
    if (run.gone) return false;
    if (live.backend === 'colibri') return undefined; // a Colibri model is running: it answers
    const why = `Auto switch: ${pick.kind} model, because ${pick.reason}`;
    if (pick.file === live.file && live.status === 'ready') return { engine: live, reason: why };
    const name = (await window.lmzh.listModels()).find((m) => m.file === pick.file)?.name ?? 'the other model';
    if (run.gone) return false;
    switchingRef.current = true;
    patchLast((m) => ({ ...m, switching: `Switching to ${name}…` }));
    const st = await window.lmzh.loadModel(pick.file)
      .catch((e: unknown): EngineState => ({ ...live, status: 'error', error: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e) }));
    switchingRef.current = false;
    if (run.gone) return false;
    patchLast((m) => ({ ...m, switching: undefined }));
    if (st.status !== 'ready') {
      patchLast((m) => ({ ...m, status: 'error', error: `Auto switch could not load ${name}: ${st.status === 'risky' ? 'it needs more system memory than is free (open Models to decide)' : st.error || 'it did not load'}.` }));
      await persist();
      return false;
    }
    return { engine: st, reason: why };
  };

  /** The common end of send and edit: files, the auto switch, then the reply. */
  const answer = async (user: Message, run: Run) => {
    if (!(await withNamedFiles(user, run)) || run.gone) return;
    const turns = toTurns(msgsRef.current.slice(0, -1));
    const files = msgsRef.current.find((m) => m.id === user.id)?.attachments?.length ?? 0;
    const sw = await autoSwitchFor(user.content, files, run);
    if (sw === false || run.gone) return;
    const eng = sw?.engine ?? await window.lmzh.engineStatus();
    if (run.gone) return;
    if (eng.status !== 'ready' || !eng.port) {
      patchLast((m) => ({ ...m, status: 'error', error: 'No model is loaded. Choose one from the model menu.' }));
      await persist();
      return;
    }
    await runReply(turns, run, eng, sw?.reason);
  };

  /** True when a message can be sent now: a model is ready, or the auto switch will load one. */
  const canSend = async () => engineRef.current.status === 'ready' || (await window.lmzh.auto.get()).on;

  const send = useCallback(async (text: string, attachments: Attachment[] = []) => {
    if (!text.trim() && !attachments.length) return;
    const run = begin();
    if (!run) return;
    try {
      if (!(await canSend()) || run.gone) return;
      const user: Message = { id: nextId++, role: 'user', content: text.trim(), reasoning: '', status: 'done',
        ...(attachments.length ? { attachments } : {}) };
      if (!idRef.current) { titleRef.current = titleFrom(user.content || attachments[0]?.name || ''); titledRef.current = false; }
      put((ms) => [...ms, user, newReply()]);
      persist(); // saved at once: the question is kept even if another chat is opened before the reply
      await answer(user, run);
    } finally { end(run); }
  }, [runReply]);

  /** Asks again for the reply at `i`, as a new version. A reply that was a files note reads the files again. */
  const retry = useCallback(async (i: number) => {
    const target = msgsRef.current[i];
    if (target?.role !== 'assistant') return;
    const run = begin();
    if (!run) return;
    try {
      const eng = await window.lmzh.engineStatus();
      if (run.gone || eng.status !== 'ready') return;
      put((ms) => startVersion(ms, i, newReply()));
      const user = msgsRef.current[i - 1];
      if (target.notice && user?.role === 'user' && (!(await withNamedFiles(user, run)) || run.gone)) return;
      await runReply(toTurns(msgsRef.current.slice(0, i)), run, eng);
    } finally { end(run); }
  }, [runReply]);

  /** Replaces the sent message at `i` with `text` and answers it, as a new version. */
  const edit = useCallback(async (i: number, text: string) => {
    if (!text.trim() || msgsRef.current[i]?.role !== 'user') return;
    const run = begin();
    if (!run) return;
    try {
      if (!(await canSend()) || run.gone) return;
      const old = msgsRef.current[i];
      const user: Message = { id: nextId++, role: 'user', content: text.trim(), reasoning: '', status: 'done',
        ...(old.attachments?.length ? { attachments: old.attachments } : {}) };
      put((ms) => [...startVersion(ms, i, user), newReply()]);
      persist();
      await answer(user, run);
    } finally { end(run); }
  }, [runReply]);

  /** Shows version `k` of the message at `i`. */
  const showVersion = useCallback((i: number, k: number) => {
    if (busyRef.current) return;
    put((ms) => switchVersion(ms, i, k));
    persist();
  }, [persist]);

  /**
   * Stop, whatever is happening: the files question is answered "no"; before the reply starts
   * (reading the message, choosing or loading a model) the run ends at once and a model being
   * loaded is cancelled; a reply stops at once, and if the engine keeps writing anyway it is
   * restarted (ensureStopped).
   */
  const [stopping, setStopping] = useState(false);
  const stop = useCallback(() => {
    if (permissionRef.current) { permissionRef.current('deny'); return; }
    const run = runRef.current;
    if (abort.current) {
      abort.current.abort();
      setStopping(true);
      window.lmzh.ensureStopped(wroteRef.current).catch(() => null).finally(() => setStopping(false));
      return;
    }
    if (!run) return;
    if (switchingRef.current) { switchingRef.current = false; window.lmzh.unloadModel(); }
    run.gone = true;
    const last = msgsRef.current[msgsRef.current.length - 1];
    if (last?.role === 'assistant' && last.status === 'streaming') {
      patchLast((m) => ({ ...m, status: 'stopped', switching: undefined, permission: false }));
      persist();
    }
    end(run);
  }, [persist]);

  const reset = (ms: Message[], id: string | null, title: string, st: ChatSettings, project: string | null = null) => {
    // Whatever the old chat was doing ends here and never writes into the chat opened now. What it
    // wrote so far is kept: saved, as stopped, under its own id, before the other chat opens.
    const run = runRef.current;
    if (run && msgsRef.current.length && !(idRef.current && deletedRef.current.has(idRef.current))) {
      patchLast((m) => (m.status === 'streaming' ? { ...m, status: 'stopped', switching: undefined, permission: false } : m));
      persist();
    }
    epoch.current++;
    if (run) { run.gone = true; end(run); }
    permissionRef.current?.('deny');
    permissionRef.current = null;
    switchingRef.current = false;
    abort.current?.abort();
    abort.current = null;
    modelRef.current = '';
    settingsRef.current = st; setSettingsState(st);
    idRef.current = id; setChatId(id);
    titleRef.current = title;
    titledRef.current = id !== null;
    projectRef.current = project; setProjectId(project);
    msgsRef.current = ms; setMessages(ms);
  };
  /** A new empty chat, inside a project when one is given. */
  const clear = useCallback((project: string | null = null) => reset([], null, 'New chat', defaults, project), [defaults]);
  const open = useCallback(async (id: string) => {
    const c = await window.lmzh.chats.get(id);
    if (!c) return;
    deletedRef.current.delete(id); // a chat brought back from the trash saves again
    reset(fromSaved(c.messages), c.id, c.title, withDefaults(c.settings, defaults), c.projectId ?? null);
  }, [defaults]);
  const renamed = useCallback((title: string) => { titleRef.current = title; titledRef.current = true; }, []);
  /** A chat was deleted: it is never saved again in this session, and if it is open a new chat opens. */
  const deleted = useCallback((id: string) => {
    deletedRef.current.add(id);
    if (idRef.current === id) reset([], null, 'New chat', defaults, null);
  }, [defaults]);
  /** Changes this chat's settings; a saved chat keeps them at once. */
  const setSettings = useCallback((st: ChatSettings) => {
    settingsRef.current = st; setSettingsState(st);
    if (idRef.current) window.lmzh.chats.update(idRef.current, { settings: st });
  }, []);

  return { messages, chatId, projectId, busy, stopping, answerFiles, send, retry, edit, showVersion, stop, clear, open, renamed, deleted, settings, setSettings };
}

export type ChatApi = ReturnType<typeof useChat>;
