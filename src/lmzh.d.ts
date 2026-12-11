// What the preload (electron/preload.cjs) gives the window.
export type EngineState = {
  status: 'idle' | 'loading' | 'ready' | 'error' | 'risky';
  phase: '' | 'planning' | 'loading';
  model: string;
  file: string;
  gpuLayers: number;
  context: number;
  port: number;
  key: string;
  error: string;
  /** llama.cpp's memory plan for the loaded (or refused) model. */
  plan: MemoryPlan | null;
  /** Set when the model needs more system memory than is free (status 'risky' until forced). */
  risk: { needMB: number; freeMB: number } | null;
  load: LoadSettings | null;
  /** Set when the Colibri engine runs the model; llama.cpp otherwise. */
  backend?: 'colibri';
  /** The model did not fit in graphics memory and "Allow spilling to RAM" is off. */
  needsSpill?: boolean;
  /** The loaded model has its picture add-on: it can see images. */
  vision?: boolean;
  /** The context was lowered to this so the model fits in graphics memory. */
  contextLowered?: number;
  /** Auto-unload freed the graphics card: the model it was, loaded again by the next message. */
  idleUnloaded?: { file: string; name: string; minutes: number; reason?: 'images' } | null;
};

export type MemoryPlan = { gpuLayers: number; splitLayers: number; gpuMB: number; hostMB: number; freeMB: number };

export type ModelInfo = {
  arch: string; name: string; sizeLabel: string; layers: number; trainedContext: number;
  kvHeads: number; keyLength: number; valueLength: number; experts: number; expertsUsed?: number; fullAttentionInterval: number;
  slidingWindow: number; keyLengthSwa: number; valueLengthSwa: number;
};

export type LoadSettings = {
  mode: 'auto' | 'manual'; gpuLayers: number; cpuMoe: number; context: number;
  kvCache: 'f16' | 'q8_0' | 'q4_0'; flashAttn: 'auto' | 'on' | 'off';
  /** A draft model (speculative decoding), or '' for none. */
  draft?: string;
};

export type DraftInfo = { file: string; name: string; type: string };
/** A speed-up helper (DFlash, EAGLE-3): made for one model, it only runs beside it as its draft. */
export type SpeedHelper = { file: string; name: string; size: number; type: string; /** The models in the folders it can speed up. */ for: string[] };

export type ModelEntry = {
  file: string; folder: string; size: number; quant: string; name: string;
  info: ModelInfo | null; load: LoadSettings; fit?: FitVerdict; tools?: ToolsRating; /** Models that can draft for it (same vocabulary, much smaller), its own speed-up helpers first. */ drafts?: string[];
  /** The same drafts with their names and kind ('draft-simple', or a speed-up helper such as 'draft-dflash'). */ draftInfo?: DraftInfo[];
  /** Why it cannot load: a format the engine does not support yet (absent when it can). */ unsupported?: string; /** Its picture add-on (mmproj), when there is one. */ vision?: string;
};

