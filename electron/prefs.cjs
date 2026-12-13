// What applies to every chat (Settings → Profile and Styles): what LMZH calls
// you, your personal preferences, the writing style, your own styles, and the chat font.
// Saved in data/settings.json; everything is cleaned before it is written.
const crypto = require('node:crypto');
const settings = require('./settings.cjs');

// Default is DM Sans (the app's reading font); an older 'serif' value means the same.
const FONTS = ['default', 'sans', 'system', 'dyslexic'];
const BUILT_IN = ['normal', 'concise', 'explanatory', 'formal'];
// The sidebar's places, in their usual order. New chat is not one of them: it always shows, at the top.
// The user may reorder the places; a place switched off moves under the sidebar's "More" item.
const TABS = ['images', 'models', 'discover', 'skills', 'colibri', 'search', 'projects', 'server'];
// Under "More" until the user chooses otherwise.
const MORE = ['search', 'projects', 'server'];

/** A clean sidebar layout: every known place once, in the saved order, then any new ones. */
function cleanSidebar(x) {
  if (!x || typeof x !== 'object') return { order: [...TABS], hidden: [...MORE] }; // never customized: the usual sidebar
  const order = Array.isArray(x.order) ? x.order.filter((t, i, a) => TABS.includes(t) && a.indexOf(t) === i) : [];
  // A place the saved order does not know yet goes where it usually is.
  TABS.forEach((t, i) => { if (!order.includes(t)) order.splice(Math.min(i, order.length), 0, t); });
  const hidden = Array.isArray(x.hidden) ? TABS.filter((t) => x.hidden.includes(t)) : [];
  return { order, hidden };
}

// Settings › Appearance › Chat look. Each default is how LMZH looked before these existed.
const LOOK = {
  messageStyle: 'bubbles', // 'bubbles' | 'plain': your messages in a bubble, or plain text like the replies
  fullWidth: false,        // the conversation uses the whole window width
  textSize: 'normal',      // 'small' | 'normal' | 'large'
  textWeight: 'normal',    // 'light' | 'normal' | 'medium'
  replyInfo: 'all',        // the speed line under replies: 'all' | 'last' | 'none'
  plainText: false,        // replies as plain text (no formatting)
  thinkingOpen: false,     // thoughts start unfolded
  thinkingFade: false,     // long thoughts fade at their top edge and follow the newest line
  sidebarSide: 'left',     // 'left' | 'right'
};
const LOOK_CHOICES = {
  messageStyle: ['bubbles', 'plain'], textSize: ['small', 'normal', 'large'], textWeight: ['light', 'normal', 'medium'],
  replyInfo: ['all', 'last', 'none'], sidebarSide: ['left', 'right'],
};

// Settings › General › Chat options. Each default is how LMZH worked before these existed.
const BEHAVE = {
  sendKey: 'enter',     // 'enter' (Shift+Enter for a new line) | 'shift-enter' (Enter for a new line)
  ctrlRRetry: false,    // Ctrl+R asks again for the last reply
  dblEdit: false,       // double-click your message to edit it
  dblRename: false,     // double-click a chat in the list to rename it
  autoTitle: 'always',  // automatic chat names: 'always' | 'fast' (only when the model is quick) | 'never'
  listTokens: false,    // about how many tokens each chat holds, in the chat list
  sort: 'used',         // chat list order: 'used' (last used) | 'created' | 'name'
  sortDir: 'desc',      // 'desc' | 'asc'
  openDownloads: false, // open the downloads list by itself when a download starts
  chatTabs: false,      // open chats as tabs above the conversation
  askPresetSave: false, // ask before saving a preset (and say when one of that name will be replaced)
  fullLoader: false,    // the model button under the message box opens the Models page instead of the quick list
};
const BEHAVE_CHOICES = {
  sendKey: ['enter', 'shift-enter'], autoTitle: ['always', 'fast', 'never'], sort: ['used', 'created', 'name'], sortDir: ['desc', 'asc'],
};

// Settings › General › Advanced mode and its Developer options (all off); Appearance › Sidebar's meter (on).
const DEV = {
  advanced: false,     // shows the most technical options (graphics card switches, log level, developer options)
  debugInfo: false,    // a line of technical facts under each reply
  sidebarMeter: true,  // a small processor and memory meter at the bottom of the sidebar
  presetLoad: false,   // saving a preset also keeps the model's load settings, and choosing it puts them back
};
const cleanDev = (x) => cleanWith(DEV, {}, x);

// Settings › Models › Loading and pictures.
const PICTURE_SIZES = [0, 1024, 1536, 2048, 3072, 4096]; // 0 = no limit
const SAFETY = ['off', 'relaxed', 'balanced', 'strict', 'custom'];
const MODEL_OPTS = {
  pictureMax: 2048,        // pictures sent to a model are shrunk to this many pixels on their longest side
  defaultContext: 'lmzh',  // context for models without their own setting: 'lmzh' (16k, 8k for huge) | 'max' | a number
  safety: 'balanced',      // the system-memory check before a load
  safetyGB: 4,             // custom: keep this many GB of system memory free
  loadAnyway: 'ask',       // 'ask' (open Models to decide) | 'alt' (hold Alt while choosing to load anyway)
};
const CONTEXTS = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144];

