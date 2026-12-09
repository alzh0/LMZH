// The Local server: an OpenAI-style API on THIS PC ONLY (127.0.0.1), passing requests on
// to the loaded model. Offline rule: it never listens on the network. It needs LMZH's key unless
// the user turns that off, and it refuses every request a web page makes (any request
// with an Origin header), so a website open in a browser can never use your models.
const http = require('node:http');
const crypto = require('node:crypto');
const engine = require('./engine.cjs');
const settings = require('./settings.cjs');

const ALLOWED = new Set(['/v1/chat/completions', '/v1/completions', '/v1/embeddings']);
const LOG_MAX = 200;

let server = null;
let inFlight = 0; // requests passed on to the engine and not finished yet
let state = { running: false, port: 0, error: '', notice: '' };
const log = [];
const listeners = new Set();

/** LMZH's own default port (a port the user picked is kept). */
const DEFAULT_PORT = 7020;
const TRIES = 20; // when the port is taken: the next free one of the following ports

function config() {
  const s = settings.get().server || {};
  const key = s.key || `lmzh-${crypto.randomBytes(18).toString('hex')}`;
  const cfg = { port: Number(s.port) || DEFAULT_PORT, requireKey: s.requireKey !== false, key, autoStart: !!s.autoStart };
  if (!s.key) settings.update({ server: cfg });
  return cfg;
}

function emit(kind, data) { for (const fn of listeners) fn(kind, data); }
function setState(p) { state = { ...state, ...p }; emit('state', status()); }
/** `port` is the chosen port; `activePort` the one in use while running (another one if it was taken). */
function status() { const c = config(); return { ...state, ...c, activePort: state.running ? state.port : 0 }; }

function record(req, code, started) {
  const entry = { time: Date.now(), method: req.method, path: req.url.split('?')[0], status: code, ms: Date.now() - started };
  log.push(entry);
  if (log.length > LOG_MAX) log.shift();
  emit('log', entry);
}