/** How well a model can use skills and tools: from its chat template and size. */
export type ExtraModel = { file: string; name: string; status: 'idle' | 'loading' | 'ready' | 'error' | 'risky'; error: string; phase?: string; context?: number; vision?: boolean };
export type HubItem = { id: string; kind: 'preset' | 'skill'; name: string; description: string; author: string };
export type EngineId = 'cuda' | 'rocm' | 'sycl' | 'vulkan' | 'cpu';
export type EngineJob = { kind?: 'chat' | 'image'; id: EngineId; received: number; total: number; state: 'downloading' | 'unpacking' | 'done' | 'error' | 'cancelled'; error: string };
export type EnginesStatus = {
  choice: 'auto' | EngineId; auto: EngineId; using: EngineId; suggest: '' | EngineId;
  gpus: { name: string; vendor: 'nvidia' | 'amd' | 'intel' | 'other'; integrated: boolean; driver: string }[];
  engines: { id: EngineId; label: string; beta: boolean; installed: boolean; download: number; downloaded: boolean }[];
  job: EngineJob | null;
};
/** Images (beta): the picture engines, picture-model kits, settings and saved pictures. */
export type ImageEngineId = 'cuda' | 'rocm' | 'vulkan' | 'cpu';
export type ImageEngineStatus = {
  choice: 'auto' | ImageEngineId; auto: '' | ImageEngineId; using: '' | ImageEngineId; suggest: '' | ImageEngineId;
  engines: { id: ImageEngineId; label: string; beta: boolean; installed: boolean; download: number; downloaded: boolean }[];
  job: (Omit<EngineJob, 'id'> & { id: ImageEngineId }) | null;
};
export type ImageLicense = { id: string; name: string; summary: string; commercial: boolean };
export type ImageKit = {
  id: string; label: string; name: string; family: string; license: ImageLicense; negative: boolean; missing: string[]; size: number;
  folder: string; fit: { level: 'fits' | 'partly' | 'slow' | 'no'; needBytes: number } | null;
  defaults: { steps: number; cfg: number; sampler: string; scheduler: string; distilled?: number };
};
export type ImagesConfig = { engine: string; keepLoaded: number; promptInFile: boolean; unloadChat: 'ask' | 'always'; memorySavers: 'auto' | 'on' | 'off'; kit: string; chatPictures: boolean; chatKit: string; loraFolder: string };
export type ImagesStatus = {
  engine: ImageEngineStatus; kits: ImageKit[]; config: ImagesConfig; running: boolean; busy: boolean;
  limits: { minSide: number; maxSide: number; maxSteps: number; maxCount: number; maxPrompt: number; maxCfg: number };
  upscaler: string; loras: { name: string; size: number }[];
};
export type ImageRequest = { kit: string; prompt: string; negative?: string; width: number; height: number; steps: number; cfg: number; seed: number; count: number; unloadChat?: boolean; inChat?: boolean; shape?: 'square' | 'portrait' | 'landscape';
  /** Start from a saved picture (id) or a picked one (data: URL); "edit" keeps it as a reference (FLUX.2), "vary" redraws it. */
  start?: { id?: string; data?: string }; startMode?: 'vary' | 'edit'; strength?: number;
  /** Styles (LoRA files in the chosen folder), by name, with their weight. */
  loras?: { name: string; weight: number }[] };
export type PictureRecord = {
  id: string; created: string; prompt: string; negative: string; width: number; height: number; steps: number; cfg: number; seed: number;
  kit: { label: string; name: string; family: string; license: string }; engine: string; ms: number; promptInFile: boolean; bytes: number;
  upscaled?: string; from?: string; started?: 'vary' | 'edit'; styles?: string[];
};
export type ImageResult = { pictures: PictureRecord[]; stopped?: boolean; savers?: boolean; kit?: string; needsUnload?: { freeGiB: number; model: string } };
export type ImageProgress = { state: 'starting' | 'working' | 'done' | 'stopped' | 'error'; stage?: string; step?: number; total?: number; pass?: number; count?: number; elapsedMs?: number; preview?: string; error?: string };

export type ImageCatalogKit = {
  id: string; family: string; label: string; maker: string; blurb: string; license: { id: string; name: string; summary: string }; commercial: boolean;
  rules: string; gated: { page: string; note: string } | null; installed: boolean;
  versions: { id: string; label: string; size: number; downloaded: boolean; fit: { level: 'fits' | 'partly' | 'slow' | 'no'; needBytes: number };
    parts: { role: 'model' | 'text' | 'vae'; file: string; repo: string; owner: string; size: number; license: { id: string; name: string; summary: string } }[] }[];
};
export type ToolsRating = { level: 'good' | 'ok' | 'weak' | 'none' | 'unknown'; note: string };

/** "Will it fit?": how well a model fits on this PC and roughly how fast it writes. */
export type FitVerdict = {
  level: 'fits' | 'partly' | 'slow' | 'no';
  needBytes: number; cardBytes: number; systemBytes: number;
  tokensPerSec: number; measured: boolean;
  /** "Allow spilling to RAM" is off and the model does not fit in graphics memory alone. */
  needsSpill?: boolean;
  /** The longest context that fits in graphics memory with this conversation-memory type (0: none). */
  maxContext?: number;
};

