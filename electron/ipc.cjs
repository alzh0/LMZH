// What the window may ask the app for. Nothing here reaches the internet.
const { BrowserWindow, clipboard, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const engine = require('./engine.cjs');
const gpu = require('./gpu.cjs');
const models = require('./models.cjs');
const drafts = require('./drafts.cjs');
const gguf = require('./gguf.cjs');
const settings = require('./settings.cjs');
const chats = require('./chats.cjs');
const presets = require('./presets.cjs');
const apiServer = require('./apiServer.cjs');
const internet = require('./internet.cjs');
const prefs = require('./prefs.cjs');
const projects = require('./projects.cjs');
const desktop = require('./desktop.cjs');
const exporter = require('./exporter.cjs');
const colibri = require('./colibri.cjs');
const hardware = require('./hardware.cjs');
const willfit = require('./willfit.cjs');
const autoswitch = require('./autoswitch.cjs');
const privacy = require('./privacy.cjs');
const power = require('./power.cjs');
const helper = require('./helper.cjs');
const discover = require('./discover.cjs');
const fileaccess = require('./fileaccess.cjs');
const skills = require('./skills.cjs');
const mcp = require('./mcp.cjs');
const scanner = require('./scanner.cjs');
const engines = require('./engines.cjs');
const report = require('./report.cjs');
const idle = require('./idle.cjs');
const slots = require('./slots.cjs');
const hub = require('./hub.cjs');

const LOGS = require('./paths.cjs').logsDir();
const CONTEXTS = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144];

const KV_TYPES = ['f16', 'q8_0', 'q4_0'];
const FA_MODES = ['auto', 'on', 'off'];
const GIB = 1024 ** 3;
const cardBytes = () => (gpu.totalMB() || 16 * 1024) * 1024 * 1024; // 16 GB until the first reading

/**
 * Load settings for a model: the saved ones, else LMZH's defaults: the automatic
 * memory plan, 16k context, full-precision conversation memory. A model that does not fit
 * on the card gets the compact 8-bit memory (Gemma 3 27B: 47 -> 50 layers on the card,
 * 10.5 -> 12.0 tokens/s), and one much bigger than the card also 8k context.
 */
function loadSettingsFor(m) {
  const maxLayers = (m.info?.layers || 98) + 1;
  const trained = m.info?.trainedContext || 4096;
  const spills = m.size > cardBytes() - 2 * GIB;
  const huge = m.size > cardBytes() * 1.3;
  const saved = m.load || {};
  return {
    mode: saved.mode === 'manual' ? 'manual' : 'auto',
    gpuLayers: Math.min(Number.isInteger(saved.gpuLayers) ? saved.gpuLayers : maxLayers, maxLayers),
    cpuMoe: m.info?.experts > 0 && Number.isInteger(saved.cpuMoe) ? Math.min(saved.cpuMoe, maxLayers) : 0,
    context: Math.min(CONTEXTS.includes(saved.context) ? saved.context : (huge ? 8192 : 16384), trained),
    kvCache: KV_TYPES.includes(saved.kvCache) ? saved.kvCache : (spills ? 'q8_0' : 'f16'),
    flashAttn: FA_MODES.includes(saved.flashAttn) ? saved.flashAttn : 'auto',
  };
}

/** The files in the model folders, split into chat models and speed-up helpers (DFlash, EAGLE-3). */
function scan() {
  const found = models.list(settings.get());
  return { chat: found.filter((m) => !drafts.isHelper(m)), helpers: found.filter(drafts.isHelper) };
}

/**
 * The chat models, with their load settings and the drafts that can speed each up. Speed-up helpers
 * are not in this list (they cannot run on their own): each is offered as a draft for its own model.
 */
function listModels() {
  const { chat, helpers } = scan();
  return chat.map((m) => {
    const draftInfo = drafts.draftsFor(m, chat, helpers);
    const files = draftInfo.map((d) => d.file);
    const load = loadSettingsFor(m);
    // A saved draft model is kept only while it is still there and still fits the model.
    load.draft = files.includes(m.load?.draft) ? m.load.draft : '';
    const unsupported = gguf.unsupportedMessage(m.info?.unsupported);
    return { ...m, load, drafts: files, draftInfo, tools: toolsRating(m), ...(unsupported ? { unsupported } : {}) };
  });
}

