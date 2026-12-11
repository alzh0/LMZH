// Auto model switch (off by default): picks a quick model or a strong model for each message.
// The choice is made here on this PC from the message itself; nothing is sent anywhere.
const settings = require('./settings.cjs');

const HARD_WORDS = [
  'explain why', 'step by step', 'prove', 'proof', 'analy', 'compare', 'debug', 'refactor', 'algorithm',
  'optimi', 'architecture', 'design a', 'plan a', 'strategy', 'essay', 'derive', 'calculate', 'solve',
  'equation', 'theorem', 'translate', 'summari', 'review', 'pros and cons', 'trade-off', 'tradeoff',
  'write a program', 'write code', 'write a function', 'write a script', 'implement', 'bug', 'error',
  'stack trace', 'exception', 'why does', 'how does', 'in detail', 'detailed',
];
// Code, by its shape: a keyword only counts when code follows it ("def add(", "const a =",
// "import os"), so plain English ("let me know", "the function of the liver") does not.
const CODE_SIGNS = new RegExp([
  '```',
  String.raw`\b(def|function|fn|func)\s+[A-Za-z_$][\w$]*\s*\(`, // def add(  function greet(
  String.raw`\b(const|let|var)\s+[A-Za-z_$][\w$]*\s*=`, // const total =
  String.raw`\bclass\s+[A-Z]\w*\s*[:({<]`, // class Dog:  class Dog(Animal)
  String.raw`^\s*(import\s+[a-z_][\w.]*(\s+as\s+\w+)?|from\s+[\w.]+\s+import\s+.+|#include\s*[<"].+[>"])\s*;?\s*$`, // import numpy as np
  String.raw`\b(return|print|console\.log|printf)\s*\(`,
  String.raw`\bSELECT\b[\s\S]*\bFROM\b`,
  String.raw`[{}]\s*$`, String.raw`\)\s*;\s*$`, '=>', String.raw`\w::\w`,
].join('|'), 'm');
// Each word must start a word: "prove" is not found in "improve", nor "review" in "preview".
const escapeRegExp = (s) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
const HARD_RE = HARD_WORDS.map((w) => ({ w, re: new RegExp(String.raw`\b${escapeRegExp(w)}`, 'i') }));

/**
 * Easy or hard, with a short reason in plain words. Long messages, attached files, code,
 * maths and "explain / compare / debug"-type asks are hard; greetings and short questions easy.
 */
function classify(text, attachments = 0) {
  const t = String(text || '');
  const lower = t.toLowerCase();
  if (attachments > 0) return { kind: 'strong', reason: 'it has attached files' };
  if (CODE_SIGNS.test(t)) return { kind: 'strong', reason: 'it has code' };
  if (t.length > 400) return { kind: 'strong', reason: 'it is a long message' };
  if (t.split('\n').filter((l) => l.trim()).length >= 5) return { kind: 'strong', reason: 'it has many lines' };
  if (/\d\s*[*^=×÷]\s*\d|\d\s*\/\s*\d+\s*[=+*×÷-]|\d\s*[+-]\s*\d\s*[=*/]|∫|√|∑/.test(t)) return { kind: 'strong', reason: 'it has maths' }; // a bare 12/25 is a date, not maths
  const word = HARD_RE.find(({ re }) => re.test(lower))?.w;
  if (word) return { kind: 'strong', reason: `it looks like a harder ask ("${word.trim()}…")` };
  return { kind: 'quick', reason: 'it is a short, simple message' };
}

const DEFAULTS = { on: false, quick: '', strong: '' };

function get() {
  const s = settings.get().autoSwitch || {};
  return { on: s.on === true, quick: String(s.quick || ''), strong: String(s.strong || '') };
}

function set(patch) {
  const now = get();
  const next = {
    on: typeof patch.on === 'boolean' ? patch.on : now.on,
    quick: typeof patch.quick === 'string' ? patch.quick : now.quick,
    strong: typeof patch.strong === 'string' ? patch.strong : now.strong,
  };
  settings.update({ autoSwitch: next });
  return get();
}

/**
 * The model for this message, or null when the switch is off or not set up.
 * `ask` (optional) is a better judge (the helper AI): async (text) => 'quick' | 'strong' | null.
 */
async function pick(text, attachments, files, ask) {
  const a = get();
  if (!a.on || !a.quick || !a.strong || !files.includes(a.quick) || !files.includes(a.strong)) return null;
  let c = classify(text, attachments);
  if (ask && c.kind === 'quick') {
    // Rules catch the clear cases; the helper judges the short messages the rules call easy.
    const verdict = await ask(text).catch(() => null);
    if (verdict === 'strong') c = { kind: 'strong', reason: 'the helper judged it a hard question' };
  }
  return { file: c.kind === 'quick' ? a.quick : a.strong, ...c };
}

module.exports = { classify, get, set, pick, DEFAULTS };
