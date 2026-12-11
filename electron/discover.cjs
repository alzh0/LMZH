// Discover AI models: search Hugging Face's public model list and download .gguf files into one of
// the user's model folders. ONLY while the user's Internet access setting is on: every call checks it
// first, and every request also goes through the app's offline guard (Electron's net uses the same
// session), so nothing can reach the internet while the setting is off. Hugging Face's public API
// needs no account for open models; gated models (that ask you to accept terms on their site) are
// marked and not downloaded.
const { net, session: electronSession } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const settings = require('./settings.cjs');
const hardware = require('./hardware.cjs');
const willfit = require('./willfit.cjs');
const filter = require('./discoverFilter.cjs');
const { fetchResume, isPassing, friendly } = require('./fetchResume.cjs');

const HF = 'https://huggingface.co';
const offline = () => !settings.internetAccess();
const OFFLINE_ERROR = 'Internet access is off. Turn it on in Settings › Privacy to search and download models.';

async function getJson(url, retry = true) {
  if (offline()) throw new Error(OFFLINE_ERROR);
  const r = await net.fetch(url, { headers: { Accept: 'application/json' } });
  if (r.status === 429 && retry) {
    // Hugging Face's free limit for people without an account: wait as it asks (up to 10 s), once.
    const wait = Math.min(10, Number(r.headers.get('retry-after')) || 5);
    await new Promise((res) => setTimeout(res, wait * 1000));
    return getJson(url, false);
  }
  if (r.status === 429) throw new Error('Hugging Face asks to slow down (its limit for people without an account). Wait a few minutes and try again.');
  if (!r.ok) throw new Error(`Hugging Face answered ${r.status}.`);
  return r.json();
}

const licenseOf = (tags = [], card = {}) =>
  card.license || (tags.find((t) => t.startsWith('license:')) || '').slice(8) || 'unknown';

/**
 * A live search of Hugging Face: models with .gguf files matching `words`, in Hugging Face's own
 * order. `server` holds the filters Hugging Face applies itself: a license tag and a task.
 */
async function search(words, limit = 30, sort = 'downloads', server = {}) {
  const q = new URLSearchParams({ sort, direction: '-1', limit: String(Math.min(100, limit)) });
  q.append('filter', 'gguf');
  if (server.license) q.append('filter', `license:${server.license}`);
  if (server.task) q.set('pipeline_tag', server.task);
  for (const k of ['lastModified', 'createdAt', 'downloads', 'likes', 'pipeline_tag', 'tags']) q.append('expand[]', k);
  if (String(words || '').trim()) q.set('search', String(words).trim().slice(0, 100));
  const list = await getJson(`${HF}/api/models?${q}`);
  return list.map((m) => ({
    id: m.id, downloads: m.downloads || 0, likes: m.likes || 0,
    license: licenseOf(m.tags), updated: m.lastModified || m.createdAt || '', created: m.createdAt || '',
    task: m.pipeline_tag || '', moe: !!moeInfo(m.id),
    // Picture models (Images has its own list): never offered here as chat models, and never downloaded
    // from a copy of a model whose maker gates it.
    picture: ['text-to-image', 'image-to-image'].includes(m.pipeline_tag) || (m.tags || []).includes('image-generation'),
  }));
}

// What Discover shows. Every change of words, sort or filter asks Hugging Face again (nothing is
// kept between changes): the search with Hugging Face's own sort and filters (words or family,
// license, vision task), then the files of the first matches, read fresh. The rest of the filters
// (fit, size, quantization, MoE, code, open licenses) and the sorts that need file sizes
// (smallest, largest, fastest, best fit) are applied on top of those live results here.
// "Load more" reads the files of the next models of the same live search.
const FAMILY_WORD = { qwen: 'qwen', gemma: 'gemma', llama: 'llama', mistral: 'mistral', deepseek: 'deepseek', phi: 'phi', gptoss: 'gpt-oss', granite: 'granite', smollm: 'smollm' };
const PAGE = 12; // models whose files are read per page (kept small: Hugging Face limits requests)
let session = null; // the current live search, for "load more" only

