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
  // The same engine built for CUDA 12, for NVIDIA drivers older than CUDA 13 needs (before 580). A download.
  { id: 'cuda12', dir: 'llama-cuda12', label: 'NVIDIA (CUDA 12, older drivers)', beta: NEW_PLATFORM },
  { id: 'rocm', dir: 'llama-rocm', label: 'AMD (ROCm)', beta: true },
  { id: 'sycl', dir: 'llama-sycl', label: 'Intel Arc (SYCL)', beta: true },
  { id: 'vulkan', dir: 'llama-vulkan', label: 'Vulkan (any graphics)', beta: NEW_PLATFORM },
  { id: 'cpu', dir: 'llama-cpu', label: 'Processor only', beta: NEW_PLATFORM },
];

// The engines offered as a download: llama.cpp's official build, the same version as the bundled ones.
const BUNDLED = 'b13070';
const REPO = 'https://github.com/ggml-org/llama.cpp';
const RELEASE = `${REPO}/releases/download/${BUNDLED}`;
// Each is one or more archives, unpacked into the same folder.
const DOWNLOADS = {
  'win32-x64': {
    cuda12: [
      { file: 'llama-b13070-bin-win-cuda-12.4-x64.zip', size: 376896712, sha256: '420b551e3d8a68235ff8d4101aa6e5b6f3dc42afeec9ad1b893fd5bbac870eef' },
      { file: 'cudart-llama-bin-win-cuda-12.4-x64.zip', size: 391443627, sha256: '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6' },
    ],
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
/** A release tag's build number ("b13146" -> 13146; 0 for anything else). */
const buildOf = (tag) => (/^b\d{1,7}$/.test(String(tag)) ? Number(String(tag).slice(1)) : 0);
/** The version written next to a downloaded engine (an update or a download), else the bundled one. */
function downloadedVersion(e) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(downloadedDir(), e.dir, 'lmzh-version.json'), 'utf8')).tag;
    return buildOf(v) ? v : BUNDLED;
  } catch { return BUNDLED; }
}
const hasServer = (dir) => fs.existsSync(path.join(dir, exe('llama-server')));
/**
 * Where an engine is: an update in the data folder when it is newer than the copy shipped with LMZH,
 * else the shipped copy (bin/), else a downloaded one (data folder).
 */
function dirOf(e) {
  const shipped = path.join(paths.binDir(), e.dir);
  const downloaded = path.join(downloadedDir(), e.dir);
  if (hasServer(shipped)) {
    return hasServer(downloaded) && buildOf(downloadedVersion(e)) > buildOf(BUNDLED) ? downloaded : shipped;
  }
  return downloaded;
}
const installed = (e) => hasServer(dirOf(e));
const shippedHas = (e) => hasServer(path.join(paths.binDir(), e.dir));
/** The version of an installed engine ('' when not installed). */
const versionOf = (e) => (!installed(e) ? '' : dirOf(e).startsWith(downloadedDir()) ? downloadedVersion(e) : BUNDLED);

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

/**
 * NVIDIA's driver version from Windows' driver number: the last five digits of "32.0.15.8180" are
 * 58180, which is driver 581.80. Linux gives no driver here (0 = unknown).
 */
function nvidiaDriver(text) {
  const parts = String(text || '').split('.');
  if (parts.length !== 4) return 0;
  const digits = (parts[2] + parts[3]).slice(-5);
  return /^\d{5}$/.test(digits) ? Number(digits) / 100 : 0;
}
/** CUDA 13 engines need NVIDIA driver 580 or newer. */
const CUDA13_DRIVER = 580;
const oldDriver = (list) => list.some((g) => g.vendor === 'nvidia' && !g.integrated && nvidiaDriver(g.driver) > 0 && nvidiaDriver(g.driver) < CUDA13_DRIVER);

