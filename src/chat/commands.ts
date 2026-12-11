// LMZH's own "/" commands in the message box. A command runs in the app and is never sent to the
// model; none of them goes online. A skill with the same name as a command is reached through the
// Skills page (the command wins in the message box).
import type { EngineState, LoadSettings } from '../lmzh';
import type { ModelsApi } from '../models/useModels';
import type { ChatApi } from './useChat';

export type Command = { name: string; about: string; arg?: string };

export const COMMANDS: Command[] = [
  { name: 'help', about: 'Every command, with what it does' },
  { name: 'new', about: 'Start a new chat' },
  { name: 'clear', about: 'Start over in a fresh chat with the same settings (this chat stays in Recents)' },
  { name: 'retry', about: 'Write the last answer again' },
  { name: 'rename', about: 'Rename this chat', arg: 'new name' },
  { name: 'export', about: 'Save this chat as a Markdown or text file', arg: 'md or txt' },
  { name: 'model', about: 'Switch the model, or open Models', arg: 'part of a model name' },
  { name: 'stop', about: 'Stop the answer being written' },
  { name: 'context', about: 'How much of the context this chat uses' },
  { name: 'compress', about: 'Conversation memory: full, 8-bit or 4-bit (more context, tiny quality cost)', arg: 'full, 8 or 4' },
  { name: 'skills', about: 'The skills you can use' },
  { name: 'pin', about: 'Pin or unpin a skill for this whole chat', arg: 'skill name' },
  { name: 'tools', about: 'Tool servers and what this chat may use' },
  { name: 'internet', about: 'Whether LMZH may go online, and where to change it' },
  { name: 'file-access', about: 'Whether this chat may read files on your PC' },
  { name: 'report', about: 'Report a problem' },
  { name: 'image', about: 'Make a picture from your words, on this PC (Images, beta)', arg: 'what the picture shows' },
];

const BUILT_IN = new Set(COMMANDS.map((c) => c.name));
/** True when "/name ..." is one of LMZH's own commands. */
export const isCommand = (name: string) => BUILT_IN.has(name.toLowerCase());

/** What a command shows above the message box: a title, a few lines, and up to two buttons. */
export type CommandNote = { title: string; lines: string[]; actions?: { label: string; run: () => void }[]; error?: boolean };

export type CommandContext = {
  chat: ChatApi; engine: EngineState; models: ModelsApi;
  onManage: () => void; onSkills: () => void; onPrivacy: () => void; onFileSetting?: () => void; onReport?: () => void;
  onListChanged: () => void;
  /** Shows a note at once while a slow command (a model load) is still running. */
  onProgress?: (n: CommandNote) => void;
};

const BUSY_NOTE = 'Wait for the answer to finish, or /stop it first.';
const baseName = (file: string) => file.split(/[\\/]/).pop() ?? file;
const ctxLabel = (n: number) => (n >= 1024 ? `${Math.round(n / 1024)}k` : String(n));
const KV: Record<string, LoadSettings['kvCache']> = { full: 'f16', '16': 'f16', f16: 'f16', '8': 'q8_0', q8: 'q8_0', q8_0: 'q8_0', '4': 'q4_0', q4: 'q4_0', q4_0: 'q4_0' };
const KV_WORDS: Record<LoadSettings['kvCache'], string> = { f16: 'Full (16-bit)', q8_0: 'Compact (8-bit)', q4_0: 'Smallest (4-bit)' };

