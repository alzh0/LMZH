// The Local server: an API in the common styles of online AI services on THIS PC ONLY (127.0.0.1), passing requests on
// to the loaded model. Offline rule: it never listens on the network. It needs LMZH's key unless
// the user turns that off, and it refuses every request a web page makes (any request
// with an Origin header), so a website open in a browser can never use your models.
//
// Served: /v1/models, /v1/chat/completions, /v1/completions, /v1/messages (+ count_tokens),
// /v1/responses (+ input_tokens), /v1/embeddings (an embedding model must be loaded), and LMZH's own
// management requests under /lmzh/v1/ (serverModels.cjs). Pictures only as data: URLs, so the engine
// never downloads anything.
const http = require('node:http');
const crypto = require('node:crypto');
const engine = require('./engine.cjs');
const settings = require('./settings.cjs');
const serverModels = require('./serverModels.cjs');
const memory = require('./serverMemory.cjs');

const { ApiError } = serverModels;
const ALLOWED = new Set(['/v1/chat/completions', '/v1/completions', '/v1/messages', '/v1/messages/count_tokens',
  '/v1/responses', '/v1/responses/input_tokens', '/v1/embeddings']);
const LOG_MAX = 200;
const TAP_LIMIT = 8 * 1024 * 1024; // an answer kept for "Remember conversations", at most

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
  // Only a port the user picked is kept (portChosen). Earlier versions saved the old default with the
  // key, so such a saved port is read as "not chosen" and the default applies.
  const port = s.portChosen && Number(s.port) ? Number(s.port) : DEFAULT_PORT;
  const cfg = {
    port, requireKey: s.requireKey !== false, key, autoStart: !!s.autoStart,
    ...serverModels.config(),
    // Thinking in its own "reasoning_content" field (the engine's own way): on. Off puts it back in the text.
    separateThinking: s.separateThinking !== false,
    memory: s.memory === true, // "Remember conversations": off
    keepRunning: s.keepRunning === true, // keep serving when the window is closed (the tray stays): off
  };
  if (!s.key) settings.update({ server: { ...s, key } });
  return cfg;
}

function emit(kind, data) { for (const fn of listeners) fn(kind, data); }
function setState(p) { state = { ...state, ...p }; emit('state', status()); }
/** `port` is the chosen port; `activePort` the one in use while running (another one if it was taken). */
function status() { const c = config(); return { ...state, ...c, activePort: state.running ? state.port : 0, remembered: memory.count() }; }

function record(req, code, started) {
  const entry = { time: Date.now(), method: req.method, path: req.url.split('?')[0].slice(0, 200), status: code, ms: Date.now() - started };
  log.push(entry);
  if (log.length > LOG_MAX) log.shift();
  emit('log', entry);
}

// Every answer: never read as another type by a browser, never kept in a cache (answers hold the user's text).
const HARDEN = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };

function reply(res, code, body) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(code, { 'Content-Type': 'application/json', ...HARDEN });
  res.end(JSON.stringify(body));
}
const fail = (res, code, message) => reply(res, code, { error: { message, code } });

