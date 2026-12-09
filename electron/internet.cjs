// HARD RULE: the Internet access
// switch. Off by default. Turning it ON always needs the user's confirm in a warning the
// app itself shows (a Windows dialog the window cannot click for them); turning it OFF is
// immediate, and the offline guard (netguard.cjs) blocks again from the next request.
// Never turn it on from anywhere else, and never skip the warning.
const { BrowserWindow, dialog, session } = require('electron');
const settings = require('./settings.cjs');

const WARNING = {
  type: 'warning',
  title: 'Internet access',
  message: 'Turn on Internet access?',
  detail: 'LMZH will be able to connect to the internet.\n\n'
    + 'Right now it is fully offline: every connection outside this PC is blocked. With Internet '
    + 'access on, that block is lifted. Your models and chats stay on this PC.\n\n'
    + 'You can turn it off again at any time, and the block comes back at once.',
  buttons: ['Cancel', 'Turn on'],
  defaultId: 0,
  cancelId: 0,
  noLink: true,
};

// The self-test answers the warning itself (it cannot click a Windows dialog). Only while
// the self-test runs; a normal start can never set it.
let answerForTest = null;

async function ownerConfirms(win) {
  if (process.env.LMZH_SELFTEST && answerForTest) return answerForTest(WARNING) === 'Turn on';
  const r = win ? await dialog.showMessageBox(win, WARNING) : await dialog.showMessageBox(WARNING);
  return r.response === 1;
}

function broadcast(on) {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('internet:update', on);
}

/** Asks for the change; resolves to the setting as it now is. */
async function request(win, on) {
  if (on === true && !settings.internetAccess()) {
    if (!(await ownerConfirms(win))) return settings.internetAccess();
    settings.setInternetAccess(true);
  } else if (on !== true) {
    settings.setInternetAccess(false);
    // Connections already open (kept for reuse after a search or download) close now too, so
    // nothing stays connected to another computer once it is off.
    session.defaultSession.closeAllConnections().catch(() => {});
  }
  const now = settings.internetAccess();
  broadcast(now);
  return now;
}

module.exports = {
  request,
  status: () => settings.internetAccess(),
  setAnswerForTest: (fn) => { if (process.env.LMZH_SELFTEST) answerForTest = fn; },
  WARNING,
};
