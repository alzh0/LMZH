// Which llama.cpp engine runs the models: each engine is llama.cpp built for one kind of hardware
// and lives in its own folder. The small ones ship with LMZH (bin/); the big AMD (ROCm) and Intel
// Arc (SYCL) ones are downloaded on request from llama.cpp's official GitHub release into the data
// folder, only while Internet access is on, and checked against a fixed checksum. LMZH looks at the
// PC's graphics hardware and picks the best installed engine ("Automatic"), or the user's choice.
// Engines not yet tested on real hardware of their kind are marked beta.
const { execFile } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths.cjs');
const settings = require('./settings.cjs');

// Windows on ARM and Linux are new: every engine there is beta until tested on real hardware.
const NEW_PLATFORM = !(process.platform === 'win32' && process.arch === 'x64');
const ENGINES = [
  { id: 'cuda', dir: 'llama', label: 'NVIDIA (CUDA)', beta: NEW_PLATFORM },
  { id: 'rocm', dir: 'llama-rocm', label: 'AMD (ROCm)', beta: true },
  { id: 'sycl', dir: 'llama-sycl', label: 'Intel Arc (SYCL)', beta: true },
  { id: 'vulkan', dir: 'llama-vulkan', label: 'Vulkan (any graphics)', beta: NEW_PLATFORM },
  { id: 'cpu', dir: 'llama-cpu', label: 'Processor only', beta: NEW_PLATFORM },
];

// The engines offered as a download: llama.cpp's official build, the same version as the bundled ones.
const RELEASE = 'https://github.com/ggml-org/llama.cpp/releases/download/b13070';
// Each is one or more archives, unpacked into the same folder.
const DOWNLOADS = {
  'win32-x64': {
    rocm: [{ file: 'llama-b13070-bin-win-rocm-10.0-x64.zip', size: 315444278, sha256: 'c3f309143254e54682812327bf04d62e29a22622da0283d7b03178853d18a572' }],
    sycl: [{ file: 'llama-b13070-bin-win-sycl-x64.zip', size: 174632973, sha256: 'f0cd443854f6154ceb2cd3982cb02c3fdd5899705e45e3bb312744ee892cd620' }],
  },
  'linux-x64': {
    // NVIDIA on Linux: the engine and NVIDIA's CUDA runtime it needs (two archives).
    cuda: [
      { file: 'llama-b13070-bin-ubuntu-cuda-13.5-x64.tar.gz', size: 234204216, sha256: 'bb4bf0e8f38d1c6430443f59eddd7a6da9b64a936e2ff69f855c3851e4fad34a' },
      { file: 'cudart-llama-b13070-bin-ubuntu-cuda-13.5-x64.tar.gz', size: 444080262, sha256: '6bd42fec1d0f8db6258d1db76ac16bcddad8dd37033d6f5b46dea61088ee1325' },
    ],
    rocm: [{ file: 'llama-b13070-bin-ubuntu-rocm-10.0-x64.tar.gz', size: 306772225, sha256: '6fafbc921f192fc7dc03cdfad3dac878436397fa646ed67513a8f3e3582ec867' }],
    sycl: [{ file: 'llama-b13070-bin-ubuntu-sycl-fp16-x64.tar.gz', size: 71729218, sha256: '14a662d287bb83a53c0d6233211051d76ec5a8cdd8d62c96fb40c876162635c5' }],
  },
};
/** The engines this PC can download: { id: { files, size } }. */
function offers() {
  const list = DOWNLOADS[`${process.platform}-${process.arch}`] || {};
  return Object.fromEntries(Object.entries(list).map(([id, files]) => [id, { files, size: files.reduce((a, f) => a + f.size, 0) }]));
}