async function query(opts = {}) {
  const f = opts.filters || {};
  const sort = String(opts.sort || 'downloads');
  const more = opts.more === true && session && session.token === opts.token;
  if (!more) {
    const words = String(opts.query || '').trim() || FAMILY_WORD[f.family] || '';
    const server = {
      license: ['apache-2.0', 'mit'].includes(f.license) ? f.license : '',
      task: f.task === 'vision' ? 'image-text-to-text' : '',
    };
    const list = (await search(words, 100, filter.apiSort(sort), server)).filter((r) => !r.picture);
    session = { token: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), list, read: [], next: 0 };
  }
  const s = session;
  // Repo-level filters from the search data, then the next page of models: their files read now.
  const candidates = s.list.filter((r) => filter.repoMatches({ ...r, addons: 0 }, { ...f, task: f.task === 'vision' ? 'any' : f.task }));
  const page = candidates.slice(s.next, s.next + PAGE);
  s.next += page.length;
  let firstError = null;
  let readNow = 0;
  for (let i = 0; i < page.length; i += 6) {
    const got = await Promise.all(page.slice(i, i + 6).map((r) => files(r.id).then((info) => ({ r, info }))
      .catch((e) => { firstError = firstError || e; return null; })));
    for (const g of got) if (g && g.info) { s.read.push(g); readNow++; }
  }
  // Not one model of this page could be read (Hugging Face's limit, or the connection): say why,
  // and keep the page for the next try instead of skipping it.
  // Only for a passing trouble (Hugging Face's limit, the connection, Internet access off): a model
  // that is gone (404) or not readable stays skipped, so "Load more" can move past it.
  const passing = /slow down|429|Internet access|fetch|network|net::|ECONN|ENOTFOUND|ETIMEDOUT|answered 5\d\d/i;
  if (page.length && !readNow && firstError && passing.test(String(firstError.message || firstError))) { s.next -= page.length; throw firstError; }
  const repos = s.read.map(({ r, info }) => ({
    ...r, license: info.license || r.license, gated: info.gated, moe: info.moe || r.moe, skipped: info.skipped, tools: info.tools,
    addons: info.groups.filter((g) => g.kind === 'addon').length,
    versions: info.groups.filter((g) => g.kind === 'model'),
  }));
  return {
    repos: filter.apply(repos, f, sort), checked: repos.length, found: s.list.length,
    more: s.next < candidates.length, token: s.token, at: Date.now(),
  };
}

const SPLIT = /-(\d{5})-of-(\d{5})\.gguf$/i;
// Not models on their own: picture add-ons (mmproj), LoRA adapters, draft and MTP heads, speed-up
// helpers made for one model (DFlash, DSpark, LiliCorr, EAGLE-3), imatrix data.
const ADDON = /mmproj|lora|adapter|^mtp-|[-_]mtp[-_.]|draft|dflash|dspark|lilicorr|eagle-?3|imatrix|(^|[-_.])patch/i;
const QUANT = /(UD-)?(I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32|MXFP4(?:_MOE)?)/i;

/** "30B-A3B" style names mark mixture-of-experts models (total and active size). */
function moeInfo(...names) {
  for (const n of names) {
    const m = String(n).match(/(\d+(?:\.\d+)?)B-A(\d+(?:\.\d+)?)B/i);
    if (m) return { layers: 0, experts: 64, expertsUsed: 8, sizeLabel: `${m[1]}B-A${m[2]}B` };
  }
  return names.some((n) => /\bmoe\b|mixtral/i.test(String(n))) ? { layers: 0, experts: 64, expertsUsed: 8, sizeLabel: '' } : null;
}

// Colibri's architectures without routed experts (dense models): Colibri is no help for those.
const DENSE_ARCHES = new Set(['qwen35', 'qwen3']);
/** True when the Colibri that ships with LMZH can import a GGUF of this architecture. */
function colibriRuns(arch) { return require('./colibri.cjs').canImport(arch); }

/**
 * The usable files of model `id`, grouped: one entry per model version (a split model's parts
 * together). Only .gguf: other formats (.safetensors, .bin, .pt) cannot run in LMZH and are
 * left out; "mmproj" files are picture add-ons, listed apart.
 */
