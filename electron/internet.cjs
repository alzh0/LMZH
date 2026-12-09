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

let firewallNote = ''; // what happened to the Windows rules at the last change (shown in Privacy)
let generation = 0; // every request counts; a newer one (a later click) always wins

/** Asks for the change; resolves to the setting as it now is. */
async function request(win, on) {
  const firewall = require('./firewall.cjs');
  const mine = ++generation;
  const before = settings.internetAccess();
  if (on === true && !before) {
    if (!(await ownerConfirms(win))) return settings.internetAccess();
    if (mine !== generation) return settings.internetAccess(); // turned off again while the warning was open
    // Offline mode enforced by Windows: its rules come off first (Windows asks). If Windows says
    // no, Internet access stays off, since the rules would block LMZH's own downloads anyway; the
    // same when Windows cannot be read to check that no rule is left.
    if (firewall.available() && !process.env.LMZH_SELFTEST) {
      const r = await firewall.apply(false);
      if (!r.ok && (await firewall.status()).rules !== 0) {
        firewallNote = r.declined ? 'Internet access stayed off: Windows was not allowed to lift its block.' : r.error;
        return settings.internetAccess();
      }
    }
    // Turned off again while Windows was asking: the later click wins.
    if (mine !== generation) return settings.internetAccess();
    firewallNote = '';
    settings.setInternetAccess(true);
    await session.defaultSession.setProxy({ mode: 'system' }).catch(() => {}); // the PC's proxy settings again
  } else if (on !== true) {
    settings.setInternetAccess(false);
    session.defaultSession.setProxy({ mode: 'direct' }).catch(() => {}); // no proxy discovery while offline
    // Connections already open (kept for reuse after a search or download) close now too, so
    // nothing stays connected to another computer once it is off.
    session.defaultSession.closeAllConnections().catch(() => {});
    // Tool servers stop at once (only those chosen to "Run while offline" start again), before
    // Windows' prompt, which can take a while.
    if (before) { try { require('./mcp.cjs').restartRunning(); } catch { /* none running */ } }
    // Then Windows' own block goes on for every program LMZH runs (Windows asks). If it says no,
    // LMZH's own lock still applies; Privacy shows that Windows does not enforce it.
    if (firewall.available() && !process.env.LMZH_SELFTEST) {
      const r = await firewall.apply(true);
      firewallNote = r.ok ? '' : r.declined ? 'Offline, but not enforced by Windows: its prompt was declined.' : r.error;
    }
  }
  const now = settings.internetAccess();
  require('./privacy.cjs').internetChanged(now);
  broadcast(now);
  // Turned on: tool servers start again without the offline settings (turning off restarted them above).
  if (now && !before) { try { require('./mcp.cjs').restartRunning(); } catch { /* none running */ } }
  return now;
}

module.exports = {
  request,
  status: () => settings.internetAccess(),
  firewallNote: () => firewallNote,
  setAnswerForTest: (fn) => { if (process.env.LMZH_SELFTEST) answerForTest = fn; },
  WARNING,
};
