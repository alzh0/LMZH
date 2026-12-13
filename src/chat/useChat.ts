// One chat's messages, sending, streaming and Stop; saved after each turn.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Attachment, EngineState, FoundPath, McpTool, SavedMessage, ToolUse } from '../lmzh';
import { documents } from './attachments';
import { errorText, streamReply, type Timings, type ToolCall, type Turn } from './stream';
import { responseFormat, withDefaults, type ChatSettings } from './sampling';
import { startVersion, switchVersion } from './versions';
import { autoTitle } from './autoTitle';
import { fitContext } from './tokens';
import { skillsThatFit } from './skillFit';

export type ReplyDebug = { promptTokens?: number; promptMs?: number; genMs?: number; cached?: number; rounds?: number; engine?: string; totalMs?: number };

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
  /** Technical facts about this reply (shown only with Developer options › Debug info under replies). */
  debug?: ReplyDebug;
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
  /** Document search was used for this reply: which embedding model, how many parts were sent of how many. */
  docSearch?: { model: string; parts: number; total: number };
  /** The graphics card's energy for this reply, in watt-hours. */
  energyWh?: number;
  /** Allow files reading: the files this message named, a note instead of a reply, a question waiting. */
  asked?: FoundPath[];
  notice?: 'files-off' | 'files-denied';
  skipped?: string[];
  permission?: boolean;
  /** Skills read and tools used while writing this reply. */
  tools?: ToolUse[];
  /** Earlier messages left out of this reply's request so the chat fit the model's context. */
  trimmed?: number;
};

export type FileAnswer = 'once' | 'always' | 'deny';

let nextId = 1;