export type FoundPath = { path: string; kind: 'file' | 'folder' };

export type Skill = { id: string; name: string; description: string; builtIn: boolean; enabled: boolean };
export type SkillsStatus = { on: boolean; skills: Skill[] };
export type ScanResult = { verdict: 'SAFE' | 'CAUTION' | 'DO_NOT_INSTALL'; score: number; severity: string; failed?: boolean; error?: string;
  issues: { severity: string; category: string; pattern: string; file: string; line: number; finding: string }[] };
export type McpServer = {
  id: string; name: string; command: string; args: string[]; enabled: boolean;
  state: 'off' | 'starting' | 'ready' | 'error'; error: string; tools: { name: string; description: string }[];
  /** node or python when it starts with one of those (LMZH ships its own), else ''. */
  kind: '' | 'node' | 'python' | 'uv';
  /** lmzh: runs with LMZH's own Node.js or Python (covered by its firewall rules); own: a program from the user's PC. */
  runtime: 'lmzh' | 'own';
  /** The user chose "Use my PC's own Node/Python" for it. */
  ownRuntime: boolean;
  /** It downloads its parts when it starts (npx, uvx): it needs Internet access the first time. */
  downloads: boolean;
  /** It seems to work with online services (from its name, how it starts and its tools). */
  online: boolean;
  /** The user chose "Run while offline" for it (after a warning). */
  allowOffline: boolean;
  /** Not running now because Internet access is off. */
  offline: boolean;
};
export type McpStatus = { on: boolean; servers: McpServer[] };
/** A tool the model may ask for: `key` is its name for the model; `spec` its description in the chat API's format. */
export type McpTool = { key: string; serverName: string; tool: string; spec: { type: 'function'; function: { name: string; description: string; parameters: unknown } } };
/** One tool use inside a reply (a skill read or an MCP tool), shown under the reply. */
export type ToolUse = {
  id: string; kind: 'skill' | 'tool' | 'image'; name: string; label: string; args: string;
  status: 'asking' | 'running' | 'done' | 'denied' | 'error'; result?: string;
  /** A picture made in the chat (Images): the saved pictures' ids, and the progress while it is made. */
  pictures?: string[]; progress?: string;
};

export type HubModel = { id: string; downloads: number; likes: number; license: string; updated: string; created: string; task: string; moe: boolean };
export type HubRepo = HubModel & { gated: boolean; skipped: number; addons: number; versions: HubGroup[]; tools?: ToolsRating };
export type DiscoverResult = { repos: HubRepo[]; checked: number; found: number; more: boolean; token: string; at: number };
export type DiscoverSort = 'downloads' | 'likes' | 'newest' | 'updated' | 'smallest' | 'largest' | 'fastest' | 'bestfit';
export type DiscoverFilters = { fit: string; size: string; quant: string; license: string; family: string; task: string; type: string };
export type HubFile = { name: string; size: number; sha256: string };
export type HubGroup = { name: string; files: HubFile[]; size: number; kind: 'model' | 'addon'; quant: string; fit?: FitVerdict; colibri?: boolean; moe?: boolean };
export type HubFiles = { id: string; license: string; gated: boolean; downloads: number; params: number; arch: string; moe: boolean; skipped: number; groups: HubGroup[] };
export type DownloadJob = { id: number; repo: string; name: string; /** 'image' for a picture-model kit (repo is then the kit's name). */ kind?: 'chat' | 'image'; kit?: string; total: number; received: number; state: 'downloading' | 'retrying' | 'paused' | 'done' | 'error' | 'cancelled'; error: string; folder: string; speed: number; /** When the next try starts (retrying only), ms since 1970. */ retryAt: number };

export type HelperStatus = { on: boolean; installed: boolean; state: 'off' | 'starting' | 'ready' | 'error' | 'missing'; error: string };

export type GpuSensors = { tempC: number | null; watts: number | null; limitW: number | null; load: number | null; fan: number | null; clockMHz: number | null };
export type PowerPrice = { perKwh: number; currency: string; show: boolean };
export type PowerStatus = { sensors: GpuSensors | null; sessionWh: number; price: PowerPrice };
export type ReplyEnergy = { wh: number; seconds: number; avgW: number; peakW: number; peakC: number };

