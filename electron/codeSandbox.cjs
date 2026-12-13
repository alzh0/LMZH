// The code runner's own process: runs one piece of JavaScript inside QuickJS compiled to WebAssembly, then
// ends. A separate process (an Electron utility process in the app, a plain Node child in tests), so even a
// fault in the sandbox stays outside LMZH's main process. The code sees only plain JavaScript and a
// console.log that collects text: no require, no files, no network, no timers, no host objects. QuickJS's
// memory, stack and time limits stop runaway code; the main process also ends this process if it overruns.

// This process gets LMZH's Node.js offline lock with "always offline": it never needs a connection.
require('./nodeguard.cjs').install(() => false);

// Electron's utility process talks through parentPort; a plain Node child through process.send.
const port = process.parentPort;
const onJob = (fn) => (port ? port.once('message', (e) => fn(e.data)) : process.once('message', fn));
const reply = (m) => (port ? port.postMessage(m) : process.send(m));

async function runJob({ code, timeMs, memoryBytes, outLimit }) {
  const { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } = require('quickjs-emscripten-core');
  const variant = require('@jitl/quickjs-wasmfile-release-sync');
  const QuickJS = await newQuickJSWASMModuleFromVariant(variant);
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(memoryBytes);
  runtime.setMaxStackSize(256 * 1024); // below the process's own stack, so QuickJS stops deep recursion itself
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + timeMs));
  const vm = runtime.newContext();
  let out = '';
  let cut = false;
  const write = (s) => {
    if (cut) return;
    if (out.length + s.length > outLimit) { out += s.slice(0, Math.max(0, outLimit - out.length)); cut = true; } else out += s;
  };
  const show = (h) => { const v = vm.dump(h); return typeof v === 'string' ? v : JSON.stringify(v); };
  const con = vm.newObject();
  for (const name of ['log', 'info', 'warn', 'error']) {
    const fn = vm.newFunction(name, (...args) => { write(`${args.map(show).join(' ')}\n`); });
    vm.setProp(con, name, fn);
    fn.dispose();
  }
  vm.setProp(vm.global, 'console', con);
  con.dispose();
  const started = Date.now();
  let result;
  try {
    const r = vm.evalCode(String(code), 'code.js');
    if (r.error) {
      const e = vm.dump(r.error);
      r.error.dispose();
      const msg = e && typeof e === 'object' ? `${e.name || 'Error'}: ${e.message || ''}` : String(e);
      result = { ok: false, value: undefined, error: /interrupted/i.test(msg) ? `Stopped: the code ran longer than ${timeMs / 1000} seconds.` : /out of memory/i.test(msg) ? 'Stopped: the code used more than its memory limit.' : msg };
    } else {
      const v = vm.dump(r.value);
      r.value.dispose();
      result = { ok: true, value: v === undefined ? undefined : (typeof v === 'string' ? v : JSON.stringify(v)), error: '' };
    }
  } catch (e) {
    result = { ok: false, value: undefined, error: /memory/i.test(String(e)) ? 'Stopped: the code used more than its memory limit.'
      : /call stack/i.test(String(e)) ? 'Stopped: stack overflow (the code called itself too deeply).' : `The sandbox failed: ${String(e && e.message || e)}` };
  }
  try { vm.dispose(); runtime.dispose(); } catch { /* the process ends anyway */ }
  return { ...result, output: out, cut, ms: Date.now() - started };
}

onJob((job) => {
  runJob(job || {})
    .catch((e) => ({ ok: false, error: `The sandbox could not start: ${String(e && e.message || e)}`, output: '', cut: false, ms: 0 }))
    .then((r) => { reply(r); setTimeout(() => process.exit(0), 50); });
});
