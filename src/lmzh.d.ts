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
};

export type ModelEntry = {
  file: string; folder: string; size: number; quant: string; name: string;
  info: ModelInfo | null; load: LoadSettings; fit?: FitVerdict;
};

/** "Will it fit?": how well a model fits on this PC and roughly how fast it writes. */
export type FitVerdict = {
  level: 'fits' | 'partly' | 'slow' | 'no';
  needBytes: number; cardBytes: number; systemBytes: number;
  tokensPerSec: number; measured: boolean;
};

export type FoundPath = { path: string; kind: 'file' | 'folder' };

export type HubModel = { id: string; downloads: number; likes: number; license: string; updated: string; created: string; task: string; moe: boolean };
export type HubRepo = HubModel & { gated: boolean; skipped: number; addons: number; versions: HubGroup[] };
export type DiscoverResult = { repos: HubRepo[]; checked: number; found: number; more: boolean; token: string; at: number };
export type DiscoverSort = 'downloads' | 'likes' | 'newest' | 'updated' | 'smallest' | 'largest' | 'fastest' | 'bestfit';
export type DiscoverFilters = { fit: string; size: string; quant: string; license: string; family: string; task: string; type: string };
export type HubFile = { name: string; size: number; sha256: string };
export type HubGroup = { name: string; files: HubFile[]; size: number; kind: 'model' | 'addon'; quant: string; fit?: FitVerdict; colibri?: boolean; moe?: boolean };
export type HubFiles = { id: string; license: string; gated: boolean; downloads: number; params: number; arch: string; moe: boolean; skipped: number; groups: HubGroup[] };
export type DownloadJob = { id: number; repo: string; name: string; total: number; received: number; state: 'downloading' | 'done' | 'error' | 'cancelled'; error: string; folder: string; speed: number };

export type HelperStatus = { on: boolean; installed: boolean; state: 'off' | 'starting' | 'ready' | 'error' | 'missing'; error: string };

export type GpuSensors = { tempC: number | null; watts: number | null; limitW: number | null; load: number | null; fan: number | null; clockMHz: number | null };
export type PowerPrice = { perKwh: number; currency: string; show: boolean };
export type PowerStatus = { sensors: GpuSensors | null; sessionWh: number; price: PowerPrice };
export type ReplyEnergy = { wh: number; seconds: number; avgW: number; peakW: number; peakC: number };

export type PrivacyCounts = { local: number; outside: number; blocked: number; app: number };
export type PrivacyRequest = { time: number; kind: 'local' | 'outside' | 'blocked'; target: string };
export type PrivacyLive = { since: number; internetOn: boolean; counts: PrivacyCounts; recent: PrivacyRequest[]; connections: number; outsideNow: number };
export type NetConnection = { proto: string; local: string; remote: string; state: string; pid: number; where: 'this-pc' | 'outside' | 'open'; process: string };
export type PrivacyCheck = {
  time: number; since: number; internetOn: boolean; sealed: boolean; counts: PrivacyCounts;
  processes: { pid: number; name: string }[]; connections: NetConnection[]; outsideNow: NetConnection[];
};

export type AutoSwitch = { on: boolean; quick: string; strong: string };

export type HardwareSpecs = {
  gpu: { name: string; totalMB: number; memClockMHz: number; busBits: number; bandwidthGBs: number } | null;
  ram: { totalMB: number; mts: number; sticks: number; bandwidthGBs: number };
};

export type ChatSummary = { id: string; title: string; starred: boolean; createdAt: number; updatedAt: number; projectId: string | null };
/** A text file sent with a message (pasted or dropped), or kept by a project. */
export type Attachment = { name: string; text: string };
export type Project = { id: string; name: string; instructions: string; files: Attachment[]; createdAt: number; updatedAt: number };
export type ProjectSummary = { id: string; name: string; files: number; updatedAt: number };
export type DesktopStatus = { quickEntry: boolean; quickKey: string; closeToTray: boolean; startAtLogin: boolean; zoom: number };
export type SavedMessage = {
  role: 'user' | 'assistant'; content: string; reasoning: string;
  status: 'done' | 'stopped' | 'error'; error?: string; thinkMs?: number; tokensPerSec?: number; tokens?: number;
  alts?: SavedMessage[][]; altIndex?: number; attachments?: Attachment[];
  model?: string; auto?: string; energyWh?: number;
  notice?: 'files-off' | 'files-denied'; asked?: FoundPath[]; skipped?: string[];
};
export type SavedChat = ChatSummary & { model: string; messages: SavedMessage[]; settings?: Partial<import('./chat/sampling').ChatSettings> };

export type Preset = { id: string; name: string; settings: import('./chat/sampling').ChatSettings };

export type ServerStatus = { running: boolean; port: number; error: string; requireKey: boolean; key: string; autoStart: boolean };
export type ServerLogEntry = { time: number; method: string; path: string; status: number; ms: number };

export type ChatStyle = { id: string; name: string; instructions: string };
export type ChatFont = 'default' | 'sans' | 'system' | 'dyslexic';
/** What applies to every chat. `style` is a built-in id or one of `styles`. */
export type Prefs = { name: string; preferences: string; style: string; styles: ChatStyle[]; chatFont: ChatFont; thinking: boolean };

export type ColibriModel = { kind: 'model' | 'gguf'; name: string; path: string };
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
      /** Discover AI models on Hugging Face: only while Internet access is on. */
      discover: {
        search: (query: string) => Promise<HubModel[]>;
        /** A live search: every call asks Hugging Face again, except `more` (the next page of the same search). */
        query: (opts: { query: string; sort: DiscoverSort; filters: DiscoverFilters; more?: boolean; token?: string }) => Promise<DiscoverResult>;
        files: (id: string) => Promise<HubFiles>;
        download: (repo: string, group: HubGroup, folder: string) => Promise<DownloadJob>;
        cancel: (id: number) => Promise<boolean>;
        jobs: () => Promise<DownloadJob[]>;
        onProgress: (fn: (job: DownloadJob) => void) => () => void;
      };
      /** The built-in helper AI (off by default): titles, auto switch judging, explanations. */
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
      onQuickEntry: (fn: () => void) => () => void;
      colibri: {
        info: () => Promise<ColibriInfo>;
        pickFolder: () => Promise<string>;
        importGguf: (file: string) => Promise<{ code: number; out: string }>;
        plan: (model: string, ctx: number) => Promise<{ ok: boolean; plan: unknown; text: string }>;
        tune: (model: string, ctx: number) => Promise<{ code: number; out: string }>;
        start: (model: string, ctx: number) => Promise<EngineState>;
        stop: () => Promise<EngineState>;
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
        save: (chat: { id?: string; title: string; model: string; messages: SavedMessage[]; settings?: import('./chat/sampling').ChatSettings; projectId?: string | null }) => Promise<ChatSummary>;
        update: (id: string, patch: { title?: string; starred?: boolean; settings?: import('./chat/sampling').ChatSettings }) => Promise<ChatSummary | null>;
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
