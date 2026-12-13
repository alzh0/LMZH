// The only bridge between the window and the app. Exposes nothing that reaches the internet:
// the engine's address is always 127.0.0.1 and its key is private to this run.
const { contextBridge, ipcRenderer } = require('electron');

const ask = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('lmzh', {
  platform: process.platform,
  engineStatus: ask('engine:status'),
  loadModel: ask('engine:load'),
  unloadModel: ask('engine:unload'),
  ensureStopped: ask('engine:ensureStopped'),
  onEngine: (fn) => {
    const h = (_e, st) => fn(st);
    ipcRenderer.on('engine:update', h);
    return () => ipcRenderer.removeListener('engine:update', h);
  },
  listModels: ask('models:list'),
  listHelpers: ask('models:helpers'),
  setModelLoad: ask('models:setLoad'),
  modelFolders: ask('models:folders'),
  addModelFolder: ask('models:addFolder'),
  removeModelFolder: ask('models:removeFolder'),
  gpuMemory: ask('gpu:memory'),
  hardware: ask('hardware:specs'),
  help: { info: ask('help:info'), check: ask('help:check'), setChannel: ask('help:setChannel'), openLogs: ask('help:openLogs'), copyDataPath: ask('help:copyDataPath'), copyLink: ask('help:copyLink') },
  speech: { status: ask('speech:status'), download: ask('speech:download'), remove: ask('speech:remove'), arm: ask('speech:arm'), transcribe: ask('speech:transcribe') },
  docs: { status: ask('docs:status'), set: ask('docs:set'), search: ask('docs:search') },
  code: { status: ask('code:status'), set: ask('code:set'), allowed: ask('code:allowed'), run: ask('code:run') },
  hw: { info: ask('hardware:info'), live: ask('hardware:live'), set: ask('hardware:set'), reset: ask('hardware:reset'), copy: ask('hardware:copy') },
  recordSpeed: ask('speeds:record'),
  checkFit: ask('fit:check'),
  files: { status: ask('files:status'), set: ask('files:set'), find: ask('files:find'), allowed: ask('files:allowed'), read: ask('files:read'), forget: ask('files:forget') },
  skills: {
    status: ask('skills:status'), set: ask('skills:set'), add: ask('skills:add'), remove: ask('skills:remove'),
    load: ask('skills:load'), readFile: ask('skills:readFile'), system: ask('skills:system'), saveNew: ask('skills:saveNew'),
    files: ask('skills:files'), fileText: ask('skills:fileText'), reveal: ask('skills:reveal'), duplicate: ask('skills:duplicate'),
  },
  scanner: { status: ask('scanner:status'), set: ask('scanner:set') },
  spill: { get: ask('spill:get'), set: ask('spill:set') },
  idle: { get: ask('idle:get'), set: ask('idle:set'), touch: ask('idle:touch') },
  hub: { status: ask('hub:status'), set: ask('hub:set'), browse: ask('hub:browse'), install: ask('hub:install'), sharePreset: ask('hub:sharePreset') },
  slots: {
    list: ask('slots:list'), load: ask('slots:load'), unload: ask('slots:unload'),
    onChange: (fn) => {
      const h = (_e, list) => fn(list);
      ipcRenderer.on('slots:update', h);
      return () => ipcRenderer.removeListener('slots:update', h);
    },
  },
  report: {
    snapshot: ask('report:snapshot'), compose: ask('report:compose'), copy: ask('report:copy'),
    save: ask('report:save'), github: ask('report:github'), email: ask('report:email'),
  },
  engines: {
    status: ask('engines:status'), set: ask('engines:set'), download: ask('engines:download'),
    cancel: ask('engines:cancel'), remove: ask('engines:remove'),
    removeUnused: ask('engines:removeUnused'), checkUpdates: ask('engines:checkUpdates'), update: ask('engines:update'),
    setLogLevel: ask('engines:setLogLevel'),
    onProgress: (fn) => {
      const h = (_e, job) => fn(job);
      ipcRenderer.on('engines:update', h);
      return () => ipcRenderer.removeListener('engines:update', h);
    },
  },
  images: {
    status: ask('images:status'), setEngine: ask('images:setEngine'), downloadEngine: ask('images:downloadEngine'),
    removeEngine: ask('images:removeEngine'), config: ask('images:config'), generate: ask('images:generate'), stop: ask('images:stop'),
    list: ask('images:list'), thumb: ask('images:thumb'), full: ask('images:full'), copy: ask('images:copy'), saveAs: ask('images:saveAs'),
    remove: ask('images:delete'), removeAll: ask('images:deleteAll'), openFolder: ask('images:openFolder'),
    catalog: ask('images:catalog'), downloadKit: ask('images:downloadKit'),
    chatReady: ask('images:chatReady'),
    upscale: ask('images:upscale'), pickLoraFolder: ask('images:pickLoraFolder'),
    onProgress: (fn) => {
      const h = (_e, ev) => fn(ev);
      ipcRenderer.on('images:progress', h);
      return () => ipcRenderer.removeListener('images:progress', h);
    },
  },
  mcp: {
    status: ask('mcp:status'), add: ask('mcp:add'), remove: ask('mcp:remove'), set: ask('mcp:set'),
    tools: ask('mcp:tools'), allowed: ask('mcp:allowed'), call: ask('mcp:call'), cancel: ask('mcp:cancel'),
    json: ask('mcp:json'), checkJson: ask('mcp:checkJson'), saveJson: ask('mcp:saveJson'),
    onChange: (fn) => {
      const h = (_e, st) => fn(st);
      ipcRenderer.on('mcp:update', h);
      return () => ipcRenderer.removeListener('mcp:update', h);
    },
  },
  discover: {
    search: ask('discover:search'), query: ask('discover:query'), files: ask('discover:files'), download: ask('discover:download'),
    cancel: ask('discover:cancel'), pause: ask('discover:pause'), resume: ask('discover:resume'), jobs: ask('discover:jobs'),
    folderInfo: ask('discover:folderInfo'),
    onProgress: (fn) => {
      const h = (_e, job) => fn(job);
      ipcRenderer.on('discover:progress', h);
      return () => ipcRenderer.removeListener('discover:progress', h);
    },
  },
  helper: { status: ask('helper:status'), set: ask('helper:set'), title: ask('helper:title'), explain: ask('helper:explain') },
  welcome: { get: ask('welcome:get'), done: ask('welcome:done') },
  power: { status: ask('power:status'), begin: ask('power:begin'), end: ask('power:end'), setPrice: ask('power:setPrice') },
  privacy: { live: ask('privacy:live'), check: ask('privacy:check'),
    clearCounts: ask('privacy:clearCounts'), deleteAllChats: ask('privacy:deleteAllChats'), clearMemories: ask('privacy:clearMemories'),
    allowed: ask('privacy:allowed'), revoke: ask('privacy:revoke'), revokeAll: ask('privacy:revokeAll') },
  auto: { get: ask('auto:get'), set: ask('auto:set'), pick: ask('auto:pick') },
  systemMemory: ask('system:memory'),
  prefs: { get: ask('prefs:get'), set: ask('prefs:set') },
  projects: {
    list: ask('projects:list'), get: ask('projects:get'), save: ask('projects:save'),
    remove: ask('projects:remove'), addFiles: ask('projects:addFiles'),
  },
  desktop: { status: ask('desktop:status'), set: ask('desktop:set') },
  exportData: ask('data:export'),
  exportChat: ask('chats:export'),
  colibri: {
    info: ask('colibri:info'), pickFolder: ask('colibri:pickFolder'), importGguf: ask('colibri:import'),
    plan: ask('colibri:plan'), tune: ask('colibri:tune'), start: ask('colibri:start'), stop: ask('colibri:stop'),
    copyLocal: ask('colibri:copyLocal'),
    onCopyProgress: (fn) => {
      const h = (_e, p) => fn(p);
      ipcRenderer.on('colibri:copyProgress', h);
      return () => ipcRenderer.removeListener('colibri:copyProgress', h);
    },
  },
  onQuickEntry: (fn) => {
    const h = () => fn();
    ipcRenderer.on('app:quick-entry', h);
    return () => ipcRenderer.removeListener('app:quick-entry', h);
  },
  firewall: { status: ask('firewall:status'), enforce: ask('firewall:enforce') },
  internet: {
    status: ask('internet:status'),
    set: ask('internet:set'),
    onChange: (fn) => {
      const h = (_e, on) => fn(on);
      ipcRenderer.on('internet:update', h);
      return () => ipcRenderer.removeListener('internet:update', h);
    },
  },
  // A model's "…" menu on the Models page, and per-model chat defaults.
  models: {
    reveal: ask('models:reveal'), trash: ask('models:trash'),
    chatDefaults: ask('models:chatDefaults'), setChatDefaults: ask('models:setChatDefaults'),
  },
  chats: {
    list: ask('chats:list'), get: ask('chats:get'), save: ask('chats:save'),
    update: ask('chats:update'), remove: ask('chats:remove'), restore: ask('chats:restore'),
    search: ask('chats:search'),
  },
  presets: { list: ask('presets:list'), save: ask('presets:save'), remove: ask('presets:remove'), applyLoad: ask('presets:applyLoad') },
  server: {
    status: ask('server:status'), log: ask('server:log'), start: ask('server:start'), stop: ask('server:stop'),
    configure: ask('server:configure'), forget: ask('server:forget'), loaded: ask('server:loaded'), unload: ask('server:unload'),
    engineLogs: ask('server:engineLogs'), engineLog: ask('server:engineLog'), popLog: ask('server:popLog'),
    on: (fn) => {
      const st = (_e, d) => fn('state', d);
      const lg = (_e, d) => fn('log', d);
      ipcRenderer.on('server:state', st); ipcRenderer.on('server:log', lg);
      return () => { ipcRenderer.removeListener('server:state', st); ipcRenderer.removeListener('server:log', lg); };
    },
  },
  chatDefaults: ask('settings:chatDefaults'),
  setChatDefaults: ask('settings:setChatDefaults'),
  copy: ask('copy'),
});