/** The engine's speculative type for model `m`'s chosen draft ('' for none). */
const draftType = (m) => m.draftInfo?.find((d) => d.file === m.load.draft)?.type || '';

/** Every speed-up helper in the folders, with the models it can speed up (for the Models page). */
function listHelpers() {
  const { chat, helpers } = scan();
  return drafts.helperList(helpers, chat);
}

/** How well this model can use skills and tools (from its chat template and size). */
function toolsRating(m) {
  const t = m.info?.toolTemplate;
  return require('./toolfit.cjs').rate(t === true ? 'tools' : t === false ? 'plain' : null, m.info?.sizeLabel, m.size, `${m.name} ${path.basename(m.file)}`);
}

/** The helper AI's judge for the auto switch, when the helper is on (null otherwise). */
function helperJudge() {
  const h = helper.status();
  return h.on && h.installed ? (text) => helper.judge(text, LOGS) : null;
}

/** The "Allow spilling to RAM" setting: off unless the user turned it on. */
const spillOn = () => settings.get().spill === true;

/** Speeds measured on this PC, per model file: { tps, at }, for the engine in use (each engine runs at its own speed). */
function speeds() {
  const s = settings.get().speeds;
  const all = s && typeof s === 'object' ? s : {};
  const id = engines.using();
  if (id === 'cuda') return Object.fromEntries(Object.entries(all).filter(([k]) => !k.includes('|')));
  const pre = `${id}|`;
  return Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(pre)).map(([k, v]) => [k.slice(pre.length), v]));
}
/** The key a speed is kept under: the file for the NVIDIA engine (as before engines), engine|file for the others. */
const speedKey = (file) => (engines.using() === 'cuda' ? file : `${engines.using()}|${file}`);

/** The hardware as a new main model sees it: the extra models kept loaded hold part of the card. */
function withoutExtras(hw) {
  const held = slots.heldMB().gpu;
  return held && hw.gpu ? { ...hw, gpu: { ...hw.gpu, totalMB: Math.max(0, hw.gpu.totalMB - held) } } : hw;
}

/** The models with their "Will it fit?" verdict, tuned by the speeds measured so far. */
async function listWithFit() {
  const hw = withoutExtras(await hardware.specs());
  const freeMB = engine.freeForModelsMB() - slots.heldMB().host;
  const measured = speeds();
  const all = listModels();
  // A split model's measured speed is for all its parts, so its estimate must be too.
  const sizeOf = (m) => (/-00001-of-\d{5}\.gguf$/i.test(path.basename(m.file)) ? splitSize(m.file) : m.size);
  const plain = (m) => willfit.estimate(sizeOf(m), m.info, m.load, hw, freeMB).tokensPerSec;
  const calibration = willfit.calibrate(all.filter((m) => measured[m.file]?.tps > 0 && m.load.mode === 'auto')
    .map((m) => ({ measured: measured[m.file].tps, estimated: plain(m) })));
  return all.map((m) => {
    // A model split in parts (name-00001-of-00003.gguf): the first part speaks for all of them;
    // the other parts are not models on their own.
    const split = path.basename(m.file).match(/-(\d{5})-of-(\d{5})\.gguf$/i);
    if (split && split[1] !== '00001') return m;
    const size = split ? splitSize(m.file) : m.size;
    if (!m.info?.layers || size < 50e6) return m;
    return { ...m, fit: willfit.estimate(size, m.info, m.load, hw, freeMB, m.load.mode === 'auto' ? measured[m.file]?.tps || 0 : 0, calibration, spillOn()) };
  });
}

/** The size of all the parts of a split model, from its first part. */
function splitSize(first) {
  let total = 0;
  for (let i = 1; i < 100; i++) {
    const part = first.replace(/-00001-of-(\d{5})\.gguf$/i, (_m, n) => `-${String(i).padStart(5, '0')}-of-${n}.gguf`);
    try { total += fs.statSync(part).size; } catch { break; }
  }
  return total;
}

// The first reply after a load runs slower (the engine warms up), so its speed is not kept.
let warmingUp = '';
engine.onChange((st) => { if (st.status === 'loading') warmingUp = st.file; });

/**
 * Keeps the writing speed of a finished reply (automatic memory plan only, not the first reply
 * after a load), averaged with earlier ones.
 */
