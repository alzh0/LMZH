// Settings › Help › Check for LMZH updates: only when the user clicks, and only while Internet access is on.
// Reads the release list of LMZH's own GitHub repository (alzh0/LMZH) and says whether a newer version
// exists, with its notes and the download link to copy. Nothing is downloaded or installed here, and no
// browser is opened. "Stable" looks at full releases only; "Beta" also at pre-releases. Drafts are never used.
const settings = require('./settings.cjs');

const API = 'https://api.github.com/repos/alzh0/LMZH/releases?per_page=20';
const REPO_PAGE = 'https://github.com/alzh0/LMZH/releases';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_NOTES = 20000;

/** "0.2.1", "v0.3.0-beta.1" -> [0, 2, 1, pre] with pre = Infinity for a full release (so it sorts after its betas). */
function parse(v) {
  const m = String(v || '').trim().match(/^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:-([0-9A-Za-z.-]{1,40}))?$/);
  if (!m) return null;
  const pre = m[4] ? Number((m[4].match(/(\d+)$/) || [0, 0])[1]) : Infinity;
  return [Number(m[1]), Number(m[2]), Number(m[3]), pre];
}
/** -1, 0 or 1, comparing two versions (unknown versions are the oldest). */
function compare(a, b) {
  const x = parse(a); const y = parse(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

const channel = () => ((settings.get().appUpdates || {}).channel === 'beta' ? 'beta' : 'stable');
function setChannel(v) { settings.update({ appUpdates: { ...(settings.get().appUpdates || {}), channel: v === 'beta' ? 'beta' : 'stable' } }); return { channel: channel() }; }

/** Notes as plain text: control characters and HTML tags out, cut to a sensible length. */
function cleanNotes(body) {
  const t = String(body || '').replace(/[^\P{C}\n\t]/gu, '').replace(/<\/?[A-Za-z][^<>]{0,200}>/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > MAX_NOTES ? `${t.slice(0, MAX_NOTES)}\n…` : t;
}

/** The newest release for the channel among GitHub's list (null when none). */
function pick(list, ch) {
  return (Array.isArray(list) ? list : [])
    .filter((r) => r && !r.draft && parse(r.tag_name) && (ch === 'beta' || !r.prerelease))
    .sort((a, b) => compare(b.tag_name, a.tag_name))[0] || null;
}

/**
 * Asks GitHub for LMZH's releases. Returns { current, latest, newer, beta, published, notes, link }; the link
 * is only ever the release's page on github.com/alzh0/LMZH (built here, never taken from the answer).
 */
async function check(current = require('../package.json').version) {
  if (!settings.internetAccess()) throw new Error('Internet access is off. Turn it on in Settings › Privacy to check for LMZH updates.');
  const { net } = require('electron');
  const r = await net.fetch(API, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (r.status === 403 || r.status === 429) throw new Error('GitHub asked LMZH to wait (too many checks from this address). Try again in an hour.');
  if (!r.ok || !r.body) throw new Error(`GitHub answered ${r.status}.`);
  const reader = r.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > MAX_BYTES) { reader.cancel().catch(() => {}); throw new Error('GitHub\'s answer was far bigger than expected, so it was not used.'); }
    parts.push(Buffer.from(value));
  }
  let list;
  try { list = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Error('GitHub\'s answer could not be read.'); }
  const ch = channel();
  const rel = pick(list, ch);
  if (!rel) return { current, latest: '', newer: false, beta: false, published: '', notes: '', link: '', channel: ch };
  const tag = String(rel.tag_name).trim();
  return {
    current, latest: tag.replace(/^v/, ''), newer: compare(tag, current) > 0, beta: !!rel.prerelease, channel: ch,
    published: String(rel.published_at || '').slice(0, 10), notes: cleanNotes(rel.body),
    link: `${REPO_PAGE}/tag/${encodeURIComponent(tag)}`,
  };
}

/** True only for one of LMZH's own release pages (the one kind of link Help copies). */
const isReleaseLink = (l) => /^https:\/\/github\.com\/alzh0\/LMZH\/releases\/tag\/[\w.%-]{1,60}$/.test(String(l || ''));

module.exports = { isReleaseLink, check, channel, setChannel, parse, compare, pick, cleanNotes, API };