export type PrivacyCounts = { local: number; outside: number; blocked: number; app: number };
export type PrivacyRequest = { time: number; kind: 'local' | 'outside' | 'blocked'; target: string };
export type PrivacyVerdict = 'sealed' | 'allowed' | 'warning';
export type PrivacyLive = { since: number; internetOn: boolean; counts: PrivacyCounts; recent: PrivacyRequest[]; connections: number; outsideNow: number; offAt?: number; verdict?: PrivacyVerdict };
export type NetConnection = { proto: string; local: string; remote: string; state: string; pid: number; where: 'this-pc' | 'outside' | 'open'; process: string;
  /** The site behind it, when it is one LMZH asked for ("huggingface.co (Discover)"). */
  site?: string;
};
export type PrivacyCheck = {
  time: number; since: number; internetOn: boolean; sealed: boolean; counts: PrivacyCounts; offAt?: number; verdict?: PrivacyVerdict;
  processes: { pid: number; name: string; helper?: boolean }[]; connections: NetConnection[]; outsideNow: NetConnection[];
  /** The internet sites LMZH asked for since it started, with what they are for. */
  sites?: { host: string; requests: number; purpose: string }[];
};

export type AutoSwitch = { on: boolean; quick: string; strong: string };

export type HardwareSpecs = {
  gpu: { name: string; totalMB: number; memClockMHz: number; busBits: number; bandwidthGBs: number } | null;
  ram: { totalMB: number; mts: number; sticks: number; bandwidthGBs: number };
};

export type ChatSummary = { id: string; title: string; starred: boolean; createdAt: number; updatedAt: number; projectId: string | null };
/** A text file sent with a message (pasted or dropped), or kept by a project. */
export type Attachment = { name: string; text: string; /** A picture, as a data: URL (text is empty). */ image?: string };
export type Project = { id: string; name: string; instructions: string; files: Attachment[]; createdAt: number; updatedAt: number };
export type ProjectSummary = { id: string; name: string; files: number; updatedAt: number };
export type DesktopStatus = { quickEntry: boolean; quickFailed?: boolean; quickKey: string; closeToTray: boolean; startAtLogin: boolean; zoom: number };
export type SavedMessage = {
  role: 'user' | 'assistant'; content: string; reasoning: string;
  status: 'done' | 'stopped' | 'error'; error?: string; thinkMs?: number; tokensPerSec?: number; tokens?: number;
  alts?: SavedMessage[][]; altIndex?: number; attachments?: Attachment[];
  model?: string; auto?: string; energyWh?: number;
  notice?: 'files-off' | 'files-denied'; asked?: FoundPath[]; skipped?: string[]; tools?: ToolUse[];
};
export type SavedChat = ChatSummary & { model: string; messages: SavedMessage[]; settings?: Partial<import('./chat/sampling').ChatSettings>; pinnedSkills?: string[] };

export type Preset = { id: string; name: string; settings: import('./chat/sampling').ChatSettings };

export type ServerStatus = { running: boolean; port: number; error: string; requireKey: boolean; key: string; autoStart: boolean;
  /** The port in use while running (another one when the chosen port was taken), and a note saying so. */ activePort?: number; notice?: string };
export type ServerLogEntry = { time: number; method: string; path: string; status: number; ms: number };

export type ChatStyle = { id: string; name: string; instructions: string };
export type ChatFont = 'default' | 'sans' | 'system' | 'dyslexic';
/** What applies to every chat. `style` is a built-in id or one of `styles`. */
export type SidebarTab = 'newchat' | 'search' | 'images' | 'projects' | 'models' | 'discover' | 'skills' | 'colibri' | 'server';
export type SidebarLayout = { order: SidebarTab[]; hidden: SidebarTab[] };
export type Prefs = { name: string; preferences: string; style: string; styles: ChatStyle[]; chatFont: ChatFont; thinking: boolean;
  /** Tell models the user may misspell words, so they read "kideny" as kidney (on by default). */ typoHelp: boolean;
  /** The order of the sidebar's places, and the ones hidden. */ sidebar: SidebarLayout };

