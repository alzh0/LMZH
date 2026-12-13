// Speech to text (Settings › General › Speech to text; the microphone button in the message box appears
// once the engine and model are downloaded). The window records 16 kHz mono sound only while the button is
// held on, and sends it here as a WAV; whisper.cpp's own program turns it into text on this PC, from a
// temporary file deleted right after. It never goes online (whisper-cli has no network code, and the
// Windows Firewall rules cover LMZH's engines folder). The microphone is allowed only for LMZH's own window
// and only for a few seconds after the user pressed the button (`arm`).
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const engines = require('./engines.cjs');

const MAX_WAV = 32 * 1024 * 1024; // about 17 minutes of 16 kHz mono sound
const RUN_LIMIT_MS = 180000;
const ARM_MS = 8000; // how long after a press the window may open the microphone
let armedUntil = 0;
let running = null; // the whisper-cli process while it works

const status = () => ({ ...engines.speechStatus(), ready: !!(engines.speechProgram() && engines.speechModel()) });

/** The user pressed the microphone button: the window may open the microphone for a moment. */
function arm() { if (status().ready) armedUntil = Date.now() + ARM_MS; return armedUntil > Date.now(); }
const fromApp = (url) => /^app:\/\/lmzh\//.test(String(url || ''));
/** Permission requests: only the microphone, only sound, only for LMZH's own page, only right after a press. */
function micAllowed(perm, details, wc) {
  const types = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
  return perm === 'media' && types.length > 0 && types.every((t) => t === 'audio') && Date.now() < armedUntil
    && fromApp(details?.requestingUrl) && fromApp(wc && wc.getURL && wc.getURL());
}
/** Permission checks Chromium makes before a request (same rules). */
function micCheck(perm, origin, details) {
  return perm === 'media' && details?.mediaType === 'audio' && Date.now() < armedUntil && /^app:\/\/lmzh$/.test(String(origin || '').replace(/\/$/, ''));
}

/** True for a 16-bit PCM WAV file's header ("RIFF....WAVEfmt "), which is all LMZH sends. */
function isWav(b) {
  return b.length > 44 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE' && b.toString('ascii', 12, 16) === 'fmt ';
}

/** Whisper's text without its markers for silence or sounds ("[BLANK_AUDIO]", "(music)"). */
function cleanText(out) {
  return String(out).split(/\r?\n/).map((l) => l.replace(/\[[^\]]{1,40}\]|\((?:music|applause|laughter|silence|inaudible)\)/gi, '').trim())
    .filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
}

/** Turns a recording (WAV bytes) into text with whisper.cpp; `lang` is "auto" or a two-letter code. */
async function transcribe(bytes, lang = 'auto') {
  const program = engines.speechProgram();
  const model = engines.speechModel();
  if (!program || !model) throw new Error('Speech to text is not set up: download it in Settings › General › Speech to text.');
  const b = Buffer.from(bytes || []);
  if (b.length > MAX_WAV) throw new Error('The recording is too long (about 15 minutes at most).');
  if (!isWav(b)) throw new Error('The recording was not a sound file LMZH can read.');
  if (running) throw new Error('Still turning the last recording into text.');
  const language = /^(auto|[a-z]{2})$/.test(String(lang)) ? String(lang) : 'auto';
  // The recording goes in a private folder of its own (made by mkdtemp, this user only), never straight into the
  // shared temp folder, where another program could guess or swap the name.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-speech-'));
  const file = path.join(dir, 'recording.wav');
  fs.writeFileSync(file, b, { mode: 0o600, flag: 'wx' });
  const threads = String(Math.max(1, Math.min(8, os.cpus().length - 1)));
  try {
    const out = await new Promise((resolve, reject) => {
      running = execFile(program, ['-m', model, '-f', file, '-l', language, '-t', threads, '-nt', '-np'],
        { windowsHide: true, timeout: RUN_LIMIT_MS, maxBuffer: 8 * 1024 * 1024, cwd: path.dirname(program), env: engines.childEnv(engines.offlineEnv()) },
        (err, stdout) => (err ? reject(new Error(err.killed ? 'Turning the recording into text took too long.' : 'Speech to text failed.')) : resolve(stdout)));
    });
    return { text: cleanText(out) };
  } finally {
    running = null;
    // The recording of the user's voice: wiped, not just removed.
    try { require('./wipe.cjs').wipeFile(file); } catch { fs.rmSync(file, { force: true }); }
    try { fs.rmdirSync(dir); } catch { /* not empty: removed with the next recording's clean-up */ }
  }
}

function stop() { if (running) { try { running.kill(); } catch { /* gone */ } running = null; } }

module.exports = { status, arm, micAllowed, micCheck, isWav, cleanText, transcribe, stop, download: (w) => engines.speechDownload(w), remove: () => engines.speechRemove() };