function recordSpeed(file, tps) {
  if (warmingUp === file) { warmingUp = ''; return false; }
  // Only this model's own saved settings are read (no scan of every model folder after each reply).
  const manual = settings.get().models?.[file]?.mode === 'manual';
  if (!fs.existsSync(file) || manual || !(tps > 0) || tps > 5000) return false;
  const old = speeds()[file]?.tps;
  const next = old ? old * 0.6 + tps * 0.4 : tps;
  const stored = settings.get().speeds || {};
  settings.update({ speeds: { ...stored, [speedKey(file)]: { tps: Math.round(next * 10) / 10, at: Date.now() } } });
  return true;
}

async function loadModel(file, force = false) {
  const m = listModels().find((x) => x.file === file);
  if (!m) throw new Error('That model is no longer in your model folders.');
  settings.update({ lastModel: file });
  // Already loaded alongside: it becomes the main model at once.
  if (slots.has(file)) {
    const st = slots.swap(file);
    if (st) return st;
    await slots.unload(file); // still loading or stopped: never a second copy beside it
  }
  await colibri.stop(); // Colibri runs alone
  return engine.load(LOGS, { name: m.name, file: m.file, ...m.load, draftType: draftType(m), unsupported: m.unsupported || '', layers: m.info?.layers || 0, spill: spillOn(), mmproj: m.vision || '' }, force);
}

/** At start: load the model used last (or the copy in the project's models folder). */
function loadStartModel() {
  const all = listModels();
  const last = settings.get().lastModel;
  let local = [];
  try { local = fs.readdirSync(require('./paths.cjs').projectModels()); } catch { /* none */ }
  const pick = all.find((m) => m.file === last)
    || all.find((m) => local.includes(path.basename(m.file)));
  if (pick) loadModel(pick.file).catch(() => {});
  if (helper.status().on) helper.start(LOGS);
}

/**
 * A model name or file for Colibri's command line: never one that starts with "-" (it would be
 * read as an option), and an import must be an existing .gguf file on this PC's own drives.
 */
function colibriArg(v, isFile = false) {
  const s = String(v || '');
  if (!s || s.startsWith('-')) throw new Error('Not a model.');
  if (isFile) { const why = colibri.fileProblem(s); if (why) throw new Error(why.text); }
  return s;
}


/** True when a request comes from LMZH's own page (app://lmzh), never from anything else. */
function fromApp(e) {
  const url = e?.senderFrame?.url || '';
  return url.startsWith('app://lmzh/');
}

