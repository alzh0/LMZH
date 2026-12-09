// Auto-unload: frees the graphics card when the loaded model has not been used for a while (on by
// default, after 30 minutes; Settings › Models). "Used" means a chat reply in the app or a request through the local
// server. Nothing is unloaded while a reply is being written. The next message loads it again.
const settings = require('./settings.cjs');

const CHOICES = [5, 15, 30, 60, 120];
let lastUse = Date.now();
let busy = 0; // replies being written in the app now

function config() {
  const a = settings.get().autoUnload || {};
  return { on: a.on !== false, minutes: CHOICES.includes(Number(a.minutes)) ? Number(a.minutes) : 30 };
}

function set(patch) {
  const now = config();
  const next = {
    on: typeof patch?.on === 'boolean' ? patch.on : now.on,
    minutes: CHOICES.includes(Number(patch?.minutes)) ? Number(patch.minutes) : now.minutes,
  };
  settings.update({ autoUnload: next });
  lastUse = Date.now(); // the clock starts again from a change
  return config();
}

/** A reply starts (`true`) or ends (`false`) in the app; either counts as use. */
function touch(start) {
  if (start === true) busy++;
  else if (start === false) busy = Math.max(0, busy - 1);
  lastUse = Date.now();
}

/**
 * Checks once: unloads the model when it has been idle for the chosen time. `now` and `deps` are
 * for the tests; the app passes nothing.
 */
async function check(now = Date.now(), deps = null) {
  const engine = deps?.engine || require('./engine.cjs');
  const colibri = deps?.colibri || require('./colibri.cjs');
  const apiServer = deps?.apiServer || require('./apiServer.cjs');
  const c = config();
  if (!c.on) return false;
  const st = engine.status();
  if (busy > 0 && now - lastUse > 6 * 3600000) busy = 0; // a reply never lasts six hours: its end was lost
  if (st.status !== 'ready' && !deps && st.status !== 'loading' && !colibri.active() && busy === 0 && apiServer.inFlight() === 0) {
    // No main model (stopped or failed), but extra models may still hold the graphics card.
    const slots = require('./slots.cjs');
    if (slots.ready().length && now - lastUse >= c.minutes * 60000) { await slots.unloadAll(); return true; }
    return false;
  }
  if (st.status !== 'ready' || colibri.active() || busy > 0 || apiServer.inFlight() > 0) { if (st.status !== 'ready') lastUse = now; return false; }
  if (now - lastUse < c.minutes * 60000) return false;
  const was = { file: st.file, name: st.model, minutes: c.minutes };
  await engine.unload();
  engine.markIdleUnloaded(was);
  if (!deps) await require('./slots.cjs').unloadAll(); // the extra models free the card too
  return true;
}

let timer = null;
function start() {
  if (timer) return;
  timer = setInterval(() => { check().catch(() => {}); }, 30000);
  // A model being loaded starts its own idle time (it never inherits the previous model's).
  require('./engine.cjs').onChange?.((st) => { if (st.status === 'loading') lastUse = Date.now(); });
  timer.unref?.();
}

module.exports = { config, set, touch, check, start, CHOICES, _reset: () => { lastUse = Date.now(); busy = 0; } };