async function files(id) {
  if (!REPO.test(String(id)) || String(id).split('/').some((p) => p === '.' || p === '..')) throw new Error('Not a model name.');
  const m = await getJson(`${HF}/api/models/${id}?blobs=true`);
  const hw = await hardware.specs();
  const freeMB = require('./engine.cjs').freeForModelsMB();
  const groups = new Map();
  let skipped = 0;
  for (const s of m.siblings || []) {
    const f = s.rfilename;
    if (!/\.gguf$/i.test(f)) { if (/\.(safetensors|bin|pt|pth|onnx)$/i.test(f)) skipped++; continue; }
    const base = path.posix.basename(f);
    const split = base.match(SPLIT);
    const key = split ? f.replace(SPLIT, '') : f;
    const g = groups.get(key) || { name: base.replace(SPLIT, '').replace(/\.gguf$/i, ''), files: [], size: 0,
      kind: ADDON.test(base) ? 'addon' : 'model', quant: (base.match(QUANT) || [''])[0].toUpperCase() };
    g.files.push({ name: f, size: s.size || s.lfs?.size || 0, sha256: s.lfs?.sha256 || '' });
    g.size += s.size || s.lfs?.size || 0;
    groups.set(key, g);
  }
  const moe = moeInfo(id, m.cardData?.base_model || '');
  // Hugging Face gives the size and trained context but not the attention layout, so the
  // conversation memory per token is estimated from the size (about 52 KB × √billions at 16-bit,
  // close for current models: 147 KB for an 8B, 330-440 KB for a 70B).
  const billions = (m.gguf?.total || 0) / 1e9;
  // Hybrid models (Qwen 3.5 and later, Qwen3-Next and similar) keep full attention in about a quarter of
  // their layers, so their conversation memory per word is about a quarter.
  const hybrid = /^(qwen35|qwen3next|qwen38|granitehybrid|nemotron_h|falcon_h1|lfm2|jamba)/i.test(String(m.gguf?.architecture || ''));
  const perToken = billions > 0 ? 52000 * Math.sqrt(billions) * (hybrid ? 0.25 : 1) : 0;
  const info = perToken
    ? { ...(moe || {}), layers: 1, kvHeads: 1, keyLength: perToken / 4, valueLength: perToken / 4, trainedContext: Number(m.gguf?.context_length) || 0, estimatedKv: true }
    : moe;
  const cardMB = hw.gpu?.totalMB || 0;
  // Card + memory, minus room for Windows; never under 30 GB, so a small PC (or a virtual machine with little
  // memory) is never offered Colibri for an ordinary model: Colibri is for giants.
  const bigLimit = Math.max(30 * 1024 ** 3, (cardMB + hw.ram.totalMB) * 1048576 - 8 * 1024 ** 3);
  // Files far too small to be this model on its own (drafts, patches, old heads) go with the add-ons.
  const biggest = Math.max(0, ...[...groups.values()].filter((g) => g.kind === 'model').map((g) => g.size));
  for (const g of groups.values()) if (g.kind === 'model' && filter.tooSmallForModel(g.size, Number(m.gguf?.total) || 0, biggest)) g.kind = 'addon';
  const out = [...groups.values()].map((g) => {
    g.files.sort((a, b) => a.name.localeCompare(b.name));
    if (g.kind === 'addon') return g;
    const fit = willfit.estimate(g.size, info, { context: 16384, kvCache: 'f16' }, hw, freeMB, 0, 1, settings.get().spill === true);
    // A giant mixture of experts that Colibri can really run: Colibri is here and its importer knows the model's
    // architecture (the GGUF's general.architecture, as Hugging Face reads it).
    // (A mixture of experts by its name, or by an architecture Colibri knows to have routed experts.)
    const arch = String(m.gguf?.architecture || '');
    const colibri = g.size > bigLimit && colibriRuns(arch) && (!!moe || !DENSE_ARCHES.has(arch));
    return { ...g, fit, colibri, moe: !!moe };
  }).sort((a, b) => (a.kind === b.kind ? a.size - b.size : a.kind === 'model' ? -1 : 1));
  return {
    id: m.id, license: licenseOf(m.tags, m.cardData), gated: !!m.gated, downloads: m.downloads || 0,
    params: m.gguf?.total || 0, arch: m.gguf?.architecture || '', moe: !!moe, skipped, groups: out,
    // Skills and tools: from the chat template Hugging Face reads from the files, and the size.
    tools: require('./toolfit.cjs').rate(typeof m.gguf?.chat_template === 'string' ? m.gguf.chat_template : null,
      m.gguf?.total ? `${(m.gguf.total / 1e9).toFixed(1)}B` : '', 0, m.id),
  };
}