// The Models page: cards or table, models pinned to the top, file names instead of model names.
const MODEL_LIB = { view: 'cards', pinned: [], fileNames: false };
function cleanModelLib(x) {
  const out = { ...MODEL_LIB, pinned: [] };
  if (!x || typeof x !== 'object') return out;
  if (x.view === 'table' || x.view === 'cards') out.view = x.view;
  if (typeof x.fileNames === 'boolean') out.fileNames = x.fileNames;
  if (Array.isArray(x.pinned)) out.pinned = [...new Set(x.pinned.filter((f) => typeof f === 'string' && f.length > 0 && f.length < 1024))].slice(0, 50);
  return out;
}

/** Keeps only known fields, each one of its allowed values (or a boolean). */
function cleanWith(defaults, choices, x) {
  const out = { ...defaults };
  if (!x || typeof x !== 'object') return out;
  for (const k of Object.keys(defaults)) {
    if (typeof defaults[k] === 'boolean') { if (typeof x[k] === 'boolean') out[k] = x[k]; }
    else if (choices[k]?.includes(x[k])) out[k] = x[k];
  }
  return out;
}
const cleanLook = (x) => cleanWith(LOOK, LOOK_CHOICES, x);
const cleanBehave = (x) => cleanWith(BEHAVE, BEHAVE_CHOICES, x);
function cleanModelOpts(x) {
  const out = cleanWith(MODEL_OPTS, { safety: SAFETY, loadAnyway: ['ask', 'alt'], pictureMax: PICTURE_SIZES, defaultContext: ['lmzh', 'max', ...CONTEXTS] }, x);
  const gb = Number(x?.safetyGB);
  if (Number.isFinite(gb)) out.safetyGB = Math.min(64, Math.max(0.5, Math.round(gb * 2) / 2));
  return out;
}

/** System memory (MB) kept free before a load, by safety level; null = no check. */
function ramMarginMB(o) {
  const m = cleanModelOpts(o);
  return { off: null, relaxed: 512, balanced: 2048, strict: 6144, custom: Math.round(m.safetyGB * 1024) }[m.safety];
}

function cleanStyle(s) {
  const name = String(s?.name ?? '').trim().slice(0, 40);
  const instructions = String(s?.instructions ?? '').trim().slice(0, 4000);
  if (!name || !instructions) return null;
  const id = typeof s.id === 'string' && /^[a-z0-9-]{8,64}$/.test(s.id) ? s.id : crypto.randomUUID();
  return { id, name, instructions };
}

function get() {
  const s = settings.get();
  const styles = (Array.isArray(s.styles) ? s.styles : []).map(cleanStyle).filter(Boolean);
  const style = BUILT_IN.includes(s.style) || styles.some((x) => x.id === s.style) ? s.style : 'normal';
  return {
    name: String(s.profile?.name ?? ''),
    preferences: String(s.profile?.preferences ?? ''),
    style, styles,
    chatFont: FONTS.includes(s.chatFont) ? s.chatFont : 'default', // also turns an old 'serif' into 'default'
    thinking: s.thinking !== false, // Thinking on/off for every chat
    typoHelp: s.typoHelp !== false, // models are told to read past spelling mistakes (on by default)
    spellCheck: s.spellCheck !== false, // red lines under misspelled words in text boxes (on by default)
    sidebar: cleanSidebar(s.sidebar),
    look: cleanLook(s.look),
    behave: cleanBehave(s.behave),
    modelOpts: cleanModelOpts(s.modelOpts),
    modelLib: cleanModelLib(s.modelLib),
    dev: cleanDev(s.dev),
  };
}

/** Saves the given fields (name, preferences, style, styles, chatFont, thinking, typoHelp, spellCheck, sidebar, look, behave, modelOpts) and returns them all. */
function set(patch) {
  const now = get();
  const next = {};
  if ('name' in patch || 'preferences' in patch) {
    next.profile = {
      name: String(patch.name ?? now.name).trim().slice(0, 60),
      preferences: String(patch.preferences ?? now.preferences).slice(0, 4000),
    };
  }
  if (Array.isArray(patch.styles)) next.styles = patch.styles.map(cleanStyle).filter(Boolean).slice(0, 30);
  if (typeof patch.style === 'string') next.style = patch.style;
  if (FONTS.includes(patch.chatFont)) next.chatFont = patch.chatFont;
  if (typeof patch.thinking === 'boolean') next.thinking = patch.thinking;
  if (typeof patch.typoHelp === 'boolean') next.typoHelp = patch.typoHelp;
  if (typeof patch.spellCheck === 'boolean') next.spellCheck = patch.spellCheck;
  if (patch.sidebar && typeof patch.sidebar === 'object') next.sidebar = cleanSidebar(patch.sidebar);
  // Partial changes are merged into what is saved (one switch at a time).
  if (patch.look && typeof patch.look === 'object') next.look = cleanLook({ ...now.look, ...patch.look });
  if (patch.behave && typeof patch.behave === 'object') next.behave = cleanBehave({ ...now.behave, ...patch.behave });
  if (patch.modelOpts && typeof patch.modelOpts === 'object') next.modelOpts = cleanModelOpts({ ...now.modelOpts, ...patch.modelOpts });
  if (patch.modelLib && typeof patch.modelLib === 'object') next.modelLib = cleanModelLib({ ...now.modelLib, ...patch.modelLib });
  if (patch.dev && typeof patch.dev === 'object') next.dev = cleanDev({ ...now.dev, ...patch.dev });
  settings.update(next);
  return get();
}

module.exports = { get, set, cleanDev, DEV, cleanSidebar, MORE, cleanModelLib, MODEL_LIB, cleanLook, cleanBehave, cleanModelOpts, ramMarginMB, LOOK, BEHAVE, MODEL_OPTS, PICTURE_SIZES, FONTS, BUILT_IN, TABS };