// The picture engine (Images): stable-diffusion.cpp, MIT, pinned to one official release. None ships
// with LMZH: each is downloaded on request into the data folder, like the AMD and Intel engines above.
const IMAGE_RELEASE = 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1218-1f84309';
const IMAGE_ENGINES = [
  { id: 'cuda', dir: 'sd-cuda', label: 'NVIDIA (CUDA)', beta: false },
  { id: 'rocm', dir: 'sd-rocm', label: 'AMD (ROCm)', beta: true },
  { id: 'vulkan', dir: 'sd-vulkan', label: 'Vulkan (any graphics)', beta: true },
  { id: 'cpu', dir: 'sd-cpu', label: 'Processor only', beta: true },
];
const IMAGE_DOWNLOADS = {
  'win32-x64': {
    cuda: [
      { file: 'sd-master-1f84309-bin-win-cuda12-x64.zip', size: 441720417, sha256: 'a2b64be767e49fb3aba6be3a48338589face9b4146c632be399e188593de0787' },
      { file: 'cudart-sd-bin-win-cu12-x64.zip', size: 563452046, sha256: 'fe20366827d357c00797eebb58244dddab7fd9a348d70090c3871004c320f38d' },
    ],
    rocm: [{ file: 'sd-master-1f84309-bin-win-rocm-10.1.0-x64.zip', size: 295533424, sha256: '36311ab0bc8628aa974656ded69e1521461952dd4d796cb3ee96c7d61d097f79' }],
    vulkan: [{ file: 'sd-master-1f84309-bin-win-vulkan-x64.zip', size: 32600937, sha256: 'fb69212ee17136baab83ad483f295c8fbd96efb9603f81142342c042794e9ba6' }],
    cpu: [{ file: 'sd-master-1f84309-bin-win-cpu-x64.zip', size: 20569546, sha256: '9b6e7e1c28bc116352c8b18982409292fea04c24dc3df5f57621122549331c78' }],
  },
};
/** The picture engines this PC can download: { id: { files, size } }. */
function imageOffers() {
  const list = IMAGE_DOWNLOADS[`${process.platform}-${process.arch}`] || {};
  return Object.fromEntries(Object.entries(list).map(([id, files]) => [id, { files: files.map((f) => ({ ...f, base: IMAGE_RELEASE })), size: files.reduce((a, f) => a + f.size, 0) }]));
}

const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);
// The data folder (the self-test's own one while it runs; under plain Node, the project's data folder).
const downloadedDir = () => {
  const { app } = (() => { const e = require('electron'); return typeof e === 'object' ? e : {}; })();
  return path.join(app && app.getPath ? app.getPath('userData') : paths.dataDir(), 'engines');
};
/** Where an engine is: shipped with LMZH (bin/) first, then downloaded (data folder). */
function dirOf(e) {
  const shipped = path.join(paths.binDir(), e.dir);
  if (fs.existsSync(path.join(shipped, exe('llama-server')))) return shipped;
  return path.join(downloadedDir(), e.dir);
}
const installed = (e) => fs.existsSync(path.join(dirOf(e), exe('llama-server')));

/** Reads one adapter's vendor and whether it is built into the processor. */
function describe(name, ven) {
  const v = String(ven || '').toUpperCase();
  const vendor = v === '10DE' ? 'nvidia' : v === '1002' ? 'amd' : v === '8086' ? 'intel' : 'other';
  // Built into the processor: AMD "Radeon(TM) Graphics" / "Radeon 780M", Intel UHD / Iris Xe / "Graphics".
  const integrated = (vendor === 'amd' && !/\b(RX|Pro W|Instinct|FirePro)\b/i.test(name))
    || (vendor === 'intel' && !/\bArc\b/i.test(name));
  return { name, vendor, integrated };
}

const run = (cmd, args, ms = 15000) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: ms }, (err, out) => resolve(err ? '' : String(out)));
});

let gpuCache = null;
/**
 * The graphics adapters: [{ name, vendor: 'nvidia' | 'amd' | 'intel' | 'other', integrated, driver }],
 * from Windows' own list (or lspci on Linux). Virtual displays (remote desktop, VR) are left out.
 */