// Downloads: one at a time per model version, the parts in order; checked against Hugging Face's
// SHA-256 of each file, written as .part first and renamed only when complete and correct.
// A passing network trouble (the PC slept, Wi-Fi dropped, the connection stalled) never loses the
// download: it waits and continues from the bytes already saved, for about half an hour, then pauses
// with a Resume button. Waking the PC from sleep tries again at once.
const jobs = new Map();
let nextJob = 1;
let emit = () => {};
// Seconds between tries: quick at first, then once a minute (about 30 minutes in all).
const WAITS = [2, 5, 10, 20, 30, 45, ...Array(27).fill(60)];

const REPO = /^[\w.-]+\/[\w.-]+$/;
const SAFE_FILE = /^[\w.+ -]+\.gguf$/i; // letters, digits and . _ + - space: no folders, no ".." tricks
function safeName(s) { return String(s).replace(/[<>:"|?*\\/]+/g, '_').replace(/^\.+/, '_').slice(0, 120); }
/** True when `child` is inside `parent` (after resolving any ".." in it). */
function inside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The SHA-256 of a file on disk, read in pieces. */
function fileSha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

const ACTIVE = new Set(['downloading', 'retrying', 'paused']);
const gbText = (n) => `${(n / 1e9).toFixed(1)} GB`;

/** Waits `ms`, or less when woken (Try now, the PC woke up); a cancel or pause ends the wait. */
function nap(job, ms) {
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(t); job.ctrl.signal.removeEventListener('abort', stop); job.wake = null; resolve(); };
    const stop = () => { clearTimeout(t); job.wake = null; reject(Object.assign(new Error('Stopped.'), { name: 'AbortError' })); };
    const t = setTimeout(done, ms);
    job.wake = done;
    job.ctrl.signal.addEventListener('abort', stop, { once: true });
  });
}

