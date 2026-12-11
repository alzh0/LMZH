// Fetches every part an installer bundles, from its official source, and checks each against a fixed
// SHA-256: the llama.cpp engines, Colibri, Python with NVIDIA SkillSpector (the skill scanner) and the
// helper AI model. Used by the automatic builds (.github/workflows/build.yml) and to set up a new PC.
// Downloads are kept in tools/downloads/parts and not fetched again.
// Run:  node scripts/fetch-parts.cjs win-x64 | win-arm64
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const cache = path.join(root, 'tools', 'downloads', 'parts');
const LLAMA = 'https://github.com/ggml-org/llama.cpp/releases/download/b13070';
const COLIBRI = 'https://github.com/JustVugg/colibri/releases/download/v2.4.0';

const PARTS = {
  llamaCuda: [`${LLAMA}/llama-b13070-bin-win-cuda-13.5-x64.zip`, '6fc92b7ddaaaa391b8db24b631a6c9772516ea6086ba732440f488e9f20c6deb'],
  cudart: [`${LLAMA}/cudart-llama-bin-win-cuda-13.5-x64.zip`, 'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba'],
  vulkanX64: [`${LLAMA}/llama-b13070-bin-win-vulkan-x64.zip`, '7bc6f9d767629cdd1a30917bf3bcb01de9509b59e3d13f714410f1eff87068f7'],
  cpuX64: [`${LLAMA}/llama-b13070-bin-win-cpu-x64.zip`, 'e8d11c4aa52db98957a50bcae9bcfd9599252d333ac5c0e0259b2810927c2bab'],
  vulkanArm: [`${LLAMA}/llama-b13070-bin-win-vulkan-arm64.zip`, '8e37a315c2dbb618a7415dc52d72f4a016fba074ca90af57ec10b6952f43798d'],
  cpuArm: [`${LLAMA}/llama-b13070-bin-win-cpu-arm64.zip`, '97c7d1277f985f99231ce11242a5ca0d5e771c3a3a7c22f9618ab18f94d3c39e'],
  colibri: [`${COLIBRI}/colibri-v2.4.0-windows-x86_64.zip`, '7ca472458bb8770c10f3cc6aebda528a9af97e92fc5dcce2c547a831612a5bd0'],
  colibriCuda: [`${COLIBRI}/colibri-v2.4.0-windows-x86_64-cuda.zip`, '1bb0f3ace32143b065bd07184d8a32d958c401c075325916d49ba791053454b3'],
  python: ['https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip', '9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38'],
  helper: ['https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf', 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517'],
  // LMZH's own Node.js and uv for tool servers (scripts/runtimes.cjs checks the same values again).
  node: ['https://nodejs.org/dist/v26.15.0/node-v26.15.0-win-x64.zip', '879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53'],
  uv: ['https://github.com/astral-sh/uv/releases/download/0.13.13/uv-x86_64-pc-windows-msvc.zip', 'b656d0fee47bfac6d2656743c74131b248aaadcfa7359fa0b0c05b07d8ed576a'],
};

/** LMZH's own Node.js, Python and uv for tools (bin/node, bin/python, bin/uv), made by scripts/runtimes.cjs. */
async function runtimes() {
  if (['node/node.exe', 'python/python.exe', 'uv/uv.exe'].every((f) => fs.existsSync(path.join(root, 'bin', f)))) return;
  const place = (file, rel) => {
    const to = path.join(root, 'tools', 'dl', rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to)) fs.copyFileSync(file, to);
  };
  place(await get('node'), path.join('node-v26.15.0', 'node-v26.15.0-win-x64.zip'));
  place(await get('uv'), path.join('uv-0.13.13', 'uv-x86_64-pc-windows-msvc.zip'));
  execFileSync(process.execPath, [path.join(__dirname, 'runtimes.cjs')], { stdio: 'inherit' });
}

const sha256 = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