async function gpus() {
  if (gpuCache) return gpuCache;
  let list = [];
  if (process.platform === 'win32') {
    const out = await run(sysProgram('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); Get-CimInstance Win32_VideoController | ForEach-Object { "$($_.Name)|$($_.DriverVersion)|$($_.PNPDeviceID)" }']);
    list = out.split(/\r?\n/).map((l) => l.trim().split('|')).filter((p) => p.length === 3 && /^PCI\\/i.test(p[2]))
      .map(([name, driver, pnp]) => ({ ...describe(name, (pnp.match(/VEN_([0-9A-F]{4})/i) || [])[1]), driver }));
  } else if (process.platform === 'linux') {
    // "01:00.0 VGA compatible controller [0300]: NVIDIA Corporation AD104 [GeForce RTX 4070] [10de:2786] (rev a1)"
    const out = await run('lspci', ['-nn']);
    list = out.split(/\r?\n/).filter((l) => /\[03(00|02|80)\]/.test(l)).map((l) => {
      const ids = l.match(/\[([0-9a-f]{4}):[0-9a-f]{4}\]/i);
      const name = l.replace(/^.*?\]:\s*/, '').replace(/\s*\[[0-9a-f]{4}:[0-9a-f]{4}\].*$/i, '');
      return { ...describe(name, ids && ids[1]), driver: '' };
    });
  }
  // Nothing found: ask the NVIDIA driver itself, and on Linux the kernel's own list (a slow or
  // blocked PowerShell at login must not leave LMZH on the processor for the whole session).
  if (!list.length) {
    const smi = await run(sysProgram('nvidia-smi'), ['-L']).catch(() => '');
    list = smi.split(/\r?\n/).map((l) => l.match(/^GPU \d+: (.+?) \(UUID/)).filter(Boolean)
      .map((m) => ({ ...describe(m[1], '10de'), driver: '' }));
  }
  if (!list.length && process.platform === 'linux') {
    try {
      for (const card of fs.readdirSync('/sys/class/drm').filter((n) => /^card\d+$/.test(n))) {
        const vendor = fs.readFileSync(`/sys/class/drm/${card}/device/vendor`, 'utf8').trim().replace(/^0x/, '');
        list.push({ ...describe(`Graphics card ${card}`, vendor), driver: '' });
      }
    } catch { /* no such folder */ }
  }
  // A failed look is not remembered: the next one tries again.
  if (list.length) gpuCache = list;
  return list;
}

/** The engine "Automatic" picks for this hardware, among the installed ones. */
function autoPick(list, has = (id) => installed(ENGINES.find((e) => e.id === id))) {
  const discrete = list.filter((g) => !g.integrated);
  if (discrete.some((g) => g.vendor === 'nvidia') && has('cuda')) return 'cuda';
  if (discrete.some((g) => g.vendor === 'amd') && has('rocm')) return 'rocm';
  if (discrete.some((g) => g.vendor === 'intel') && has('sycl')) return 'sycl';
  if (list.length && has('vulkan')) return 'vulkan'; // any graphics, built-in ones too
  if (has('cpu')) return 'cpu';
  return ENGINES.find((e) => has(e.id))?.id || 'cuda';
}

/** The engine that would suit this hardware best if it were installed (to offer its download). */
function suggest(list) {
  const discrete = list.filter((g) => !g.integrated);
  if (discrete.some((g) => g.vendor === 'nvidia')) return offers().cuda ? 'cuda' : '';
  if (discrete.some((g) => g.vendor === 'amd') && offers().rocm) return 'rocm';
  if (discrete.some((g) => g.vendor === 'intel') && offers().sycl) return 'sycl';
  return '';
}

let job = null; // the engine download in progress: { kind, id, received, total, state, error, ctrl }
const jobView = () => (job ? { kind: job.kind, id: job.id, received: job.received, total: job.total, state: job.state, error: job.error } : null);

// ---- The picture engine (Images) ----

const imageDir = (e) => path.join(downloadedDir(), e.dir);
const imageInstalled = (e) => fs.existsSync(path.join(imageDir(e), exe('sd-server')));

/** The picture engine "Automatic" picks for this hardware, among the installed ones ('' when none is). */
function imageAutoPick(list, has = (id) => imageInstalled(IMAGE_ENGINES.find((e) => e.id === id))) {
  const discrete = list.filter((g) => !g.integrated);
  if (discrete.some((g) => g.vendor === 'nvidia') && has('cuda')) return 'cuda';
  if (discrete.some((g) => g.vendor === 'amd') && has('rocm')) return 'rocm';
  if (list.length && has('vulkan')) return 'vulkan';
  if (has('cpu')) return 'cpu';
  return IMAGE_ENGINES.find((e) => has(e.id))?.id || '';
}

