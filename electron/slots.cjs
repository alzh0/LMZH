// Several models loaded at once: the main model (engine.cjs, the one chats use) plus extra models
// kept loaded alongside it, each in its own llama-server on 127.0.0.1 with its own key. Choosing an
// extra model as the main one swaps them at once (nothing is loaded again), which also makes the
// auto model switch instant. The local server can answer with any loaded model by its name.
// Each extra is planned with the graphics memory still free next to the models already loaded.
const path = require('node:path');
const engine = require('./engine.cjs');

const extras = new Map(); // model file -> engine instance
const listeners = new Set();
let count = 0;

const view = (inst) => {
  const s = inst.status();
  return { file: s.file, name: s.model, status: s.status, error: s.error, phase: s.phase, plan: s.plan, context: s.context, vision: !!s.vision, embedding: !!s.embedding };
};
function emit() { const v = list(); for (const fn of listeners) fn(v); }

/** The extra models (never their keys). */
function list() { return [...extras.values()].map(view); }

const has = (file) => extras.has(file);

/**
 * Loads `model` as an extra alongside the main one. A model that does not fit next to the others
 * (or needs more system memory than is free) is not kept.
 */
let loading = Promise.resolve();
/** Loads an extra model; loads run one at a time, so each plans with the memory the others hold. */
function load(logDir, model) {
  const next = loading.then(() => loadNow(logDir, model));
  loading = next.catch(() => {});
  return next;
}
async function loadNow(logDir, model) {
  if (extras.has(model.file)) {
    const old = extras.get(model.file);
    const st = old.status().status;
    if (st === 'ready' || st === 'loading') return view(old);
    extras.delete(model.file); // it stopped or failed: loaded again below
    await old.unload();
  }
  if (engine.status().file === model.file && engine.status().status === 'ready') return { ...view(engine.main()), main: true };
  const inst = engine.createEngine(`engine-extra-${++count}.log`);
  extras.set(model.file, inst);
  inst.onChange(() => emit());
  emit();
  const st = await inst.load(logDir, model, false);
  if (st.status !== 'ready') {
    const reason = st.status === 'risky' ? 'Not enough free system memory to keep it loaded too.' : st.error || 'It did not load.';
    extras.delete(model.file);
    await inst.unload();
    emit();
    return { file: model.file, name: model.name, status: 'error', error: reason };
  }
  return view(inst);
}

async function unload(file) {
  const inst = extras.get(file);
  if (!inst) return list();
  extras.delete(file);
  await inst.unload();
  emit();
  return list();
}

async function unloadAll() {
  const all = [...extras.values()];
  extras.clear();
  await Promise.all(all.map((i) => i.unload()));
  emit();
}

/** Makes the extra model `file` the main one at once; the old main model stays loaded as an extra. */
function swap(file) {
  const inst = extras.get(file);
  if (!inst || inst.status().status !== 'ready') return null;
  extras.delete(file);
  const old = engine.swap(inst);
  const was = old.status();
  if (was.status === 'ready' && was.file) extras.set(was.file, old);
  else old.unload();
  emit();
  return engine.status();
}

/** For the local server: a ready model (main or extra) whose name or file name is `name`. */
function find(name) {
  const want = String(name || '').trim().toLowerCase();
  if (!want) return null;
  const all = [engine.main(), ...extras.values()].map((i) => i.status()).filter((s) => s.status === 'ready');
  return all.find((s) => s.model.toLowerCase() === want || path.basename(s.file).toLowerCase() === want
    || path.basename(s.file).toLowerCase().replace(/\.gguf$/, '') === want) || null;
}

/** Every ready model, main first (for the local server's model list). */
function ready() {
  return [engine.main(), ...extras.values()].map((i) => i.status()).filter((s) => s.status === 'ready');
}

/** Graphics and system memory the extras hold now (MB), for the fit meter. */
function heldMB() {
  let gpu = 0; let host = 0;
  for (const i of extras.values()) { const s = i.status(); if (s.status === 'ready' && s.plan) { gpu += s.plan.gpuMB || 0; host += s.plan.hostMB || 0; } }
  return { gpu, host };
}

module.exports = { list, has, load, unload, unloadAll, swap, find, ready, heldMB, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