/** Runs (or continues) a download job: every file not yet complete, each one resumed where it stopped. */
async function run(job) {
  job.state = 'downloading'; job.error = ''; job.retryAt = 0; job.pausing = false;
  job.mark = { t: Date.now(), bytes: job.received };
  emit(view(job));
  const { folder, list } = job;
  const name = job.repo.split('/')[1];
  let lastTrouble = null;
  try {
    let base = 0; // bytes of the files already complete
    for (const f of list) {
      // A picture-model kit names each part's place in its folder (the VAE goes in vae/).
      const dest = path.join(job.dir, ...(f.saveAs || path.posix.basename(f.name)).split('/'));
      if (!inside(job.dir, dest)) throw new Error('Not a safe file name.');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      // Remembered by where it is saved: two parts of a kit can share a file name in their own repositories.
      const key = f.saveAs || f.name;
      if (job.complete.has(key)) { base += f.size; continue; }
      const same = async (p) => fs.existsSync(p) && fs.statSync(p).size === f.size && (!f.sha256 || await fileSha256(p) === f.sha256);
      // Downloaded before into the older folder name (without the maker): the same file, kept there.
      const older = path.join(folder, safeName(name), path.posix.basename(f.name));
      if (!f.saveAs && !fs.existsSync(dest) && inside(folder, older) && await same(older)) {
        job.complete.add(key); base += f.size; job.received = base; job.dir = path.dirname(older); continue;
      }
      if (fs.existsSync(dest)) {
        // Already here: kept when its size and (when Hugging Face gives one) its checksum match.
        // A different file with the same name is never replaced.
        if (await same(dest)) { job.complete.add(key); base += f.size; job.received = base; continue; }
        throw new Error(`A different file named ${path.basename(dest)} is already in ${job.dir}. LMZH does not replace your files: move or rename it, then try again.`);
      }
      const part = `${dest}.part`;
      job.part = part;
      const url = `${HF}/${f.repo || job.repo}/resolve/${f.rev || 'main'}/${f.name.split('/').map(encodeURIComponent).join('/')}`;
      for (let tries = 0; ; tries++) {
        try {
          await fetchResume({
            fetch: (u, opts) => net.fetch(u, opts), url, part, size: f.size, sha256: f.sha256,
            signal: job.ctrl.signal, memo: job.memo,
            onProgress: (n) => { job.received = base + n; job.tick(); },
            check: () => { if (offline()) throw Object.assign(new Error('Internet access was turned off, so the download paused.'), { offline: true }); },
          });
          break;
        } catch (e) {
          if (job.ctrl.signal.aborted || e.offline || offline() || !isPassing(e)) throw e;
          lastTrouble = e;
          if (tries >= WAITS.length) throw Object.assign(new Error('gave up'), { pauseNow: true });
          const secs = WAITS[tries];
          job.state = 'retrying'; job.error = `${friendly(e)} Trying again by itself…`; job.retryAt = Date.now() + secs * 1000;
          emit(view(job));
          await nap(job, secs * 1000);
          if (offline()) throw Object.assign(new Error('Internet access was turned off, so the download paused.'), { offline: true });
          job.state = 'downloading'; job.error = ''; job.retryAt = 0; job.mark = { t: Date.now(), bytes: job.received };
          emit(view(job));
        }
      }
      fs.renameSync(part, dest);
      job.part = ''; job.memo = {};
      job.complete.add(key);
      base += f.size; job.received = base;
    }
    job.state = 'done';
  } catch (e) {
    const cancelled = job.ctrl.signal.aborted && !job.pausing;
    job.ctrl.abort(); // whatever went wrong, the connection to Hugging Face closes now
    // Cut because Internet access was turned off: also close the connections kept for reuse.
    if (offline()) electronSession.defaultSession.closeAllConnections().catch(() => {});
    const offlineNow = e && (e.offline || offline());
    job.retryAt = 0;
    if (!cancelled && (job.pausing || e.pauseNow || offlineNow)) {
      // Paused: the part file stays, so Resume continues from it.
      job.state = 'paused';
      job.reason = job.pausing ? 'user' : offlineNow ? 'offline' : 'network';
      job.error = job.pausing ? `Paused at ${gbText(job.received)}.`
        : offlineNow ? 'Internet access was turned off, so the download paused. Turn it on, then press Resume.'
          : `${friendly(lastTrouble)} The download paused at ${gbText(job.received)}: press Resume to continue. It also tries again when the PC wakes up.`;
      job.pausing = false;
      emit(view(job));
      return;
    }
    if (job.part) fs.rmSync(job.part, { force: true }); // no half files left behind
    job.part = ''; job.memo = {};
    job.state = cancelled ? 'cancelled' : 'error';
    job.error = cancelled ? '' : e && e.code === 'ENOSPC' ? 'The drive is full, so the download stopped and the unfinished file was removed.'
      : e && (e.code === 'EPERM' || e.code === 'EACCES') ? 'Windows did not allow LMZH to write in that folder. Choose another model folder.'
        : e && (e.status === 401 || e.status === 403) ? 'This model asks you to accept its terms on Hugging Face first, so LMZH cannot download it.'
          : e && e.status ? `Hugging Face answered ${e.status}.`
            : String((e && e.message) || e);
  }
  emit(view(job));
}

/**
 * Downloads one model version (all its parts) of `repo` into `folder`, which must be one of the
 * user's model folders: <folder>/<repo name (maker)>/<file>. Returns the job; progress comes as events.
 */