/** The engine "Automatic" picks for this hardware, among the installed ones. */
function autoPick(list, has = (id) => installed(ENGINES.find((e) => e.id === id))) {
  const discrete = list.filter((g) => !g.integrated);
  if (discrete.some((g) => g.vendor === 'nvidia')) {
    // A driver too old for CUDA 13: the CUDA 12 engine when it is there.
    if (oldDriver(list) && has('cuda12')) return 'cuda12';
    if (has('cuda')) return 'cuda';
    if (has('cuda12')) return 'cuda12';
  }
  if (discrete.some((g) => g.vendor === 'amd') && has('rocm')) return 'rocm';
  if (discrete.some((g) => g.vendor === 'intel') && has('sycl')) return 'sycl';
  if (list.length && has('vulkan')) return 'vulkan'; // any graphics, built-in ones too
  if (has('cpu')) return 'cpu';
  return ENGINES.find((e) => has(e.id))?.id || 'cuda';
}

/** The engine that would suit this hardware best if it were installed (to offer its download). */
function suggest(list) {
  const discrete = list.filter((g) => !g.integrated);
  if (discrete.some((g) => g.vendor === 'nvidia')) {
    if (oldDriver(list) && offers().cuda12) return 'cuda12';
    return offers().cuda ? 'cuda' : '';
  }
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

/** Whether engine `id` can run on this hardware (its kind of graphics card, or any PC for the processor one). */
function worksHere(id, list) {
  const discrete = list.filter((g) => !g.integrated);
  if (id === 'cuda') return discrete.some((g) => g.vendor === 'nvidia') && !oldDriver(list);
  if (id === 'cuda12') return discrete.some((g) => g.vendor === 'nvidia');
  if (id === 'rocm') return discrete.some((g) => g.vendor === 'amd');
  if (id === 'sycl') return discrete.some((g) => g.vendor === 'intel');
  if (id === 'vulkan') return list.length > 0;
  return id === 'cpu';
}

/** The engines, the hardware, the choice, the engine in use and any download. */
async function status() {
  const list = await gpus();
  const choice = settings.get().engine || 'auto';
  const auto = autoPick(list);
  const usable = ENGINES.filter(installed).map((e) => e.id);
  const using = choice !== 'auto' && usable.includes(choice) ? choice : auto;
  const versions = Object.fromEntries(ENGINES.map((e) => [e.id, versionOf(e)]));
  return {
    choice, auto, using, gpus: list, suggest: usable.includes(suggest(list)) ? '' : suggest(list),
    bundled: BUNDLED, versions, updates: updateView(versions),
    engines: ENGINES.map((e) => ({ id: e.id, label: e.label, beta: e.beta, installed: installed(e),
      download: offers()[e.id] ? offers()[e.id].size : 0,
      downloaded: installed(e) && dirOf(e).startsWith(downloadedDir()),
      // An update sits on top of a copy that ships with LMZH: removing it goes back to that copy.
      updated: installed(e) && dirOf(e).startsWith(downloadedDir()) && shippedHas(e),
      version: versions[e.id], works: worksHere(e.id, list) })),
    logLevel: logLevel(),
    job: job && job.kind === 'chat' ? jobView() : null,
  };
}

let current = 'cuda';
/** Works out the engine in use (call before a load), and reads the NVIDIA card list for turned-off cards. */
async function refresh() {
  const hw = require('./hwinfo.cjs');
  if (hw.get().gpusOff.length) await hw.nvidiaCards();
  current = (await status()).using;
  return current;
}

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
const IN_USE_ERROR = 'LMZH is using this engine right now. Unload the models (and turn off the helper AI if it runs), then try again.';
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
  const image = kind === 'image';
  const offer = (image ? imageOffers() : offers())[id];
  const e = (image ? IMAGE_ENGINES : ENGINES).find((x) => x.id === id);
  if (!offer || !e) throw new Error('That engine cannot be downloaded on this PC.');
  if (!settings.internetAccess()) throw new Error(OFFLINE_ERROR);
  if (job && (job.state === 'downloading' || job.state === 'unpacking')) throw new Error('An engine is already downloading.');
  if (image ? imageInstalled(e) : installed(e)) return image ? imageStatus() : status();
  return install({ image, e, offer, kindLabel: image ? 'image' : 'chat', version: image ? '' : BUNDLED });
}

/**
 * Downloads `offer.files` (each checked against its size and sha256), unpacks them into a temporary
 * folder and puts that in place of the engine's folder in the data folder; `version` is written next to
 * a chat engine. Returns at once with the status; progress goes to onProgress.
 */