function wire() {
  // Every handler below answers only LMZH's own page.
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, (e, ...args) => {
    if (!fromApp(e)) throw new Error('Not allowed.');
    return fn(e, ...args);
  });
  ipcMain.handle('firewall:status', async () => ({ ...(await require('./firewall.cjs').status()), note: require('./internet.cjs').firewallNote() }));
  ipcMain.handle('firewall:enforce', async () => {
    const internet = require('./settings.cjs').internetAccess();
    const r = await require('./firewall.cjs').apply(!internet); // set the rules to match the switch
    return { ...r, ...(await require('./firewall.cjs').status()), note: require('./internet.cjs').firewallNote() };
  });
  ipcMain.handle('copy', (_e, text) => { clipboard.writeText(String(text)); return true; });
  ipcMain.handle('engine:status', () => (colibri.active() ? colibri.status() : engine.status()));
  ipcMain.handle('engine:load', (_e, file, force) => loadModel(String(file), force === true));
  ipcMain.handle('engine:ensureStopped', (_e, wrote) => (colibri.active() ? { stopped: true }
    : engine.ensureStopped(LOGS, 3000, wrote !== false, () => apiServer.inFlight() > 0)));
  ipcMain.handle('engine:unload', async () => { await colibri.stop(); await engine.unload(); return engine.status(); });
  ipcMain.handle('gpu:memory', () => gpu.memory());
  ipcMain.handle('projects:list', () => projects.list());
  ipcMain.handle('projects:get', (_e, id) => projects.get(String(id)));
  ipcMain.handle('projects:save', (_e, p) => projects.save(p || {}));
  ipcMain.handle('projects:remove', (_e, id) => projects.remove(String(id)));
  ipcMain.handle('projects:addFiles', (e, id) => projects.addFiles(BrowserWindow.fromWebContents(e.sender), String(id)));
  ipcMain.handle('colibri:info', () => ({ installed: colibri.installed(), version: colibri.version(), folder: colibri.folder(), models: colibri.models() }));
  ipcMain.handle('colibri:pickFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: 'Folder for Colibri models', properties: ['openDirectory'] });
    if (!r.canceled && r.filePaths[0]) settings.update({ colibriFolder: r.filePaths[0] });
    return colibri.folder();
  });
  ipcMain.handle('colibri:import', async (_e, file) => {
    const s = String(file || '');
    if (!s || s.startsWith('-')) throw new Error('Not a model.');
    const why = colibri.fileProblem(s);
    if (why) return { code: -1, out: why.text, network: why.network, unsupported: !!why.unsupported };
    const r = await colibri.importGguf(s);
    // Every failure says something, even when Colibri printed nothing.
    if (r.code !== 0 && !String(r.out || '').trim()) return { ...r, out: `Prepare did not finish (Colibri stopped with code ${r.code} and gave no reason). Check that the drive has free space and the file is complete, then try again.` };
    return r;
  });
  // A Colibri model found in a network or shared folder: copied (with its split parts) into a folder on
  // this PC that the user picks; that folder then becomes the Colibri folder and one of the model
  // folders, so the copy can be prepared here and also shows on the Models page.
  ipcMain.handle('colibri:copyLocal', async (e, file) => {
    const s = String(file || '');
    const known = colibri.models().find((m) => m.kind === 'gguf' && m.path === s);
    if (!known) throw new Error('That file is not in the Colibri folder any more. Press Look again.');
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: 'Copy the model to a folder on this PC', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { copied: false };
    const dest = r.filePaths[0];
    if (!fileaccess.localPath(path.join(dest, 'x.gguf'))) throw new Error('Choose a folder on a drive of this PC, not a network or shared folder.');
    const out = await colibri.copyLocal(s, dest, (p) => { if (!win.isDestroyed()) win.webContents.send('colibri:copyProgress', p); });
    settings.update({ colibriFolder: dest });
    const folders = settings.get().modelFolders;
    if (!folders.includes(dest)) settings.update({ modelFolders: [...folders, dest] });
    return { copied: true, folder: dest, files: out };
  });
  ipcMain.handle('colibri:tune', (_e, model, ctx) => colibri.tune(colibriArg(model), Number(ctx) || 8192));
  ipcMain.handle('colibri:plan', (_e, model, ctx) => colibri.plan(colibriArg(model), Number(ctx) || 8192));
  ipcMain.handle('colibri:start', async (_e, model, ctx) => { const m = colibriArg(model); await engine.unload(); return colibri.start(LOGS, m, Number(ctx) || 8192); });
  ipcMain.handle('colibri:stop', () => colibri.stop().then(() => engine.status()));
  ipcMain.handle('desktop:status', () => desktop.status());
  ipcMain.handle('desktop:set', (_e, patch) => desktop.set(patch || {}));
  ipcMain.handle('data:export', (e, toFile) => exporter.exportAll(BrowserWindow.fromWebContents(e.sender), toFile));
  ipcMain.handle('chats:export', (e, id, format, toFile) => exporter.exportChat(BrowserWindow.fromWebContents(e.sender), id, format, toFile));
  ipcMain.handle('prefs:get', () => prefs.get());
  ipcMain.handle('prefs:set', (_e, patch) => prefs.set(patch || {}));
  ipcMain.handle('internet:status', () => internet.status());
  ipcMain.handle('internet:set', (e, on) => internet.request(BrowserWindow.fromWebContents(e.sender), on === true));
  ipcMain.handle('models:list', () => listWithFit());
  ipcMain.handle('hardware:specs', () => hardware.specs());
  ipcMain.handle('files:status', () => fileaccess.status());
  ipcMain.handle('files:set', (_e, on) => fileaccess.setOn(on === true));
  ipcMain.handle('files:find', (_e, text) => fileaccess.find(String(text || '')));
  ipcMain.handle('files:allowed', (_e, chatId) => fileaccess.alwaysAllowed(String(chatId || '')));
  ipcMain.handle('files:read', (_e, paths, chatId, answer) => fileaccess.read(paths, String(chatId || ''), String(answer || '')));
  ipcMain.handle('files:forget', (_e, chatId) => { mcp.forget(String(chatId || '')); return fileaccess.forget(String(chatId || '')); });
  ipcMain.handle('skills:status', () => skills.status());
  ipcMain.handle('skills:set', (_e, patch) => skills.set(patch && typeof patch === 'object' ? patch : {}));
  ipcMain.handle('skills:add', (e) => skills.add(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('skills:remove', (_e, id) => skills.remove(String(id || '')));
  ipcMain.handle('skills:load', (_e, name) => skills.load(String(name || '')));
  ipcMain.handle('skills:readFile', (_e, name, file) => skills.readFile(String(name || ''), String(file || '')));
  ipcMain.handle('skills:system', () => skills.systemText());
  ipcMain.handle('mcp:status', () => mcp.status());
  ipcMain.handle('mcp:add', (e, srv) => mcp.add(srv && typeof srv === 'object' ? srv : {}, BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('scanner:status', () => scanner.status());
  ipcMain.handle('scanner:set', (e, on) => scanner.set(BrowserWindow.fromWebContents(e.sender), on === true));
  // Engines: the choice reloads the model that is loaded, so it runs on the chosen engine at once.
  // Report a problem: nothing leaves the PC unless the user picks "Send on GitHub" (Internet on).
  ipcMain.handle('report:snapshot', (e) => report.snapshot(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('report:compose', (_e, opts) => report.compose(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('report:copy', (_e, text) => report.copy(text));
  ipcMain.handle('report:save', (e, text, withShot, toFile) => report.save(BrowserWindow.fromWebContents(e.sender), text, withShot === true, toFile));
  ipcMain.handle('report:github', (_e, text, title, withShot) => report.github(text, title, withShot === true, !!process.env.LMZH_SELFTEST));
  ipcMain.handle('report:email', (_e, text, title, withShot) => report.email(text, title, withShot === true, !!process.env.LMZH_SELFTEST));
  // The LMZH Hub (ready, switched off until its repository is public).
  ipcMain.handle('skills:files', (_e, id) => skills.files(String(id)));
  ipcMain.handle('skills:fileText', (_e, id, rel) => skills.fileText(String(id), String(rel)));
  ipcMain.handle('skills:reveal', (_e, id) => skills.reveal(String(id)));
  ipcMain.handle('skills:duplicate', (_e, id) => skills.duplicate(String(id)));
  ipcMain.handle('skills:saveNew', (e, skill) => skills.saveNew(BrowserWindow.fromWebContents(e.sender), skill));
  ipcMain.handle('hub:status', () => hub.status());
  ipcMain.handle('hub:set', (_e, on) => hub.set(on === true));
  ipcMain.handle('hub:browse', () => hub.browse());
  ipcMain.handle('hub:install', (e, id) => hub.install(BrowserWindow.fromWebContents(e.sender), String(id)));
  ipcMain.handle('hub:sharePreset', (e, id) => hub.sharePreset(BrowserWindow.fromWebContents(e.sender), String(id)));
  // Several models at once: extra models kept loaded alongside the main one.
  ipcMain.handle('slots:list', () => slots.list());
  ipcMain.handle('slots:load', async (_e, file) => {
    const m = listModels().find((x) => x.file === String(file));
    if (!m) throw new Error('That model is no longer in your model folders.');
    return slots.load(LOGS, { name: m.name, file: m.file, ...m.load, draftType: draftType(m), unsupported: m.unsupported || '', layers: m.info?.layers || 0, spill: spillOn(), mmproj: m.vision || '' });
  });
  ipcMain.handle('slots:unload', (_e, file) => slots.unload(String(file)));
  slots.onChange((list) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('slots:update', list); });
  ipcMain.handle('idle:get', () => idle.config());
  ipcMain.handle('idle:set', (_e, patch) => idle.set(patch));
  ipcMain.handle('idle:touch', (_e, start) => { idle.touch(start === true ? true : start === false ? false : undefined); return true; });
  idle.start();
  ipcMain.handle('spill:get', () => spillOn());
  ipcMain.handle('spill:set', (_e, on) => { settings.update({ spill: on === true }); return spillOn(); });
  ipcMain.handle('engines:status', () => engines.status());
  ipcMain.handle('engines:set', async (_e, choice) => {
    const before = engines.using();
    const st = await engines.set(String(choice));
    const now = engine.status();
    if (st.using !== before && now.status === 'ready' && now.file) loadModel(now.file).catch(() => {});
    return st;
  });
  ipcMain.handle('engines:download', (_e, id) => engines.download(String(id)));
  ipcMain.handle('engines:cancel', () => engines.cancel());
  ipcMain.handle('engines:remove', (_e, id) => engines.remove(String(id)));
  engines.onProgress((job) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('engines:update', job); });
  // Images (beta): the picture engine, picture models, making pictures, and the saved pictures.
  const imageEngine = require('./imageEngine.cjs');
  const images = require('./images.cjs');
  ipcMain.handle('images:status', () => imageEngine.status());
  ipcMain.handle('images:setEngine', (_e, choice) => engines.imageSet(String(choice || 'auto')));
  ipcMain.handle('images:downloadEngine', (_e, id) => engines.download(String(id || ''), 'image'));
  ipcMain.handle('images:removeEngine', (_e, id) => imageEngine.removeEngine(String(id || '')));
  ipcMain.handle('images:config', (_e, patch) => imageEngine.setConfig(patch && typeof patch === 'object' ? patch : {}));
  ipcMain.handle('images:generate', (_e, req) => imageEngine.generate(req && typeof req === 'object' ? req : {}));
  ipcMain.handle('images:stop', () => imageEngine.stop());
  ipcMain.handle('images:chatReady', () => imageEngine.chatReady());
  ipcMain.handle('images:upscale', (_e, id, factor) => imageEngine.upscale(String(id || ''), Number(factor) === 2 ? 2 : 4));
  ipcMain.handle('images:pickLoraFolder', async (e) => {
    if (process.env.LMZH_SELFTEST) return imageEngine.config();
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Choose your styles (LoRA) folder', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return imageEngine.config();
    return imageEngine.setConfig({ loraFolder: r.filePaths[0] }, true);
  });
  // Picture models in Discover: the offered kits with how each fits this PC and whether it is already here.
  ipcMain.handle('images:catalog', async () => {
    const catalog = require('./imageCatalog.cjs');
    const hw = await hardware.specs();
    const found = require('./imageKits.cjs').list(settings.get().modelFolders).filter((k) => !k.missing.length);
    const folders = settings.get().modelFolders;
    return catalog.list().map((k) => ({
      ...k,
      installed: found.some((f) => f.family === k.family),
      versions: k.versions.map((v) => {
        const parts = catalog.find(k.id, v.id).version;
        return { ...v, fit: catalog.fit(v.size, hw), downloaded: folders.some((f) => catalog.presentIn(path.join(f, parts.folder), parts.parts)) };
      }),
    }));
  });
  ipcMain.handle('images:downloadKit', (_e, kit, version, folder) => discover.downloadKit(String(kit || ''), String(version || ''), String(folder || '')));
  ipcMain.handle('images:list', () => images.list());
  ipcMain.handle('images:thumb', (_e, id) => images.thumbUrl(String(id || '')));
  ipcMain.handle('images:full', (_e, id) => images.fullUrl(String(id || '')));
  ipcMain.handle('images:copy', (_e, id) => {
    const { nativeImage } = require('electron');
    clipboard.writeImage(nativeImage.createFromBuffer(images.bytes(String(id || ''))));
    return true;
  });
  ipcMain.handle('images:saveAs', async (e, id) => {
    const data = images.bytes(String(id || ''));
    if (process.env.LMZH_SELFTEST) return { saved: false };
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Save picture', defaultPath: path.join(require('electron').app.getPath('pictures'), `LMZH ${String(id).slice(0, 15)}.png`),
      filters: [{ name: 'PNG picture', extensions: ['png'] }],
    });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, data);
    return { saved: true, file: r.filePath };
  });
  ipcMain.handle('images:delete', (_e, id) => images.remove(String(id || '')));
  ipcMain.handle('images:deleteAll', () => images.removeAll());
  ipcMain.handle('images:openFolder', () => {
    if (process.env.LMZH_SELFTEST) return true;
    fs.mkdirSync(images.root(), { recursive: true });
    return require('electron').shell.openPath(images.root()).then((err) => !err);
  });
  imageEngine.onProgress((ev) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('images:progress', ev); });
  ipcMain.handle('mcp:remove', (_e, id) => mcp.remove(String(id || '')));
  ipcMain.handle('mcp:set', (e, patch) => mcp.set(patch && typeof patch === 'object' ? patch : {}, BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('mcp:tools', () => mcp.tools().map(({ key, serverName, tool, spec }) => ({ key, serverName, tool, spec })));
  ipcMain.handle('mcp:allowed', (_e, chatId, key) => mcp.alwaysAllowed(String(chatId || ''), String(key || '')));
  ipcMain.handle('mcp:call', (_e, chatId, key, args, answer) => mcp.call(String(chatId || ''), String(key || ''), args, String(answer || '')));
  ipcMain.handle('mcp:cancel', () => mcp.cancelCalls());
  mcp.onChange((st) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('mcp:update', st); });
  ipcMain.handle('discover:search', (_e, q) => discover.search(String(q || '')));
  ipcMain.handle('discover:query', (_e, opts) => discover.query(opts || {}));
  ipcMain.handle('discover:files', (_e, id) => discover.files(String(id || '')));
  ipcMain.handle('discover:download', (_e, repo, group, folder) => discover.download(String(repo || ''), group, String(folder || '')));
  ipcMain.handle('discover:cancel', (_e, id) => discover.cancel(id));
  ipcMain.handle('discover:pause', (_e, id) => discover.pause(id));
  ipcMain.handle('discover:resume', (_e, id) => discover.resume(id));
  // Whether a model folder is on a network or shared drive (a warning in Discover; only the user's own folders).
  ipcMain.handle('discover:folderInfo', (_e, folder) => {
    const f = String(folder || '');
    if (!settings.get().modelFolders.includes(f)) return { network: false };
    return { network: f.startsWith('\\') || !fileaccess.localPath(path.join(f, 'x.gguf')) };
  });
  ipcMain.handle('discover:jobs', () => discover.list());
  discover.init();
  discover.onProgress((job) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('discover:progress', job); });
  ipcMain.handle('helper:status', () => helper.status());
  ipcMain.handle('helper:set', (_e, on) => helper.set(on === true, LOGS));
  ipcMain.handle('helper:title', (_e, q, a) => helper.title(String(q || ''), String(a || ''), LOGS));
  ipcMain.handle('helper:explain', (_e, term) => helper.explain(String(term || ''), LOGS));
  // The self-test's own data folder starts empty: it skips the welcome unless a test asks for it.
  ipcMain.handle('welcome:get', () => settings.get().welcomed === true || (!!process.env.LMZH_SELFTEST && settings.get().welcomed !== false));
  ipcMain.handle('welcome:done', () => { settings.update({ welcomed: true }); return true; });
  ipcMain.handle('power:status', () => power.status());
  ipcMain.handle('power:begin', () => power.begin());
  ipcMain.handle('power:end', (_e, id) => power.end(Number(id)));
  ipcMain.handle('power:setPrice', (_e, patch) => power.setPrice(patch || {}));
  ipcMain.handle('privacy:live', () => privacy.live(settings.internetAccess()));
  ipcMain.handle('privacy:check', () => privacy.check(settings.internetAccess()));
  ipcMain.handle('auto:get', () => autoswitch.get());
  ipcMain.handle('auto:set', (_e, patch) => {
    // The quick and strong models must be models in the user's folders (or none).
    const files = new Set(listModels().map((m) => m.file));
    const p = { ...(patch || {}) };
    for (const k of ['quick', 'strong']) if (p[k] !== undefined && p[k] !== '' && !files.has(String(p[k]))) delete p[k];
    return autoswitch.set(p);
  });
  ipcMain.handle('auto:pick', (_e, text, attachments) =>
    autoswitch.pick(String(text || ''), Number(attachments) || 0, listModels().map((m) => m.file), helperJudge()));
  ipcMain.handle('speeds:record', (_e, file, tps) => recordSpeed(String(file), Number(tps)));
  /** "Will it fit?" for a model not on this PC yet: its file size in GB, and whether it is a mixture of experts. */
  ipcMain.handle('fit:check', async (_e, sizeGB, totalB, activeB) => {
    const size = Math.max(0, Math.min(2000, Number(sizeGB) || 0)) * 1e9;
    const tb = Number(totalB) || 0; const ab = Number(activeB) || 0;
    const info = tb > 0 && ab > 0 && ab < tb
      ? { layers: 0, experts: 64, expertsUsed: 8, sizeLabel: `${tb}B-A${ab}B` } : null;
    return willfit.estimate(size, info, { context: 16384, kvCache: 'f16' }, withoutExtras(await hardware.specs()), engine.freeForModelsMB() - slots.heldMB().host, 0, 1, spillOn());
  });
  ipcMain.handle('models:folders', () => settings.get().modelFolders);
  ipcMain.handle('models:helpers', () => listHelpers());
  ipcMain.handle('models:setLoad', (_e, file, load) => {
    if (!listModels().some((m) => m.file === String(file))) return listWithFit(); // only models in the user's folders
    const asked = Math.round(Number(load?.gpuLayers));
    const gpuLayers = Number.isFinite(asked) ? Math.max(0, Math.min(999, asked)) : 999; // 999: all layers (capped per model)
    const cpuMoe = Math.max(0, Math.min(999, Math.round(Number(load?.cpuMoe) || 0)));
    const context = CONTEXTS.includes(Number(load?.context)) ? Number(load.context) : 16384;
    const mode = load?.mode === 'manual' ? 'manual' : 'auto';
    const kvCache = KV_TYPES.includes(load?.kvCache) ? load.kvCache : 'f16';
    const flashAttn = FA_MODES.includes(load?.flashAttn) ? load.flashAttn : 'auto';
    const m = listModels().find((x) => x.file === String(file));
    const draft = m.drafts.includes(load?.draft) ? load.draft : ''; // only a model that fits it
    const all = settings.get().models;
    settings.update({ models: { ...all, [String(file)]: { mode, gpuLayers, cpuMoe, context, kvCache, flashAttn, draft } } });
    return listWithFit();
  });
  ipcMain.handle('system:memory', () => ({ totalMB: Math.round(os.totalmem() / 1048576), freeMB: Math.round(os.freemem() / 1048576) }));
  ipcMain.handle('models:addFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, { title: 'Add a model folder', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return settings.get().modelFolders;
    const folders = settings.get().modelFolders;
    if (!folders.includes(r.filePaths[0])) settings.update({ modelFolders: [...folders, r.filePaths[0]] });
    return settings.get().modelFolders;
  });
  ipcMain.handle('models:removeFolder', (_e, folder) => {
    // Only forgets the folder; its files are never touched.
    settings.update({ modelFolders: settings.get().modelFolders.filter((f) => f !== folder) });
    return settings.get().modelFolders;
  });
  ipcMain.handle('chats:list', () => chats.list());
  ipcMain.handle('chats:get', (_e, id) => chats.get(id));
  ipcMain.handle('chats:save', (_e, chat) => chats.save(chat));
  ipcMain.handle('chats:update', (_e, id, patch) => chats.update(id, patch));
  ipcMain.handle('chats:remove', (_e, id) => chats.remove(id));
  ipcMain.handle('chats:restore', (_e, id) => chats.restore(id));
  ipcMain.handle('chats:search', (_e, q) => chats.search(q));
  ipcMain.handle('settings:chatDefaults', () => settings.get().chatDefaults);
  ipcMain.handle('settings:setChatDefaults', (_e, s) => { settings.update({ chatDefaults: chats.cleanSettings(s) }); return true; });
  ipcMain.handle('presets:list', () => presets.list());
  ipcMain.handle('presets:save', (_e, p) => presets.save(p));
  ipcMain.handle('presets:remove', (_e, id) => presets.remove(String(id)));
  ipcMain.handle('server:status', () => apiServer.status());
  ipcMain.handle('server:log', () => apiServer.log());
  ipcMain.handle('server:start', () => apiServer.start());
  ipcMain.handle('server:stop', () => apiServer.stop());
  ipcMain.handle('server:configure', (_e, patch) => apiServer.configure(patch || {}));
  apiServer.onEvent((kind, data) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send(`server:${kind}`, data);
  });
  if (apiServer.status().autoStart) apiServer.start();
  chats.emptyOldTrash();
  colibri.onChange((st) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('engine:update', st);
  });
  engine.onChange((st) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('engine:update', st);
  });
}

module.exports = { wire, loadStartModel, listModels, loadModel, CONTEXTS, listWithFitForTest: listWithFit };
