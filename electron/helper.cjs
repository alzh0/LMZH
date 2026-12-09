// The helper AI: a tiny model that ships with LMZH (bin/helper) and runs on the processor, so it
// never takes graphics memory from the chat model. On by default (it can be turned off). It judges messages
// for the auto model switch, writes chat titles and explains app words. It runs as its own
// llama-server on 127.0.0.1 with a private key, and loads nothing from the internet.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const paths = require('./paths.cjs');

const MODEL_NAME = 'Qwen3.5-0.8B-Q4_K_M.gguf';
const SERVER = () => require('./engines.cjs').cpuServer();
const START_LIMIT_MS = 60000;

let child = null;
let state = { status: 'off', port: 0, key: '', error: '' };
let starting = null;
let startingGen = -1;
let generation = 0; // stop() moves it on: a start begun before a stop never finishes
let failedAt = 0;   // the last failed start: not tried again on every ask for a while
const RETRY_MS = 5 * 60 * 1000;
const settings = () => require('./settings.cjs');

/** The helper model file, if it is installed. */
function modelFile() {
  const f = path.join(paths.binDir(), 'helper', MODEL_NAME);
  return fs.existsSync(f) ? f : '';
}

function enabled() { return settings().get().helper?.on !== false; } // on unless turned off

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

async function waitHealthy(port, key, deadline) {
  while (Date.now() < deadline) {
    if (!child) throw new Error('The helper stopped while starting.');
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(3000) });
      if (r.ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('The helper did not start within a minute.');
}

/** Starts the helper (once); resolves to its state. */
function start(logDir) {
  if (state.status === 'ready') return Promise.resolve(state);
  if (starting && startingGen === generation) return starting; // one start at a time (an older one, stopped, just ends)
  if (state.status === 'error' && Date.now() - failedAt < RETRY_MS) return Promise.resolve(state);
  const gen = generation;
  startingGen = gen;
  const p = (async () => {
    const file = modelFile();
    if (!file) { state = { ...state, status: 'missing', error: 'The helper model is not installed.' }; return state; }
    if (!fs.existsSync(SERVER())) {
      failedAt = Date.now();
      state = { status: 'error', port: 0, key: '', error: 'The llama.cpp engine is missing.' };
      return state;
    }
    const port = await freePort();
    if (gen !== generation || !enabled()) return state; // turned off meanwhile
    const key = crypto.randomBytes(24).toString('hex');
    let log;
    try { fs.mkdirSync(logDir, { recursive: true }); log = fs.openSync(path.join(logDir, 'helper.log'), 'w'); } catch (e) {
      failedAt = Date.now();
      state = { status: 'error', port: 0, key: '', error: `The helper could not write its log: ${e.message}` };
      return state;
    }
    const threads = String(Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2))));
    const c = spawn(SERVER(), [
      '-m', file, '--alias', 'helper', '--host', '127.0.0.1', '--port', String(port), '--offline',
      '-ngl', '0', '-c', '4096', '-t', threads, '--parallel', '1', '--no-ui', '--no-ui-mcp-proxy',
    ], {
      windowsHide: true, stdio: ['ignore', log, log],
      // The processor only: with no graphics card visible it takes no graphics memory at all.
      env: require('./engines.cjs').childEnv({ CUDA_VISIBLE_DEVICES: '-1', LLAMA_API_KEY: key }),
    });
    child = c;
    // The engine could not be started (blocked by antivirus, say): an error, not a crash.
    c.on('error', (e) => {
      try { fs.closeSync(log); } catch { /* closed */ }
      if (child === c) { child = null; failedAt = Date.now(); state = { status: 'error', port: 0, key: '', error: `The helper could not start: ${e.message}` }; }
    });
    state = { status: 'starting', port, key, error: '' };
    require('./orphans.cjs').record(c.pid);
    c.on('exit', () => { require('./orphans.cjs').forget(c.pid); try { fs.closeSync(log); } catch { /* closed */ } if (child === c) { child = null; state = { status: 'off', port: 0, key: '', error: '' }; } });
    try {
      await waitHealthy(port, key, Date.now() + START_LIMIT_MS);
      if (gen !== generation) { c.kill(); return state; } // stopped meanwhile
      state = { ...state, status: 'ready' };
    } catch (e) {
      if (gen !== generation) return state;
      const why = state.status === 'error' ? state.error : e.message; // keep the start error ("could not start: ...")
      stop();
      failedAt = Date.now();
      state = { status: 'error', port: 0, key: '', error: why };
    }
    return state;
  })().finally(() => { if (starting === p) starting = null; });
  starting = p;
  return p;
}

function stop() {
  generation++;
  const c = child;
  child = null;
  state = { status: 'off', port: 0, key: '', error: '' };
  if (c) c.kill();
}

/** Asks the helper one short question; '' on any trouble or when it is off. */
async function ask(system, user, maxTokens = 60, logDir) {
  if (!enabled()) return '';
  const st = await start(logDir);
  if (st.status !== 'ready') return '';
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(`http://127.0.0.1:${st.port}/v1/chat/completions`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${st.key}` },
      body: JSON.stringify({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        max_tokens: maxTokens, temperature: 0.2, chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!r.ok) return '';
    const j = await r.json();
    return String(j.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  } catch { return ''; } finally { clearTimeout(t); }
}

const JUDGE = 'You sort chat messages for a local AI app. A "quick" message is small talk, a greeting, '
  + 'or a simple fact question. A "strong" message needs careful reasoning, writing, code, maths, '
  + 'analysis or several steps. Reply with one word only: quick or strong.';

/** For the auto model switch: 'quick', 'strong' or null. */
async function judge(text, logDir) {
  const a = (await ask(JUDGE, String(text).slice(0, 2000), 4, logDir)).toLowerCase();
  return a.includes('strong') ? 'strong' : a.includes('quick') ? 'quick' : null;
}

const TITLE = 'Write a short title of 2 to 6 words for this conversation. Reply with the title only: no quotes, no full stop.';

/** A chat title from the first question and answer; '' on trouble. */
function title(question, answer, logDir) {
  return ask(TITLE, `User: ${String(question).slice(0, 1500)}\n\nAssistant: ${String(answer).slice(0, 1500)}`, 24, logDir);
}

const EXPLAIN = 'You explain words from a local AI chat app (LMZH) to a beginner who is learning AI. '
  + 'Answer in two or three short, plain sentences, with an everyday comparison when it helps. No lists, no jargon.';

/** A plain explanation of an app word such as "context length"; '' on trouble. */
function explain(term, logDir) {
  return ask(EXPLAIN, `What does "${String(term).slice(0, 80)}" mean?`, 120, logDir);
}

function status() { return { on: enabled(), installed: !!modelFile(), state: state.status, error: state.error }; }

/** Turns the helper on or off (saved); on starts it in the background. */
function set(on, logDir) {
  settings().update({ helper: { on: on === true } });
  if (on === true) { failedAt = 0; start(logDir); } else stop(); // turned on by hand: try again at once
  return status();
}

module.exports = { status, set, start, stop, judge, title, explain, modelFile, MODEL_NAME };