async function download(repo, group, folder) {
  if (offline()) throw new Error(OFFLINE_ERROR);
  if (!REPO.test(String(repo)) || String(repo).split('/').some((p) => p === '.' || p === '..')) throw new Error('Not a model name.');
  if (!settings.get().modelFolders.includes(folder)) throw new Error('Choose one of your model folders.');
  // The file list, sizes and checksums come from Hugging Face again here, never from the window,
  // and every file name must be a plain name that lands inside the chosen folder.
  const fresh = (await files(repo)).groups.find((g) => g.name === String(group?.name || ''));
  if (!fresh) throw new Error('That model version is no longer on Hugging Face.');
  const list = fresh.files.filter((f) => /\.gguf$/i.test(f.name));
  // A file name LMZH will not write (odd characters): the whole model is refused, never saved with a part missing.
  const odd = list.find((f) => !SAFE_FILE.test(path.posix.basename(f.name)));
  if (odd) throw new Error(`LMZH cannot save "${path.posix.basename(odd.name)}" (its name has characters LMZH does not write), so this model is not downloaded.`);
  if (!list.length) throw new Error('No .gguf files to download.');
  // The folder names the maker too ("gemma-3-27b-it-GGUF (unsloth)"): two makers often use the
  // same file names, and one must never replace the other's file.
  const [owner, name] = repo.split('/');
  const dir = path.join(folder, safeName(`${name} (${owner})`));
  if (!inside(folder, dir)) throw new Error('Not a safe folder name.');
  const already = [...jobs.values()].find((j) => ACTIVE.has(j.state) && j.dir === dir && j.name === fresh.name);
  if (already) {
    if (already.state === 'paused') return resume(already.id);
    throw new Error('This version is already downloading.');
  }
  fs.mkdirSync(dir, { recursive: true });
  const total = list.reduce((a, f) => a + (f.size || 0), 0);
  // Room on the drive for the whole model (less what an unfinished .part already holds), plus 1 GB for Windows.
  const need = list.reduce((a, f) => {
    const p = path.join(dir, path.posix.basename(f.name));
    if (fs.existsSync(p)) return a;
    let part = 0;
    try { part = fs.statSync(`${p}.part`).size; } catch { /* none */ }
    return a + Math.max(0, (f.size || 0) - part);
  }, 0);
  try {
    const st = fs.statfsSync(dir);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < need + 1024 ** 3) {
      throw new Error(`Not enough free space on that drive: this model needs ${(need / 1e9).toFixed(1)} GB, ${(free / 1e9).toFixed(1)} GB are free.`);
    }
  } catch (e) { if (/free space/.test(String(e.message))) throw e; } // no reading: the download still shows a full drive
  const id = nextJob++;
  const job = {
    id, repo, name: fresh.name, total, received: 0, started: Date.now(), state: 'downloading', error: '', dir, folder, list,
    ctrl: new AbortController(), last: 0, part: '', memo: {}, complete: new Set(), retryAt: 0, reason: '', wake: null,
    mark: { t: Date.now(), bytes: 0 }, speed: 0,
    tick() {
      const now = Date.now();
      if (now - this.mark.t >= 2000) { // the speed over the last few seconds, not since the start
        this.speed = (this.received - this.mark.bytes) / ((now - this.mark.t) / 1000);
        this.mark = { t: now, bytes: this.received };
      }
      if (now - this.last > 250) { this.last = now; emit(view(this)); }
    },
  };
  jobs.set(id, job);
  run(job);
  return view(job);
}

const KIT_FILE = /^(vae\/)?[\w.+ -]+\.(gguf|safetensors)$/i; // a plain name, in the kit's folder or its vae/ folder

/**
 * Downloads every part of a picture-model kit (Images) into `<folder>/<kit name>`: each part from its own
 * pinned repository commit, checked against its fixed size and SHA-256. Gated models are never downloaded.
 */
async function downloadKit(kitId, versionId, folder) {
  if (offline()) throw new Error(OFFLINE_ERROR);
  if (!settings.get().modelFolders.includes(folder)) throw new Error('Choose one of your model folders.');
  const { kit, version } = require('./imageCatalog.cjs').find(String(kitId), String(versionId));
  if (kit.gated) throw new Error('Its maker asks you to accept its license on Hugging Face first, so LMZH does not download it.');
  const list = version.parts.map((p) => ({ name: p.file, repo: p.repo, rev: p.rev, saveAs: p.saveAs, size: p.size, sha256: p.sha256 }));
  if (list.some((f) => !KIT_FILE.test(f.saveAs) || !REPO.test(f.repo) || !/^[0-9a-f]{40}$/.test(f.rev))) throw new Error('Not a safe file name.');
  const dir = path.join(folder, safeName(version.folder));
  if (!inside(folder, dir)) throw new Error('Not a safe folder name.');
  const already = [...jobs.values()].find((j) => ACTIVE.has(j.state) && j.dir === dir);
  if (already) {
    if (already.state === 'paused') return resume(already.id);
    throw new Error('This picture model is already downloading.');
  }
  fs.mkdirSync(dir, { recursive: true });
  const total = list.reduce((a, f) => a + f.size, 0);
  const need = list.reduce((a, f) => {
    const p = path.join(dir, ...f.saveAs.split('/'));
    if (fs.existsSync(p)) return a;
    let part = 0;
    try { part = fs.statSync(`${p}.part`).size; } catch { /* none */ }
    return a + Math.max(0, f.size - part);
  }, 0);
  try {
    const st = fs.statfsSync(dir);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < need + 1024 ** 3) throw new Error(`Not enough free space on that drive: this picture model needs ${(need / 1e9).toFixed(1)} GB, ${(free / 1e9).toFixed(1)} GB are free.`);
  } catch (e) { if (/free space/.test(String(e.message))) throw e; }
  const id = nextJob++;
  const job = {
    id, repo: kit.label, name: version.label, kind: 'image', kit: kit.id, total, received: 0, started: Date.now(), state: 'downloading', error: '', dir, folder, list,
    ctrl: new AbortController(), last: 0, part: '', memo: {}, complete: new Set(), retryAt: 0, reason: '', wake: null,
    mark: { t: Date.now(), bytes: 0 }, speed: 0,
    tick() {
      const now = Date.now();
      if (now - this.mark.t >= 2000) { this.speed = (this.received - this.mark.bytes) / ((now - this.mark.t) / 1000); this.mark = { t: now, bytes: this.received }; }
      if (now - this.last > 250) { this.last = now; emit(view(this)); }
    },
  };
  jobs.set(id, job);
  run(job);
  return view(job);
}

