// "Skills and tools": how well a model can use skills and tools, from real signals in the model file:
// whether its chat template knows tool calls at all (without that, the model cannot ask for a tool),
// and how big it is (small models often ask for tools wrongly or ignore a skill's instructions).
// For a mixture of experts the size that counts is in between its active and its total size.

/** Billions of parameters from a size label: "27B", "8x7B", "30B-A3B", "135M". */
function paramsFromLabel(label) {
  const s = String(label || '');
  const moe = s.match(/(\d+(?:\.\d+)?)B-A(\d+(?:\.\d+)?)B/i);
  if (moe) return { total: Number(moe[1]), active: Number(moe[2]) };
  const x = s.match(/(\d+)x(\d+(?:\.\d+)?)B/i);
  if (x) return { total: Number(x[1]) * Number(x[2]), active: Number(x[2]) * 2 };
  const b = s.match(/(\d+(?:\.\d+)?)\s*B\b/i);
  if (b) return { total: Number(b[1]), active: Number(b[1]) };
  const m = s.match(/(\d+(?:\.\d+)?)\s*M\b/i);
  if (m) return { total: Number(m[1]) / 1000, active: Number(m[1]) / 1000 };
  return null;
}

/** True when the chat template has a place for tools (the model was trained to call them). */
function templateKnowsTools(template) {
  return /\btools\b|tool_call|<tool_call>|\[TOOL_CALLS\]|<\|tool|function_call|"function"/.test(String(template || ''));
}

/**
 * { level: 'good' | 'ok' | 'weak' | 'none' | 'unknown', note } for a model with this chat template
 * (null: not known), size label and file size in bytes.
 */
function rate(template, sizeLabel, bytes, name = '') {
  if (/embed|rerank|mmproj/i.test(String(name))) return { level: 'none', note: 'Not a chat model.' };
  if (template === null || template === undefined) return { level: 'unknown', note: 'Its chat template is not known yet.' };
  if (!template) return { level: 'none', note: 'It has no chat template, so it cannot use tools.' };
  if (!templateKnowsTools(template)) return { level: 'none', note: 'Its chat template has no tool calls, so it cannot use tools. Skills still work as plain instructions.' };
  // About 0.6 bytes per parameter at the usual 4-bit quantizations, when the label says nothing.
  const p = paramsFromLabel(sizeLabel) || paramsFromLabel(name) || (bytes > 0 ? { total: bytes / 0.6e9, active: bytes / 0.6e9 } : null);
  if (!p) return { level: 'ok', note: 'It knows tool calls; its size is not known.' };
  const counts = p.active >= p.total ? p.total : Math.sqrt(p.total * p.active); // MoE: between active and total
  if (counts >= 20) return { level: 'good', note: 'It knows tool calls and is big enough to use skills and tools reliably.' };
  if (counts >= 7) return { level: 'ok', note: 'It knows tool calls; it follows skills and tools well most of the time.' };
  return { level: 'weak', note: 'It knows tool calls but is small: it may call tools wrongly or skip a skill. A bigger model works better.' };
}

module.exports = { rate, paramsFromLabel, templateKnowsTools };
