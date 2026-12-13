// The picture engine: stable-diffusion.cpp's sd-server as a child process on this PC only
// (127.0.0.1), with a private key made fresh each start (kept in a file, never on the command line).
// Offline rule: it gets no flag that can reach the internet (its model downloads stay off, its own
// web page is never opened), it runs inside LMZH's data folder (covered by the offline firewall
// rules) and, while Internet access is off, every proxy it could use points at a closed port.
//
// One picture job runs at a time. The engine frees the graphics card right after each job unless the
// user chose to keep it loaded for a few minutes. Stop cancels the job, and ends the engine if the
// job does not stop within a few seconds.
const { spawn, execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const engines = require('./engines.cjs');
const kits = require('./imageKits.cjs');
const images = require('./images.cjs');
const settings = require('./settings.cjs');
const paths = require('./paths.cjs');

const START_LIMIT_MS = 60000;
const JOB_LIMIT_MS = 30 * 60000; // the processor-only engine can take minutes per picture
const STOP_LIMIT_MS = 5000;
const MIN_FREE_GIB = 6; // below this much free graphics memory, LMZH asks to unload the chat model first
const KEEP_CHOICES = [0, 120, 300, 600]; // seconds the engine keeps a model loaded after a job

// Limits that keep a typo from freezing the PC.
const LIMITS = { minSide: 256, maxSide: 2048, maxSteps: 100, maxCount: 4, maxPrompt: 4000, maxCfg: 30 };

/** The Images settings, cleaned: { engine, keepLoaded, promptInFile, unloadChat: 'ask' | 'always', memorySavers, kit }. */
function config() {
  const s = settings.get().images || {};
  return {
    engine: typeof s.engine === 'string' ? s.engine : 'auto',
    keepLoaded: KEEP_CHOICES.includes(Number(s.keepLoaded)) ? Number(s.keepLoaded) : 0,
    promptInFile: s.promptInFile === true,
    unloadChat: s.unloadChat === 'always' ? 'always' : 'ask',
    // Memory savers (the text reader on the processor, the picture decoded in tiles): automatic when the
    // kit does not fit in the graphics memory it may use, or always / never.
    memorySavers: ['on', 'off'].includes(s.memorySavers) ? s.memorySavers : 'auto',
    kit: typeof s.kit === 'string' ? s.kit : '',
    // Pictures inside chats: the chat model may offer to make one (on by default; it always asks first).
    chatPictures: s.chatPictures !== false,
    chatKit: typeof s.chatKit === 'string' ? s.chatKit : '',
    // Styles (LoRA files): one folder the user chose ('' = none).
    loraFolder: typeof s.loraFolder === 'string' ? s.loraFolder : '',
  };
}

/** Whether the memory savers are used for `kit` with `maxVram` GiB to work in (null: unknown, a processor engine). */
function useSavers(choice, kit, maxVram) {
  if (choice === 'on') return true;
  if (choice === 'off' || !maxVram) return false;
  return kit.size / 1024 ** 3 + 1.5 > maxVram;
}

/** Saves the given Images settings (unknown fields are ignored). */
/** `trusted`: the main process itself (the folder box), not a request from the window. */
function setConfig(patch = {}, trusted = false) {
  const now = { ...(settings.get().images || {}) };
  if (KEEP_CHOICES.includes(Number(patch.keepLoaded))) now.keepLoaded = Number(patch.keepLoaded);
  if (typeof patch.promptInFile === 'boolean') now.promptInFile = patch.promptInFile;
  if (patch.unloadChat === 'ask' || patch.unloadChat === 'always') now.unloadChat = patch.unloadChat;
  if (['auto', 'on', 'off'].includes(patch.memorySavers)) now.memorySavers = patch.memorySavers;
  if (typeof patch.kit === 'string' && patch.kit.length < 2000) now.kit = patch.kit;
  if (typeof patch.chatPictures === 'boolean') now.chatPictures = patch.chatPictures;
  if (typeof patch.chatKit === 'string' && patch.chatKit.length < 2000) now.chatKit = patch.chatKit;
  // The styles folder is chosen in Windows' own folder box (the main process); the window may only clear it.
  if (patch.loraFolder === '' || (trusted && typeof patch.loraFolder === 'string' && patch.loraFolder.length < 2000 && fs.existsSync(patch.loraFolder))) now.loraFolder = patch.loraFolder;
  settings.update({ images: now });
  return config();
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

// The engine's own scratch folder (its key, empty model and output folders, enlarge copies): beside the pictures
// folder, never inside it, so "Open folder" on the Images page shows only pictures. Under plain Node (tests) it
// stays inside the test's own private pictures folder.
function workDir() {
  const { app } = (() => { const e = require('electron'); return typeof e === 'object' ? e : {}; })();
  return app && app.getPath ? path.join(app.getPath('userData'), 'image-engine') : path.join(images.root(), 'image-engine');
}

/**
 * LMZH 0.3.0 betas kept that scratch folder at <pictures>/engine. It holds no engine (the engines live with the
 * other engines), only the key and empty folders, plus enlarge copies of pictures: those are wiped, then it goes.
 * Only that one folder of that name; the pictures' own day folders are never touched. Returns true when removed.
 */
function removeOldWorkDir() {
  const old = path.join(images.root(), 'engine');
  let st;
  try { st = fs.lstatSync(old); } catch { return false; }
  if (!st.isDirectory()) return false; // a link or a file of that name: left alone
  const { wipeFile } = require('./wipe.cjs');
  const walk = (dir, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (!e.isDirectory()) { try { wipeFile(p); } catch { /* held: tried again next start */ } }
    }
    try { fs.rmdirSync(dir); } catch { /* not empty yet */ }
  };
  try { walk(old, 0); } catch { return false; }
  return !fs.existsSync(old);
}
const logFile = () => path.join(paths.logsDir(), 'image-engine.log');

let child = null;
let server = null; // { port, key, signature } of the running engine
let job = null; // the job running now: { id, stop, kit }
let notify = () => {};
/** `fn(event)` hears about job progress: { state, stage, step, total, elapsedMs, preview? }. */
function onProgress(fn) { notify = fn; }

/** The engine's own words for why it failed, from the end of its log. */
function reasonFromLog() {
  try {
    const lines = fs.readFileSync(logFile(), 'utf8').trim().split(/\r?\n/).slice(-40);
    const bad = lines.filter((l) => /out of memory|failed|error|unable|cannot/i.test(l)).slice(-2).join(' / ');
    if (/out of memory|cudaMalloc|alloc.*fail/i.test(bad)) return 'Not enough graphics memory for this picture. Try a smaller size, or unload the chat model first.';
    return bad ? `The picture engine said: ${bad.replace(/[A-Za-z]:\\[^\s"']+/g, '<file>').slice(0, 300)}` : '';
  } catch { return ''; }
}

/** Stops the engine and waits until it has really ended (its memory is free again). */
let stopping = null; // the engine that is ending now (its files stay locked until it has)
function stopServer() {
  const c = child;
  child = null;
  server = null;
  // The key is good for one run only: its file goes with the engine.
  try { fs.rmSync(path.join(workDir(), 'key.txt'), { force: true }); } catch { /* removed next start */ }
  // Nothing running now, but one may still be ending (stopped without waiting after a picture): wait for that one.
  if (!c) return stopping || Promise.resolve();
  const p = new Promise((resolve) => {
    let t = setTimeout(() => {
      if (process.platform === 'win32' && c.pid) execFile(require('./sysprog.cjs').sysProgram('taskkill'), ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }, () => {});
      else { try { c.kill('SIGKILL'); } catch { /* gone */ } }
      t = setTimeout(resolve, 3000);
    }, STOP_LIMIT_MS);
    c.once('exit', () => { clearTimeout(t); resolve(); });
    c.kill();
  });
  stopping = p.finally(() => { if (stopping === p2) stopping = null; });
  const p2 = stopping;
  return p2;
}