async function install({ image, e, offer, kindLabel, version, program: programPath, raw, done: doneFn }) {
  const { net, session } = require('electron');
  // The program that must be in the download (a speech engine names its own; a raw file has none).
  const program = programPath || exe(image ? 'sd-server' : 'llama-server');
  const done = doneFn || (() => (image ? imageStatus() : status()));
  const base = downloadedDir();
  fs.mkdirSync(base, { recursive: true });
  try {
    const st = fs.statfsSync(base);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < offer.size * 3 + 1024 ** 3) throw new Error(`Not enough free space: the engine needs about ${(offer.size * 3 / 1e9).toFixed(1)} GB while it unpacks.`);
  } catch (err) { if (/free space/.test(String(err.message))) throw err; }
  const temp = path.join(base, `${e.dir}.unpacking`);
  const leftovers = []; // archives and half files to remove at the end, whatever happens
  job = { kind: kindLabel, id: e.id, received: 0, total: offer.size, state: 'downloading', error: '', ctrl: new AbortController(), last: 0 };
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
      if (raw) {
        // A single file used as it is (a speech model): moved into its folder, nothing unpacked.
        fs.mkdirSync(temp, { recursive: true });
        fs.renameSync(archives[0], path.join(temp, path.basename(archives[0])));
      } else {
        for (const a of archives) await unpack(a, temp);
        if (!fs.existsSync(path.join(temp, program))) throw new Error('The engine was not in the download.');
      }
      if (version) fs.writeFileSync(path.join(temp, 'lmzh-version.json'), JSON.stringify({ tag: version }));
      // The old folder is moved aside in one step first: Windows refuses that while a program from it runs,
      // and then nothing has changed (a delete could stop half-way and leave a broken engine).
      const final = path.join(base, e.dir);
      const old = `${final}.old`;
      fs.rmSync(old, { recursive: true, force: true });
      if (fs.existsSync(final)) {
        try { fs.renameSync(final, old); } catch (err) {
          if (['EBUSY', 'EPERM', 'EACCES'].includes(err && err.code)) throw new Error(IN_USE_ERROR);
          throw err;
        }
      }
      fs.renameSync(temp, final);
      fs.rmSync(old, { recursive: true, force: true });
      job.state = 'done';
      if (!image && kindLabel === 'chat') await refresh();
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
    if (/\.(part|zip)$/i.test(n) || /\.(unpacking|old)$/i.test(n)) {
      try { fs.rmSync(path.join(base, n), { recursive: true, force: true }); } catch { /* in use: next start */ }
    }
  }
}

/**
 * Removes a downloaded engine, or an engine update (LMZH then goes back to the copy it ships with).
 * Never the shipped copy itself, and never the engine in use when no other copy of it is left.
 */
async function remove(id) {
  const e = ENGINES.find((x) => x.id === id);
  const dir = e && path.join(downloadedDir(), e.dir);
  if (!e || !hasServer(dir)) throw new Error('Only a downloaded engine or an update can be removed.');
  if (current === id && !shippedHas(e)) throw new Error('This engine is in use. Pick another engine first.');
  // Moved aside in one step first, so a running engine (Windows refuses the move) leaves everything as it was.
  const old = `${dir}.old`;
  fs.rmSync(old, { recursive: true, force: true });
  try { fs.renameSync(dir, old); } catch (err) {
    if (['EBUSY', 'EPERM', 'EACCES'].includes(err && err.code)) throw new Error(IN_USE_ERROR);
    throw err;
  }
  fs.rmSync(old, { recursive: true, force: true });
  await refresh();
  return status();
}

/** The downloaded engines (and updates) not in use now: what "Remove unused" takes away. */
function unusedIds() {
  const helperOn = (() => { try { return require('./helper.cjs').status().on; } catch { return false; } })();
  return ENGINES.filter((e) => hasServer(path.join(downloadedDir(), e.dir)) && e.id !== current && !(helperOn && e.id === 'cpu')).map((e) => e.id);
}
async function removeUnused() {
  const failed = [];
  for (const id of unusedIds()) { try { await remove(id); } catch { failed.push(id); } }
  const st = await status();
  return { ...st, failed };
}

// ---- Engine updates (Check for updates: only on the user's click, only while Internet access is on) ----