function reply(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const fail = (res, code, message) => reply(res, code, { error: { message, code } });

/** Compares the key in constant time, so its length or letters cannot be guessed from timing. */
function sameKey(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function handle(req, res) {
  const started = Date.now();
  res.on('finish', () => record(req, res.statusCode, started));
  const cfg = config();
  const path = req.url.split('?')[0];

  if (req.headers.origin) return fail(res, 403, 'Requests from web pages are not allowed.');
  // Without the key, only this PC's own names: a web page that points its own name at 127.0.0.1
  // (DNS rebinding) sends that name as Host and is refused. With the key (the default), any name
  // works, such as host.docker.internal from a container: such a page cannot know the key.
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (!cfg.requireKey && !['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    return fail(res, 403, 'Without the API key, use 127.0.0.1 or localhost to reach LMZH.');
  }
  if (cfg.requireKey && !sameKey(req.headers.authorization, `Bearer ${cfg.key}`)) {
    return fail(res, 401, 'Missing or wrong API key. Copy the key from LMZH → Local server.');
  }

  const slots = require('./slots.cjs');
  if (req.method === 'GET' && path === '/v1/models') {
    // Every loaded model: the main one first, then the extras kept loaded alongside it.
    const data = slots.ready().map((m) => ({ id: m.model, object: 'model', owned_by: 'lmzh' }));
    return reply(res, 200, { object: 'list', data });
  }
  if (req.method !== 'POST' || !ALLOWED.has(path)) return fail(res, 404, `LMZH does not serve ${req.method} ${path}.`);
  if (engine.status().status !== 'ready') return fail(res, 503, 'No model is loaded in LMZH. Load one first.');

  // The request names a model ("model"): the loaded one with that name answers; otherwise the main one.
  const chunks = [];
  let size = 0;
  let tooBig = false;
  req.on('data', (c) => { size += c.length; if (size > BODY_LIMIT) { tooBig = true; req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (tooBig) return;
    const body = Buffer.concat(chunks);
    let asked = '';
    try { asked = String(JSON.parse(body.toString('utf8')).model || ''); } catch { /* not JSON: the engine answers why */ }
    const eng = slots.find(asked) || engine.status();
    forward(req, res, path, eng, body);
  });
  req.on('error', () => { if (!res.headersSent) fail(res, 400, 'The request could not be read.'); });
  req.on('close', () => { if (tooBig && !res.headersSent) fail(res, 413, 'The request is too big.'); });
}

const BODY_LIMIT = 100 * 1024 * 1024; // pictures can make requests big

/** Passes the request on to the engine (also on 127.0.0.1) with the engine's own private key. */
function forward(req, res, path, eng, body) {
  const up = http.request({
    host: '127.0.0.1', port: eng.port, path, method: 'POST',
    headers: { 'Content-Type': req.headers['content-type'] || 'application/json', Authorization: `Bearer ${eng.key}`, 'Content-Length': body.length },
  }, (upRes) => {
    res.writeHead(upRes.statusCode || 502, {
      'Content-Type': upRes.headers['content-type'] || 'application/json',
      ...(upRes.headers['cache-control'] ? { 'Cache-Control': upRes.headers['cache-control'] } : {}),
    });
    upRes.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) fail(res, 502, 'The engine did not answer.'); else res.end(); });
  res.on('close', () => up.destroy()); // the caller hung up: stop the engine's work too
  inFlight++;
  require('./idle.cjs').touch(); // a request counts as use (auto-unload)
  let counted = true;
  const done = () => { if (counted) { counted = false; inFlight--; } };
  res.on('close', done);
  up.on('error', done);
  up.end(body);
}

/**
 * Starts the server on the chosen port. If another program already uses it, the next free port of the
 * following ones is used instead, and the note says so (the setting itself is not changed).
 */
function start() {
  if (server) return Promise.resolve(status());
  const { port } = config();
  const tryPort = (p) => new Promise((resolve) => {
    const s = http.createServer(handle);
    s.once('error', (e) => resolve({ error: e }));
    s.listen(p, '127.0.0.1', () => resolve({ server: s }));
  });
  return (async () => {
    for (let p = port; p < Math.min(65536, port + TRIES); p++) {
      const r = await tryPort(p);
      if (r.server) {
        server = r.server;
        const used = r.server.address().port;
        setState({ running: true, port: used, error: '',
          notice: used !== port ? `Port ${port} is used by another program, so LMZH uses port ${used} for now. Programs that talk to LMZH need ${used} (or pick another port here).` : '' });
        return status();
      }
      if (r.error.code !== 'EADDRINUSE') { setState({ running: false, error: r.error.message, notice: '' }); return status(); }
    }
    setState({ running: false, error: `Ports ${port} to ${Math.min(65535, port + TRIES - 1)} are all used by other programs. Pick another port.`, notice: '' });
    return status();
  })();
}

function stop() {
  if (!server) return Promise.resolve(status());
  const s = server;
  server = null;
  return new Promise((resolve) => {
    s.close(() => resolve());
    s.closeAllConnections?.();
  }).then(() => { setState({ running: false, port: 0, notice: '' }); return status(); });
}

/** Saves port / requireKey / autoStart; a new key on request. Restarts if running. */
async function configure(patch) {
  const cfg = config();
  const next = { ...cfg };
  if (patch.port !== undefined) {
    const p = Math.round(Number(patch.port));
    if (!(p >= 1024 && p <= 65535)) throw new Error('Pick a port between 1024 and 65535.');
    next.port = p;
  }
  if (typeof patch.requireKey === 'boolean') next.requireKey = patch.requireKey;
  if (typeof patch.autoStart === 'boolean') next.autoStart = patch.autoStart;
  if (patch.newKey) next.key = `lmzh-${crypto.randomBytes(18).toString('hex')}`;
  settings.update({ server: next });
  if (server && next.port !== cfg.port) { await stop(); await start(); }
  emit('state', status());
  return status();
}

module.exports = {
  start, stop, configure, status,
  /** How many requests from other programs the engine is working on or waiting for right now. */
  inFlight: () => inFlight,
  log: () => [...log],
  onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
