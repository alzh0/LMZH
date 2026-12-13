// The privacy promise, checked on every change (here and on GitHub): LMZH reaches nothing outside this
// PC unless the user turns on Internet access or asks for it, and it never collects usage data.
//
// This test fails when a change adds, without review:
//   - a new network call anywhere in the app (main process or window), or one in a new file;
//   - a web address on a site not in the approved list;
//   - a tracking, analytics, telemetry or crash-report package, or any new runtime dependency;
//   - a main-process download that does not check the Internet access setting first;
//   - a looser offline default, a looser window security policy, or a crash reporter.
// When it fails on purpose (a new feature that really needs the network): first make sure the feature is
// opt-in and off while Internet access is off, update the Privacy Policy (lmzh.app/privacy), then add the
// call or site to the lists below with a comment saying what it is for.
//
//   PRIVACY_SNAPSHOT=1 node scripts/privacy.guard.test.cjs   prints today's network calls per file
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

// Every network-capable call, per file. Counted, so a second call in an approved file also needs review.
const PATTERNS = {
  'net.fetch': /\bnet\.fetch\(/g,
  fetch: /(^|[^.\w])fetch\(/g,
  'node:http(s)': /require\(['"](node:)?https?['"]\)/g,
  'node:net/tls/dgram': /require\(['"](node:)?(net|tls|dgram)['"]\)/g,
  'node:dns': /require\(['"](node:)?dns['"]\)/g,
  openExternal: /\bopenExternal\(/g,
  'net.request': /\bnet\.request\(/g,
  WebSocket: /new WebSocket\(/g,
  XMLHttpRequest: /XMLHttpRequest/g,
  sendBeacon: /sendBeacon/g,
  EventSource: /new EventSource\(/g,
  downloadURL: /\.downloadURL\(/g,
};

// What each approved call is for. Outside sites are reached only while Internet access is on.
const APPROVED = {
  'electron/apiServer.cjs': { 'node:http(s)': 1 }, // the Local server, listening on this PC only
  // Settings › Help › Check for LMZH updates (LMZH's own GitHub releases), on a click only, Internet access on only.
  // Privacy Policy: "checking GitHub for new LMZH versions".
  'electron/appUpdate.cjs': { 'net.fetch': 1 },
  'electron/colibri.cjs': { 'node:net/tls/dgram': 1, fetch: 1 }, // a free port on 127.0.0.1; Colibri's own server on 127.0.0.1
  'electron/discover.cjs': { 'net.fetch': 2 }, // Hugging Face search and model downloads, Internet access on only
  'electron/docsearch.cjs': { fetch: 1 }, // document search: the embedding model's own engine on 127.0.0.1
  'electron/engine.cjs': { 'node:net/tls/dgram': 1, fetch: 2 }, // a free port; llama-server's health and slots on 127.0.0.1
  // Engine downloads and updates the user asks for (GitHub releases), and Check for updates (GitHub's release list, on a
  // click only), Internet access on only. Privacy Policy: "checking for and downloading engines and engine updates from GitHub".
  'electron/engines.cjs': { 'net.fetch': 2 },
  'electron/helper.cjs': { 'node:net/tls/dgram': 1, fetch: 2 }, // the helper AI's own server on 127.0.0.1
  'electron/imageEngine.cjs': { 'node:net/tls/dgram': 1, fetch: 1 }, // a free port; the picture engine's own server on 127.0.0.1 (Images)
  'electron/hub.cjs': { 'net.fetch': 1, openExternal: 1 }, // the skills Hub (GitHub), Internet access on only; its share page in the browser
  'electron/nodeguard.cjs': { 'node:net/tls/dgram': 2, 'node:dns': 1 }, // the offline lock on Node's own connections (it refuses, never connects)
  'electron/privacy.cjs': { 'node:dns': 1 }, // names the privacy panel's connections, only while Internet access is on
  'electron/report.cjs': { openExternal: 2 }, // Report a problem: the user's own browser (GitHub) or email app, on their click
  'src/chat/autoTitle.ts': { fetch: 1 }, // the chat title, from the model on 127.0.0.1
  'src/chat/stream.ts': { fetch: 1 }, // the chat itself, from the model on 127.0.0.1
};

// Sites the app may name. 127.0.0.1 and localhost are this PC; example.com is placeholder text only.
const APPROVED_HOSTS = new Set([
  '127.0.0.1', 'localhost', 'example.com',
  'huggingface.co', // Discover (search and downloads)
  'github.com', // engine downloads from llama.cpp's releases, Report a problem, the Hub's share page
  'api.github.com', // Settings › Models › Engines › Check for updates: llama.cpp's release list with each file's sha256 (on a click only)
  'raw.githubusercontent.com', // the skills Hub's files
  // XML namespace names written inside each picture's AI-generated mark (Images); names only, never connected to.
  'cv.iptc.org', 'iptc.org', 'www.w3.org', 'purl.org',
]);

// Main-process files that may reach outside this PC: each must check the Internet access setting itself
// (on top of the session's offline lock).
const OUTSIDE = ['electron/appUpdate.cjs', 'electron/discover.cjs', 'electron/engines.cjs', 'electron/hub.cjs', 'electron/privacy.cjs'];

// Runtime dependencies (shipped inside the app). A new one is reviewed for network use and licence first.
// Reviewed for network use: fflate (unzips Office files in memory), unpdf (pdf.js text reading from bytes given to it,
// never a URL), quickjs-emscripten-core and its WebAssembly build (the code runner's sandbox, loaded from LMZH's own files).
const RUNTIME_DEPS = ['@jitl/quickjs-ffi-types', '@jitl/quickjs-wasmfile-release-sync', 'dompurify', 'fflate', 'marked', 'quickjs-emscripten-core', 'react', 'react-dom', 'unpdf'];

// Words that name tracking, analytics, telemetry or crash-report packages (matched against each part of a
// package name, so "has-tostringtag" is not "gtag").
const TRACKING = new Set(['sentry', 'posthog', 'mixpanel', 'segment', 'amplitude', 'analytics', 'telemetry', 'bugsnag', 'rollbar',
  'datadog', 'newrelic', 'applicationinsights', 'appcenter', 'logrocket', 'hotjar', 'fullstory', 'gtag', 'firebase', 'crashlytics',
  'raygun', 'trackjs', 'honeybadger', 'tracking', 'tracker', 'plausible', 'matomo', 'umami', 'countly', 'heap', 'appinsights',
  'opentelemetry', 'otel', 'statsig', 'launchdarkly', 'optimizely', 'clarity', 'smartlook', 'pendo', 'intercom']);

function appFiles() {
  const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  // The self-tests only run on the developer's PC (they are not in the public repository).
  return [...walk('electron'), ...walk('src')].filter((f) => /\.(cjs|js|mjs|ts|tsx|html)$/.test(f) && !/selftest/.test(f));
}
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function snapshot() {
  const out = {};
  for (const f of appFiles()) {
    const text = read(f);
    for (const [name, re] of Object.entries(PATTERNS)) {
      const n = (text.match(re) || []).length;
      if (n) (out[f] = out[f] || {})[name] = n;
    }
  }
  return out;
}

if (process.env.PRIVACY_SNAPSHOT) { console.log(JSON.stringify(snapshot(), null, 2)); return; }

test('no new network call without review', () => {
  const now = snapshot();
  const problems = [];
  for (const [f, calls] of Object.entries(now)) {
    for (const [name, n] of Object.entries(calls)) {
      const ok = APPROVED[f]?.[name] || 0;
      if (n > ok) problems.push(`${f}: ${n} × ${name} (approved: ${ok})`);
    }
  }
  assert.deepStrictEqual(problems, [], 'New network calls: review them against the Privacy Policy (see the top of this file).');
});

test('web addresses only on approved sites', () => {
  const bad = [];
  for (const f of appFiles()) {
    for (const [, host] of read(f).matchAll(/\b(?:https?|wss?):\/\/([A-Za-z0-9.-]+)/g)) {
      if (!APPROVED_HOSTS.has(host.toLowerCase())) bad.push(`${f}: ${host}`);
    }
  }
  assert.deepStrictEqual(bad, [], 'New sites: review them against the Privacy Policy (see the top of this file).');
});

test('every main-process call outside this PC checks the Internet access setting', () => {
  for (const f of OUTSIDE) assert.match(read(f), /internetAccess\(\)/, `${f} must check settings.internetAccess() before going online`);
  // A file reaching outside that is not on that list.
  for (const f of Object.keys(snapshot())) {
    if (!f.startsWith('electron/') || f === 'electron/nodeguard.cjs') continue; // the guard itself connects nowhere
    if (/\bnet\.fetch\(/.test(read(f)) || /require\(['"](node:)?dns['"]\)/.test(read(f))) assert.ok(OUTSIDE.includes(f), `${f} reaches outside: add it to OUTSIDE after review`);
  }
});

test('no tracking, analytics or crash-report packages, and no new runtime dependency', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual(Object.keys(pkg.dependencies || {}).sort(), RUNTIME_DEPS, 'Runtime dependencies changed: review the new one for network use first.');
  const lock = JSON.parse(read('package-lock.json'));
  const names = Object.keys(lock.packages || {}).map((k) => k.replace(/^.*node_modules\//, '')).filter(Boolean);
  const bad = names.filter((n) => n.toLowerCase().split(/[@/._-]+/).some((part) => TRACKING.has(part)));
  assert.deepStrictEqual(bad, [], 'A tracking or telemetry package is in the lockfile.');
});

test('no crash reporter, beacons or analytics code in the app', () => {
  for (const f of appFiles()) {
    const text = read(f);
    assert.doesNotMatch(text, /\bcrashReporter\b/, `${f}: Electron's crash reporter sends reports to a server`);
    assert.doesNotMatch(text, /\b(gtag|ga)\(\s*['"](config|send|event)/, `${f}: analytics call`);
  }
});

test('offline by default, and the window may only talk to this PC', () => {
  const settings = read('electron/settings.cjs');
  assert.match(settings, /internetAccess/, 'the setting exists');
  assert.doesNotMatch(settings, /internetAccess:\s*true/, 'Internet access must default to off');
  const html = read('src/index.html');
  const csp = (html.match(/Content-Security-Policy"\s+content="([^"]+)"/) || [])[1] || '';
  assert.ok(csp, 'the window has a Content-Security-Policy');
  const connect = (csp.match(/connect-src ([^;]+)/) || [])[1] || '';
  assert.deepStrictEqual(connect.trim().split(/\s+/).sort(), ["'self'", 'http://127.0.0.1:*', 'http://localhost:*'].sort(), 'connect-src: this PC only');
  assert.match(csp, /default-src 'self'/);
  assert.doesNotMatch(csp, /https?:\/\/(?!127\.0\.0\.1|localhost)/, 'no outside site in the policy');
});

test('the offline lock on Node.js connections is installed at start, before anything else connects', () => {
  const main = read('electron/main.cjs');
  const at = main.indexOf("require('./nodeguard.cjs').install(");
  assert.ok(at > 0, 'main.cjs installs electron/nodeguard.cjs');
  assert.ok(at < main.indexOf('app.setPath('), 'installed near the top, before the app starts');
  assert.match(main.slice(at, at + 200), /settings\.internetAccess\(\)/, 'it follows the Internet access setting');
});

test('the offline lock allows only this PC while Internet access is off', () => {
  const { isAllowedUrl } = require('../electron/netguard.cjs');
  for (const u of ['https://huggingface.co/api/models', 'https://github.com/', 'http://example.com/', 'wss://example.com/', 'http://10.0.0.1/', 'file:///C:/x']) {
    assert.strictEqual(isAllowedUrl(u, false), false, u);
  }
  for (const u of ['http://127.0.0.1:8080/v1', 'http://localhost:3000/', 'app://lmzh/index.html']) assert.strictEqual(isAllowedUrl(u, false), true, u);
});