// GitHub's own release list for llama.cpp. It also gives each file's sha256, which every download must match.
const RELEASES_API = 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10';
const MAX_LIST_BYTES = 4 * 1024 * 1024; // the release list is about 200 KB; anything far bigger is refused
const MAX_NOTES = 20000;

/** The archive names each engine needs from a release, for this PC: [regex for the engine, regex for a runtime]. */
function assetRules(platform = `${process.platform}-${process.arch}`) {
  const T = 'b\\d{1,7}';
  const R = {
    'win32-x64': {
      cuda: [new RegExp(`^llama-${T}-bin-win-cuda-(13\\.\\d{1,2})-x64\\.zip$`), 'cudart-llama-bin-win-cuda-$1-x64.zip'],
      cuda12: [new RegExp(`^llama-${T}-bin-win-cuda-(12\\.\\d{1,2})-x64\\.zip$`), 'cudart-llama-bin-win-cuda-$1-x64.zip'],
      rocm: [new RegExp(`^llama-${T}-bin-win-rocm-\\d{1,2}\\.\\d{1,2}-x64\\.zip$`)],
      sycl: [new RegExp(`^llama-${T}-bin-win-sycl-x64\\.zip$`)],
      vulkan: [new RegExp(`^llama-${T}-bin-win-vulkan-x64\\.zip$`)],
      cpu: [new RegExp(`^llama-${T}-bin-win-cpu-x64\\.zip$`)],
    },
    'win32-arm64': {
      cuda: [new RegExp(`^llama-${T}-bin-win-cuda-(13\\.\\d{1,2})-arm64\\.zip$`), 'cudart-llama-bin-win-cuda-$1-arm64.zip'],
      vulkan: [new RegExp(`^llama-${T}-bin-win-vulkan-arm64\\.zip$`)],
      cpu: [new RegExp(`^llama-${T}-bin-win-cpu-arm64\\.zip$`)],
    },
  };
  return R[platform] || {};
}

/** A GitHub asset as LMZH uses it, or null when anything about it is off (name, size, checksum). */
function cleanAsset(a) {
  if (!a || typeof a !== 'object') return null;
  const file = String(a.name || '');
  const m = String(a.digest || '').match(/^sha256:([0-9a-f]{64})$/);
  const size = Number(a.size);
  // A plain file name only: it becomes a file in LMZH's engines folder and part of the download address.
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(file) || file.startsWith('.') || !m || !Number.isSafeInteger(size) || size <= 0 || size > 3 * 1024 ** 3) return null;
  return { file, size, sha256: m[1] };
}

/**
 * From GitHub's release list: the newest release (a "bNNNNN" tag) that has every file for engine `id`,
 * with checksums. Returns { tag, files, size } or null.
 */
function offerIn(release, id, platform) {
  const rule = assetRules(platform)[id];
  if (!rule || !release || !buildOf(release.tag_name)) return null;
  const assets = (Array.isArray(release.assets) ? release.assets : []).map(cleanAsset).filter(Boolean);
  const main = assets.find((a) => rule[0].test(a.file));
  if (!main) return null;
  const files = [main];
  if (rule[1]) {
    const runtime = assets.find((a) => a.file === main.file.replace(rule[0], rule[1]));
    if (!runtime) return null;
    files.push(runtime);
  }
  return { tag: release.tag_name, files, size: files.reduce((a, f) => a + f.size, 0) };
}

/** The newest release in the list with files for at least one engine (drafts left out). */
function pickRelease(list, platform) {
  const ok = (Array.isArray(list) ? list : []).filter((r) => r && !r.draft && buildOf(r.tag_name))
    .sort((a, b) => buildOf(b.tag_name) - buildOf(a.tag_name));
  return ok.find((r) => ENGINES.some((e) => offerIn(r, e.id, platform))) || null;
}

