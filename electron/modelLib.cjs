// The Models page's own actions on one model: its Hugging Face link (text only, never opened from here),
// Show in folder, and Delete, which moves the model's file(s) to the Recycle Bin after the user confirmed it
// in the window. Every action takes a model file only if it is one of the models found in the user's model
// folders right now; any other path is refused. Per-model chat defaults are kept here too.
const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings.cjs');
const { cleanSettings } = require('./chats.cjs');

/** A Hugging Face model page for a GGUF's own "where it came from" text, or '' when it names none. */
function hfLink(repo) {
  const s = String(repo || '').trim();
  let m = s.match(/^https:\/\/huggingface\.co\/([A-Za-z0-9][\w.-]{0,95})\/([\w.-]{1,96})(?:[/?#].*)?$/);
  if (!m) m = s.match(/^([A-Za-z0-9][\w.-]{0,95})\/([\w.-]{1,96})$/); // "maker/model"
  if (!m || m[2] === '..' || m[1] === '..' || /^(datasets|spaces|models|docs|api)$/i.test(m[1])) return '';
  return `https://huggingface.co/${m[1]}/${m[2]}`;
}

/** The model for `file`, only when it is exactly one of the listed models. */
function known(file, list) {
  const f = String(file || '');
  const m = list.find((x) => x.file === f);
  if (!m) throw new Error('That model is no longer in your model folders.');
  return m;
}

/** Where a test's "Recycle Bin" is: the self-test never puts anything in Windows' real one. */
const testBin = () => path.join(process.env.LMZH_SELFTEST, 'recycle-bin');

/**
 * Moves the model's file(s) to the Recycle Bin (every part of a split model), after unloading it
 * wherever it is loaded. Its own load settings and chat defaults are forgotten; the folder and any other
 * file in it are not touched. Returns the files moved.
 */
async function trash(file, { list, unloadMain, unloadExtra, shell }) {
  const m = known(file, list);
  const parts = (Array.isArray(m.parts) && m.parts.length ? m.parts : [m.file]).filter((p) => path.dirname(p) === path.dirname(m.file));
  await unloadMain(m.file);
  await unloadExtra(m.file);
  const moved = [];
  for (const p of parts) {
    if (!fs.existsSync(p)) continue;
    if (process.env.LMZH_SELFTEST) {
      fs.mkdirSync(testBin(), { recursive: true });
      fs.renameSync(p, path.join(testBin(), path.basename(p)));
    } else {
      await shell.trashItem(p);
    }
    moved.push(p);
  }
  const s = settings.get();
  const models = { ...(s.models || {}) };
  delete models[m.file];
  const defaults = { ...(s.modelChatDefaults || {}) };
  delete defaults[m.file];
  settings.update({ models, modelChatDefaults: defaults, ...(s.lastModel === m.file ? { lastModel: '' } : {}) });
  return moved;
}

/** What the self-test asked to show (it never opens File Explorer on the user's screen). */
const revealed = [];

/** Shows the model's file in Windows' File Explorer. */
function reveal(file, list, shell) {
  const f = known(file, list).file;
  if (process.env.LMZH_SELFTEST) revealed.push(f);
  else shell.showItemInFolder(f);
  return true;
}

/** Chat defaults per model: { [file]: settings }. */
function chatDefaults() {
  const all = settings.get().modelChatDefaults;
  return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
}

/** Saves (or with null, forgets) one model's chat defaults; only for a listed model. */
function setChatDefaults(file, value, list) {
  const m = known(file, list);
  const all = { ...chatDefaults() };
  if (value === null) delete all[m.file];
  else all[m.file] = cleanSettings(value);
  settings.update({ modelChatDefaults: all });
  return all;
}

module.exports = { hfLink, trash, reveal, revealed, chatDefaults, setChatDefaults, known };