/** The picture engine that suits this hardware best (offered for download when it is missing). */
function imageSuggest(list, offered = imageOffers()) {
  const discrete = list.filter((g) => !g.integrated);
  const pick = discrete.some((g) => g.vendor === 'nvidia') ? 'cuda'
    : discrete.some((g) => g.vendor === 'amd') ? 'rocm'
      : list.length ? 'vulkan' : 'cpu';
  return offered[pick] ? pick : (offered.cpu ? 'cpu' : '');
}

/** The picture engines, the choice, the one in use ('' when none is installed) and any download. */
async function imageStatus() {
  const list = await gpus();
  const choice = (settings.get().images || {}).engine || 'auto';
  const auto = imageAutoPick(list);
  const usable = IMAGE_ENGINES.filter(imageInstalled).map((e) => e.id);
  const using = choice !== 'auto' && usable.includes(choice) ? choice : auto;
  const suggest = imageSuggest(list);
  return {
    choice, auto, using, suggest: usable.includes(suggest) ? '' : suggest,
    engines: IMAGE_ENGINES.filter((e) => imageOffers()[e.id] || imageInstalled(e)).map((e) => ({
      id: e.id, label: e.label, beta: e.beta || NEW_PLATFORM, installed: imageInstalled(e),
      download: imageOffers()[e.id] ? imageOffers()[e.id].size : 0, downloaded: imageInstalled(e) })),
    job: job && job.kind === 'image' ? jobView() : null,
  };
}

/** The picture engine's server program for engine `id` ('' when it is not installed). */
function imageServer(id) {
  const e = IMAGE_ENGINES.find((x) => x.id === id);
  return e && imageInstalled(e) ? path.join(imageDir(e), exe('sd-server')) : '';
}

function imageSet(choice) {
  const ok = choice === 'auto' || IMAGE_ENGINES.some((e) => e.id === choice);
  if (ok) settings.update({ images: { ...(settings.get().images || {}), engine: choice } });
  return imageStatus();
}

/** The engines, the hardware, the choice, the engine in use and any download. */
async function status() {
  const list = await gpus();
  const choice = settings.get().engine || 'auto';
  const auto = autoPick(list);
  const usable = ENGINES.filter(installed).map((e) => e.id);
  const using = choice !== 'auto' && usable.includes(choice) ? choice : auto;
  return {
    choice, auto, using, gpus: list, suggest: usable.includes(suggest(list)) ? '' : suggest(list),
    engines: ENGINES.map((e) => ({ id: e.id, label: e.label, beta: e.beta, installed: installed(e),
      download: offers()[e.id] ? offers()[e.id].size : 0,
      downloaded: installed(e) && dirOf(e).startsWith(downloadedDir()) })),
    job: job && job.kind !== 'image' ? jobView() : null,
  };
}

let current = 'cuda';
/** Works out the engine in use (call before a load). */
async function refresh() { current = (await status()).using; return current; }

function set(choice) {
  const ok = choice === 'auto' || ENGINES.some((e) => e.id === choice);
  if (ok) settings.update({ engine: choice });
  return refresh().then(status);
}

const engineDir = () => dirOf(ENGINES.find((e) => e.id === current) || ENGINES[0]);
/** The programs of the engine in use. */
const server = () => path.join(engineDir(), exe('llama-server'));
const fitTool = () => path.join(engineDir(), exe('llama-fit-params'));
/** The processor-only engine when installed (the helper AI runs there), else the one in use. */
function cpuServer() {
  const cpu = ENGINES.find((e) => e.id === 'cpu');
  return installed(cpu) ? path.join(dirOf(cpu), exe('llama-server')) : server();
}
const using = () => current;

// ---- Downloading an engine ----

const OFFLINE_ERROR = 'Internet access is off. Turn it on in Settings › Privacy to download this engine.';
let notify = () => {};
/** `fn(view)` hears about download progress. */
function onProgress(fn) { notify = fn; }

