// What applies to every chat (Profile and Styles): your name, preferences, the
// writing style and the chat font. The style and profile become part of the system message.
import { useCallback, useEffect, useState } from 'react';
import type { ChatStyle, Prefs, SidebarTab } from './lmzh';

export const BUILT_IN_STYLES: ChatStyle[] = [
  { id: 'normal', name: 'Normal', instructions: '' },
  { id: 'concise', name: 'Concise', instructions: 'Reply briefly and directly. Leave out preamble, repetition and filler; prefer short sentences and short lists.' },
  { id: 'explanatory', name: 'Explanatory', instructions: 'Explain clearly and patiently, like a good teacher. Give the background, the reasoning behind each step, and an example where it helps.' },
  { id: 'formal', name: 'Formal', instructions: 'Write in a clear, formal and professional tone, in well-organised paragraphs.' },
];

export const SIDEBAR_TABS: SidebarTab[] = ['newchat', 'search', 'images', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'];
const EMPTY: Prefs = { name: '', preferences: '', style: 'normal', styles: [], chatFont: 'default', thinking: true, typoHelp: true,
  sidebar: { order: SIDEBAR_TABS, hidden: [] } };

// Sent with every chat unless turned off in Settings › General: people type fast and misspell, and
// small models otherwise answer "I don't know what kideny is" instead of reading it as kidney.
// Worded so small models write the corrected word: "answer that, without pointing out the spelling" made a
// 0.8B model keep the misspelling and guess ("nefron" became part of the brain).
export const TYPO_HELP = 'The user\'s messages may contain spelling mistakes. Before you answer, silently work out the word '
  + 'the user most likely meant for any misspelled word (for example "kideny" is "kidney", "recieve" is "receive") and '
  + 'answer about that word, always writing it with the correct spelling. Do not mention the mistake.';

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
  const set = useCallback(async (patch: Partial<Prefs>) => {
    setPrefsState((p) => ({ ...p, ...patch }));
    setPrefsState(await window.lmzh.prefs.set(patch));
  }, []);
  return { prefs, set };
}

export type PrefsApi = ReturnType<typeof usePrefs>;
