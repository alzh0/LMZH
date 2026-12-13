// What applies to every chat (Profile and Styles): your name, preferences, the
// writing style and the chat font. The style and profile become part of the system message.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ChatBehave, ChatLook, ChatStyle, DevPrefs, ModelLib, ModelOpts, Prefs, SidebarTab } from './lmzh';

export const BUILT_IN_STYLES: ChatStyle[] = [
  { id: 'normal', name: 'Normal', instructions: '' },
  { id: 'concise', name: 'Concise', instructions: 'Reply briefly and directly. Leave out preamble, repetition and filler; prefer short sentences and short lists.' },
  { id: 'explanatory', name: 'Explanatory', instructions: 'Explain clearly and patiently, like a good teacher. Give the background, the reasoning behind each step, and an example where it helps.' },
  { id: 'formal', name: 'Formal', instructions: 'Write in a clear, formal and professional tone, in well-organised paragraphs.' },
];

// The sidebar's places in their usual order (New chat always shows above them), and those under More by default.
export const SIDEBAR_TABS: SidebarTab[] = ['images', 'models', 'discover', 'skills', 'colibri', 'search', 'projects', 'server'];
export const SIDEBAR_MORE: SidebarTab[] = ['search', 'projects', 'server'];
// The defaults keep LMZH as it was before these options existed (electron/prefs.cjs has the same).
export const DEFAULT_LOOK: ChatLook = { messageStyle: 'bubbles', fullWidth: false, textSize: 'normal', textWeight: 'normal',
  replyInfo: 'all', plainText: false, thinkingOpen: false, thinkingFade: false, sidebarSide: 'left' };
export const DEFAULT_BEHAVE: ChatBehave = { sendKey: 'enter', ctrlRRetry: false, dblEdit: false, dblRename: false,
  autoTitle: 'always', listTokens: false, sort: 'used', sortDir: 'desc', openDownloads: false, chatTabs: false, askPresetSave: false, fullLoader: false };
export const DEFAULT_MODEL_OPTS: ModelOpts = { pictureMax: 2048, defaultContext: 'lmzh', safety: 'balanced', safetyGB: 4, loadAnyway: 'ask' };
export const DEFAULT_MODEL_LIB: ModelLib = { view: 'cards', pinned: [], fileNames: false };
export const DEFAULT_DEV: DevPrefs = { advanced: false, debugInfo: false, sidebarMeter: true, presetLoad: false };
const EMPTY: Prefs = { name: '', preferences: '', style: 'normal', styles: [], chatFont: 'default', thinking: true, typoHelp: true, spellCheck: true,
  sidebar: { order: SIDEBAR_TABS, hidden: SIDEBAR_MORE }, look: DEFAULT_LOOK, behave: DEFAULT_BEHAVE, modelOpts: DEFAULT_MODEL_OPTS, modelLib: DEFAULT_MODEL_LIB, dev: DEFAULT_DEV };

/** The saved prefs for parts deep in the chat (messages, the model menu), without passing them down. */
export const PrefsContext = createContext<Prefs>(EMPTY);
export const usePrefsValue = () => useContext(PrefsContext);

// Sent with every chat unless turned off in Settings › General: people type fast and misspell, and
// small models otherwise answer "I don't know what kideny is" instead of reading it as kidney.
// Worded so small models write the corrected word: "answer that, without pointing out the spelling" made a
// 0.8B model keep the misspelling and guess ("nefron" became part of the brain).
export const TYPO_HELP = 'The user\'s messages may contain spelling mistakes. Before you answer, silently work out the word '
  + 'the user most likely meant for any misspelled word (for example "kideny" is "kidney", "recieve" is "receive") and '
  + 'answer about that word, always writing it with the correct spelling. Do not mention the mistake. '
  + 'If you cannot tell at all what the user means (random letters, for example), do not guess: say in one short '
  + 'sentence that you are not sure what they mean and ask them to tell you more.';

export function allStyles(p: Prefs): ChatStyle[] { return [...BUILT_IN_STYLES, ...p.styles]; }

/** The part of the system message that comes from Settings: name, preferences, style. */
export function systemFromPrefs(p: Prefs): string {
  const parts: string[] = [];
  if (p.name.trim()) parts.push(`The user's name is ${p.name.trim()}.`);
  if (p.preferences.trim()) parts.push(`The user's preferences for every reply:\n${p.preferences.trim()}`);
  const style = allStyles(p).find((s) => s.id === p.style);
  if (style?.instructions) parts.push(`Writing style (${style.name}): ${style.instructions}`);
  if (p.typoHelp !== false) parts.push(TYPO_HELP);
  return parts.join('\n\n');
}

export function usePrefs() {
  const [prefs, setPrefsState] = useState<Prefs>(EMPTY);
  useEffect(() => { window.lmzh.prefs.get().then(setPrefsState); }, []);
  useEffect(() => { document.documentElement.dataset.chatFont = prefs.chatFont; }, [prefs.chatFont]);
  // The chat look is drawn by CSS from these (styles.css, "Chat look").
  useEffect(() => {
    const d = document.documentElement.dataset;
    d.messageStyle = prefs.look.messageStyle;
    d.chatWidth = prefs.look.fullWidth ? 'full' : 'normal';
    d.chatSize = prefs.look.textSize;
    d.chatWeight = prefs.look.textWeight;
    d.thinkingFade = prefs.look.thinkingFade ? 'on' : 'off';
  }, [prefs.look]);
  const set = useCallback(async (patch: Partial<Prefs>) => {
    setPrefsState((p) => ({ ...p, ...patch }));
    setPrefsState(await window.lmzh.prefs.set(patch));
  }, []);
  return { prefs, set };
}

export type PrefsApi = ReturnType<typeof usePrefs>;
