// The Local server's model handling: "load on request" (a request that names a model in the user's
// model folders loads it), the management requests under /lmzh/v1/ (list, load, unload, download,
// download status) and "pick one option". Rules:
//   - Only models in the user's own model folders can be loaded, named by their name or file name
//     (a full path only when it is exactly one of those files). Nothing else on the PC is ever opened.
//   - At most one model is loaded "on request" at a time; it is unloaded after the chosen idle minutes.
//   - Downloads need Internet access on AND the key (even when "Require the key" is off), and the
//     caller must accept the model's license.
// This file never opens a connection itself: requests to the engine go through apiServer.cjs.
const path = require('node:path');
const settings = require('./settings.cjs');

const IDLE_CHOICES = [5, 15, 30, 60, 120];
const BUSY_WAIT_MS = 60000; // how long a load waits for requests to the on-request model to finish

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let deps = null;
/** What this module works with; the tests pass their own. */
function d() {
  if (!deps) {
    const ipc = require('./ipc.cjs');
    deps = {
      list: () => ipc.listModels(), args: (m) => ipc.engineArgs(m),
      engine: require('./engine.cjs'), slots: require('./slots.cjs'), colibri: require('./colibri.cjs'),
      logs: require('./paths.cjs').logsDir(), discover: require('./discover.cjs'),
    };
  }
  return deps;
}

/** The server's settings for models: load on request (on), idle minutes for such a model (30). */
function config() {
  const s = settings.get().server || {};
  return {
    loadOnRequest: s.loadOnRequest !== false,
    requestIdleMin: IDLE_CHOICES.includes(Number(s.requestIdleMin)) ? Number(s.requestIdleMin) : 30,
    // "Let programs download models": off. A program cannot fill the drive unless the user allows it.
    allowDownloads: s.allowDownloads === true,
  };
}

let requested = null; // { file, where: 'main' | 'extra', lastUse }: the model loaded on request
const busy = new Map(); // model file -> requests running on it now
const pending = new Map(); // model file -> its load in progress
let chain = Promise.resolve(); // loads on request run one at a time

const busyOn = (file) => busy.get(file) || 0;
/** A request starts (`+1`) or ends (`-1`) on the model in `file`. */
function count(file, n) {
  if (!file) return;
  const v = Math.max(0, busyOn(file) + n);
  if (v) busy.set(file, v); else busy.delete(file);
  if (requested && requested.file === file) requested.lastUse = Date.now();
}

/**
 * The model in the user's folders that `asked` names: its exact file path, its file name (with or
 * without .gguf), or its name. Several models with that name: refused, so the wrong one never loads.
 */
function match(asked, list = d().list()) {
  const want = String(asked || '').trim();
  if (!want || want.length > 1000) return null;
  const low = want.toLowerCase();
  const base = (f) => path.basename(f).toLowerCase();
  let hit = list.filter((m) => m.file.toLowerCase() === low);
  if (!hit.length) hit = list.filter((m) => base(m.file) === low || base(m.file).replace(/\.gguf$/, '') === low);
  if (!hit.length) hit = list.filter((m) => String(m.name || '').toLowerCase() === low);
  if (!hit.length) return null;
  if (hit.length > 1) throw new ApiError(409, `Several models are called "${want.slice(0, 80)}" (${hit.map((m) => path.basename(m.file)).join(', ')}). Name one by its file name.`);
  return hit[0];
}

/** Where the model in `file` is loaded and ready now: the main place or alongside it (or null). */
function where(file) {
  const { engine, slots } = d();
  const main = engine.status();
  if (main.status === 'ready' && main.file === file) return { where: 'main', status: main };
  const extra = slots.ready().find((s) => s.file === file);
  return extra ? { where: 'extra', status: extra } : null;
}

/** Waits until no request runs on `file` (or the time is up). */
async function idleOf(file, limitMs = BUSY_WAIT_MS) {
  const end = Date.now() + limitMs;
  while (busyOn(file) > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 250));
  return busyOn(file) === 0;
}

/** Unloads the model loaded on request (once its running requests have finished). */
async function release(r = requested, limitMs = BUSY_WAIT_MS) {
  if (!r) return true;
  if (!(await idleOf(r.file, limitMs))) return false;
  const { engine, slots } = d();
  const here = where(r.file);
  if (here?.where === 'main') await engine.unload();
  else if (here?.where === 'extra') await slots.unload(r.file);
  if (requested === r) requested = null;
  return true;
}

function loadFailure(st, alongside) {
  if (st.status === 'risky') {
    const gb = (mb) => (mb / 1024).toFixed(1);
    return `Not enough free system memory to load it${st.risk ? ` (it needs about ${gb(st.risk.needMB)} GB, ${gb(st.risk.freeMB)} GB are free)` : ''}. Load it in LMZH to choose "Load anyway".`;
  }
  return `${alongside ? 'It did not load next to the model already loaded' : 'It did not load'}: ${st.error || 'no reason given'}`;
}

