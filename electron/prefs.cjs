// What applies to every chat (Settings → Profile and Styles): what LMZH calls
// you, your personal preferences, the writing style, your own styles, and the chat font.
// Saved in data/settings.json; everything is cleaned before it is written.
const crypto = require('node:crypto');
const settings = require('./settings.cjs');

// Default is DM Sans (the app's reading font); an older 'serif' value means the same.
const FONTS = ['default', 'sans', 'system', 'dyslexic'];
const BUILT_IN = ['normal', 'concise', 'explanatory', 'formal'];
// The sidebar's places, in their usual order. The user may reorder them and hide any.
const TABS = ['newchat', 'search', 'images', 'projects', 'models', 'discover', 'skills', 'colibri', 'server'];

/** A clean sidebar layout: every known place once, in the saved order, then any new ones. */
function cleanSidebar(x) {
  const order = Array.isArray(x?.order) ? x.order.filter((t, i, a) => TABS.includes(t) && a.indexOf(t) === i) : [];
  // A place the saved order does not know yet (New chat and Search joined later) goes where it usually is.
  TABS.forEach((t, i) => { if (!order.includes(t)) order.splice(Math.min(i, order.length), 0, t); });
  const hidden = Array.isArray(x?.hidden) ? TABS.filter((t) => x.hidden.includes(t)) : [];
  return { order, hidden };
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
    sidebar: cleanSidebar(s.sidebar),
  };
}

/** Saves the given fields (name, preferences, style, styles, chatFont, thinking, typoHelp, sidebar) and returns them all. */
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
  if (patch.sidebar && typeof patch.sidebar === 'object') next.sidebar = cleanSidebar(patch.sidebar);
  settings.update(next);
  return get();
}

module.exports = { get, set, cleanSidebar, FONTS, BUILT_IN, TABS };
