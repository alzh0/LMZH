// HARD RULE: LMZH never reaches the
// internet unless the user has turned on the Internet access setting. With it off, only
// the app's own files and this PC (127.0.0.1 / localhost) are allowed. Never widen this
// list, never add an exception, and never route a request around it.

const APP_SCHEMES = new Set(['app:', 'devtools:', 'data:', 'blob:', 'about:']);
const WEB_SCHEMES = new Set(['http:', 'https:', 'ws:', 'wss:']);
const THIS_PC = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** True when a request to `url` may go ahead. `internetOn` is the user's setting. */
function isAllowedUrl(url, internetOn) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (APP_SCHEMES.has(u.protocol)) return true;
  if (!WEB_SCHEMES.has(u.protocol)) return false; // file:, ftp:, anything else
  if (THIS_PC.has(u.hostname.toLowerCase())) return true;
  return internetOn === true;
}

module.exports = { isAllowedUrl };