export type ColibriModel = { kind: 'model' | 'gguf'; name: string; path: string; /** A GGUF's architecture, and whether Colibri can import it (absent when unknown). */ arch?: string; supported?: boolean };
export type ColibriInfo = { installed: boolean; version: string; folder: string; models: ColibriModel[] };

export type GpuMemory = { name: string; usedMB: number; totalMB: number } | null;

declare global {
  interface Window {
    lmzh: {
      platform: string;
      engineStatus: () => Promise<EngineState>;
      loadModel: (file: string, force?: boolean) => Promise<EngineState>;
      unloadModel: () => Promise<EngineState>;
      /** After Stop: checks the engine really stopped writing; restarts it if not. */
      /** `wrote`: the stopped reply had received its first piece (so the engine's busy slot is surely this reply). */
      ensureStopped: (wrote?: boolean) => Promise<{ stopped: boolean; checked?: boolean; restarted?: boolean }>;
      onEngine: (fn: (st: EngineState) => void) => () => void;
      listModels: () => Promise<ModelEntry[]>;
      listHelpers: () => Promise<SpeedHelper[]>;
      setModelLoad: (file: string, load: LoadSettings) => Promise<ModelEntry[]>;
      modelFolders: () => Promise<string[]>;
      addModelFolder: () => Promise<string[]>;
      removeModelFolder: (folder: string) => Promise<string[]>;
      gpuMemory: () => Promise<GpuMemory>;
      hardware: () => Promise<HardwareSpecs>;
      /** Keeps a finished reply's writing speed for "Will it fit?". */
      recordSpeed: (file: string, tokensPerSec: number) => Promise<boolean>;
      /** "Will it fit?" for a model file not on this PC yet. */
      checkFit: (sizeGB: number, totalB?: number, activeB?: number) => Promise<FitVerdict>;
      /** Allow files reading (off by default): read files named in a message, after the user allows it in that chat. */
      files: {
        status: () => Promise<{ on: boolean }>;
        set: (on: boolean) => Promise<{ on: boolean }>;
        find: (text: string) => Promise<FoundPath[]>;
        allowed: (chatId: string) => Promise<boolean>;
        read: (paths: string[], chatId: string, answer: 'once' | 'always' | '') => Promise<{ files: Attachment[]; skipped: string[] }>;
        forget: (chatId: string) => Promise<boolean>;
      };
      /** Skills (the open Agent Skills format): on by default; nothing happens until a skill is added or turned on. */
      skills: {
        status: () => Promise<SkillsStatus>;
        set: (patch: { on?: boolean; id?: string; enabled?: boolean }) => Promise<SkillsStatus>;
        add: () => Promise<SkillsStatus & { added: string; scan?: ScanResult | null }>;
        remove: (id: string) => Promise<SkillsStatus>;
        load: (name: string) => Promise<{ ok: boolean; skill?: string; text: string }>;
        readFile: (name: string, file: string) => Promise<{ ok: boolean; skill?: string; text: string }>;
        system: () => Promise<string>;
        /** A skill's files, one file's text (read only), its folder in Explorer, and a copy of a built-in skill to edit. */
        files: (id: string) => Promise<{ id: string; name: string; builtIn: boolean; files: { path: string; size: number; text: boolean }[] }>;
        fileText: (id: string, path: string) => Promise<string>;
        reveal: (id: string) => Promise<boolean>;
        duplicate: (id: string) => Promise<SkillsStatus & { added: string; id: string }>;
        /** Saves a skill skill-maker wrote (after the user allowed it): scanned first, like any added skill. */
        saveNew: (skill: { name: string; files: { path: string; content: string }[] }) => Promise<SkillsStatus & { added: string; scan?: ScanResult | null }>;
      };
      /** Report a problem: shown in full first; copied or saved offline, or opened as a GitHub issue (Internet on). */
      report: {
        snapshot: () => Promise<string>;
        compose: (opts: { what: string; expected?: string; chatId?: string | null; withChat?: boolean; withNames?: boolean }) => Promise<string>;
        copy: (text: string) => Promise<{ ok: boolean }>;
        save: (text: string, withShot: boolean, toFile?: string) => Promise<{ ok: boolean; file?: string; picture?: string }>;
        github: (text: string, title: string, withShot: boolean) => Promise<{ ok: boolean; offline?: boolean; copied?: boolean; picture?: string; url?: string }>;
        /** Opens the user's email app with the report to LMZH (no GitHub account needed); the user presses Send there. */
        email: (text: string, title: string, withShot: boolean) => Promise<{ ok: boolean; copied?: boolean; picture?: string; url?: string; to?: string }>;
      };
      /** Several models at once: extra models kept loaded alongside the main one (choosing one swaps at once). */
      slots: {
        list: () => Promise<ExtraModel[]>;
        load: (file: string) => Promise<ExtraModel & { main?: boolean }>;
        unload: (file: string) => Promise<ExtraModel[]>;
        onChange: (fn: (list: ExtraModel[]) => void) => () => void;
      };
      /** The LMZH Hub: shared presets and skills (hidden until it is available; off by default). */
      hub: {
        status: () => Promise<{ available: boolean; on: boolean; internet: boolean }>;
        set: (on: boolean) => Promise<{ available: boolean; on: boolean; internet: boolean }>;
        browse: () => Promise<HubItem[]>;
        install: (id: string) => Promise<{ kind: 'preset' | 'skill'; added: string; scan?: ScanResult | null }>;
        sharePreset: (id: string) => Promise<{ ok: boolean; file?: string }>;
      };
      /** Auto-unload of an idle model: on by default (after 30 minutes). */
      idle: { get: () => Promise<{ on: boolean; minutes: number }>; set: (p: { on?: boolean; minutes?: number }) => Promise<{ on: boolean; minutes: number }>; touch: (start?: boolean) => Promise<boolean> };
      /** "Allow spilling to RAM": off by default (models stay in graphics memory only). */
      spill: { get: () => Promise<boolean>; set: (on: boolean) => Promise<boolean> };
      /** Which llama.cpp engine runs the models (Automatic picks by hardware); AMD and Intel Arc engines download on request. */
      images: {
        status: () => Promise<ImagesStatus>;
        setEngine: (choice: 'auto' | ImageEngineId) => Promise<ImageEngineStatus>;
        downloadEngine: (id: ImageEngineId) => Promise<ImageEngineStatus>;
        removeEngine: (id: ImageEngineId) => Promise<ImageEngineStatus>;
        config: (patch: Partial<ImagesConfig>) => Promise<ImagesConfig>;
        generate: (req: ImageRequest) => Promise<ImageResult>;
        stop: () => Promise<boolean>;
        list: () => Promise<PictureRecord[]>;
        thumb: (id: string) => Promise<string>;
        full: (id: string) => Promise<string>;
        copy: (id: string) => Promise<boolean>;
        saveAs: (id: string) => Promise<{ saved: boolean; file?: string }>;
        remove: (id: string) => Promise<boolean>;
        removeAll: () => Promise<number>;
        openFolder: () => Promise<boolean>;
        /** The picture models Discover offers, with their parts, licenses, fit and whether they are here already. */
        catalog: () => Promise<ImageCatalogKit[]>;
        /** Whether a chat can offer to make a picture now, and with which picture model. */
        chatReady: () => Promise<{ ready: boolean; kit: string }>;
        /** Makes a saved picture 2 or 4 times bigger (a new picture). */
        upscale: (id: string, factor: 2 | 4) => Promise<ImageResult>;
        pickLoraFolder: () => Promise<ImagesConfig>;
        /** Downloads every part of a kit version into one of the model folders (a Discover download job). */
        downloadKit: (kit: string, version: string, folder: string) => Promise<DownloadJob>;
        onProgress: (fn: (ev: ImageProgress) => void) => () => void;
      };
      engines: {
        status: () => Promise<EnginesStatus>;
        set: (choice: 'auto' | EngineId) => Promise<EnginesStatus>;
        download: (id: EngineId) => Promise<EnginesStatus>;
        cancel: () => Promise<boolean>;
        remove: (id: EngineId) => Promise<EnginesStatus>;
        onProgress: (fn: (job: EngineJob | null) => void) => () => void;
      };
      /** NVIDIA skill scanner (SkillSpector), on by default: turning it off asks first. */
      scanner: { status: () => Promise<{ on: boolean; installed: boolean }>; set: (on: boolean) => Promise<{ on: boolean; installed: boolean }> };
      /** Tools from MCP servers on this PC: on by default; nothing runs until a server is added, and each use is asked first. */
      mcp: {
        status: () => Promise<McpStatus>;
        add: (srv: { name: string; command: string; args: string }) => Promise<McpStatus>;
        remove: (id: string) => Promise<McpStatus>;
        set: (patch: { on?: boolean; id?: string; enabled?: boolean; ownRuntime?: boolean; allowOffline?: boolean }) => Promise<McpStatus>;
        tools: () => Promise<McpTool[]>;
        allowed: (chatId: string, key: string) => Promise<boolean>;
        call: (chatId: string, key: string, args: unknown, answer: 'once' | 'always' | '') => Promise<{ ok: boolean; text: string }>;
        /** Stop: tool calls still running are told to stop and are no longer waited for. */
        cancel: () => Promise<boolean>;
        onChange: (fn: (st: McpStatus) => void) => () => void;
      };
      /** Discover AI models on Hugging Face: only while Internet access is on. */
      discover: {
        search: (query: string) => Promise<HubModel[]>;
        /** A live search: every call asks Hugging Face again, except `more` (the next page of the same search). */
        query: (opts: { query: string; sort: DiscoverSort; filters: DiscoverFilters; more?: boolean; token?: string }) => Promise<DiscoverResult>;
        files: (id: string) => Promise<HubFiles>;
        download: (repo: string, group: HubGroup, folder: string) => Promise<DownloadJob>;
        cancel: (id: number) => Promise<boolean>;
        /** Pauses a download; its unfinished file stays for Resume. */
        pause: (id: number) => Promise<boolean>;
        /** Continues a paused download from the bytes already saved (or tries a failed one again; or, while waiting, tries now). */
        resume: (id: number) => Promise<DownloadJob>;
        jobs: () => Promise<DownloadJob[]>;
        /** Whether one of the model folders is on a network or shared drive. */
        folderInfo: (folder: string) => Promise<{ network: boolean }>;
        onProgress: (fn: (job: DownloadJob) => void) => () => void;
      };
      /** The built-in helper AI (on by default): titles, auto switch judging, explanations. */
      helper: {
        status: () => Promise<HelperStatus>;
        set: (on: boolean) => Promise<HelperStatus>;
        title: (question: string, answer: string) => Promise<string>;
        explain: (term: string) => Promise<string>;
      };
      /** The first-start welcome: shown once. */
      welcome: { get: () => Promise<boolean>; done: () => Promise<boolean> };
      /** Power and heat: the card's sensors, and the energy of each reply. */
      power: {
        status: () => Promise<PowerStatus>;
        begin: () => Promise<number>;
        end: (id: number) => Promise<ReplyEnergy | null>;
        setPrice: (p: Partial<PowerPrice>) => Promise<PowerPrice>;
      };
      /** Privacy proof: this session's requests, and LMZH's own connections as Windows lists them. */
      privacy: { live: () => Promise<PrivacyLive>; check: () => Promise<PrivacyCheck> };
      /** Auto model switch: off by default; a quick and a strong model. */
      auto: {
        get: () => Promise<AutoSwitch>;
        set: (patch: Partial<AutoSwitch>) => Promise<AutoSwitch>;
        pick: (text: string, attachments: number) => Promise<{ file: string; kind: 'quick' | 'strong'; reason: string } | null>;
      };
      systemMemory: () => Promise<{ totalMB: number; freeMB: number }>;
      prefs: { get: () => Promise<Prefs>; set: (patch: Partial<Prefs>) => Promise<Prefs> };
      projects: {
        list: () => Promise<ProjectSummary[]>;
        get: (id: string) => Promise<Project | null>;
        save: (p: Partial<Project>) => Promise<Project>;
        remove: (id: string) => Promise<boolean>;
        /** Opens Windows' file picker; text files only, 1 MB each. */
        addFiles: (id: string) => Promise<{ project: Project; skipped: string[] } | null>;
      };
      desktop: { status: () => Promise<DesktopStatus>; set: (patch: Partial<DesktopStatus>) => Promise<DesktopStatus> };
      exportData: (toFile?: string) => Promise<{ saved: boolean; file?: string; chats?: number; projects?: number }>;
      /** One chat as Markdown or text, saved where the user chooses. */
      exportChat: (id: string, format: 'md' | 'txt', toFile?: string) => Promise<{ saved: boolean; file?: string; error?: string }>;
      onQuickEntry: (fn: () => void) => () => void;
      colibri: {
        info: () => Promise<ColibriInfo>;
        pickFolder: () => Promise<string>;
        /** `network`: the file is in a network or shared folder, which Colibri cannot use (copyLocal can copy it). */
        importGguf: (file: string) => Promise<{ code: number; out: string; network?: boolean; unsupported?: boolean }>;
        /** Copies a model found in a network or shared folder to a folder on this PC the user picks. */
        copyLocal: (file: string) => Promise<{ copied: boolean; folder?: string; files?: string[] }>;
        onCopyProgress: (fn: (p: { done: number; total: number }) => void) => () => void;
        plan: (model: string, ctx: number) => Promise<{ ok: boolean; plan: unknown; text: string }>;
        tune: (model: string, ctx: number) => Promise<{ code: number; out: string }>;
        start: (model: string, ctx: number) => Promise<EngineState>;
        stop: () => Promise<EngineState>;
      };
      /** Offline mode enforced by Windows Firewall (block rules for LMZH and the programs it runs). */
      firewall: {
        status: () => Promise<FirewallStatus>;
        /** Sets the rules to match the Internet access switch (Windows asks for permission). */
        enforce: () => Promise<FirewallStatus & { ok?: boolean; declined?: boolean; error?: string }>;
      };
      internet: {
        status: () => Promise<boolean>;
        /** Turning on shows the app's warning first; resolves to the setting as it now is. */
        set: (on: boolean) => Promise<boolean>;
        onChange: (fn: (on: boolean) => void) => () => void;
      };
      chats: {
        list: () => Promise<ChatSummary[]>;
        get: (id: string) => Promise<SavedChat | null>;
        save: (chat: { id?: string; title: string; model: string; messages: SavedMessage[]; settings?: import('./chat/sampling').ChatSettings; projectId?: string | null; pinnedSkills?: string[] }) => Promise<ChatSummary>;
        update: (id: string, patch: { title?: string; starred?: boolean; settings?: import('./chat/sampling').ChatSettings; pinnedSkills?: string[] }) => Promise<ChatSummary | null>;
        remove: (id: string) => Promise<boolean>;
        restore: (id: string) => Promise<boolean>;
        search: (q: string) => Promise<string[]>;
      };
      presets: {
        list: () => Promise<Preset[]>;
        save: (p: { id?: string; name: string; settings: import('./chat/sampling').ChatSettings }) => Promise<Preset[]>;
        remove: (id: string) => Promise<Preset[]>;
      };
      server: {
        status: () => Promise<ServerStatus>;
        log: () => Promise<ServerLogEntry[]>;
        start: () => Promise<ServerStatus>;
        stop: () => Promise<ServerStatus>;
        configure: (p: { port?: number; requireKey?: boolean; autoStart?: boolean; newKey?: boolean }) => Promise<ServerStatus>;
        on: (fn: (kind: 'state' | 'log', data: any) => void) => () => void;
      };
      chatDefaults: () => Promise<Partial<import('./chat/sampling').ChatSettings> | null>;
      setChatDefaults: (s: import('./chat/sampling').ChatSettings) => Promise<boolean>;
      copy: (text: string) => Promise<boolean>;
    };
  }
}

export type FirewallStatus = { available: boolean; enforced: boolean; rules?: number | null; programs?: number; missing?: string[]; profilesOn?: string[]; fixable?: boolean; reason?: string; note?: string };