/**
 * Loads `m` for a request: into the main place when it is free, else alongside the loaded model.
 * The model loaded on request before is unloaded first (only one at a time).
 */
async function loadNow(m) {
  const here = where(m.file);
  if (here) return here.status;
  const { engine, slots, colibri, logs } = d();
  if (colibri.active()) throw new ApiError(409, 'Colibri is running a model in LMZH, so the server cannot load another one now.');
  if (requested && requested.file !== m.file) {
    if (!(await release(requested))) throw new ApiError(503, 'LMZH is still answering with the model it loaded for an earlier request. Try again in a moment.');
  }
  const args = d().args(m);
  const main = engine.status();
  const mainFree = !['ready', 'loading'].includes(main.status);
  if (mainFree) {
    const st = await engine.load(logs, args, false);
    if (st.status !== 'ready') {
      const why = loadFailure(st, false);
      if (st.status === 'risky') await engine.unload(); // nothing started; the app shows no question for it
      throw new ApiError(503, why);
    }
    requested = { file: m.file, where: 'main', lastUse: Date.now() };
    return engine.status();
  }
  const st = await slots.load(logs, args);
  if (st.status !== 'ready') throw new ApiError(503, loadFailure(st, true));
  requested = { file: m.file, where: 'extra', lastUse: Date.now() };
  return where(m.file)?.status || st;
}

/** Loads the model `m` for a request (sharing one load between requests that ask at the same time). */
function ensure(m) {
  if (m.unsupported) return Promise.reject(new ApiError(400, m.unsupported));
  const here = where(m.file);
  if (here) { if (requested?.file === m.file) requested.lastUse = Date.now(); return Promise.resolve(here.status); }
  if (pending.has(m.file)) return pending.get(m.file);
  const job = chain.then(() => loadNow(m), () => loadNow(m)).finally(() => pending.delete(m.file));
  pending.set(m.file, job);
  chain = job.catch(() => {});
  return job;
}

/** The user chose this model in LMZH itself: it is no longer the server's to unload. */
function userTook(file) { if (requested && requested.file === file) requested = null; }

/** Checks once: unloads the on-request model after its idle minutes. `now` is for the tests. */
async function check(now = Date.now()) {
  if (!requested) return false;
  if (!where(requested.file) && !pending.has(requested.file)) { requested = null; return false; }
  if (busyOn(requested.file) > 0) return false;
  if (now - requested.lastUse < config().requestIdleMin * 60000) return false;
  return release(requested, 0);
}
let timer = null;
function startTimer() {
  if (timer) return;
  timer = setInterval(() => { check().catch(() => {}); }, 30000);
  timer.unref?.();
}

/** Every loaded model, main first, for the server page (never keys or ports). */
function loaded() {
  const { engine, slots } = d();
  const main = engine.status();
  const out = [];
  if (main.status === 'ready' && main.file) out.push({ file: main.file, name: main.model, where: 'main', byRequest: requested?.file === main.file, embedding: !!main.embedding });
  for (const s of slots.list()) {
    if (s.status === 'ready') out.push({ file: s.file, name: s.name, where: 'extra', byRequest: requested?.file === s.file, embedding: !!s.embedding });
  }
  return out;
}

/** Unloads the loaded model `file` (main or alongside), or every model when `file` is empty. */
async function unload(file) {
  const { engine, slots } = d();
  const names = loaded().filter((m) => !file || m.file === file).map((m) => m.name);
  if (!file) { await engine.unload(); await slots.unloadAll(); requested = null; return names; }
  const here = where(file);
  if (here?.where === 'main') await engine.unload();
  else if (here?.where === 'extra') await slots.unload(file);
  if (requested?.file === file) requested = null;
  return names;
}

// ---- Management requests (/lmzh/v1/...) ----

const kindOf = (m) => (m.info?.embedding ? 'embeddings' : 'chat');
function modelView(m) {
  const here = where(m.file);
  return {
    id: m.name, file: path.basename(m.file), kind: kindOf(m), size_bytes: m.size || 0, quant: m.quant || '',
    params: m.info?.sizeLabel || '', vision: !!m.vision, loaded: here ? here.where : null,
    loaded_on_request: !!here && requested?.file === m.file, ...(m.unsupported ? { unsupported: m.unsupported } : {}),
  };
}

/** A download job as a program sees it: no folder paths. */
const jobView = (j) => ({ id: j.id, repo: j.repo, version: j.name, state: j.state, total_bytes: j.total, received_bytes: j.received,
  bytes_per_second: Math.round(j.speed || 0), error: noPaths(j.error) });

