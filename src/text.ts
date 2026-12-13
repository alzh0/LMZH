// The text layer: words the window shows go through t(key, English text), so a translation can be added
// later by adding a dictionary below (key -> words in that language) and a language choice. Until a second
// language exists there is no picker (an empty picker would only be clutter), and every text is English.
// Keys are short dotted names; {name} in a text is filled from `vars`.

type Dictionary = Record<string, string>;

// Translations, by language code. English needs none: it is the text written in the code itself.
const DICTIONARIES: Record<string, Dictionary> = {};

let language = 'en';

/** The language in use ('en' until a translation exists and the user picks it). */
export const currentLanguage = () => language;

/** Sets the language when a dictionary exists for it (unknown codes keep English). */
export function setLanguage(code: string): boolean {
  if (code === 'en' || DICTIONARIES[code]) { language = code; return true; }
  return false;
}

/** Adds or replaces a dictionary (for a translation, and for tests). */
export function addDictionary(code: string, words: Dictionary): void { DICTIONARIES[code] = { ...(DICTIONARIES[code] || {}), ...words }; }

/** The text for `key` in the language in use, else `english`; {name} parts are filled from `vars`. */
export function t(key: string, english: string, vars?: Record<string, string | number>): string {
  const text = (language !== 'en' && DICTIONARIES[language]?.[key]) || english;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}
