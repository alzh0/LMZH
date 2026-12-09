// The skill and tool scanner: NVIDIA SkillSpector (Apache 2.0), shipped with LMZH in bin/skillspector
// with its own copy of Python. Every skill and every tool server the user adds is scanned first, on
// this PC and fully offline: its AI analysis is not used (--no-llm), and its online vulnerability
// lookup (OSV) cannot connect: every proxy setting points at a closed local port and name lookups
// for anything but this PC fail inside the scanner's Python. On by default; turning
// it off asks first ("You are about to disable NVIDIA skill scanner. Are you sure?").
const { dialog } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const settings = require('./settings.cjs');
const paths = require('./paths.cjs');

const SCAN_LIMIT_MS = 120000;
const home = () => path.join(paths.binDir(), 'skillspector');
// Its own Python: python.exe on Windows, bin/python3 on Linux.
const pythonExe = () => (process.platform === 'win32' ? path.join(home(), 'python', 'python.exe') : path.join(home(), 'python', 'bin', 'python3'));

function installed() { return fs.existsSync(pythonExe()) && fs.existsSync(path.join(home(), 'lib', 'skillspector')); }
function on() { return settings.get().scanner?.on !== false; }
function status() { return { on: on(), installed: installed() }; }

/** Turning the scanner off asks first; turning it on is immediate. */
async function set(win, want) {
  if (want === true) { settings.update({ scanner: { on: true } }); return status(); }
  const opts = {
    type: 'warning', title: 'Skill scanner', message: 'You are about to disable NVIDIA skill scanner. Are you sure?',
    detail: 'Skills and tools you add from now on will not be checked for unsafe instructions or code.',
    buttons: ['Cancel', 'Disable'], defaultId: 0, cancelId: 0, noLink: true,
  };
  const r = process.env.LMZH_SELFTEST && answerForTest ? { response: answerForTest(opts) } : await dialog.showMessageBox(win, opts);
  if (r.response === 1) settings.update({ scanner: { on: false } });
  return status();
}
let answerForTest = null; // the self-test answers the question itself (only while it runs)

// Runs the scanner with the network cut off: only this PC's own names resolve.
const OFFLINE_CODE = [
  'import socket, sys',
  '_g = socket.getaddrinfo',
  'def _local(h, *a, **k):',
  "    if str(h) not in ('127.0.0.1', 'localhost', '::1'): raise OSError('LMZH: offline')",
  '    return _g(h, *a, **k)',
  'socket.getaddrinfo = _local',
  '_c, _cx = socket.socket.connect, socket.socket.connect_ex',
  'def _host(a): return str(a[0] if isinstance(a, tuple) else a)',
  'def _conn(self, a):',
  "    if _host(a) not in ('127.0.0.1', 'localhost', '::1'): raise OSError('LMZH: offline')",
  '    return _c(self, a)',
  'def _connx(self, a):',
  "    if _host(a) not in ('127.0.0.1', 'localhost', '::1'): raise OSError('LMZH: offline')",
  '    return _cx(self, a)',
  'socket.socket.connect, socket.socket.connect_ex = _conn, _connx',
  "sys.argv = ['skillspector', 'scan', sys.argv[1], '--no-llm', '--format', 'json']",
  'from skillspector.cli_entry import app',
  'app()',
].join(String.fromCharCode(10));
const DEAD_PROXY = 'http://127.0.0.1:9'; // a closed local port: any request through a proxy fails at once

/**
 * Scans a folder. Returns null when the scanner is off, a "could not check" result when it is
 * missing (so the user is asked, never silently skipped), else
 * { verdict: 'SAFE' | 'CAUTION' | 'DO_NOT_INSTALL', score, severity, issues: [{ severity, category, pattern, file, line, finding }] }.
 */
function scan(dir) {
  if (!on()) return Promise.resolve(null);
  if (!installed()) {
    return Promise.resolve({ verdict: 'CAUTION', score: 0, severity: 'UNKNOWN', failed: true, issues: [],
      error: 'Not checked: the NVIDIA skill scanner is missing from this copy of LMZH.' });
  }
  const env = {
    ...process.env, PYTHONNOUSERSITE: '1', PYTHONIOENCODING: 'utf-8', NO_COLOR: '1',
    LANGCHAIN_TRACING_V2: 'false', LANGSMITH_TRACING: 'false',
    HTTPS_PROXY: DEAD_PROXY, HTTP_PROXY: DEAD_PROXY, ALL_PROXY: DEAD_PROXY,
    https_proxy: DEAD_PROXY, http_proxy: DEAD_PROXY, all_proxy: DEAD_PROXY, NO_PROXY: '', no_proxy: '',
    SKILLSPECTOR_OSV_TIMEOUT: '2',
    // Linux: the scanner's libraries (Windows finds them through python313._pth, which ignores this).
    PYTHONPATH: path.join(home(), 'lib'),
  };
  return new Promise((resolve) => {
    // -P and the scanner's own folder as the working folder: a file in a shared folder (such as the
    // temp folder) can never be imported in place of a module.
    execFile(pythonExe(), ['-P', '-c', OFFLINE_CODE, dir], { cwd: home(), env, windowsHide: true, timeout: SCAN_LIMIT_MS, maxBuffer: 32 * 1024 * 1024 },
      (err, out) => {
        let d;
        try { d = JSON.parse(String(out)); } catch {
          resolve({ verdict: 'CAUTION', score: 0, severity: 'UNKNOWN', failed: true, issues: [],
            error: `The scanner could not check it${err ? `: ${String(err.message).split('\n')[0].slice(0, 200)}` : '.'}` });
          return;
        }
        const r = d.risk_assessment || {};
        resolve({
          verdict: ['SAFE', 'CAUTION', 'DO_NOT_INSTALL'].includes(r.recommendation) ? r.recommendation : 'CAUTION',
          score: Number(r.score) || 0, severity: String(r.severity || ''),
          issues: (d.issues || []).slice(0, 20).map((i) => ({
            severity: String(i.severity || ''), category: String(i.category || ''), pattern: String(i.pattern || ''),
            file: String(i.location?.file || ''), line: Number(i.location?.start_line) || 0, finding: String(i.finding || '').slice(0, 200),
          })),
        });
      });
  });
}

/**
 * Asks the user what to do with a scan that found something: Add anyway or Cancel. Returns true to
 * go on. A clean scan (SAFE) needs no question.
 */
async function confirm(win, what, result) {
  if (!result || result.verdict === 'SAFE') return true;
  const lines = result.issues.slice(0, 6).map((i) => `• ${i.severity}: ${i.category}${i.pattern ? ` (${i.pattern})` : ''}${i.file ? ` in ${i.file}${i.line ? `:${i.line}` : ''}` : ''}`);
  const opts = {
    type: 'warning', title: 'Skill scanner',
    message: result.verdict === 'DO_NOT_INSTALL'
      ? `NVIDIA skill scanner advises against adding ${what}.`
      : `NVIDIA skill scanner found things to check in ${what}.`,
    detail: [result.error || `Risk score ${result.score} of 100.`, ...lines, '', 'Add it only if you trust where it came from.'].join('\n'),
    buttons: ['Cancel', 'Add anyway'], defaultId: 0, cancelId: 0, noLink: true,
  };
  const r = process.env.LMZH_SELFTEST && answerForTest ? { response: answerForTest(opts) }
    : await (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
  return r.response === 1;
}

module.exports = {
  status, set, scan, confirm, installed,
  setAnswerForTest: (fn) => { if (process.env.LMZH_SELFTEST) answerForTest = fn; },
};
