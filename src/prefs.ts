// What applies to every chat (Profile and Styles): your name, preferences, the
// writing style and the chat font. The style and profile become part of the system message.
import { useCallback, useEffect, useState } from 'react';
import type { ChatStyle, Prefs } from './lmzh';

export const BUILT_IN_STYLES: ChatStyle[] = [
  { id: 'normal', name: 'Normal', instructions: '' },
  { id: 'concise', name: 'Concise', instructions: 'Reply briefly and directly. Leave out preamble, repetition and filler; prefer short sentences and short lists.' },
  { id: 'explanatory', name: 'Explanatory', instructions: 'Explain clearly and patiently, like a good teacher. Give the background, the reasoning behind each step, and an example where it helps.' },
  { id: 'formal', name: 'Formal', instructions: 'Write in a clear, formal and professional tone, in well-organised paragraphs.' },
];

const EMPTY: Prefs = { name: '', preferences: '', style: 'normal', styles: [], chatFont: 'default', thinking: true };

export function allStyles(p: Prefs): ChatStyle[] { return [...BUILT_IN_STYLES, ...p.styles]; }

/** The part of the system message that comes from Settings: name, preferences, style. */
export function systemFromPrefs(p: Prefs): string {
  const parts: string[] = [];
  if (p.name.trim()) parts.push(`The user's name is ${p.name.trim()}.`);
  if (p.preferences.trim()) parts.push(`The user's preferences for every reply:\n${p.preferences.trim()}`);
  const style = allStyles(p).find((s) => s.id === p.style);
  if (style?.instructions) parts.push(`Writing style (${style.name}): ${style.instructions}`);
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