/** Release notes as plain text (shown as text, never as a web page), cut to a sensible length. */
function cleanNotes(body) {
  // Control characters out (line breaks and tabs stay); the window shows it as plain text.
  // GitHub's notes hold HTML tags such as <details open>: they are taken out (the text stays), so the notes read as text.
  const t = String(body || '').replace(/[^\P{C}\n\t]/gu, '').replace(/<\/?[A-Za-z][^<>]{0,200}>/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > MAX_NOTES ? `${t.slice(0, MAX_NOTES)}\n…` : t;
}

let lastCheck = null; // { tag, published, notes, checkedAt, offers: { id: { tag, files, size } } }

/** What the window shows about updates: the newest version found and the engines it would update. */
function updateView(versions) {
  if (!lastCheck) return null;
  const engines = Object.entries(lastCheck.offers)
    .filter(([id]) => versions[id] && buildOf(versions[id]) < buildOf(lastCheck.tag))
    .map(([id, o]) => ({ id, size: o.size }));
  return { tag: lastCheck.tag, published: lastCheck.published, notes: lastCheck.notes, checkedAt: lastCheck.checkedAt, engines };
}

/**
 * Check for updates: reads llama.cpp's release list from GitHub. Only when the user clicks, and only while
 * Internet access is on. Nothing is downloaded here.
 */
async function checkUpdates() {
  if (!settings.internetAccess()) throw new Error('Internet access is off. Turn it on in Settings › Privacy to check for engine updates.');
  const { net } = require('electron');
  const r = await net.fetch(RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (r.status === 403 || r.status === 429) throw new Error('GitHub asked LMZH to wait (too many checks from this address). Try again in an hour.');
  if (!r.ok || !r.body) throw new Error(`GitHub answered ${r.status}.`);
  // Read in pieces and stop at the limit, whatever the answer says its length is.
  const reader = r.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > MAX_LIST_BYTES) { reader.cancel().catch(() => {}); throw new Error('GitHub\'s answer was far bigger than expected, so it was not used.'); }
    parts.push(Buffer.from(value));
  }
  let list;
  try { list = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Error('GitHub\'s answer could not be read.'); }
  const release = pickRelease(list);
  if (!release) throw new Error('No llama.cpp release with engines for this PC was found.');
  const found = {};
  for (const e of ENGINES) { const o = offerIn(release, e.id); if (o) found[e.id] = o; }
  lastCheck = { tag: release.tag_name, published: String(release.published_at || '').slice(0, 10), notes: cleanNotes(release.body), checkedAt: Date.now(), offers: found };
  return status();
}

/** Downloads the update for engine `id` that the last check found (checked against GitHub's sha256). */
async function update(id) {
  const e = ENGINES.find((x) => x.id === id);
  if (!e || !installed(e)) throw new Error('Only an installed engine can be updated.');
  if (!settings.internetAccess()) throw new Error(OFFLINE_ERROR);
  if (job && (job.state === 'downloading' || job.state === 'unpacking')) throw new Error('An engine is already downloading.');
  const o = lastCheck && lastCheck.offers[id];
  if (!o || buildOf(o.tag) <= buildOf(versionOf(e))) throw new Error('No newer version of this engine was found. Check for updates first.');
  // The address is built from the tag and the checked file name, never taken from GitHub's answer.
  const base = `${REPO}/releases/download/${o.tag}`;
  return install({ image: false, e, offer: { files: o.files.map((f) => ({ ...f, base })), size: o.size }, kindLabel: 'chat', version: o.tag });
}

// ---- Engine log level (how much llama-server writes to its log) ----

const LOG_LEVELS = { errors: '1', normal: '', detailed: '4' }; // normal = the engine's own default (info)
function logLevel() {
  const v = (settings.get().engineCfg || {}).logLevel;
  return Object.prototype.hasOwnProperty.call(LOG_LEVELS, v) ? v : 'normal';
}
function setLogLevel(v) {
  if (!Object.prototype.hasOwnProperty.call(LOG_LEVELS, v)) throw new Error('Unknown log level.');
  settings.update({ engineCfg: { ...(settings.get().engineCfg || {}), logLevel: v } });
  return status();
}
/** llama-server arguments for the log level ([] = its default). */
const logArgs = (v = logLevel()) => (LOG_LEVELS[v] ? ['-lv', LOG_LEVELS[v]] : []);

// ---- Speech to text (whisper.cpp, MIT): the engine and one model, each downloaded on request ----