function view(j) {
  return { id: j.id, repo: j.repo, name: j.name, kind: j.kind || 'chat', kit: j.kit || '', total: j.total, received: j.received, state: j.state, error: j.error,
    folder: j.dir, speed: j.state === 'downloading' ? Math.max(0, j.speed) : 0, retryAt: j.retryAt || 0 };
}

/** Continues a paused download (or starts a failed one again) from the bytes already saved. */
function resume(id) {
  const j = jobs.get(Number(id));
  if (!j) throw new Error('That download is no longer in the list.');
  if (j.state === 'retrying') { if (j.wake) j.wake(); return view(j); }
  if (j.state !== 'paused' && j.state !== 'error') return view(j);
  if (offline()) throw new Error(OFFLINE_ERROR);
  j.ctrl = new AbortController();
  j.speed = 0;
  run(j);
  return view(j);
}

/** Pauses a download; its part file stays for Resume. */
function pause(id) {
  const j = jobs.get(Number(id));
  if (!j || (j.state !== 'downloading' && j.state !== 'retrying')) return false;
  j.pausing = true;
  j.ctrl.abort();
  return true;
}

/** The PC woke up (or the network came back): downloads waiting on the network try again now. */
function wakeAll() {
  if (offline()) return;
  for (const j of jobs.values()) {
    if (j.state === 'retrying' && j.wake) j.wake();
    else if (j.state === 'paused' && j.reason === 'network') { try { resume(j.id); } catch { /* stays paused */ } }
  }
}

let watching = false;
/** Called once the app is ready: a download waiting when the PC went to sleep continues when it wakes. */
function init() {
  if (watching) return;
  watching = true;
  const { app, powerMonitor } = require('electron');
  // LMZH 0.2.1 kept makers' pictures from Hugging Face here; makers now get letter tiles, so that folder
  // (made by LMZH itself) is removed.
  try { fs.rmSync(path.join(app.getPath('userData'), 'avatars'), { recursive: true, force: true }); } catch { /* removed next start */ }
  // A few seconds after waking, so Wi-Fi has time to come back.
  powerMonitor.on('resume', () => setTimeout(wakeAll, 5000));
  powerMonitor.on('unlock-screen', () => setTimeout(wakeAll, 3000));
}

/** When LMZH quits: every download stops and its unfinished file is removed (never a whole file). */
function stopAll() {
  for (const j of jobs.values()) {
    if (!ACTIVE.has(j.state)) continue;
    j.ctrl.abort();
    if (j.part) { try { fs.rmSync(j.part, { force: true }); } catch { /* removed once LMZH closes it */ } }
  }
}

function cancel(id) {
  const j = jobs.get(Number(id));
  if (!j) return true;
  if (j.state === 'downloading' || j.state === 'retrying') j.ctrl.abort();
  else if (j.state === 'paused') {
    // Nothing is running: remove the unfinished file here.
    if (j.part) fs.rmSync(j.part, { force: true });
    j.part = ''; j.memo = {}; j.state = 'cancelled'; j.error = '';
    emit(view(j));
  }
  return true;
}

module.exports = {
  search, query, files, download, downloadKit, cancel, pause, resume, wakeAll, init, stopAll, moeInfo, colibriRuns,
  list: () => [...jobs.values()].map(view),
  onProgress: (fn) => { emit = fn; },
};