/** Unpacks the archive into `dest` with Windows' (or Linux's) own tools. */
function unpack(archive, dest) {
  return new Promise((resolve, reject) => {
    const done = (err) => (err ? reject(new Error('The engine could not be unpacked.')) : resolve());
    if (process.platform === 'win32') {
      execFile(sysProgram('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
        'Expand-Archive -LiteralPath $env:LMZH_ARCHIVE -DestinationPath $env:LMZH_DEST -Force'],
      { windowsHide: true, timeout: 600000, env: { ...process.env, LMZH_ARCHIVE: archive, LMZH_DEST: dest } }, done);
    } else {
      // The engine archives hold one top folder (llama-b13070/), the CUDA runtime's files sit at the top.
      fs.mkdirSync(dest, { recursive: true });
      execFile('tar', ['-tzf', archive], { timeout: 120000, maxBuffer: 16 * 1024 * 1024 }, (err, list) => {
        if (err) { done(err); return; }
        const names = String(list).split(/\r?\n/).filter(Boolean);
        const top = names[0].split('/')[0];
        const strip = names.every((n) => n === `${top}/` || n.startsWith(`${top}/`)) && names.some((n) => n.includes('/') && !n.endsWith('/')) ? ['--strip-components=1'] : [];
        execFile('tar', ['-xzf', archive, '-C', dest, ...strip], { timeout: 600000 }, done);
      });
    }
  });
}

/**
 * Downloads engine `id` (rocm or sycl; cuda on Linux) from llama.cpp's GitHub release into the data folder, or with
 * `kind` 'image' a picture engine from stable-diffusion.cpp's release. Only while Internet access is on; every file
 * must match its fixed size and checksum, or it is removed.
 */
async function download(id, kind = 'chat') {
  const { net, session } = require('electron');
  const image = kind === 'image';
  const offer = (image ? imageOffers() : offers())[id];
  const e = (image ? IMAGE_ENGINES : ENGINES).find((x) => x.id === id);
  const program = exe(image ? 'sd-server' : 'llama-server');
  const done = () => (image ? imageStatus() : status());
  if (!offer || !e) throw new Error('That engine cannot be downloaded on this PC.');
  if (!settings.internetAccess()) throw new Error(OFFLINE_ERROR);
  if (job && (job.state === 'downloading' || job.state === 'unpacking')) throw new Error('An engine is already downloading.');
  if (image ? imageInstalled(e) : installed(e)) return done();
  const base = downloadedDir();
  fs.mkdirSync(base, { recursive: true });
  try {
    const st = fs.statfsSync(base);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < offer.size * 3 + 1024 ** 3) throw new Error(`Not enough free space: the engine needs about ${(offer.size * 3 / 1e9).toFixed(1)} GB while it unpacks.`);
  } catch (err) { if (/free space/.test(String(err.message))) throw err; }
  const temp = path.join(base, `${e.dir}.unpacking`);
  const leftovers = []; // archives and half files to remove at the end, whatever happens
  job = { kind: image ? 'image' : 'chat', id, received: 0, total: offer.size, state: 'downloading', error: '', ctrl: new AbortController(), last: 0 };
  const tell = (force) => { if (force || Date.now() - job.last > 250) { job.last = Date.now(); notify(jobView()); } };
  tell(true);

  /** Downloads one archive; it must match its fixed size and checksum. */
  const fetchOne = async (f) => {
    const archive = path.join(base, f.file);
    const part = `${archive}.part`;
    leftovers.push(archive, part);
    const r = await net.fetch(`${f.base || RELEASE}/${f.file}`, { signal: job.ctrl.signal });
    if (!r.ok || !r.body) throw new Error(`GitHub answered ${r.status}.`);
    const out = fs.createWriteStream(part);
    let failed = null; // a write error (a full drive)
    out.on('error', (err) => { failed = err; out.emit('drain'); });
    const hash = crypto.createHash('sha256');
    const reader = r.body.getReader();
    let got = 0;
    let checked = 0;
    try {
      for (;;) {
        if (Date.now() - checked > 250) {
          checked = Date.now();
          if (!settings.internetAccess()) throw new Error('Internet access was turned off, so the download stopped.');
        }
        const { value, done } = await reader.read();
        if (done) break;
        hash.update(value);
        if (failed) throw failed;
        if (!out.write(value)) await new Promise((res) => out.once('drain', res));
        got += value.length;
        job.received += value.length;
        tell();
      }
    } catch (err) { reader.cancel().catch(() => {}); throw err; } finally { await new Promise((res) => (out.destroyed ? res() : out.end(res))); }
    if (failed) throw failed;
    if (got !== f.size || hash.digest('hex') !== f.sha256) {
      throw new Error('The download did not match the engine\'s checksum, so it was removed. Try again.');
    }
    fs.renameSync(part, archive); // Windows' unpacker only takes a name ending in .zip
    return archive;
  };

  (async () => {
    try {
      const archives = [];
      for (const f of offer.files) archives.push(await fetchOne(f));
      job.state = 'unpacking'; tell(true);
      fs.rmSync(temp, { recursive: true, force: true });
      for (const a of archives) await unpack(a, temp);
      if (!fs.existsSync(path.join(temp, program))) throw new Error('The engine was not in the download.');
      fs.rmSync(path.join(base, e.dir), { recursive: true, force: true });
      fs.renameSync(temp, path.join(base, e.dir));
      job.state = 'done';
      if (!image) await refresh();
    } catch (err) {
      const cancelled = job.ctrl.signal.aborted;
      job.ctrl.abort();
      if (!settings.internetAccess()) session.defaultSession.closeAllConnections().catch(() => {});
      job.state = cancelled ? 'cancelled' : 'error';
      job.error = cancelled ? '' : err && err.code === 'ENOSPC' ? 'The drive is full, so the download stopped.' : String((err && err.message) || err);
      fs.rmSync(temp, { recursive: true, force: true });
    } finally {
      for (const f of leftovers) fs.rmSync(f, { force: true }); // no half or used archives left behind
      tell(true);
    }
  })();
  return done();
}

