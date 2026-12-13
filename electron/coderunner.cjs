// The code runner tool (Settings › Skills and tools, off by default): the model may ask to run a piece of
// JavaScript, and it runs only after the user allows it in that chat (Allow once / Always allow in this
// chat / Don't allow), like the other tools. It runs in QuickJS compiled to WebAssembly, in a separate
// process of its own (one per run), with no network, no files and no access to LMZH: only plain JavaScript
// and console.log. Limits: 5 seconds, 64 MB of memory, 20,000 characters of code, 16,000 characters of
// output; the process is ended from outside if it ever overruns. Node's vm module is never used.
const path = require('node:path');
const { fork } = require('node:child_process');
const settings = require('./settings.cjs');

const LIMITS = { timeMs: 5000, memoryBytes: 64 * 1024 * 1024, codeChars: 20000, outLimit: 16000 };
const CHAT_ID = /^[a-z0-9-]{8,64}$/;

const cfg = () => { const c = settings.get().codeRunner || {}; return { on: c.on === true, allowed: Array.isArray(c.allowed) ? c.allowed.filter((x) => CHAT_ID.test(String(x))) : [] }; };
function status() { const c = cfg(); return { on: c.on, limits: { seconds: LIMITS.timeMs / 1000, memoryMB: LIMITS.memoryBytes / 1048576 } }; }
function set(on) {
  const c = settings.get().codeRunner || {};
  // Turned off: every "Always allow" for it is forgotten, as for tool servers.
  settings.update({ codeRunner: { ...c, on: on === true, allowed: on === true ? (c.allowed || []) : [] } });
  return status();
}
const alwaysAllowed = (chatId) => !!chatId && cfg().allowed.includes(String(chatId));

// The tool as the model sees it.
const SPEC = {
  type: 'function',
  function: {
    name: 'run_javascript',
    description: 'Run a short piece of JavaScript in a sealed sandbox and get what it prints (console.log) and its last value. '
      + 'Use it to calculate or check something exactly. It has no internet, no files and no timers; it stops after 5 seconds. The user is asked first.',
    parameters: { type: 'object', properties: { code: { type: 'string', description: 'The JavaScript to run.' } }, required: ['code'] },
  },
};

// The sandbox process's own environment: nothing of LMZH's or the user's, only what Windows needs to start it.
const childEnv = () => (process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot || 'C:\\Windows' } : {});
// Its JavaScript heap is capped too (QuickJS lives in WebAssembly memory inside it).
const EXEC_ARGV = ['--max-old-space-size=128', '--max-semi-space-size=8'];

/**
 * Starts the sandbox in its own process: an Electron utility process inside LMZH, a plain Node child process
 * under plain Node (the tests). Returns { send, onMessage, onExit, kill }.
 */
function startSandbox() {
  const file = path.join(__dirname, 'codeSandbox.cjs');
  const electron = (() => { try { const e = require('electron'); return typeof e === 'object' ? e : null; } catch { return null; } })();
  if (electron && electron.utilityProcess) {
    const p = electron.utilityProcess.fork(file, [], { serviceName: 'LMZH code runner', env: childEnv(), execArgv: EXEC_ARGV, stdio: 'ignore' });
    return { send: (m) => p.postMessage(m), onMessage: (fn) => p.once('message', fn), onExit: (fn) => p.once('exit', fn), kill: () => { try { p.kill(); } catch { /* gone */ } } };
  }
  const p = fork(file, [], { env: childEnv(), execArgv: EXEC_ARGV, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
  return { send: (m) => p.send(m), onMessage: (fn) => p.once('message', fn), onExit: (fn) => p.once('exit', fn), kill: () => { try { p.kill('SIGKILL'); } catch { /* gone */ } } };
}

/** Runs `code` in a fresh sandbox process; resolves to { ok, value, error, output, cut, ms }. */
function sandbox(code, limits = LIMITS) {
  return new Promise((resolve) => {
    let p;
    try { p = startSandbox(); } catch (e) { resolve({ ok: false, error: `The sandbox could not start: ${String(e && e.message || e)}`, output: '', cut: false, ms: 0 }); return; }
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(hard); p.kill(); resolve(r); };
    // QuickJS stops itself at the time limit; this ends the whole process if anything holds it longer
    // (the extra seconds cover the process start).
    const hard = setTimeout(() => finish({ ok: false, error: `Stopped: the code ran longer than ${limits.timeMs / 1000} seconds.`, output: '', cut: false, ms: limits.timeMs }), limits.timeMs + 5000);
    p.onMessage(finish);
    p.onExit((codeNum) => finish({ ok: false, error: codeNum ? 'Stopped: the sandbox ran out of memory or failed.' : 'The sandbox stopped.', output: '', cut: false, ms: 0 }));
    p.send({ code, timeMs: limits.timeMs, memoryBytes: limits.memoryBytes, outLimit: limits.outLimit });
  });
}

/** The model's text for a run: what it printed, its last value or its error. */
function answerText(r) {
  const parts = [];
  if (r.output) parts.push(`Printed:\n${r.output.trimEnd()}${r.cut ? '\n(the rest of the output was cut)' : ''}`);
  if (r.ok && r.value !== undefined) parts.push(`Last value: ${r.value}`);
  if (!r.ok) parts.push(r.error);
  return parts.join('\n\n') || 'The code ran and printed nothing.';
}

/** Runs the model's code for chat `chatId` after the user's answer ('once' | 'always' | an earlier Always allow). */
async function run(chatId, code, answer) {
  if (!cfg().on) throw new Error('The code runner is turned off.');
  const id = String(chatId || '');
  if (answer !== 'once' && answer !== 'always' && !alwaysAllowed(id)) throw new Error('Not allowed in this chat.');
  if (answer === 'always' && CHAT_ID.test(id) && !alwaysAllowed(id)) {
    const c = settings.get().codeRunner || {};
    settings.update({ codeRunner: { ...c, allowed: [...cfg().allowed, id] } });
  }
  const text = String(code || '');
  if (!text.trim()) return { ok: false, text: 'No code was given.' };
  if (text.length > LIMITS.codeChars) return { ok: false, text: `The code is too long (at most ${LIMITS.codeChars} characters).` };
  const r = await sandbox(text);
  return { ok: r.ok, text: answerText(r), ms: r.ms };
}

module.exports = { status, set, run, sandbox, answerText, alwaysAllowed, SPEC, LIMITS };
