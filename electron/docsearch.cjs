// Document search (Settings › Models › Document search; "Automatic" = on when an embedding model is in the
// model folders, which keeps every PC without one exactly as before). When text attached to a question is
// too long for the chat model, it is cut into parts, each part and the question are turned into numbers by
// the local embedding model (its own small engine on 127.0.0.1, unloaded after a few idle minutes), and
// only the parts closest to the question are sent, in their original order. Nothing leaves this PC.
const settings = require('./settings.cjs');

const PART = 1200;        // characters in one part (about 300 tokens)
const OVERLAP = 150;      // characters shared with the part before, so a sentence across a cut is found
const MAX_PARTS = 4000;   // at most this many parts per search (about 4.8 MB of text)
const BATCH = 32;         // parts per request to the embedding engine
const IDLE_MS = 5 * 60 * 1000;

let deps = null; // { listModels, engineArgs, logs } from ipc.cjs
function init(d) { deps = d; }

const mode = () => ((settings.get().docSearch || {}).mode === 'off' ? 'off' : 'auto');
/** The embedding model document search uses: the first one in the model folders (null when none). */
function embedModel() {
  if (!deps) return null;
  try { return deps.listModels().find((m) => m.info && m.info.embedding) || null; } catch { return null; }
}
function status() { const m = embedModel(); return { mode: mode(), model: m ? m.name : '' }; }
function set(v) { settings.update({ docSearch: { ...(settings.get().docSearch || {}), mode: v === 'off' ? 'off' : 'auto' } }); return status(); }

/** Splits text into overlapping parts, preferring to cut at a paragraph or sentence end. */
function split(text, size = PART, overlap = OVERLAP) {
  const out = [];
  const t = String(text);
  let start = 0;
  while (start < t.length && out.length < MAX_PARTS) {
    let end = Math.min(t.length, start + size);
    if (end < t.length) {
      const window = t.slice(start + Math.floor(size * 0.6), end);
      const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '), window.lastIndexOf('\n'));
      if (cut > 0) end = start + Math.floor(size * 0.6) + cut + 1;
    }
    out.push({ start, end, text: t.slice(start, end) });
    if (end >= t.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return out;
}

function cosine(a, b) {
  let x = 0; let y = 0; let z = 0;
  for (let i = 0; i < a.length; i++) { x += a[i] * b[i]; y += a[i] * a[i]; z += b[i] * b[i]; }
  return y && z ? x / Math.sqrt(y * z) : 0;
}

/**
 * Picks parts by score until `budget` characters are used, then puts them back in document order per
 * document, joining neighbours and marking gaps with "[…]". `parts` = [{ doc, start, end, text, score }].
 */
function pick(parts, budget) {
  const chosen = [];
  let used = 0;
  for (const p of [...parts].sort((a, b) => b.score - a.score)) {
    if (used + p.text.length > budget) continue;
    chosen.push(p); used += p.text.length;
  }
  const byDoc = new Map();
  for (const p of chosen.sort((a, b) => a.doc - b.doc || a.start - b.start)) {
    if (!byDoc.has(p.doc)) byDoc.set(p.doc, []);
    byDoc.get(p.doc).push(p);
  }
  return { chosen, byDoc };
}

/** Joins a document's chosen parts in order; overlapping neighbours become one stretch of text. */
function joinParts(text, list) {
  const spans = [];
  for (const p of list) {
    const last = spans[spans.length - 1];
    if (last && p.start <= last.end) last.end = Math.max(last.end, p.end); else spans.push({ start: p.start, end: p.end });
  }
  return spans.map((s) => `${s.start > 0 ? '[…] ' : ''}${text.slice(s.start, s.end).trim()}${s.end < text.length ? ' […]' : ''}`).join('\n\n');
}

// ---- The embedding engine (its own small llama-server, started when needed) ----
let inst = null;
let idleTimer = null;
async function ready(m) {
  const engine = require('./engine.cjs');
  if (!inst) inst = engine.createEngine('engine-embed.log');
  const st = inst.status();
  if (!(st.status === 'ready' && st.file === m.file)) {
    const s = await inst.load(deps.logs, deps.engineArgs(m), true);
    if (s.status !== 'ready') throw new Error(s.error || 'The embedding model did not load.');
  }
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (inst) inst.unload(); }, IDLE_MS);
  return inst.status();
}
function stop() { clearTimeout(idleTimer); if (inst) return inst.unload(); return Promise.resolve(); }

/** The embedding model's numbers for `texts`, from its engine on 127.0.0.1 (in batches). */
async function embed(st, texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const r = await fetch(`http://127.0.0.1:${st.port}/v1/embeddings`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${st.key}` },
      body: JSON.stringify({ input: texts.slice(i, i + BATCH) }), signal: AbortSignal.timeout(120000),
    });
    if (!r.ok) throw new Error(`The embedding model answered ${r.status}.`);
    const j = await r.json();
    for (const d of (j.data || []).sort((a, b) => a.index - b.index)) out.push(d.embedding);
  }
  if (out.length !== texts.length) throw new Error('The embedding model gave the wrong number of answers.');
  return out;
}

/**
 * The parts of `docs` most related to `query`, fitting `budgetChars`. Returns { used: false } when document
 * search is off, there is no embedding model, or the text already fits.
 */
async function search({ query, docs, budgetChars }) {
  const m = embedModel();
  const list = (Array.isArray(docs) ? docs : []).map((d) => ({ name: String(d?.name || ''), text: String(d?.text || '') })).filter((d) => d.text);
  const budget = Math.max(2000, Math.min(2_000_000, Number(budgetChars) || 0));
  if (mode() === 'off') return { used: false, reason: 'off', model: '', parts: 0, total: 0, docs: [] };
  if (!m) return { used: false, reason: 'no-model', model: '', parts: 0, total: 0, docs: [] };
  if (list.reduce((a, d) => a + d.text.length, 0) <= budget || !String(query || '').trim()) return { used: false, reason: 'fits', model: m.name, parts: 0, total: 0, docs: [] };
  const parts = [];
  list.forEach((d, i) => { for (const p of split(d.text)) if (parts.length < MAX_PARTS) parts.push({ doc: i, ...p }); });
  // nomic-embed-text reads a task word first; other embedding models take the text as it is.
  const nomic = /nomic/i.test(m.name || m.file);
  const st = await ready(m);
  const [q, ...vecs] = await embed(st, [`${nomic ? 'search_query: ' : ''}${String(query).slice(0, 4000)}`, ...parts.map((p) => `${nomic ? 'search_document: ' : ''}${p.text}`)]);
  parts.forEach((p, i) => { p.score = cosine(q, vecs[i]); });
  const { chosen, byDoc } = pick(parts, budget);
  return {
    used: true, model: m.name, parts: chosen.length, total: parts.length,
    docs: list.map((d, i) => ({ name: d.name, text: byDoc.has(i) ? joinParts(d.text, byDoc.get(i)) : '(No part of this file matched the question.)' })),
  };
}

module.exports = { init, status, set, search, stop, split, cosine, pick, joinParts };
