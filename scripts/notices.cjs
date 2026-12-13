// Writes THIRD_PARTY_NOTICES.txt: every library bundled into the app's window (the npm packages
// that ship, read from package-lock.json) with its license text, then the engines and other parts
// (from licenses/). Run: node scripts/notices.cjs. The installer copies the result into the app.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const LICENSE_FILES = /^(licen[cs]e|copying|notice)(\.|-|$)/i;

const out = [
  'THIRD-PARTY NOTICES FOR LMZH',
  '',
  "LMZH's own code is under the MIT license (see LICENSE). LMZH uses the parts below, each under",
  'its own license. LMZH is an independent project and is not affiliated with, or endorsed by,',
  'the makers of any of these parts, nor by any AI company or model maker.',
  'Models are not included: users bring their own, under each model\'s own license.',
  '',
];
const line = '='.repeat(78);

// 1. npm packages that ship (not dev-only), in the bundled window.
const shipped = Object.entries(lock.packages)
  .filter(([k, v]) => k && !v.dev && !v.optional)
  .map(([k, v]) => ({ dir: path.join(root, k), name: k.replace(/^.*node_modules\//, ''), version: v.version, license: v.license }))
  .sort((a, b) => a.name.localeCompare(b.name));
for (const p of shipped) {
  out.push(line, `${p.name} ${p.version} (${p.license || 'see below'})`, line);
  if (p.name === 'dompurify') out.push('Used under Apache-2.0 (DOMPurify offers MPL-2.0 or Apache-2.0).', '');
  const files = fs.existsSync(p.dir) ? fs.readdirSync(p.dir).filter((f) => LICENSE_FILES.test(f)) : [];
  if (!files.length) throw new Error(`No license file found for ${p.name}`);
  for (const f of files) out.push(fs.readFileSync(path.join(p.dir, f), 'utf8').trim(), '');
  // Libraries a package bundles inside itself (unpdf: Mozilla's pdf.js and its decoders), each with its license.
  const inner = path.join(p.dir, 'dist', 'licenses');
  if (fs.existsSync(inner)) {
    for (const f of fs.readdirSync(inner).sort()) out.push(`Included in ${p.name}: ${f.replace(/^LICENSE_/, '')}`, fs.readFileSync(path.join(inner, f), 'utf8').trim(), '');
  }
}

// 2. The engines and other parts, from licenses/.
const parts = [
  ['llama.cpp and ggml (the engine, build b13070)', 'llama.cpp-LICENSE.txt'],
  ['LLVM OpenMP runtime (libomp.dll, shipped with llama.cpp)', 'LLVM-OpenMP-LICENSE.txt'],
  ['Colibri v2.4.0 (the giant-model engine), Copyright 2026 Vincenzo Fornaro', 'colibri-LICENSE.txt'],
  ['NVIDIA CUDA runtime files', 'NVIDIA-CUDA-NOTICE.txt'],
  ['DM Sans (the reading font, bundled in the app)', 'DMSans-OFL.txt'],
  ['Qwen3.5 0.8B (the built-in helper AI model, GGUF by Unsloth), Copyright Alibaba Cloud (Qwen team)', 'qwen3.5-0.8b-LICENSE.txt'],
  ['Inter (the interface font, bundled in the app)', 'Inter-OFL.txt'],
  ['NVIDIA SkillSpector 2.13.8 (the skill and tool scanner), Copyright NVIDIA Corporation, from github.com/NVIDIA/skillspector', 'nvidia-skillspector-LICENSE.txt'],
  ['Python 3.13 (the runtime that runs the skill scanner, and LMZH\'s own Python for tools), Copyright Python Software Foundation', 'python-3.13-LICENSE.txt'],
  ['Windows build: Node.js 26.15.0 with npm (LMZH\'s own Node.js for tools), Copyright Node.js contributors and the projects it includes', 'nodejs-LICENSE.txt'],
  ['Windows build: uv 0.13.13 (LMZH\'s own installer for Python tools), MIT license, Copyright Astral Software Inc.', 'uv-LICENSE-MIT.txt'],
  ['Windows build: uv 0.13.13, also under the Apache License 2.0 (either license applies)', 'uv-LICENSE-APACHE.txt'],
  ['Linux build only: Python 3.13 standalone build and the OpenMP runtime', 'python-standalone-linux-NOTICE.txt'],
  ['Linux build only: Python 3.13 (standalone build), Copyright Python Software Foundation', 'python-3.13-linux-LICENSE.txt'],
  ['Linux build only: GCC runtime library libgomp (OpenMP), Copyright Free Software Foundation', 'gcc-runtime-libgomp-copyright.txt'],
  ['whisper.cpp build b5907 (speech to text; downloaded on request, not shipped in the installer), Copyright The ggml authors', 'whisper.cpp-LICENSE.txt'],
  ['Whisper "base" speech model (downloaded on request, never shipped), Copyright OpenAI, converted to GGML by the whisper.cpp project', 'openai-whisper-model-LICENSE.txt'],
  ['Linux build only: English (US) spelling dictionary, from SCOWL by Kevin Atkinson and others, as packaged by the Chromium project', 'hunspell-en_US-README.txt'],
];
for (const [title, file] of parts) {
  out.push(line, title, line, fs.readFileSync(path.join(root, 'licenses', file), 'utf8').trim(), '');
}
// The Python libraries the skill scanner uses (bin/skillspector/lib), each with its own license text.
const pyLib = path.join(root, 'bin', 'skillspector', 'lib');
let pyCount = 0;
if (!fs.existsSync(pyLib)) { console.error('bin/skillspector/lib is missing: the scanner libraries and their licenses cannot be listed. Run scripts/fetch-parts.cjs first.'); process.exit(1); }
{
  for (const d of fs.readdirSync(pyLib).filter((x) => x.endsWith('.dist-info')).sort()) {
    const dir = path.join(pyLib, d);
    const meta = fs.readFileSync(path.join(dir, 'METADATA'), 'utf8');
    const field = (k) => (meta.match(new RegExp(`^${k}: (.+)$`, 'm')) || [])[1] || '';
    if (field('Name').toLowerCase() === 'skillspector') continue; // listed above
    const lic = field('License-Expression') || field('License').slice(0, 80) || (meta.match(/Classifier: License :: .* :: (.+)$/m) || [])[1] || 'see below';
    const texts = [];
    // Folder entries carry their own type: no separate check of a path before it is read.
    const entries = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
    const look = (p) => { for (const e of entries(p)) { const fp = path.join(p, e.name); if (e.isDirectory()) look(fp); else if (/^(licen[cs]e|copying|notice|authors)/i.test(e.name)) texts.push(fs.readFileSync(fp, 'utf8').trim()); } };
    look(path.join(dir, 'licenses'));
    for (const e of entries(dir)) if (/^(licen[cs]e|copying|notice)/i.test(e.name) && e.isFile()) texts.push(fs.readFileSync(path.join(dir, e.name), 'utf8').trim());
    out.push(line, `${field('Name')} ${field('Version')} (${lic}), used by the skill scanner`, line, ...(texts.length ? texts : [`License: ${lic}`]), '');
    pyCount++;
  }
}
out.push(line, 'Engines downloaded on request', line,
  'The AMD (ROCm) and Intel Arc (SYCL) engines, and the NVIDIA (CUDA) engine on Linux, are not part of',
  'LMZH. When you choose to download one, LMZH fetches the official build from the llama.cpp project\'s',
  'GitHub release (https://github.com/ggml-org/llama.cpp/releases) and checks its checksum. Each comes',
  'with its own license files: llama.cpp under the MIT license, and the runtime libraries of AMD ROCm,',
  'Intel oneAPI or NVIDIA CUDA under their makers\' licenses, which you accept by downloading them.', '');
out.push(line, 'Images (beta): the picture engine and picture models, downloaded on request', line,
  'The picture engine is not part of LMZH. When you choose to download it, LMZH fetches the official build of',
  'stable-diffusion.cpp (https://github.com/leejet/stable-diffusion.cpp/releases, MIT license) and checks its',
  'checksum. It comes with its own license files: stable-diffusion.cpp and ggml (MIT), BoringSSL, CUTLASS, libwebp',
  'and libwebm, and for NVIDIA cards the CUDA runtime libraries under NVIDIA\'s license, which you accept by',
  'downloading them. Picture models, their text readers and VAEs, and the upscaler are never part of LMZH: Discover',
  'shows each file\'s license before you download it from Hugging Face. The 4x upscaler (4xNomos2_hq_mosr) is by',
  'Philip Hofmann, under the Creative Commons Attribution 4.0 license.', '');
out.push(line, 'Electron and Chromium', line,
  'Electron (MIT) and Chromium ship their own license files next to LMZH.exe in the installed app:',
  'LICENSE.electron.txt and LICENSES.chromium.html (Chromium\'s parts include FFmpeg under LGPL-2.1,',
  'as the separate file ffmpeg.dll).', '');

fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.txt'), out.join('\n'));
console.log(`THIRD_PARTY_NOTICES.txt: ${shipped.length} npm packages + ${parts.length} other parts + ${pyCount} Python libraries`);