/** Graphics memory free now, in GiB (null when the card cannot be read: no NVIDIA tool). */
async function freeGiB() {
  const m = await require('./gpu.cjs').memory();
  return m && m.totalMB ? (m.totalMB - m.usedMB) / 1024 : null;
}

const api = async (route, opts = {}) => {
  const r = await fetch(`http://127.0.0.1:${server.port}${route}`, {
    ...opts, headers: { Authorization: `Bearer ${server.key}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: AbortSignal.timeout(opts.timeout || 15000),
  });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  if (!r.ok) throw new Error((body && (body.error?.message || body.error || body.message)) || `The picture engine answered ${r.status}.`);
  return body;
};

/**
 * Starts the engine for `kit` with `engineId`, or keeps the running one when it is the same. `maxVram`
 * is the graphics memory it may use (GiB; 0 = what is free).
 */
async function ensureServer(kit, engineId, maxVram, savers = false) {
  const { keepLoaded: keep, loraFolder } = config();
  // The memory budget is not part of it: a running engine already holds its own share.
  const signature = JSON.stringify([kit.model, kit.text, kit.vae, engineId, keep, savers, loraFolder]);
  if (child && server && server.signature === signature) return;
  await stopServer();
  const program = engines.imageServer(engineId);
  if (!program) throw new Error('The picture engine is not installed. Download it on the Images page.');
  const dir = workDir();
  for (const d of ['models', 'output', 'dgl']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const key = crypto.randomBytes(24).toString('hex');
  const keyFile = path.join(dir, 'key.txt');
  fs.writeFileSync(keyFile, `${key}\n`, { mode: 0o600 });
  const port = await freePort();
  fs.mkdirSync(paths.logsDir(), { recursive: true });
  const log = fs.openSync(logFile(), 'w');
  const args = [
    '--listen-ip', '127.0.0.1', '--listen-port', String(port), '--api-key-file', keyFile,
    // Its folders are LMZH's own empty ones: no model library, no saved scripts, no outputs anywhere else.
    '--model-dir', path.join(dir, 'models'), '--output-dir', path.join(dir, 'output'), '--dgl-dir', path.join(dir, 'dgl'),
    '--autodl', 'off', '--no-media-view', '--max-pending-jobs', '2', '--completed-ttl-seconds', '120',
    '--weight-residency-ttl', String(keep),
    ...(maxVram > 0 ? ['--max-vram', String(maxVram)] : []),
    // Memory saver: the text reader runs on the processor (a second or two more per picture).
    ...(savers && kit.text ? ['--backend', 'te=cpu'] : []),
    // Styles: LoRA files only from the folder the user chose (the engine refuses any other path).
    ...(loraFolder && fs.existsSync(loraFolder) ? ['--lora-model-dir', loraFolder] : []),
    ...kits.engineArgs(kit),
  ];
  let c;
  try {
    c = spawn(program, args, { cwd: dir, windowsHide: true, stdio: ['ignore', log, log],
      env: engines.childEnv(engines.offlineEnv()) });
  } catch (e) { try { fs.closeSync(log); } catch { /* closed */ } throw new Error(`The picture engine could not start: ${e.message}`); }
  child = c;
  server = { port, key, signature };
  const orphans = require('./orphans.cjs');
  orphans.record(c.pid);
  let startError = '';
  c.on('error', (e) => { startError = e.message; });
  c.on('exit', () => {
    orphans.forget(c.pid);
    try { fs.closeSync(log); } catch { /* closed */ }
    if (child === c) { child = null; server = null; }
  });
  const until = Date.now() + START_LIMIT_MS;
  while (Date.now() < until) {
    if (child !== c) throw new Error(startError ? `The picture engine could not start: ${startError}` : reasonFromLog() || 'The picture engine stopped while starting.');
    try { await api('/sdcpp/v1/capabilities', { timeout: 2000 }); return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  await stopServer();
  throw new Error('The picture engine did not start within a minute.');
}

const clampInt = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
const side = (v) => Math.round(clampInt(v, LIMITS.minSide, LIMITS.maxSide, 1024) / 64) * 64;

/** The request, cleaned and limited (the prompt goes to the engine as data, never through a shell). */
function cleanRequest(req, kit) {
  const d = kit.defaults;
  const prompt = String(req?.prompt ?? '').trim().slice(0, LIMITS.maxPrompt);
  if (!prompt) throw new Error('Write what the picture should show.');
  const seedIn = Number(req?.seed);
  return {
    prompt,
    negative: kit.negative ? String(req?.negative ?? '').trim().slice(0, LIMITS.maxPrompt) : '',
    width: side(req?.width), height: side(req?.height),
    steps: clampInt(req?.steps, 1, LIMITS.maxSteps, d.steps),
    cfg: Math.min(LIMITS.maxCfg, Math.max(0, Number.isFinite(Number(req?.cfg)) ? Number(req.cfg) : d.cfg)),
    seed: Number.isInteger(seedIn) && seedIn >= 0 && seedIn < 2 ** 31 ? seedIn : crypto.randomInt(0, 2 ** 31 - 1),
    count: clampInt(req?.count, 1, LIMITS.maxCount, 1),
  };
}

/** The LoRA (style) files in the chosen folder: [{ name, size }] (.safetensors only; never pickle files). */
function loras() {
  const dir = config().loraFolder;
  if (!dir) return [];
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /\.safetensors$/i.test(e.name))
      .map((e) => ({ name: e.name.replace(/\.safetensors$/i, ''), size: fs.statSync(path.join(dir, e.name)).size })).slice(0, 500);
  } catch { return []; }
}

/** "How much to change" for a starting picture: 0.05-1, 0.6 when missing (a 0 stays the smallest change, never the default). */
function strengthOf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0.05, n)) : 0.6;
}

/**
 * The styles for the engine: only names of files in the styles folder now (`have`), at most 4, each with its weight
 * (-2..2; a 0 means off and is left out, a missing weight is 1).
 */
function styleList(asked, have) {
  const names = new Set(have);
  const out = [];
  for (const l of Array.isArray(asked) ? asked : []) {
    if (!l || !names.has(String(l.name)) || out.some((x) => x.name === String(l.name))) continue;
    const w = l.weight === undefined ? 1 : Number(l.weight);
    if (!Number.isFinite(w) || w === 0) continue;
    out.push({ name: String(l.name), path: `${String(l.name)}.safetensors`, multiplier: Math.min(2, Math.max(-2, w)) });
    if (out.length === 4) break;
  }
  return out.map(({ path: p, multiplier }) => ({ path: p, multiplier }));
}

const MAX_START = 20 * 1024 * 1024;
/**
 * A starting picture as the engine takes it (base64): a saved picture by id, or a picture the user picked
 * (a data: URL of a PNG, JPEG or WebP, checked by its first bytes, at most 20 MB).
 */
function startPicture(start) {
  if (start && typeof start.id === 'string' && start.id) return images.bytes(start.id).toString('base64');
  const m = typeof start?.data === 'string' && start.data.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Choose a PNG, JPEG or WebP picture.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_START) throw new Error('That picture is bigger than 20 MB.');
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpg = buf[0] === 0xff && buf[1] === 0xd8;
  const webp = buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
  if (!png && !jpg && !webp) throw new Error('Choose a PNG, JPEG or WebP picture.');
  return m[2];
}

/** The kit `id` among the kits in the model folders (with every part present), or an error. */
function findKit(id) {
  const all = kits.list(settings.get().modelFolders);
  // No model named (a picture asked for in a chat): the one chosen for chats, else the Images page's, else the first.
  if (!id) {
    const c = config();
    const ready = all.filter((k) => !k.missing.length);
    const pick = ready.find((k) => k.id === c.chatKit) || ready.find((k) => k.id === c.kit) || ready[0];
    if (!pick) throw new Error('There is no picture model yet. Get one in Discover › Picture models.');
    return pick;
  }
  const kit = all.find((k) => k.id === id);
  if (!kit) throw new Error('That picture model is no longer in your model folders.');
  if (kit.missing.length) throw new Error(`This picture model needs its ${kit.missing.join(' and ')} in the same folder.`);
  return kit;
}

/**
 * Makes pictures. Returns { pictures: [records] }, or { needsUnload: { freeGiB, model } } when a chat
 * model is loaded and the card lacks room (nothing started; ask, then call again with `unloadChat`).
 */
async function generate(req) {
  if (job) throw new Error('A picture is already being made.');
  // Only a picture asked for in a chat may leave the model out (the chats' picture model is used then).
  if (!req?.inChat && !req?.kit) throw new Error('Choose a picture model.');
  const kit = findKit(req?.inChat ? String(req?.kit || '') : String(req.kit));
  // A picture asked for in a chat names a shape, not pixels; its steps and guidance are the model's own.
  if (req?.inChat) {
    const shape = { portrait: [832, 1216], landscape: [1216, 832] }[req.shape] || [1024, 1024];
    req = { ...req, width: shape[0], height: shape[1], steps: kit.defaults.steps, cfg: kit.defaults.cfg, count: 1, seed: -1 };
  }
  const r = cleanRequest(req, kit);
  const st = await engines.imageStatus();
  if (!st.using) throw new Error('The picture engine is not installed. Download it on the Images page.');
  const engine = require('./engine.cjs');
  const chat = engine.status();
  const cfg = config();
  job = { id: '', stopped: false, kit };
  try {
    // Sharing the card: with room left, the picture engine works inside the free memory, beside the
    // chat model; without it, the chat model is unloaded first (after asking, unless "always").
    let free = st.using === 'cpu' ? null : await freeGiB();
    const chatLoaded = chat.status === 'ready' && !!chat.file;
    // In a chat the chat model is answering, so it stays: the picture works in what is left (memory savers help).
    if (free !== null && free < MIN_FREE_GIB && chatLoaded && !server && !req.inChat) {
      if (!req.unloadChat && cfg.unloadChat !== 'always') {
        job = null;
        return { needsUnload: { freeGiB: Math.round(free * 10) / 10, model: chat.model } };
      }
      const was = { file: chat.file, name: chat.model, minutes: 0, reason: 'images' };
      await engine.unload();
      engine.markIdleUnloaded(was);
      free = await freeGiB();
    }
    // Keep about 1 GB for Windows and the window; the engine streams the rest of the model from RAM.
    const maxVram = free === null ? 0 : Math.max(2, Math.floor(free - 1));
    notify({ state: 'starting', stage: 'loading', step: 0, total: r.steps, elapsedMs: 0 });
    const savers = useSavers(cfg.memorySavers, kit, free === null ? 0 : maxVram);
    await ensureServer(kit, st.using, maxVram, savers);
    if (job.stopped) throw new Error('stopped');
    const d = kit.defaults;
    // Starting from a picture: "edit" keeps it as a reference the prompt changes (FLUX.2 models); "vary"
    // starts from it and redraws it, more with a higher strength.
    let startPart = {};
    if (req.start) {
      const b64 = startPicture(req.start);
      if (req.startMode === 'edit') {
        if (!kit.family.startsWith('flux2')) throw new Error('This picture model cannot edit pictures. Choose FLUX.2 [klein], or "Vary" instead.');
        startPart = { ref_images: [b64] };
      } else {
        startPart = { init_image: b64, strength: strengthOf(req.strength) };
      }
    }
    // Styles: by file name, only files that are in the chosen folder now.
    const lora = styleList(req.loras, loras().map((l) => l.name));
    const body = {
      ...startPart, ...(lora.length ? { lora } : {}),
      prompt: r.prompt, negative_prompt: r.negative, width: r.width, height: r.height, seed: r.seed, batch_count: r.count,
      embed_image_metadata: false, output_format: 'png', preview: 'proj', preview_interval: 1,
      // Memory saver: the picture is turned into pixels in tiles instead of all at once.
      ...(savers ? { vae_tiling_params: { enabled: true } } : {}),
      sample_params: { sample_method: d.sampler, scheduler: d.scheduler, sample_steps: r.steps,
        guidance: { txt_cfg: r.cfg, ...(d.distilled ? { distilled_guidance: d.distilled } : {}) } },
    };
    const started = Date.now();
    const sub = await api('/sdcpp/v1/img_gen', { method: 'POST', body: JSON.stringify(body) });
    job.id = sub.id;
    let lastPreview = 0;
    let done = null;
    while (!done) {
      if (Date.now() - started > JOB_LIMIT_MS) throw new Error('The picture took more than 30 minutes, so it was stopped.');
      if (!child) throw new Error(reasonFromLog() || 'The picture engine stopped while working.');
      await new Promise((res) => setTimeout(res, 250));
      let j;
      try { j = await api(`/sdcpp/v1/jobs/${encodeURIComponent(job.id)}`, { timeout: 10000 }); } catch (e) { if (!child) continue; throw e; }
      if (j.status === 'completed') { done = j; break; }
      if (j.status === 'failed') throw new Error(reasonFromLog() || `The picture engine could not make it: ${String(j.error?.message || j.error || '').slice(0, 300)}`);
      if (j.status === 'cancelled') throw new Error('stopped');
      const p = j.progress || {};
      const ev = { state: 'working', stage: p.stage || j.status, step: p.completed || 0, total: p.total || r.steps, pass: p.pass || 0, count: r.count, elapsedMs: Date.now() - started };
      if (j.preview && j.preview.b64_json && Date.now() - lastPreview > 400) {
        lastPreview = Date.now();
        ev.preview = `data:image/png;base64,${j.preview.b64_json}`;
      }
      notify(ev);
    }
    const ms = Date.now() - started;
    const list = (done.result && done.result.images) || [];
    if (!list.length) throw new Error('The picture engine finished without a picture.');
    const pictures = list.map((img, i) => images.save(Buffer.from(String(img.b64_json || ''), 'base64'), {
      prompt: r.prompt, negative: r.negative, width: r.width, height: r.height, steps: r.steps, cfg: r.cfg,
      seed: r.seed + i, kit: { label: kit.label, name: kit.name, family: kit.family, license: kit.license.summary },
      ...(req.start ? { started: req.startMode === 'edit' ? 'edit' : 'vary', from: req.start.id || '' } : {}),
      ...(lora.length ? { styles: lora.map((l) => `${l.path.replace(/\.safetensors$/i, '')} ${l.multiplier}`) } : {}),
      engine: st.using, ms: Math.round(ms / list.length),
    }, cfg.promptInFile));
    notify({ state: 'done', elapsedMs: ms });
    // "Unload right after": the engine itself ends too, so not even its small working memory stays on the card.
    if (!cfg.keepLoaded) stopServer();
    return { pictures, savers, kit: kit.label };
  } catch (e) {
    const stopped = job && job.stopped;
    notify({ state: stopped ? 'stopped' : 'error', error: stopped ? '' : e.message });
    if (stopped) return { stopped: true, pictures: [] };
    throw e;
  } finally {
    job = null;
  }
}

/** Stop: cancels the job; if it has not stopped within a few seconds, the engine is ended. */
async function stop() {
  if (!job) return false;
  job.stopped = true;
  if (job.proc) { try { job.proc.kill(); } catch { /* gone */ } return true; }
  const id = job.id;
  if (id && server) {
    try { await api(`/sdcpp/v1/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', timeout: 3000 }); } catch { /* ended below */ }
    const until = Date.now() + STOP_LIMIT_MS;
    while (Date.now() < until && server) {
      try { const j = await api(`/sdcpp/v1/jobs/${encodeURIComponent(id)}`, { timeout: 2000 }); if (j.status !== 'generating' && j.status !== 'queued') return true; } catch { break; }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  await stopServer();
  return true;
}

/** The Images page's view: engines, kits, settings, and whether the engine is running or busy. */
async function status() {
  const st = await engines.imageStatus();
  const hw = await require('./hardware.cjs').specs().catch(() => null);
  const catalog = require('./imageCatalog.cjs');
  const list = kits.list(settings.get().modelFolders).map((k) => ({
    id: k.id, label: k.label, name: k.name, family: k.family, license: k.license, defaults: k.defaults,
    negative: k.negative, missing: k.missing, size: k.size, folder: require('node:path').dirname(k.model),
    fit: hw ? catalog.fit(k.size, hw) : null,
  }));
  const up = kits.upscalers(settings.get().modelFolders)[0];
  return { engine: st, kits: list, config: config(), running: !!child, busy: !!job, limits: LIMITS, upscaler: up ? up.name : '', loras: loras() };
}

// ---- Enlarging a picture (upscaling) ----

/**
 * Makes picture `id` `factor` (2 or 4) times bigger with the upscaler in the model folders, through the
 * engine's command-line program (one run, ended by Stop). Saves it as a new picture and returns it.
 */
async function upscale(id, factor = 4) {
  if (job) throw new Error('A picture is already being made.');
  const up = kits.upscalers(settings.get().modelFolders)[0];
  if (!up) throw new Error('There is no upscaler yet. Get one in Discover › Picture models.');
  const st = await engines.imageStatus();
  const server = engines.imageServer(st.using);
  if (!server) throw new Error('The picture engine is not installed. Download it on the Images page.');
  const cli = path.join(path.dirname(server), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
  const src = images.list().find((p) => p.id === id);
  if (!src) throw new Error('No such picture.');
  const f = Number(factor) === 2 ? 2 : 4;
  if (src.width * f > 8192 || src.height * f > 8192) throw new Error('That would be bigger than 8192 pixels on a side.');
  const dir = workDir();
  fs.mkdirSync(dir, { recursive: true });
  const input = path.join(dir, 'upscale-in.png');
  const output = path.join(dir, 'upscale-out.png');
  fs.writeFileSync(input, images.bytes(id));
  fs.rmSync(output, { force: true });
  job = { id: '', stopped: false, kit: null, proc: null };
  notify({ state: 'starting', stage: 'upscaling', step: 0, total: 1, elapsedMs: 0 });
  const started = Date.now();
  try {
    await new Promise((resolve, reject) => {
      const c = spawn(cli, ['-M', 'upscale', '--upscale-model', up.file, '-i', input, '-o', output],
        { cwd: dir, windowsHide: true, stdio: 'ignore', env: engines.childEnv(engines.offlineEnv()) });
      job.proc = c;
      require('./orphans.cjs').record(c.pid);
      const t = setTimeout(() => { try { c.kill(); } catch { /* gone */ } }, 10 * 60000);
      c.on('error', (e) => { clearTimeout(t); reject(new Error(`The upscaler could not start: ${e.message}`)); });
      c.on('exit', (code) => {
        clearTimeout(t);
        require('./orphans.cjs').forget(c.pid);
        if (job && job.stopped) reject(new Error('stopped'));
        else if (code === 0) resolve();
        else reject(new Error('The upscaler could not enlarge this picture.'));
      });
    });
    // Read through one handle: an ordinary file, at most 512 MB (a 8192 × 8192 picture is far smaller).
    let png = (() => { try { return require('./fileread.cjs').withFile(output, ({ size, read }) => (size <= 512 * 1024 * 1024 ? read() : null)); } catch { return null; } })();
    if (!png) throw new Error('The upscaler could not enlarge this picture.');
    let w = src.width * 4;
    let h = src.height * 4;
    if (f === 2) { // the upscaler always makes 4x: a 2x picture is that one made half as big (sharper than 2x directly)
      const { nativeImage } = require('electron');
      png = nativeImage.createFromBuffer(png).resize({ width: src.width * 2, height: src.height * 2, quality: 'best' }).toPNG();
      w = src.width * 2; h = src.height * 2;
    }
    const { id: _id, created: _c, bytes: _b, promptInFile: _p, ...info } = src;
    const rec = images.save(png, { ...info, width: w, height: h, upscaled: `${f}x`, from: id, ms: Date.now() - started }, config().promptInFile);
    notify({ state: 'done', elapsedMs: Date.now() - started });
    return { pictures: [rec] };
  } catch (e) {
    const stopped = job && job.stopped;
    notify({ state: stopped ? 'stopped' : 'error', error: stopped ? '' : e.message });
    if (stopped) return { stopped: true, pictures: [] };
    throw e;
  } finally {
    job = null;
    // Copies of the user's picture: wiped, not just removed.
    const { wipeFile } = require('./wipe.cjs');
    for (const f of [input, output]) { try { wipeFile(f); } catch { fs.rmSync(f, { force: true }); } }
  }
}

/** Whether a chat can offer to make a picture now: an engine and a complete picture model, and the setting on. */
async function chatReady() {
  const c = config();
  if (!c.chatPictures) return { ready: false, kit: '' };
  const st = await engines.imageStatus();
  if (!st.using) return { ready: false, kit: '' };
  try { return { ready: true, kit: findKit('').label }; } catch { return { ready: false, kit: '' }; }
}

/** Removes a downloaded picture engine (stopping it first if it is the one running). */
async function removeEngine(id) {
  await stopServer();
  // Windows may hold an ended program's files for a moment longer.
  for (let i = 0; ; i++) {
    try { return await engines.imageRemove(String(id)); } catch (e) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
}

module.exports = { removeOldWorkDir, workDir, status, config, setConfig, generate, upscale, chatReady, stop, stopServer, removeEngine, onProgress, cleanRequest, useSavers, startPicture, strengthOf, styleList, LIMITS, MIN_FREE_GIB };