/** Rounds of tool use in one reply, at most: after that the model must answer. */
const MAX_TOOL_ROUNDS = 8;
/** The two tools that read skills (offered only when a skill is in use). */
const SKILL_TOOLS = [
  { type: 'function', function: { name: 'load_skill', description: 'Read the instructions of one of your skills, by its name. Do this before a task that matches the skill.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'The skill name' } }, required: ['name'] } } },
  { type: 'function', function: { name: 'read_skill_file', description: "Read another file that a skill's instructions mention, by the skill name and the file path.",
    parameters: { type: 'object', properties: { name: { type: 'string' }, file: { type: 'string' } }, required: ['name', 'file'] } } },
];

/** The code runner (Skills › Code runner, off by default): the same spec as electron/coderunner.cjs SPEC. */
const RUN_JS_TOOL = { type: 'function', function: { name: 'run_javascript',
  description: 'Run a short piece of JavaScript in a sealed sandbox and get what it prints (console.log) and its last value. '
    + 'Use it to calculate or check something exactly. It has no internet, no files and no timers; it stops after 5 seconds. The user is asked first.',
  parameters: { type: 'object', properties: { code: { type: 'string', description: 'The JavaScript to run.' } }, required: ['code'] } } };

/** Offered only while skill-maker is in use: saves the skill it wrote, after the user allows it. */
const SAVE_SKILL_TOOL = { type: 'function', function: { name: 'save_skill',
  description: 'Save a new skill in LMZH. Use only after the user said yes to saving it. LMZH asks the user to allow it and checks it with the skill scanner.',
  parameters: { type: 'object', properties: {
    name: { type: 'string', description: 'The skill name: lowercase words joined by hyphens' },
    files: { type: 'array', description: 'The files: SKILL.md first, with its full text', items: { type: 'object',
      properties: { path: { type: 'string', description: 'File name, such as SKILL.md or example.md' }, content: { type: 'string', description: 'The full text of the file' } },
      required: ['path', 'content'] } },
  }, required: ['name', 'files'] } } };

/**
 * Images (beta): offered when a picture engine and a picture model are ready. The picture is made only
 * after the user sees the prompt and allows it (or chose "always" for this chat).
 */
const IMAGE_TOOL = { type: 'function', function: { name: 'make_image',
  description: 'Make a picture on this PC with the user\'s picture model. Use it only when the user asks for a picture, drawing, photo, illustration or image. The user sees your prompt and allows it first.',
  parameters: { type: 'object', properties: {
    prompt: { type: 'string', description: 'A detailed description of the picture in English: subject, setting, style, light, colours. Put any words that must appear in the picture in quotes.' },
    shape: { type: 'string', enum: ['square', 'portrait', 'landscape'], description: 'The picture\'s shape' },
  }, required: ['prompt'] } } };
const IMAGE_SYSTEM = 'You can make pictures with the make_image tool, on this PC. Use it only when the user asks for a picture. After it, say in one short sentence that the picture is above; do not describe details you cannot see.';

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
    // A tool still asking or running when the chat is saved is shown as not finished when it is opened again.
    ...(m.tools?.length ? { tools: m.tools.map((t) => (t.status === 'asking' ? { ...t, status: 'denied' as const } : t.status === 'running' ? { ...t, status: 'error' as const } : t)) } : {}),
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
/**
 * The chat as turns for the model. Pictures go along as picture parts when the model can see
 * (`vision`); otherwise each is named in the text instead.
 */
export function toTurns(ms: Message[], vision = true): Turn[] {
  const out: Turn[] = [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const next = ms[i + 1];
    if (m.role === 'user' && next?.role === 'assistant' && !contentFor(next)) { i++; continue; }
    const pics = (m.attachments ?? []).filter((a) => a.image);
    const text = [contentFor(m), ...(!vision ? pics.map((p) => `[A picture: ${p.name}]`) : [])].filter(Boolean).join('\n\n');
    if (!text && !(vision && pics.length)) continue;
    const prev = out[out.length - 1];
    if (vision && pics.length) {
      const parts = [...(text ? [{ type: 'text' as const, text }] : []), ...pics.map((p) => ({ type: 'image_url' as const, image_url: { url: p.image! } }))];
      out.push({ role: m.role, content: parts });
    } else if (prev && prev.role === m.role && typeof prev.content === 'string') prev.content += `\n\n${text}`;
    else out.push({ role: m.role, content: text });
  }
  return out;
}

/** True when a message in `ms` holds a picture. */
export const hasPictures = (ms: Message[]) => ms.some((m) => m.attachments?.some((a) => a.image));
const newReply = (): Message => ({ id: nextId++, role: 'assistant', content: '', reasoning: '', status: 'streaming' });

/**
 * One send, retry or edit, from the click to the end of its reply. `gone` is set when it must not
 * touch the chat any more: another chat was opened, or Stop already ended it.
 */
type Run = { gone: boolean };

/** A reply this fast or faster gets an automatic title when chat names are set to "when the model is quick". */
export const QUICK_TITLE_SPEED = 30;

/**
 * `everyChat`: what Settings adds to every chat (system text from name, preferences and style; Thinking;
 * when chats get automatic names).
 */
export function useChat(engine: EngineState, onSaved: () => void, defaults: ChatSettings, everyChat: { system: string; thinking: boolean; autoTitle?: 'always' | 'fast' | 'never' }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const projectRef = useRef<string | null>(null);
  // Skills pinned in this chat: their instructions go with every reply until unpinned (saved with the chat).
  const pinnedRef = useRef<string[]>([]);
  const [pinned, setPinnedState] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const runRef = useRef<Run | null>(null);
  const abort = useRef<AbortController | null>(null);
  const wroteRef = useRef(false); // the reply being streamed has received its first piece
  const deletedRef = useRef(new Set<string>()); // chats deleted in this session: never saved again
  const switchingRef = useRef(false); // the auto switch is loading a model
  const permissionRef = useRef<((a: FileAnswer) => void) | null>(null);
  const toolAskRef = useRef<((a: FileAnswer, edited?: string) => void) | null>(null); // a tool use waiting for the user's answer (and an edited picture prompt)
  const imageAlwaysRef = useRef(new Set<string>()); // chats where "always make pictures" was chosen (until LMZH closes)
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
      pinnedSkills: pinnedRef.current,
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

  /**
   * The pinned skills' instructions, for every reply of this chat. They go in the system
   * instructions, which are never trimmed in a long chat, so a pin holds for the whole chat.
   */
  const pinnedText = async () => {
    if (!pinnedRef.current.length) return '';
    const got = await Promise.all(pinnedRef.current.map((n) => window.lmzh.skills.load(n).catch(() => null)));
    const parts = got.filter((g) => g?.ok).map((g) => `## Skill "${g!.skill}"\n${g!.text}`);
    return parts.length ? `The user pinned these skills for this whole chat. Follow them in every reply:\n\n${parts.join('\n\n')}` : '';
  };

  /**
   * What the model may use in this reply: the skills that fit the user's message (by name and description; none
   * for a message no skill fits, so a model never guesses a skill from an unknown word) and the tools of the
   * user's MCP servers.
   */
  const toolOffer = async (message: string) => {
    const [system, mcp, code] = await Promise.all([
      window.lmzh.skills.system().then((s) => skillsThatFit(s, message)).catch(() => ''),
      window.lmzh.mcp.tools().catch(() => [] as McpTool[]),
      window.lmzh.code.status().catch(() => null),
    ]);
    const maker = /^- skill-maker(-copy(-\d+)?)?:/m.test(system); // skill-maker is in use: it may save what it writes
    const pictures = (await window.lmzh.images.chatReady().catch(() => ({ ready: false }))).ready;
    const specs: unknown[] = [...(system ? SKILL_TOOLS : []), ...(maker ? [SAVE_SKILL_TOOL] : []), ...(pictures ? [IMAGE_TOOL] : []), ...mcp.map((t) => t.spec),
      ...(code?.on ? [RUN_JS_TOOL] : [])]; // the code runner, only when it is turned on (Skills › Code runner)
    return { system: [system, pictures ? IMAGE_SYSTEM : ''].filter(Boolean).join('\n\n'), specs, mcp };
  };

  const patchTool = (id: string, patch: Partial<ToolUse>) =>
    patchLast((m) => ({ ...m, tools: (m.tools ?? []).map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  /**
   * Makes a picture for the chat (the card `id` already in the last message), showing its progress on the
   * card. Returns what the model is told. The picture model loads only now and unloads after.
   */
  const makeImage = async (id: string, prompt: string, shape: string, run: Run, signal?: AbortSignal): Promise<string> => {
    patchTool(id, { status: 'running', args: prompt, progress: 'Loading the picture model…' });
    const off = window.lmzh.images.onProgress((ev) => {
      if (run.gone || ev.state !== 'working') return;
      const text = ev.stage === 'sampling' && ev.total ? `Drawing: step ${ev.step} of ${ev.total}` : ev.stage === 'loading' ? 'Loading the picture model…' : 'Finishing the picture…';
      patchTool(id, { progress: text });
    });
    const onAbort = () => { window.lmzh.images.stop().catch(() => {}); };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const r = await window.lmzh.images.generate({ kit: '', prompt, width: 1024, height: 1024, steps: 0, cfg: 0, seed: -1, count: 1,
        inChat: true, shape: shape === 'portrait' || shape === 'landscape' ? shape : 'square' });
      if (r.stopped || signal?.aborted) { if (!run.gone) patchTool(id, { status: 'denied', progress: undefined, result: 'Stopped.' }); return 'Stopped by the user.'; }
      const pic = r.pictures[0];
      if (!run.gone) patchTool(id, { status: 'done', progress: undefined, pictures: r.pictures.map((x) => x.id), label: `Picture made with ${r.kit ?? pic.kit.label}`,
        result: `${pic.width} × ${pic.height}, seed ${pic.seed}, ${(pic.ms / 1000).toFixed(1)} s` });
      return `The picture was made and is shown to the user above (${pic.width} × ${pic.height}). Tell the user in one short sentence. Do not describe details you cannot see.`;
    } catch (e) {
      const msg = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
      if (!run.gone) patchTool(id, { status: 'error', progress: undefined, result: msg });
      return `The picture could not be made: ${msg} Tell the user briefly.`;
    } finally { off(); signal?.removeEventListener('abort', onAbort); }
  };

  /**
   * Runs one tool the model asked for and returns its answer for the model. Skills are read at
   * once (they are only text); a tool from an MCP server runs only after the user allows it in
   * this chat (Allow this once / Always allow this tool in this chat / Don't allow).
   */
  const useTool = async (c: ToolCall, mcp: McpTool[], run: Run, signal?: AbortSignal, offered?: Set<string>, denied?: Set<string>): Promise<string> => {
    // A tool the user said no to in this reply is not asked about again: the model gets the same answer.
    if (denied?.has(c.name)) return 'The user already said no to this tool in this reply. Do not ask for it again: answer without it.';
    // Only a tool that was offered in this reply is carried out (a model can write any name).
    if (offered && !offered.has(c.name)) return `There is no tool named ${c.name}. Answer without it.`;
    let args: Record<string, unknown> = {};
    try { const a = JSON.parse(c.arguments || '{}'); if (a && typeof a === 'object') args = a; } catch { /* left empty */ }
    const id = `${c.id}-${nextId++}`;
    // What the card shows; the rest still reaches the model, and the card says how much.
    const shown = (s: string) => (s.length > 4000 ? `${s.slice(0, 4000)}…\n(${s.length - 4000} more characters were sent to the model)` : s);
    const add = (t: Omit<ToolUse, 'id'>) => patchLast((m) => ({ ...m, tools: [...(m.tools ?? []), { id, ...t }] }));
    if (c.name === 'load_skill' || c.name === 'read_skill_file') {
      const name = String(args.name ?? '');
      add({ kind: 'skill', name: c.name, label: c.name === 'load_skill' ? `Skill: ${name}` : `Skill file: ${name} › ${String(args.file ?? '')}`, args: JSON.stringify(args), status: 'running' });
      const r = c.name === 'load_skill' ? await window.lmzh.skills.load(name) : await window.lmzh.skills.readFile(name, String(args.file ?? ''));
      // A skill that does not exist: a calm line for the user ("No skill called x"); what the model is told stays between it and LMZH.
      if (!run.gone) patchTool(id, r.ok ? { status: 'done', result: shown(r.text) } : r.missing
        ? { status: 'done', quiet: true, label: `No skill called "${name}"`, result: undefined }
        : { status: 'error', result: shown(r.text) });
      return r.text;
    }
    if (c.name === 'save_skill') {
      // Always asked: the user sees the skill and allows saving it (once only, never "always").
      const files = Array.isArray(args.files) ? args.files as { path?: unknown; content?: unknown }[] : [];
      const preview = files.map((f) => `── ${String(f?.path ?? '')} ──\n${String(f?.content ?? '')}`).join('\n\n');
      add({ kind: 'tool', name: c.name, label: `Save the new skill "${String(args.name ?? '')}" in LMZH`, args: preview || JSON.stringify(args, null, 2), status: 'asking' });
      if (signal?.aborted) return 'Stopped by the user.';
      const answer = await new Promise<FileAnswer>((res) => {
        toolAskRef.current = res;
        signal?.addEventListener('abort', () => res('deny'), { once: true }); // Stop also answers the question
      });
      toolAskRef.current = null;
      if (run.gone) return '';
      if (answer === 'deny') { patchTool(id, { status: 'denied' }); denied?.add(c.name); return 'The user did not allow saving the skill. Do not try again unless they ask.'; }
      patchTool(id, { status: 'running' });
      try {
        const r = await window.lmzh.skills.saveNew({ name: String(args.name ?? ''), files: files.map((f) => ({ path: String(f?.path ?? ''), content: String(f?.content ?? '') })) });
        const text = r.added
          ? `Saved: the skill "${r.added}" is in LMZH now and in use.${r.scan ? ` The skill scanner said: ${r.scan.verdict}.` : ''} Tell the user it is saved, and that they can use it by asking for the task or by typing /${r.added}.`
          : 'Not saved: the user cancelled after the skill scanner warned about it.';
        if (!run.gone) patchTool(id, { status: r.added ? 'done' : 'denied', result: text });
        return text;
      } catch (e) {
        const msg = `Not saved: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)} Fix it and call save_skill again.`;
        if (!run.gone) patchTool(id, { status: 'error', result: msg });
        return msg;
      }
    }
    if (c.name === 'make_image') {
      // The user sees the prompt (and may change it) before anything is made, unless "always" for this chat.
      let prompt = String(args.prompt ?? '').trim().slice(0, 4000);
      if (!prompt) return 'Write a prompt for the picture first.';
      add({ kind: 'image', name: c.name, label: 'Make a picture', args: prompt, status: 'asking' });
      await persist();
      if (run.gone) return '';
      const chatId = idRef.current ?? '';
      if (!chatId || !imageAlwaysRef.current.has(chatId)) {
        if (signal?.aborted) return 'Stopped by the user.';
        let edited: string | undefined;
        const answer = await new Promise<FileAnswer>((res) => {
          toolAskRef.current = (a, e) => { edited = e; res(a); };
          signal?.addEventListener('abort', () => res('deny'), { once: true });
        });
        toolAskRef.current = null;
        if (run.gone) return '';
        if (answer === 'deny') { patchTool(id, { status: 'denied' }); denied?.add(c.name); return 'The user did not want this picture. Do not make another unless they ask.'; }
        if (answer === 'always' && chatId) imageAlwaysRef.current.add(chatId); // never for a chat without its id (that would be every new chat)
        if (edited && edited.trim()) prompt = edited.trim().slice(0, 4000);
      }
      return makeImage(id, prompt, String(args.shape ?? ''), run, signal);
    }
    if (c.name === 'run_javascript') {
      // The code runner: the card shows the code itself; it runs only after the user allows it in this chat.
      const code = String(args.code ?? '');
      add({ kind: 'tool', name: c.name, label: 'Run JavaScript in the sandbox (no internet, no files)', args: code, status: 'asking' });
      await persist();
      if (run.gone) return '';
      const chatId = idRef.current ?? '';
      let answer: FileAnswer = 'once';
      if (!(await window.lmzh.code.allowed(chatId))) {
        if (run.gone || signal?.aborted) return 'Stopped by the user.';
        answer = await new Promise<FileAnswer>((res) => {
          toolAskRef.current = res;
          signal?.addEventListener('abort', () => res('deny'), { once: true });
        });
        toolAskRef.current = null;
        if (run.gone) return '';
        if (answer === 'deny') {
          patchTool(id, { status: 'denied' });
          denied?.add(c.name);
          return 'The user did not allow running code. Do not ask for it again in this reply: answer without it, and say so briefly.';
        }
      }
      if (run.gone || signal?.aborted) { if (!run.gone) patchTool(id, { status: 'denied' }); return 'Stopped by the user.'; }
      patchTool(id, { status: 'running' });
      const r = await window.lmzh.code.run(chatId, code, answer === 'always' ? 'always' : 'once')
        .catch((e: unknown) => ({ ok: false, text: `The code runner failed: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)}` }));
      if (!run.gone) patchTool(id, { status: r.ok ? 'done' : 'error', result: shown(r.text) });
      return r.text;
    }
    const tool = mcp.find((t) => t.key === c.name);
    if (!tool) return `There is no tool named ${c.name}. Answer without it.`;
    const label = `${tool.serverName} › ${tool.tool}`;
    add({ kind: 'tool', name: c.name, label, args: JSON.stringify(args, null, 2), status: 'asking' });
    await persist(); // the chat needs its id: "Always allow" belongs to this chat only
    if (run.gone) return '';
    const chatId = idRef.current ?? '';
    let answer: FileAnswer = 'once';
    if (!(await window.lmzh.mcp.allowed(chatId, c.name))) {
      if (run.gone || signal?.aborted) return 'Stopped by the user.';
      answer = await new Promise<FileAnswer>((res) => {
        toolAskRef.current = res;
        signal?.addEventListener('abort', () => res('deny'), { once: true }); // Stop also answers the question
      });
      toolAskRef.current = null;
      if (run.gone) return '';
      if (answer === 'deny') {
        patchTool(id, { status: 'denied' });
        denied?.add(c.name);
        return 'The user did not allow this tool. Do not ask for it again in this reply: answer without it, and say so briefly.';
      }
    }
    if (run.gone || signal?.aborted) { if (!run.gone) patchTool(id, { status: 'denied' }); return 'Stopped by the user.'; }
    patchTool(id, { status: 'running' });
    // Stop ends the wait at once (a slow tool would otherwise hold the chat for up to two minutes).
    const stopped = new Promise<{ ok: boolean; text: string }>((res) => {
      const done = () => { window.lmzh.mcp.cancel().catch(() => {}); res({ ok: false, text: 'Stopped by the user.' }); };
      if (signal?.aborted) done(); else signal?.addEventListener('abort', done, { once: true });
    });
    const r = await Promise.race([window.lmzh.mcp.call(chatId, c.name, args, answer === 'always' ? 'always' : 'once')
      .catch((e: unknown) => ({ ok: false, text: `The tool failed: ${e instanceof Error ? e.message : String(e)}` })), stopped]);
    if (!run.gone) patchTool(id, { status: r.ok ? 'done' : 'error', result: shown(r.text) });
    return r.text;
  };

  /**
   * The turns for a reply. When the newest question's attached text is too long for the model (more than
   * half its context), document search sends only the parts most related to the question, found with the
   * local embedding model (Settings › Models › Document search); the reply says so. Otherwise, as before.
   */
  const docTurns = async (ms: Message[], eng: EngineState, run: Run): Promise<Turn[]> => {
    const vision = !!eng.vision;
    const at = ms.map((m) => m.role).lastIndexOf('user');
    const user = ms[at];
    const docs = (user?.attachments ?? []).filter((a) => !a.image && a.text);
    const budget = Math.floor((eng.context || 8192) * 0.5 * 3.2); // characters: about half the context
    if (!user || !docs.length || docs.reduce((a, d) => a + d.text.length, 0) <= budget || !user.content.trim()) return toTurns(ms, vision);
    patchLast((m) => ({ ...m, switching: 'Searching the attached files…' }));
    const r = await window.lmzh.docs.search({ query: user.content, docs: docs.map((d) => ({ name: d.name, text: d.text })), budgetChars: budget }).catch(() => null);
    if (run.gone) return [];
    patchLast((m) => ({ ...m, switching: undefined }));
    if (!r || !r.used) return toTurns(ms, vision);
    patchLast((m) => ({ ...m, docSearch: { model: r.model, parts: r.parts, total: r.total } }));
    const found = new Map(r.docs.map((d) => [d.name, d.text]));
    const swapped = { ...user, attachments: (user.attachments ?? []).map((a) => (found.has(a.name) && !a.image ? { ...a, text: found.get(a.name)! } : a)) };
    return toTurns(ms.map((m, i) => (i === at ? swapped : m)), vision);
  };

  /** The answer to a tool question in the chat: once, always (this tool in this chat) or no. */
  const answerTool = useCallback((a: FileAnswer, edited?: string) => toolAskRef.current?.(a, edited), []);

  /**
   * /image: a picture straight from the user's words, without the chat model (the user typed the prompt,
   * so nothing is asked). It shows as a question and a picture card in the chat.
   */
  const sendImage = useCallback(async (prompt: string) => {
    const text = prompt.trim().slice(0, 4000);
    if (!text) return;
    const run = begin();
    if (!run) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const user: Message = { id: nextId++, role: 'user', content: `/image ${text}`, reasoning: '', status: 'done' };
      if (!idRef.current) { titleRef.current = titleFrom(text); titledRef.current = false; }
      const id = `image-${nextId++}`;
      put((ms) => [...ms, user, { ...newReply(), tools: [{ id, kind: 'image', name: 'make_image', label: 'Make a picture', args: text, status: 'running' }] }]);
      persist();
      await makeImage(id, text, 'square', run, ctrl.signal);
      if (!run.gone) patchLast((m) => ({ ...m, status: ctrl.signal.aborted ? 'stopped' : 'done' }));
    } finally {
      if (abort.current === ctrl) abort.current = null;
      if (!run.gone) { end(run); await persist(); }
    }
  }, [persist]);

  /** Streams a reply into the last message, answering `turns`. */
  const runReply = useCallback(async (turns: Turn[], run: Run, eng: EngineState, auto?: string) => {
    if (run.gone) return;
    window.lmzh.idle.touch(true).catch(() => {}); // a reply is being written: never auto-unloaded meanwhile
    try { await runReplyInner(turns, run, eng, auto); } finally { window.lmzh.idle.touch(false).catch(() => {}); }
  }, [persist, onSaved]);
  const runReplyInner = async (turns: Turn[], run: Run, eng: EngineState, auto?: string) => {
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
      // Skills and tools the model may use in this reply (none for Colibri, which has no tool calls).
      // A JSON answer format sends no tools, so no skill or tool text either (it would name tools the model lacks).
      const asked = [...msgsRef.current].reverse().find((m) => m.role === 'user')?.content ?? '';
      const offer = eng.backend === 'colibri' || responseFormat(settingsRef.current) ? { system: '', specs: [], mcp: [] as McpTool[] } : await toolOffer(asked);
      const system = [everyRef.current.system, await pinnedText(), offer.system].filter(Boolean).join('\n\n');
      // A chat longer than the model's context: older messages are left out when the chat's setting says so.
      const st = settingsRef.current;
      const allSystem = [st.systemPrompt, system].filter(Boolean).join('\n\n');
      let trimmed = 0;
      const fit = async (ts: Turn[]) => {
        const f = await fitContext(eng, ts, allSystem, st.overflow ?? 'stop', st.maxTokens);
        if (run.gone) throw new Error('gone');
        if (f.dropped) { trimmed += f.dropped; const n = trimmed; patchLast((m) => ({ ...m, trimmed: n })); }
        return f.turns;
      };
      let convo: Turn[] = await fit(turns);
      let roundText = '';
      let timings: Timings | undefined;
      const onDelta = (kind: 'content' | 'reasoning', piece: string) => {
        if (kind === 'content' && !thinkEnd) thinkEnd = performance.now();
        if (kind === 'content') roundText += piece;
        wroteRef.current = true;
        pending[kind] += piece;
        if (!frame) frame = requestAnimationFrame(flush);
      };
      // The model may ask for tools; their answers go back to it, until it writes its reply.
      const offeredNames = new Set((offer.specs as { function?: { name?: string } }[]).map((x) => String(x?.function?.name ?? '')));
      const denied = new Set<string>(); // tools the user said no to in this reply: no longer offered
      let toolRounds = 0;
      for (let round = 0; ; round++) {
        // A tool's answer (a skill's text, a long file) can push the chat past the context: fit it again.
        if (round > 0) convo = await fit(convo);
        const specs = (offer.specs as { function?: { name?: string } }[]).filter((x) => !denied.has(String(x?.function?.name ?? '')));
        const r = await streamReply(eng, convo, settingsRef.current, system, everyRef.current.thinking, ctrl.signal, onDelta,
          round < MAX_TOOL_ROUNDS ? specs as typeof offer.specs : []);
        timings = r.timings ?? timings;
        toolRounds = round;
        if (!r.toolCalls.length || round >= MAX_TOOL_ROUNDS) break; // no tools after the last round, whatever the model writes
        if (frame) { cancelAnimationFrame(frame); flush(); }
        convo = [...convo, { role: 'assistant', content: roundText,
          tool_calls: r.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })) }];
        if (roundText.trim()) pending.content += '\n\n';
        roundText = '';
        for (const c of r.toolCalls) {
          const answer = await useTool(c, offer.mcp, run, ctrl.signal, offeredNames, denied);
          if (run.gone || ctrl.signal.aborted) throw new Error('stopped');
          convo = [...convo, { role: 'tool', tool_call_id: c.id, content: answer }];
        }
      }
      if (frame) { cancelAnimationFrame(frame); flush(); }
      if (!run.gone) {
        modelRef.current = eng.model;
        patchLast((m) => ({
          ...m, status: 'done',
          thinkMs: m.reasoning ? (thinkEnd || performance.now()) - started : undefined,
          tokensPerSec: timings?.predicted_per_second, tokens: timings?.predicted_n,
          debug: { promptTokens: timings?.prompt_n, promptMs: timings?.prompt_ms, genMs: timings?.predicted_ms, cached: timings?.cache_n,
            rounds: toolRounds + 1, engine: eng.backend || 'llama.cpp', totalMs: Math.round(performance.now() - started) },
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
      if (abort.current === ctrl) abort.current = null; // the reply is done: Stop has nothing to stop now
      const energy = meter ? await window.lmzh.power.end(meter).catch(() => null) : null;
      if (!run.gone) {
        if (energy && energy.wh > 0) patchLast((m) => ({ ...m, energyWh: energy.wh }));
        end(run);
        await persist();
      }
    }
    if (run.gone) return;

    // The automatic title: after the first reply, unless renamed or turned off (Settings › General ›
    // Chat options). "When the model is quick" skips it after a slow first reply (it costs a second request).
    const ms = msgsRef.current;
    const titles = everyRef.current.autoTitle ?? 'always';
    const quick = (ms[1]?.tokensPerSec ?? 0) >= QUICK_TITLE_SPEED;
    if (titles !== 'never' && (titles === 'always' || quick)
      && !titledRef.current && ms.length >= 2 && ms[1].status === 'done' && ms[1].content && idRef.current) {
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
  };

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
    const files = msgsRef.current.find((m) => m.id === user.id)?.attachments?.length ?? 0;
    const sw = await autoSwitchFor(user.content, files, run);
    if (sw === false || run.gone) return;
    let eng = sw?.engine ?? await window.lmzh.engineStatus();
    if (run.gone) return;
    // Unloaded for being idle: load the same model again first.
    if (eng.status === 'idle' && eng.idleUnloaded) {
      const was = eng.idleUnloaded;
      patchLast((m) => ({ ...m, switching: `Loading ${was.name} again…` }));
      eng = await window.lmzh.loadModel(was.file).catch((): EngineState => ({ ...eng, status: 'error', error: 'It did not load.' }));
      if (run.gone) return;
      patchLast((m) => ({ ...m, switching: undefined }));
    }
    if (eng.status !== 'ready' || !eng.port) {
      patchLast((m) => ({ ...m, status: 'error', error: 'No model is loaded. Choose one from the model menu.' }));
      await persist();
      return;
    }
    // A picture in this message needs a model that can see.
    const sent = msgsRef.current.find((m) => m.id === user.id);
    if (sent && hasPictures([sent]) && !eng.vision && eng.backend !== 'colibri') {
      patchLast((m) => ({ ...m, status: 'error', error: `${eng.model} cannot see pictures. Choose a model marked "Sees pictures" on the Models page (it needs its picture add-on, an mmproj file, in the same folder).` }));
      await persist();
      return;
    }
    await runReply(await docTurns(msgsRef.current.slice(0, -1), eng, run), run, eng, sw?.reason);
  };

  /** True when a message can be sent now: a model is ready, or the auto switch will load one. */
  const canSend = async () => engineRef.current.status === 'ready' || !!engineRef.current.idleUnloaded || (await window.lmzh.auto.get()).on;

  const send = useCallback(async (text: string, attachments: Attachment[] = []) => {
    if (!text.trim() && !attachments.length) return;
    const run = begin();
    if (!run) return;
    try {
      if (!(await canSend()) || run.gone) return;
      // "/skill-name what to do": that skill's instructions go with this message (as a card the user sees).
      let body = text.trim();
      const cmd = body.match(/^\/([\w.-]+)(?:\s+([\s\S]*))?$/);
      if (cmd) {
        const skill = await window.lmzh.skills.load(cmd[1]).catch(() => null);
        if (run.gone) return;
        if (skill?.ok) {
          attachments = [{ name: `Skill: ${skill.skill}`, text: `Follow these instructions (the skill "${skill.skill}") for this message:\n\n${skill.text}` }, ...attachments];
          body = (cmd[2] ?? '').trim();
        }
      }
      const user: Message = { id: nextId++, role: 'user', content: body, reasoning: '', status: 'done',
        ...(attachments.length ? { attachments } : {}) };
      if (!idRef.current) { titleRef.current = titleFrom(body || attachments[0]?.name || ''); titledRef.current = false; }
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
      let eng = await window.lmzh.engineStatus();
      if (run.gone) return;
      // Unloaded for being idle: load the same model again first (as sending does).
      if (eng.status === 'idle' && eng.idleUnloaded) {
        eng = await window.lmzh.loadModel(eng.idleUnloaded.file).catch((): EngineState => ({ ...eng, status: 'error', error: 'It did not load.' }));
        if (run.gone) return;
      }
      if (eng.status !== 'ready') {
        put((ms) => startVersion(ms, i, { ...newReply(), status: 'error', error: 'No model is loaded. Choose one from the model menu, then retry.' }));
        await persist();
        return;
      }
      put((ms) => startVersion(ms, i, newReply()));
      const user = msgsRef.current[i - 1];
      if (target.notice && user?.role === 'user' && (!(await withNamedFiles(user, run)) || run.gone)) return;
      await runReply(await docTurns(msgsRef.current.slice(0, i), eng, run), run, eng);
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
  const stoppingRef = useRef(false); // one engine check at a time: a second Stop click never starts another
  const stop = useCallback(() => {
    if (permissionRef.current) { permissionRef.current('deny'); return; }
    if (toolAskRef.current) toolAskRef.current('deny'); // a tool question waiting: no, and the reply stops below
    const run = runRef.current;
    if (abort.current) {
      abort.current.abort();
      if (stoppingRef.current) return;
      stoppingRef.current = true;
      setStopping(true);
      window.lmzh.ensureStopped(wroteRef.current).catch(() => null).finally(() => { stoppingRef.current = false; setStopping(false); });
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

  const reset = (ms: Message[], id: string | null, title: string, st: ChatSettings, project: string | null = null, pins: string[] = []) => {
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
    toolAskRef.current?.('deny');
    toolAskRef.current = null;
    switchingRef.current = false;
    if (abort.current) {
      abort.current.abort();
      window.lmzh.ensureStopped(wroteRef.current).catch(() => null); // as Stop does, if the engine keeps writing
    }
    abort.current = null;
    modelRef.current = '';
    settingsRef.current = st; setSettingsState(st);
    idRef.current = id; setChatId(id);
    titleRef.current = title;
    titledRef.current = id !== null;
    projectRef.current = project; setProjectId(project);
    pinnedRef.current = pins; setPinnedState(pins);
    msgsRef.current = ms; setMessages(ms);
  };
  /** A new empty chat, inside a project when one is given. */
  const clear = useCallback((project: string | null = null) => reset([], null, 'New chat', defaults, project), [defaults]);
  const open = useCallback(async (id: string) => {
    if (id === idRef.current) return; // already open: never cut off a reply that is being written
    await saving.current; // the last save first, so the chat read below is complete
    const c = await window.lmzh.chats.get(id);
    if (!c) return;
    deletedRef.current.delete(id); // a chat brought back from the trash saves again
    reset(fromSaved(c.messages), c.id, c.title, withDefaults(c.settings, defaults), c.projectId ?? null, c.pinnedSkills ?? []);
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

  /**
   * Branch from here: a new chat with this chat's messages up to answer `i` (the versions on screen),
   * its settings, project and pinned skills. The original chat is not changed. Opens the new chat.
   */
  const branchFrom = useCallback(async (i: number) => {
    if (busyRef.current || i < 0 || i >= msgsRef.current.length) return null;
    const ms = toSaved(msgsRef.current.slice(0, i + 1)).map(({ alts, altIndex, ...m }) => m);
    const title = `${titleRef.current || 'Chat'} (branch)`.slice(0, 200);
    const saved = await window.lmzh.chats.save({ title, model: modelRef.current || engineRef.current.model, messages: ms,
      settings: settingsRef.current, projectId: projectRef.current, pinnedSkills: pinnedRef.current });
    onSaved();
    await open(saved.id);
    return saved.id;
  }, [onSaved]);

  /** A fresh chat with this chat's settings, project and pinned skills (/clear). The old chat stays saved. */
  const startOver = useCallback(() => {
    reset([], null, 'New chat', settingsRef.current, projectRef.current, pinnedRef.current);
  }, []);

  /** Pins or unpins a skill for this chat; a saved chat keeps it at once. */
  const setPin = useCallback((name: string, on: boolean) => {
    const next = on ? [...new Set([...pinnedRef.current, name])].slice(0, 10) : pinnedRef.current.filter((n) => n !== name);
    pinnedRef.current = next; setPinnedState(next);
    if (idRef.current) window.lmzh.chats.update(idRef.current, { pinnedSkills: next });
    else if (msgsRef.current.length) persist();
  }, [persist]);

  return { messages, chatId, projectId, busy, pinned, setPin, startOver, branchFrom, stopping, answerFiles, answerTool, sendImage, send, retry, edit, showVersion, stop, clear, open, renamed, deleted, settings, setSettings };
}

export type ChatApi = ReturnType<typeof useChat>;