/** Text for a program: no folder paths of this PC (a download's message can name its folder). */
function noPaths(text) {
  let t = String(text || '');
  // The known folders first (they may hold spaces: "D:\My Models\Sam Lee\..."), then anything path-shaped.
  const roots = [require('node:os').homedir(), ...(settings.get().modelFolders || []), path.join(__dirname, '..')]
    .filter((r) => r && r.length > 3).sort((a, b) => b.length - a.length);
  for (const r of roots) {
    for (const form of new Set([r, r.replace(/\\/g, '/')])) {
      t = t.replace(new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…');
    }
  }
  return t.replace(/[A-Za-z]:[\\/][^"'\n]*?(?=["'\n]|$|\.gguf\b)/g, '…').replace(/[A-Za-z]:\\[^\s"']*/g, '…').replace(/\\\\[^\s"']+/g, '…').replace(/(^|[\s'"(])\/(home|Users|mnt|media|tmp|var|opt|srv|root|run|usr|etc|Volumes|private)\/[^\s"']*/g, '$1…').slice(0, 400);
}

const REPO = /^[\w.-]{1,96}\/[\w.-]{1,96}$/;

/** POST /lmzh/v1/downloads: one model version from Hugging Face into one of the user's model folders. */
async function startDownload(body, ctx) {
  if (!config().allowDownloads) throw new ApiError(403, 'Programs may not download models: the user can allow it in LMZH → Local server → More options.');
  if (!ctx.hasKey) throw new ApiError(401, 'Downloads through the API always need the key, even when "Require the key" is off.');
  if (!ctx.internet) throw new ApiError(403, 'Internet access is off in LMZH, so nothing can be downloaded. The user can turn it on in Settings › Privacy.');
  const repo = String(body.repo || '').trim();
  if (!REPO.test(repo) || repo.split('/').some((p) => p === '.' || p === '..')) throw new ApiError(400, 'Name the model as "maker/name", for example "Qwen/Qwen3-0.6B-GGUF".');
  const folders = settings.get().modelFolders;
  let folder = folders[0];
  if (body.folder !== undefined) {
    folder = Number.isInteger(body.folder) ? folders[body.folder] : folders.find((f) => f === String(body.folder));
    if (!folder) throw new ApiError(400, `"folder" must be one of the user's model folders (0 to ${folders.length - 1}).`);
  }
  if (!folder) throw new ApiError(400, 'There is no model folder to download into. Add one in LMZH → Models.');
  const info = await d().discover.files(repo);
  const versions = info.groups.filter((g) => g.kind === 'model');
  const want = String(body.version || '').trim().toLowerCase();
  const file = String(body.file || '').trim().toLowerCase();
  const g = versions.find((x) => (want && x.name.toLowerCase() === want) || (file && x.files.some((f) => path.posix.basename(f.name).toLowerCase() === file)));
  if (!g) {
    throw new ApiError(400, `Choose a version with "version" (or a "file"). This model has: ${versions.map((x) => `${x.name} (${(x.size / 1e9).toFixed(1)} GB)`).join(', ') || 'no .gguf versions'}.`);
  }
  if (body.accept_license !== true) {
    throw new ApiError(400, `This model's license is "${info.license || 'not stated'}". Read it at https://huggingface.co/${repo}, then send "accept_license": true to download it.`);
  }
  return jobView(await d().discover.download(repo, { name: g.name }, folder));
}

/**
 * The management requests. `sub` is the path after /lmzh/v1/. Returns { status, body }.
 * `ctx`: { method, hasKey, internet, engineJson(eng, path, body) }.
 */
async function manage(sub, body, ctx) {
  const { method } = ctx;
  if (method === 'GET' && sub === 'models') return { status: 200, body: { object: 'list', data: d().list().map(modelView) } };
  // Loading and unloading by name (not by using a model) always need the key, like downloads.
  if (method === 'POST' && (sub === 'models/load' || sub === 'models/unload') && !ctx.hasKey) {
    throw new ApiError(401, 'Loading and unloading models through the API always need the key, even when "Require the key" is off.');
  }
  if (method === 'POST' && sub === 'models/load') {
    const m = match(body.model);
    if (!m) throw new ApiError(404, 'No model with that name is in the user\'s model folders. GET /lmzh/v1/models lists them.');
    if (m.unsupported) throw new ApiError(400, m.unsupported);
    const here = where(m.file);
    if (here) return { status: 200, body: { loaded: here.where, model: modelView(m) } };
    const { engine, slots, colibri, logs } = d();
    if (colibri.active()) throw new ApiError(409, 'Colibri is running a model in LMZH, so another one cannot be loaded now.');
    const alongside = body.alongside === true;
    const st = alongside ? await slots.load(logs, d().args(m)) : await engine.load(logs, d().args(m), false);
    if (st.status !== 'ready') {
      if (!alongside && st.status === 'risky') await engine.unload();
      throw new ApiError(503, loadFailure(st, alongside));
    }
    userTook(m.file); // loaded on purpose: never unloaded for being idle by the server
    return { status: 200, body: { loaded: alongside ? 'extra' : 'main', model: modelView(m) } };
  }
  if (method === 'POST' && sub === 'models/unload') {
    let file = '';
    if (body.model !== undefined && body.model !== '') {
      const want = String(body.model).toLowerCase();
      const hit = loaded().find((x) => x.name.toLowerCase() === want || path.basename(x.file).toLowerCase() === want || path.basename(x.file).toLowerCase().replace(/\.gguf$/, '') === want);
      if (!hit) throw new ApiError(404, 'No loaded model has that name.');
      file = hit.file;
    }
    return { status: 200, body: { unloaded: await unload(file) } };
  }
  if (method === 'GET' && sub === 'downloads') return { status: 200, body: { object: 'list', data: d().discover.list().map(jobView) } };
  const one = sub.match(/^downloads\/(\d{1,9})$/);
  if (method === 'GET' && one) {
    const j = d().discover.list().find((x) => x.id === Number(one[1]));
    if (!j) throw new ApiError(404, 'No download with that id.');
    return { status: 200, body: jobView(j) };
  }
  if (method === 'POST' && sub === 'downloads') return { status: 200, body: await startDownload(body, ctx) };
  if (method === 'POST' && sub === 'choose') return { status: 200, body: await choose(body, ctx) };
  throw new ApiError(404, `LMZH does not serve ${method} /lmzh/v1/${sub}.`);
}

/** The JSON schema that makes the model answer with exactly one of `options`. */
function chooseSchema(options) {
  return { type: 'json_schema', json_schema: { name: 'choice', strict: true,
    schema: { type: 'object', properties: { choice: { type: 'string', enum: options } }, required: ['choice'], additionalProperties: false } } };
}

/** Checks a "pick one option" request's options: 2 to 50 different texts, each 1 to 200 characters. */
function cleanOptions(v) {
  if (!Array.isArray(v) || v.length < 2 || v.length > 50) throw new ApiError(400, '"options" must be a list of 2 to 50 texts.');
  const out = v.map((o) => (typeof o === 'string' ? o.trim() : ''));
  if (out.some((o) => !o || o.length > 200)) throw new ApiError(400, 'Each option must be a text of 1 to 200 characters.');
  if (new Set(out).size !== out.length) throw new ApiError(400, 'The options must all be different.');
  return out;
}

/** POST /lmzh/v1/choose: the model picks exactly one of the given options (a JSON-schema enum). */
async function choose(body, ctx) {
  const options = cleanOptions(body.options);
  let messages = body.messages;
  if (messages !== undefined) {
    if (!Array.isArray(messages) || !messages.length || messages.length > 200) throw new ApiError(400, '"messages" must be a list of chat messages.');
  } else {
    const q = String(body.question || '').trim();
    if (!q) throw new ApiError(400, 'Send a "question" (or "messages") and the "options".');
    messages = [{ role: 'user', content: `${q.slice(0, 20000)}\n\nAnswer with one of these options: ${options.join(' | ')}` }];
  }
  if (body.system) messages = [{ role: 'system', content: String(body.system).slice(0, 20000) }, ...messages];
  const eng = await ctx.target(body.model);
  const temperature = Number.isFinite(Number(body.temperature)) ? Math.max(0, Math.min(2, Number(body.temperature))) : 0;
  const r = await ctx.engineJson(eng, '/v1/chat/completions', {
    model: eng.model, messages, temperature, max_tokens: 256, stream: false,
    response_format: chooseSchema(options), chat_template_kwargs: { enable_thinking: false },
  });
  if (r.status !== 200) throw new ApiError(502, `The model could not answer: ${String(r.body?.error?.message || r.status).slice(0, 300)}`);
  let choice = '';
  try { choice = JSON.parse(String(r.body?.choices?.[0]?.message?.content || '')).choice; } catch { /* checked below */ }
  if (!options.includes(choice)) throw new ApiError(502, 'The model did not answer with one of the options.');
  return { choice, index: options.indexOf(choice), model: eng.model };
}

module.exports = {
  ApiError, IDLE_CHOICES, config, match, where, ensure, userTook, check, startTimer, loaded, unload, count, busyOn, manage,
  chooseSchema, cleanOptions, release, noPaths,
  /** What is loaded on request now (for the tests and the server page). */
  requested: () => (requested ? { ...requested } : null),
  /** Tests only: their own models, engine and slots. */
  _setDeps: (x) => { deps = x; requested = null; busy.clear(); pending.clear(); chain = Promise.resolve(); },
};