/** Compares the key in constant time, so its length or letters cannot be guessed from timing. */
function sameKey(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** The key as OpenAI-style programs send it (Authorization: Bearer) or as an x-api-key header (Messages-style programs). */
function keyGiven(req, key) {
  return sameKey(req.headers.authorization, `Bearer ${key}`) || sameKey(req.headers['x-api-key'], key);
}

function handle(req, res) {
  const started = Date.now();
  res.on('finish', () => record(req, res.statusCode, started));
  const cfg = config();
  const path = req.url.split('?')[0];

  if (req.headers.origin) return fail(res, 403, 'Requests from web pages are not allowed.');
  // A browser marks every request a page makes (also a plain GET sent without an Origin header);
  // programs do not send this header, and "none" is the user typing the address themselves.
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'none') return fail(res, 403, 'Requests from web pages are not allowed.');
  // Without the key, only this PC's own names: a web page that points its own name at 127.0.0.1
  // (DNS rebinding) sends that name as Host and is refused. With the key (the default), any name
  // works, such as host.docker.internal from a container: such a page cannot know the key.
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (!cfg.requireKey && !['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    return fail(res, 403, 'Without the API key, use 127.0.0.1 or localhost to reach LMZH.');
  }
  const hasKey = keyGiven(req, cfg.key);
  if (cfg.requireKey && !hasKey) {
    return fail(res, 401, 'Missing or wrong API key. Copy the key from LMZH → Local server.');
  }

  const slots = require('./slots.cjs');
  if (req.method === 'GET' && path === '/v1/models') {
    // Every loaded model: the main one first, then the extras kept loaded alongside it.
    const data = slots.ready().map((m) => ({ id: m.model, object: 'model', owned_by: 'lmzh' }));
    return reply(res, 200, { object: 'list', data });
  }
  if (path.startsWith('/lmzh/v1/')) return manage(req, res, path.slice('/lmzh/v1/'.length), hasKey, cfg);
  if (req.method !== 'POST' || !ALLOWED.has(path)) return fail(res, 404, `LMZH does not serve ${req.method} ${path.slice(0, 120)}.`);
  readBody(req, res, (parsed) => serve(req, res, path, parsed, cfg, hasKey));
}

/** An error for a program: never a folder path of this PC (an engine's own message can name the model file). */
const { noPaths } = serverModels;

/** Reads a JSON request body (at most `limit` bytes), then calls `then(parsed)`. */
function readBody(req, res, then, limit = BODY_LIMIT) {
  const chunks = [];
  let size = 0;
  let tooBig = false;
  // Too big by its own stated length: refused before anything is read.
  if (Number(req.headers['content-length']) > limit) { fail(res, 413, 'The request is too big.'); req.resume(); return; }
  req.on('data', (c) => { size += c.length; if (size > limit) { tooBig = true; req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (tooBig) return;
    let parsed = null;
    try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not JSON */ }
    // Only JSON is passed on, so the picture check always sees the whole request.
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail(res, 400, 'The request must be a JSON object.');
    Promise.resolve(then(parsed)).catch((e) => fail(res, e.status || 500, e.status ? noPaths(e.message) : 'Something went wrong in LMZH.'));
  });
  req.on('error', () => { if (!res.headersSent) fail(res, 400, 'The request could not be read.'); });
  req.on('close', () => { if (tooBig && !res.headersSent) fail(res, 413, 'The request is too big.'); });
}

let reloading = null; // one reload after auto-unload, shared by every request that waits for it

/**
 * The engine that answers a request naming `asked`: a loaded model with that name; else (load on request)
 * the model in the user's folders with that name, loaded now; else the main model, as before. Embeddings
 * need an embedding model.
 */
async function target(asked, kind, cfg, hasKey) {
  const slots = require('./slots.cjs');
  if (asked) {
    const found = slots.find(asked);
    if (found) return found;
    // Loading a model by name always needs the key, even when "Require the key" is off.
    if (cfg.loadOnRequest && hasKey) {
      const m = serverModels.match(asked);
      if (m) return serverModels.ensure(m);
    }
  }
  if (kind === 'embed') {
    const e = slots.ready().find((s) => s.embedding);
    if (e) return e;
    throw new ApiError(400, `Embeddings need an embedding model loaded. Load one in LMZH (Models, kind "Embeddings")${cfg.loadOnRequest ? ', or name it in "model" to load it on request' : ''}.`);
  }
  const now = engine.status();
  if (now.status === 'ready') return now;
  // Unloaded for being idle: the same model loads again first, as a message in LMZH does.
  if (now.status === 'idle' && now.idleUnloaded) {
    reloading = reloading || require('./ipc.cjs').loadModel(now.idleUnloaded.file).catch(() => null).finally(() => { reloading = null; });
    const back = await reloading;
    if (!back || back.status !== 'ready') throw new ApiError(503, 'The model could not be loaded again. Load one in LMZH.');
    return engine.status();
  }
  throw new ApiError(503, `No model is loaded in LMZH. Load one first${cfg.loadOnRequest ? ', or name one of your models in "model" to load it on request' : ''}.`);
}

/** Handles one request for the model: conversation memory, the thinking option, then the engine. */
async function serve(req, res, path, parsed, cfg, hasKey) {
  // Pictures only as data: URLs. The engine would download an http(s) picture itself, which would
  // reach the internet behind the Internet access setting's back.
  if (remoteMedia(parsed)) return fail(res, 400, 'LMZH takes pictures and files only as data: URLs (base64); it never downloads them.');
  let body = { ...parsed };
  let mem = null;
  if (path === '/v1/chat/completions' && body.conversation !== undefined) {
    if (!cfg.memory) return fail(res, 400, '"conversation" needs "Remember conversations" on in LMZH → Local server → More options.');
    if (!hasKey) return fail(res, 401, 'Remembered conversations always need the key, even when "Require the key" is off.');
    if (!memory.validId(body.conversation)) return fail(res, 400, '"conversation" must be 1 to 128 letters, digits or . _ : -');
    if (!Array.isArray(body.messages)) return fail(res, 400, '"messages" must be a list.');
    mem = { kind: 'chat', id: body.conversation, added: body.messages };
    body.messages = memory.chatMessages(body.conversation, body.messages);
    delete body.conversation;
  } else if (path === '/v1/responses') {
    const linked = body.previous_response_id !== undefined || body.conversation !== undefined;
    if (linked && !cfg.memory) return fail(res, 400, 'Earlier answers are not kept: turn on "Remember conversations" in LMZH → Local server → More options.');
    if (linked && !hasKey) return fail(res, 401, 'Remembered conversations always need the key, even when "Require the key" is off.');
    if (body.previous_response_id !== undefined && body.conversation !== undefined) return fail(res, 400, 'Send "previous_response_id" or "conversation", not both.');
    for (const k of ['previous_response_id', 'conversation']) if (body[k] !== undefined && !memory.validId(body[k])) return fail(res, 400, `"${k}" must be 1 to 128 letters, digits or . _ : -`);
    if (cfg.memory && hasKey) {
      const history = memory.responsesHistory(body);
      if (history === null) return fail(res, 404, 'LMZH does not remember an answer with that id (it forgets them when the server stops).');
      mem = { kind: 'responses', orig: parsed, history, keep: parsed.store !== false };
      if (history.length) body.input = [...history, ...memory.inputItems(body.input)];
      delete body.previous_response_id;
      delete body.conversation;
    }
  }
  // "Send thinking separately" off: the engine puts the thinking back into the reply's text.
  if (!cfg.separateThinking && path === '/v1/chat/completions' && body.reasoning_format === undefined) body.reasoning_format = 'none';
  const eng = await target(typeof parsed.model === 'string' ? parsed.model : '', path === '/v1/embeddings' ? 'embed' : 'chat', cfg, hasKey);
  if (res.destroyed) return;
  forward(res, path, eng, Buffer.from(JSON.stringify(body)), mem && (mem.kind === 'chat' || mem.keep) ? memoryTap(mem, !!body.stream) : null);
}

/**
 * Watches an answer on its way to the program and keeps it for "Remember conversations": the JSON of
 * a normal answer, or the `data:` lines of a streamed one.
 */
function memoryTap(mem, stream) {
  let size = 0;
  let text = '';
  let over = false;
  const collector = memory.chatStreamCollector();
  let completed = null;
  const onEvent = (data) => {
    if (mem.kind === 'chat') collector.event(data);
    else if (data?.type === 'response.completed' && data.response) completed = data.response;
  };
  const lines = (final) => {
    let i;
    while ((i = text.indexOf('\n')) >= 0 || (final && text)) {
      const line = (i >= 0 ? text.slice(0, i) : text).trim();
      text = i >= 0 ? text.slice(i + 1) : '';
      if (line.startsWith('data:')) {
        const v = line.slice(5).trim();
        if (v && v !== '[DONE]') { try { onEvent(JSON.parse(v)); } catch { /* not JSON */ } }
      }
    }
  };
  return {
    data(c) {
      if (over) return;
      size += c.length;
      if (size > TAP_LIMIT) { over = true; return; }
      text += c.toString('utf8');
      if (stream) lines(false);
    },
    end(code) {
      if (over || code !== 200) return;
      if (stream) lines(true);
      let json = null;
      if (!stream) { try { json = JSON.parse(text); } catch { return; } }
      if (mem.kind === 'chat') {
        const answer = stream ? collector.answer() : memory.chatAnswer(json);
        if (answer) memory.chatSave(mem.id, mem.added, answer);
      } else {
        memory.responsesSave(mem.orig, mem.history, stream ? completed : json);
      }
      emit('state', status());
    },
  };
}

// Keys whose values are never pictures to fetch: tool definitions and schemas, settings, tool-call arguments.
const MEDIA_KEYS = new Set(['url', 'image_url', 'image', 'input_image', 'file', 'file_url', 'audio_url', 'video_url', 'document_url', 'uri']);
const SKIP_KEYS = new Set(['tools', 'tool_choice', 'response_format', 'json_schema', 'grammar', 'metadata']);

/** True when any message part points at a picture or file by an address other than data: (searched in depth). */
function remoteMedia(v, depth = 0, inMessages = false) {
  if (depth > 12) return true;
  if (!v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some((x) => remoteMedia(x, depth + 1, inMessages));
  // The input of a tool call the model made (a Messages tool_use block, a Responses function_call) is its
  // own text: only that input is skipped, everything else in the block is still searched.
  // Only there (body.messages[i].content[j], depth 4), never at the top or in other shapes, where the
  // engine might read the same key differently.
  const call = inMessages && depth === 4 && (v.type === 'tool_use' || v.type === 'server_tool_use');
  for (const [k, x] of Object.entries(v)) {
    if ((depth === 0 && SKIP_KEYS.has(k)) || (call && k === 'input')) continue; // settings are skipped only at the top
    if (MEDIA_KEYS.has(k) && typeof x === 'string' && !/^data:/i.test(x.trim())) return true;
    if (typeof x === 'object' && remoteMedia(x, depth + 1, inMessages || (depth === 0 && k === 'messages'))) return true;
  }
  return false;
}

const BODY_LIMIT = 100 * 1024 * 1024; // pictures can make requests big

/** One request to an engine (on 127.0.0.1, with its own private key). `done` runs once when it ends. */
function engineCall(eng, path, body, onResponse, onError) {
  const up = http.request({
    host: '127.0.0.1', port: eng.port, path, method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${eng.key}`, 'Content-Length': body.length },
  }, onResponse);
  up.on('error', onError);
  inFlight++;
  serverModels.count(eng.file, 1);
  require('./idle.cjs').touch(); // a request counts as use (auto-unload)
  let counted = true;
  const done = () => { if (counted) { counted = false; inFlight--; serverModels.count(eng.file, -1); require('./idle.cjs').touch(); } };
  up.on('close', done);
  up.end(body);
  return { up, done };
}

/** Passes the request on to the engine and its answer back to the program (watched by `tap` when given). */
function forward(res, path, eng, body, tap) {
  const { up, done } = engineCall(eng, path, body, (upRes) => {
    res.writeHead(upRes.statusCode || 502, {
      'Content-Type': upRes.headers['content-type'] || 'application/json',
      ...HARDEN,
      ...(upRes.headers['cache-control'] ? { 'Cache-Control': upRes.headers['cache-control'] } : {}),
    });
    if (tap) { upRes.on('data', (c) => tap.data(c)); upRes.on('end', () => tap.end(upRes.statusCode)); }
    upRes.on('error', () => res.end());
    upRes.pipe(res);
  }, () => { if (!res.headersSent) fail(res, 502, 'The engine did not answer.'); else res.end(); });
  res.on('close', () => { up.destroy(); done(); }); // the caller hung up: stop the engine's work too
}

/** A request to an engine whose JSON answer LMZH reads itself ("pick one option"). */
function engineJson(eng, path, obj, caller = null) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(obj));
    const { up } = engineCall(eng, path, body, (upRes) => {
      const chunks = [];
      let size = 0;
      upRes.on('data', (c) => { size += c.length; if (size <= TAP_LIMIT) chunks.push(c); });
      upRes.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not JSON */ }
        resolve({ status: upRes.statusCode, body: parsed });
      });
      upRes.on('error', () => reject(new ApiError(502, 'The engine did not answer.')));
    }, () => reject(new ApiError(502, 'The engine did not answer.')));
    up.setTimeout(300000, () => up.destroy(new Error('timeout')));
    // The program hung up: the engine stops working on it too.
    caller?.on('close', () => { if (!caller.writableFinished) up.destroy(new Error('caller gone')); });
  });
}

/** /lmzh/v1/...: LMZH's own requests (models, downloads, pick one option). */
function manage(req, res, sub, hasKey, cfg) {
  const go = async (body) => {
    // "Pick one option" passes its messages to the model: the same picture rule as every other request.
    if (sub === 'choose' && remoteMedia(body)) return fail(res, 400, 'LMZH takes pictures and files only as data: URLs (base64); it never downloads them.');
    try {
      const r = await serverModels.manage(sub, body, {
        method: req.method, hasKey, internet: settings.internetAccess(), engineJson: (eng, p, obj) => engineJson(eng, p, obj, res),
        target: (asked) => target(typeof asked === 'string' ? asked : '', 'chat', cfg, hasKey),
      });
      reply(res, r.status, r.body);
    } catch (e) {
      // LMZH's own messages are plain words for the user; nothing else (no paths, no stack) is sent.
      fail(res, e.status || 500, noPaths(e?.message || 'Something went wrong in LMZH.'));
    }
  };
  if (req.method === 'GET') return go({});
  if (req.method !== 'POST') return fail(res, 405, 'Use GET or POST.');
  return readBody(req, res, go, sub === 'choose' ? BODY_LIMIT : 64 * 1024); // LMZH's own requests are small
}

/**
 * Starts the server on the chosen port. If another program already uses it, the next free port of the
 * following ones is used instead, and the note says so (the setting itself is not changed).
 */
let starting = null; // one start at a time: two quick starts never make two servers
function start() {
  if (server) return Promise.resolve(status());
  if (starting) return starting;
  starting = startNow().finally(() => { starting = null; });
  return starting;
}
function startNow() {
  const { port } = config();
  serverModels.startTimer();
  const tryPort = (p) => new Promise((resolve) => {
    const s = http.createServer({ requestTimeout: 120000, headersTimeout: 30000 }, handle);
    s.maxConnections = 64; // other programs on this PC cannot pile up connections without end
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
      // Taken, or reserved by Windows (Hyper-V, WSL, Docker): try the next port.
      if (r.error.code !== 'EADDRINUSE' && r.error.code !== 'EACCES') { setState({ running: false, error: r.error.message, notice: '' }); return status(); }
    }
    setState({ running: false, error: `Ports ${port} to ${Math.min(65535, port + TRIES - 1)} are all used by other programs. Pick another port.`, notice: '' });
    return status();
  })();
}

function stop() {
  memory.clear(); // remembered conversations last only while the server runs
  if (!server) return Promise.resolve(status());
  const s = server;
  server = null;
  return new Promise((resolve) => {
    s.close(() => resolve());
    s.closeAllConnections?.();
  }).then(() => { setState({ running: false, port: 0, notice: '' }); return status(); });
}

/** Saves the server's settings; a new key on request. Restarts if the port changed while running. */
async function configure(patch) {
  const cfg = config();
  const next = { port: cfg.port, requireKey: cfg.requireKey, key: cfg.key, autoStart: cfg.autoStart };
  if (patch.port !== undefined) {
    const p = Math.round(Number(patch.port));
    if (!(p >= 1024 && p <= 65535)) throw new Error('Pick a port between 1024 and 65535.');
    next.port = p;
    next.portChosen = true;
  }
  for (const k of ['requireKey', 'autoStart', 'loadOnRequest', 'allowDownloads', 'separateThinking', 'memory', 'keepRunning']) {
    if (typeof patch[k] === 'boolean') next[k] = patch[k];
  }
  if (patch.requestIdleMin !== undefined) {
    if (!serverModels.IDLE_CHOICES.includes(Number(patch.requestIdleMin))) throw new Error('Pick one of the listed times.');
    next.requestIdleMin = Number(patch.requestIdleMin);
  }
  if (patch.newKey) next.key = `lmzh-${crypto.randomBytes(18).toString('hex')}`;
  if (patch.memory === false) memory.clear();
  const saved = settings.get().server || {};
  settings.update({ server: { ...saved, ...next, portChosen: next.portChosen || !!saved.portChosen } });
  if (server && next.port !== cfg.port) { await stop(); await start(); }
  emit('state', status());
  return status();
}

/** "Forget all" remembered conversations. */
function forget() { memory.clear(); emit('state', status()); return status(); }

module.exports = {
  start, stop, configure, status, forget,
  /** How many requests from other programs the engine is working on or waiting for right now. */
  inFlight: () => inFlight,
  running: () => !!server,
  log: () => [...log],
  onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  /** For the tests. */
  _test: { remoteMedia, keyGiven, target, handle, noPaths },
};