/** Runs a command; returns what to show (null: nothing to show). */
export async function runCommand(c: CommandContext, name: string, arg: string): Promise<CommandNote | null> {
  const { chat, engine, models } = c;
  const id = chat.chatId;
  const note = (title: string, lines: string[], actions?: CommandNote['actions'], error = false): CommandNote => ({ title, lines, actions, error });
  switch (name.toLowerCase()) {
    case 'help':
      return note('Commands', COMMANDS.map((k) => `/${k.name}${k.arg ? ` <${k.arg}>` : ''}: ${k.about}`).concat('/<skill name> <message>: use a skill for one message'));
    case 'new':
      chat.clear();
      return null;
    case 'image':
      if (!arg.trim()) return note('/image', ['Write what the picture should show, for example: /image a lighthouse at dusk, photo']);
      if (chat.busy) return note('Not now', [BUSY_NOTE], undefined, true);
      {
        const ready = await window.lmzh.images.chatReady().catch(() => ({ ready: false, kit: '' }));
        if (!ready.ready) return note('Images is not ready', ['Pictures need the picture engine and a picture model (Images, in the sidebar), and "Pictures in chats" on in Settings › Images.'], undefined, true);
      }
      chat.sendImage(arg);
      return null;
    case 'clear':
      if (!chat.messages.length) return note('Nothing to clear', ['This chat is already empty.']);
      chat.startOver();
      return note('Started over', ['A fresh chat with the same settings and pinned skills. The earlier chat is still in Recents.']);
    case 'retry': {
      const i = chat.messages.map((m) => m.role).lastIndexOf('assistant');
      if (i < 0) return note('Nothing to retry', ['There is no answer in this chat yet.'], undefined, true);
      if (chat.busy) return note('Not now', [BUSY_NOTE], undefined, true);
      if (engine.status !== 'ready' && !engine.idleUnloaded) return note('Not now', ['Load a model first (the model menu, or /model and a name).'], undefined, true);
      chat.retry(i);
      return null;
    }
    case 'rename': {
      const title = arg.trim().slice(0, 200);
      if (!title) return note('Rename', ['Type the new name after the command, like /rename Trip plans.'], undefined, true);
      if (!id) return note('Not saved yet', ['Send a message first, then rename the chat.'], undefined, true);
      await window.lmzh.chats.update(id, { title });
      chat.renamed(title);
      c.onListChanged();
      return note('Renamed', [`This chat is now called "${title}".`]);
    }
    case 'export': {
      if (!id) return note('Not saved yet', ['Send a message first, then export the chat.'], undefined, true);
      const word = arg.trim().toLowerCase().replace(/^\./, '');
      if (word && !['md', 'markdown', 'txt', 'text'].includes(word)) return note('Export', [`"${arg.trim()}" is not a format LMZH saves. Type /export md or /export txt.`], undefined, true);
      const format = word === 'txt' || word === 'text' ? 'txt' : 'md';
      const r = await window.lmzh.exportChat(id, format);
      if (r.error) return note('Export', [r.error], undefined, true);
      return r.saved ? note('Exported', [`Saved to ${r.file}`]) : null;
    }
    case 'model': {
      const want = arg.trim().toLowerCase();
      if (!want) { c.onManage(); return null; }
      if (chat.busy) return note('Not now', [BUSY_NOTE], undefined, true);
      // Matched on the model's name and its file name (never the folders, so "d" or "models" picks nothing by accident).
      const found = models.models.filter((m) => m.name.toLowerCase().includes(want) || baseName(m.file).toLowerCase().includes(want));
      if (!found.length) return note('No such model', [`No model name contains "${arg.trim()}". /model alone opens Models.`], undefined, true);
      if (found.length > 1 && !found.some((m) => m.name.toLowerCase() === want)) {
        return note('Which one?', found.slice(0, 6).map((m) => (m.quant ? `${m.name} · ${m.quant}` : m.name)).concat(found.length > 6 ? [`and ${found.length - 6} more`] : []), undefined, true);
      }
      const m = found.find((x) => x.name.toLowerCase() === want) ?? found[0];
      c.onProgress?.(note('Switching model', [`Loading ${m.name}…`]));
      const st = await window.lmzh.loadModel(m.file);
      if (st.status === 'error') return note('Could not load', [`${m.name}: ${st.error}`], undefined, true);
      if (st.status === 'risky') return note('Needs your OK', [`${m.name} needs more system memory than is free. Load it from Models to choose.`], [{ label: 'Open Models', run: c.onManage }], true);
      return note('Model switched', [`${m.name} is ${st.status === 'ready' ? 'ready' : 'loading'}.`]);
    }
    case 'stop':
      chat.stop();
      return null;
    case 'context': {
      const max = engine.status === 'ready' ? engine.context : 0;
      const chars = chat.messages.reduce((a, m) => a + m.content.length + (m.attachments ?? []).reduce((b, f) => b + f.text.length, 0), 0);
      const used = Math.round(chars / 4); // about four characters per token in English
      if (!max) return note('Context', [`This chat holds about ${used.toLocaleString()} tokens. Load a model to see how much fits.`]);
      const pct = Math.min(100, Math.round((used / max) * 100));
      return note('Context', [
        `About ${used.toLocaleString()} of ${ctxLabel(max)} tokens used (${pct}%), ${Math.max(0, max - used).toLocaleString()} left.`,
        pct >= 80 ? 'Nearly full: the oldest messages will be left out. Pinned skills and your instructions are always kept.' : 'An estimate: about four characters per token.',
      ], [{ label: 'Change the context length', run: c.onManage }]);
    }
    case 'compress': {
      const loaded = models.models.find((m) => m.file === engine.file);
      if (!loaded || engine.status !== 'ready') return note('Conversation memory', ['Load a model first: this setting belongs to the model.'], undefined, true);
      const kv = KV[arg.trim().toLowerCase()];
      if (!kv) {
        return note('Conversation memory', [`Now: ${KV_WORDS[loaded.load.kvCache]}.`, 'Type /compress full, /compress 8 or /compress 4. Smaller memory fits more context, with a very small quality cost.']);
      }
      if (kv === loaded.load.kvCache) return note('Conversation memory', [`Already ${KV_WORDS[kv]}.`]);
      if (chat.busy) return note('Not now', [BUSY_NOTE], undefined, true);
      await models.setLoad(loaded.file, { ...loaded.load, kvCache: kv });
      c.onProgress?.(note('Conversation memory', [`${KV_WORDS[kv]} for ${loaded.name}. Loading the model again to use it…`]));
      const st = await window.lmzh.loadModel(loaded.file);
      if (st.status === 'error') return note('Conversation memory', [`Saved, but the model did not load again: ${st.error}`], undefined, true);
      return note('Conversation memory', [`${KV_WORDS[kv]} for ${loaded.name}. The model was loaded again to use it.`]);
    }
    case 'skills': {
      const st = await window.lmzh.skills.status();
      const on = st.on ? st.skills.filter((s) => s.enabled) : [];
      return note('Skills', on.length ? on.map((s) => `/${s.name}: ${s.description}`) : ['No skills are turned on. Add or turn them on in Skills.'],
        [{ label: 'Open Skills', run: c.onSkills }]);
    }
    case 'pin': {
      const want = arg.trim().replace(/^\//, '');
      if (!want) {
        return note('Pinned skills', chat.pinned.length ? chat.pinned.map((n) => `/${n}`) : ['None. Type /pin and a skill name to keep it on for this whole chat.']);
      }
      const pinned = chat.pinned.find((n) => n.toLowerCase() === want.toLowerCase());
      if (pinned) { chat.setPin(pinned, false); return note('Unpinned', [`/${pinned} is no longer used for every message.`]); }
      const st = await window.lmzh.skills.status();
      const skill = st.skills.find((s) => s.enabled && s.name.toLowerCase() === want.toLowerCase());
      if (!st.on || !skill) return note('No such skill', [`No skill named "${want}" is turned on. /skills lists them.`], undefined, true);
      if (!/^[\w.-]{1,64}$/.test(skill.name)) return note('Cannot pin', [`Only skills whose names use letters, digits, "-", "_" or "." can be pinned. Rename the skill's folder to pin it.`], undefined, true);
      if (chat.pinned.length >= 10) return note('Too many pins', ['A chat keeps at most 10 pinned skills. Unpin one first (/pin and its name).'], undefined, true);
      chat.setPin(skill.name, true);
      return note('Pinned', [`/${skill.name} is now used for every message in this chat.`]);
    }
    case 'tools': {
      const st = await window.lmzh.mcp.status();
      if (!st.on) return note('Tools', ['Tools are off.'], [{ label: 'Open Skills', run: c.onSkills }]);
      if (!st.servers.length) return note('Tools', ['No tool servers added yet.'], [{ label: 'Open Skills', run: c.onSkills }]);
      const lines: string[] = [];
      const keys = await window.lmzh.mcp.tools().catch(() => []);
      for (const s of st.servers) {
        const tools = keys.filter((k) => k.serverName === s.name);
        const allowed = id ? await Promise.all(tools.map((t) => window.lmzh.mcp.allowed(id, t.key).catch(() => false))) : tools.map(() => false);
        const always = tools.filter((_, i) => allowed[i]).map((t) => t.tool);
        lines.push(`${s.name}: ${s.enabled ? s.state : "off"}, ${(s.tools ?? []).length} tool${(s.tools ?? []).length === 1 ? "" : "s"}${always.length ? `; always allowed here: ${always.join(', ')}` : '; each use is asked first'}`);
      }
      return note('Tools', lines, [{ label: 'Open Skills', run: c.onSkills }]);
    }
    case 'internet': {
      const on = await window.lmzh.internet.status();
      return note('Internet access', [on
        ? 'On: Discover, downloads and reports may go online. Your chats stay on your PC unless you send one yourself (a report) or allow a tool to use it.'
        : 'Off: nothing leaves your PC. Turn it on to download models or engines, or to send reports.'],
      [{ label: 'Open the setting', run: c.onPrivacy }]);
    }
    case 'file-access': {
      const st = await window.lmzh.files.status();
      if (!st.on) return note('File access', ['Off: models cannot read files on your PC.'], [{ label: 'Open the setting', run: c.onFileSetting ?? c.onPrivacy }]);
      const always = id ? await window.lmzh.files.allowed(id).catch(() => false) : false;
      return note('File access', [always
        ? 'On, and always allowed in this chat: the model may read the files you name without asking.'
        : 'On: the model asks before it reads any file you name in this chat.'], [{ label: 'Open the setting', run: c.onFileSetting ?? c.onPrivacy }]);
    }
    case 'report':
      if (c.onReport) { c.onReport(); return null; }
      return note('Report a problem', ['Coming soon.'], undefined, true);
    case '?words':
      return note('Not run', [`/${arg} takes no words after it, so your text was kept. Send /${arg} alone, or remove the "/" to send the text as a message.`], undefined, true);
    case '?':
      return note('No such command', [`There is no command or skill turned on named /${arg}. Type /help for the commands, or /skills for your skills.`], undefined, true);
    default:
      return null;
  }
}