// whisper.cpp's official processor build, pinned like the chat engines, and the whisper "base" model
// (MIT, many languages) from the whisper.cpp maintainers' own Hugging Face repository.
const SPEECH_RELEASE = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907';
const SPEECH_DOWNLOADS = {
  'win32-x64': [{ file: 'whisper-bin-x64.zip', size: 9168428, sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b' }],
};
const SPEECH_ENGINE = { id: 'whisper', dir: 'whisper', program: path.join('Release', exe('whisper-cli')) };
const SPEECH_MODEL = {
  id: 'whisper-base', dir: 'whisper-models', name: 'Whisper base (many languages)',
  file: 'ggml-base.bin', size: 147951465, sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
  base: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main',
  license: 'MIT', licenseText: 'MIT license (OpenAI\'s Whisper weights, converted by the whisper.cpp project). Free to use, change and share, also for work; keep the license notice.',
  page: 'https://huggingface.co/ggerganov/whisper.cpp',
};
const speechEngineDir = () => path.join(downloadedDir(), SPEECH_ENGINE.dir);
const speechModelFile = () => path.join(downloadedDir(), SPEECH_MODEL.dir, SPEECH_MODEL.file);
const speechProgram = () => { const p = path.join(speechEngineDir(), SPEECH_ENGINE.program); return fs.existsSync(p) ? p : ''; };
const speechModel = () => (fs.existsSync(speechModelFile()) ? speechModelFile() : '');

function speechStatus() {
  const offer = SPEECH_DOWNLOADS[`${process.platform}-${process.arch}`] || null;
  return {
    available: !!offer,
    engine: { installed: !!speechProgram(), size: offer ? offer.reduce((a, f) => a + f.size, 0) : 0 },
    model: { installed: !!speechModel(), name: SPEECH_MODEL.name, size: SPEECH_MODEL.size, license: SPEECH_MODEL.license, licenseText: SPEECH_MODEL.licenseText, page: SPEECH_MODEL.page },
    job: job && job.kind === 'speech' ? jobView() : null,
  };
}

/** Downloads the speech engine ('engine') or model ('model'), each checked against its fixed size and sha256. */
async function speechDownload(what) {
  const offer = SPEECH_DOWNLOADS[`${process.platform}-${process.arch}`];
  if (!offer) throw new Error('Speech to text is not available for this PC yet.');
  if (!settings.internetAccess()) throw new Error('Internet access is off. Turn it on in Settings › Privacy to download speech to text.');
  if (job && (job.state === 'downloading' || job.state === 'unpacking')) throw new Error('Something is already downloading.');
  if (what === 'engine') {
    if (speechProgram()) return speechStatus();
    return install({ image: false, e: { id: 'whisper', dir: SPEECH_ENGINE.dir }, offer: { files: offer.map((f) => ({ ...f, base: SPEECH_RELEASE })), size: offer.reduce((a, f) => a + f.size, 0) },
      kindLabel: 'speech', version: '', program: SPEECH_ENGINE.program, done: speechStatus });
  }
  if (what === 'model') {
    if (speechModel()) return speechStatus();
    const m = SPEECH_MODEL;
    return install({ image: false, e: { id: m.id, dir: m.dir }, offer: { files: [{ file: m.file, size: m.size, sha256: m.sha256, base: m.base }], size: m.size },
      kindLabel: 'speech', version: '', raw: true, done: speechStatus });
  }
  throw new Error('Unknown download.');
}

/** Removes the downloaded speech engine and model (LMZH's own data folder only). */
function speechRemove() {
  for (const d of [speechEngineDir(), path.join(downloadedDir(), SPEECH_MODEL.dir)]) fs.rmSync(d, { recursive: true, force: true });
  return speechStatus();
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
  // The NVIDIA cards turned off in Settings › Models › Hardware are hidden from CUDA (the caller's extra wins).
  return { ...env, ...require('./hwinfo.cjs').cudaEnv(), ...extra };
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
  BUNDLED, buildOf, nvidiaDriver, worksHere, assetRules, cleanAsset, offerIn, pickRelease, cleanNotes, checkUpdates, update, removeUnused, unusedIds,
  logLevel, setLogLevel, logArgs, RELEASES_API,
  speechStatus, speechDownload, speechRemove, speechProgram, speechModel, SPEECH_MODEL,
  IMAGE_ENGINES, imageStatus, imageServer, imageSet, imageRemove, imageAutoPick, imageSuggest };
