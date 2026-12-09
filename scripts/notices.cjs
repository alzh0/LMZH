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
];
for (const [title, file] of parts) {
  out.push(line, title, line, fs.readFileSync(path.join(root, 'licenses', file), 'utf8').trim(), '');
}
out.push(line, 'Electron and Chromium', line,
  'Electron (MIT) and Chromium ship their own license files next to LMZH.exe in the installed app:',
  'LICENSE.electron.txt and LICENSES.chromium.html (Chromium\'s parts include FFmpeg under LGPL-2.1,',
  'as the separate file ffmpeg.dll).', '');

fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.txt'), out.join('\n'));
console.log(`THIRD_PARTY_NOTICES.txt: ${shipped.length} npm packages + ${parts.length} other parts`);