function cancel() { if (job && job.state === 'downloading') { job.ctrl.abort(); return true; } return false; } // unpacking cannot be stopped (Cancel is only shown while downloading)

/**
 * Leftovers of an engine download that LMZH quit during: half files, archives and unpack folders in
 * LMZH's own engines folder (never anything else). Run when LMZH quits and when it starts.
 */
function cleanLeftovers() {
  if (job && job.state === 'downloading') job.ctrl.abort();
  const base = downloadedDir();
  let names = [];
  try { names = fs.readdirSync(base); } catch { return; }
  for (const n of names) {
    if (/\.(part|zip)$/i.test(n) || /\.unpacking$/i.test(n)) {
      try { fs.rmSync(path.join(base, n), { recursive: true, force: true }); } catch { /* in use: next start */ }
    }
  }
}

/** Removes a downloaded engine (never one that ships with LMZH). */
async function remove(id) {
  const e = ENGINES.find((x) => x.id === id);
  if (!e || !offers()[id]) throw new Error('Only a downloaded engine can be removed.');
  const dir = path.join(downloadedDir(), e.dir);
  if (current === id) throw new Error('This engine is in use. Pick another engine first.');
  fs.rmSync(dir, { recursive: true, force: true });
  await refresh();
  return status();
}

/** Removes a downloaded picture engine (the caller stops it first if it is running). */
async function imageRemove(id) {
  const e = IMAGE_ENGINES.find((x) => x.id === id);
  if (!e) throw new Error('Only a downloaded engine can be removed.');
  fs.rmSync(imageDir(e), { recursive: true, force: true });
  return imageStatus();
}

/**
 * The environment for llama.cpp programs: the user's own LLAMA_* and HF_* variables are left out, so
 * none of them can switch on a download, built-in tools or other options LMZH did not choose.
 */
function childEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(LLAMA_|HF_|HUGGING_?FACE)/i.test(k)) env[k] = v;
  return { ...env, ...extra };
}

/**
 * For programs LMZH starts that are not llama.cpp (tool servers, Colibri): while Internet access is
 * off, every proxy points at a closed local port and npm, pip and Hugging Face are told to stay
 * offline. (Nothing changes while it is on.)
 */
function offlineEnv() {
  if (require('./settings.cjs').internetAccess()) return {};
  const dead = 'http://127.0.0.1:9';
  return {
    HTTPS_PROXY: dead, HTTP_PROXY: dead, ALL_PROXY: dead, https_proxy: dead, http_proxy: dead, all_proxy: dead,
    NO_PROXY: '', no_proxy: '', npm_config_offline: 'true', PIP_NO_INDEX: '1', UV_OFFLINE: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1',
  };
}

module.exports = { childEnv, offlineEnv, cleanLeftovers, ENGINES, gpus, status, refresh, set, server, fitTool, cpuServer, using, autoPick, suggest, describe, download, cancel, remove, onProgress,
  IMAGE_ENGINES, imageStatus, imageServer, imageSet, imageRemove, imageAutoPick, imageSuggest };