/** Downloads one part (once) and checks it. */
async function get(name) {
  const [url, want] = PARTS[name];
  const file = path.join(cache, decodeURIComponent(url.split('/').pop()));
  if (fs.existsSync(file) && (await sha256(file)) === want) return file;
  fs.mkdirSync(cache, { recursive: true });
  console.log(`download ${url}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  // Checked against the fixed SHA-256 before anything is written: only the expected bytes reach the disk.
  const body = Buffer.from(await r.arrayBuffer());
  const got = crypto.createHash('sha256').update(body).digest('hex');
  if (got !== want) throw new Error(`${name}: checksum ${got}, expected ${want}`);
  fs.writeFileSync(`${file}.part`, body);
  fs.renameSync(`${file}.part`, file);
  return file;
}

function unzip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  // Windows' own tar (System32) reads zip files. Not PowerShell's Expand-Archive: started from PowerShell 7
  // (as on GitHub's computers), Windows PowerShell picks up 7's Archive module and fails.
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-xf', zip, '-C', dest], { stdio: 'inherit' });
}

/** The skill scanner: Python's embeddable package and SkillSpector with its pinned libraries. */
async function skillspector() {
  const home = path.join(root, 'bin', 'skillspector');
  if (fs.existsSync(path.join(home, 'lib', 'skillspector'))) return;
  unzip(await get('python'), path.join(home, 'python'));
  fs.writeFileSync(path.join(home, 'python', 'python313._pth'), 'python313.zip\r\n.\r\n..\\lib\r\nimport site\r\n');
  const reqs = path.join(root, 'scripts', 'skillspector-reqs.txt'); // the same pinned versions everywhere
  execFileSync('python', ['-m', 'pip', 'install', '--quiet', '--no-compile', '--no-deps', '--ignore-requires-python', '--target', path.join(home, 'lib'),
    '--python-version', '3.13', '--platform', 'win_amd64', '--implementation', 'cp', '--only-binary=:all:', '-r', reqs], { stdio: 'inherit' });
}

async function helper() {
  const dest = path.join(root, 'bin', 'helper', 'Qwen3.5-0.8B-Q4_K_M.gguf');
  if (fs.existsSync(dest)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(await get('helper'), dest);
}

async function main(target) {
  if (target === 'win-x64') {
    if (!fs.existsSync(path.join(root, 'bin', 'llama', 'llama-server.exe'))) {
      unzip(await get('llamaCuda'), path.join(root, 'bin', 'llama'));
      unzip(await get('cudart'), path.join(root, 'bin', 'llama'));
    }
    if (!fs.existsSync(path.join(root, 'bin', 'llama-vulkan', 'llama-server.exe'))) unzip(await get('vulkanX64'), path.join(root, 'bin', 'llama-vulkan'));
    if (!fs.existsSync(path.join(root, 'bin', 'llama-cpu', 'llama-server.exe'))) unzip(await get('cpuX64'), path.join(root, 'bin', 'llama-cpu'));
    if (!fs.existsSync(path.join(root, 'bin', 'colibri', 'coli.cmd'))) {
      // The release zip holds one top folder; its files go straight into bin/colibri.
      const tmp = path.join(cache, 'colibri-unpacked');
      fs.rmSync(tmp, { recursive: true, force: true });
      unzip(await get('colibri'), tmp);
      const inner = fs.readdirSync(tmp).length === 1 ? path.join(tmp, fs.readdirSync(tmp)[0]) : tmp;
      fs.cpSync(inner, path.join(root, 'bin', 'colibri'), { recursive: true });
      unzip(await get('colibriCuda'), path.join(root, 'bin', 'colibri'));
    }
  } else if (target === 'win-arm64') {
    if (!fs.existsSync(path.join(root, 'bin-arm64', 'llama-vulkan', 'llama-server.exe'))) unzip(await get('vulkanArm'), path.join(root, 'bin-arm64', 'llama-vulkan'));
    if (!fs.existsSync(path.join(root, 'bin-arm64', 'llama-cpu', 'llama-server.exe'))) unzip(await get('cpuArm'), path.join(root, 'bin-arm64', 'llama-cpu'));
  } else {
    console.error('Use: node scripts/fetch-parts.cjs win-x64 | win-arm64');
    process.exit(2);
  }
  await skillspector();
  await runtimes(); // after the scanner's Python, which LMZH's own Python is copied from
  await helper();
  console.log('parts ready');
}

main(process.argv[2]).catch((e) => { console.error(e.message); process.exit(1); });
