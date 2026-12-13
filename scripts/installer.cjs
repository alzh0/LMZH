// Builds the LMZH installer: release/LMZH-<version>-windows-x64-setup.exe. With --arm64: the Windows on ARM
// installer (beta, engines from bin-arm64). With --linux (run on Linux): an AppImage (beta).
// 1. build/icon.ico from the app's own drawing (scripts/make-ico.cjs)
// 2. build-info.json: the project folder (none with --public), so the installed app finds the project's models folder
//    and copies the project's chats and settings on its first start
// 3. THIRD_PARTY_NOTICES.txt (scripts/notices.cjs), copied next to LMZH.exe
// 4. the window files (vite build)
// 5. electron-builder (electron-builder.config.cjs); its helper downloads (NSIS) are kept in
//    tools/electron-builder-cache, inside the project.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const node = process.execPath;
const env = {
  ...process.env,
  ELECTRON_BUILDER_CACHE: path.join(root, 'tools', 'electron-builder-cache'),
  NO_UPDATE_NOTIFIER: '1', // electron-builder would otherwise ask npm for a newer version of itself
  CSC_IDENTITY_AUTO_DISCOVERY: 'false', // no code-signing certificate: do not look for one
};

function run(label, args, limitMs) {
  console.log(`\n== ${label}`);
  const r = spawnSync(node, args, { cwd: root, env, stdio: 'inherit', timeout: limitMs });
  if (r.status !== 0) { console.error(`${label} failed (exit ${r.status}${r.error ? `, ${r.error.message}` : ''})`); process.exit(1); }
}

const linux = process.argv.includes('--linux');
const arm = process.argv.includes('--arm64');
// A Windows installer always ships LMZH's own Node.js, Python and uv (tool servers run with them, so
// the offline firewall rules cover them): never built without them.
if (!linux) {
  const missing = ['node/node.exe', 'python/python.exe', 'uv/uv.exe'].filter((f) => !fs.existsSync(path.join(root, 'bin', f)));
  if (missing.length) { console.error(`Missing bin/${missing.join(', bin/')}: run scripts/fetch-parts.cjs (or scripts/runtimes.cjs) first.`); process.exit(1); }
}
if (arm) env.LMZH_ARCH = 'arm64';
run('icon', [path.join(root, 'scripts', 'make-ico.cjs'), path.join(root, 'build', linux ? 'icon.png' : 'icon.ico')], 60000);
// The Windows installer's header and side pictures, drawn by Electron in LMZH's look.
if (!linux) {
  console.log('\n== installer pictures');
  const r = spawnSync(require(path.join(root, 'node_modules', 'electron')), [path.join(root, 'scripts', 'installer-art.cjs')], { cwd: root, stdio: 'inherit', timeout: 120000 });
  if (r.status !== 0) { console.error('installer pictures failed'); process.exit(1); }
}
// `--public` (npm run installer:public): an installer to hand out. It records no project folder, so it
// carries no path from this PC; the installed app then reads the folders the user adds.
const isPublic = process.argv.includes('--public');
const projectFolder = isPublic ? '' : root;
if (isPublic) env.LMZH_PUBLIC = '1'; // electron-builder.config.cjs leaves the self-tests out
fs.writeFileSync(path.join(root, 'build-info.json'), `${JSON.stringify({ projectFolder, built: new Date().toISOString() }, null, 2)}\n`);
console.log(`build-info.json: projectFolder = ${projectFolder || '(none: public build)'}`);
run('notices', [path.join(root, 'scripts', 'notices.cjs')], 60000);
run('window files', [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], 180000);
run('installer', [path.join(root, 'node_modules', 'electron-builder', 'cli.js'), ...(linux ? ['--linux', '--x64'] : ['--win', arm ? '--arm64' : '--x64']),
  '--config', path.join(root, 'electron-builder.config.cjs')], 20 * 60000);
// A public build must carry nothing from this PC: the user name and home folder are searched for in
// every shipped text file and program of the unpacked app (bytes, not only text).
// On GitHub's build computers there is no personal user: the account is a generic "runner", and the
// upstream engines (also built on GitHub) carry that name in their build paths, so the check is skipped there.
const onGitHub = process.env.GITHUB_ACTIONS === 'true' && /^runner(admin)?$/i.test(require('node:os').userInfo().username);
// A Linux build as root (a build container or WSL): "root" and "/root" are in countless library and
// browser files and name no person, so the check below would refuse every build.
const asRoot = linux && require('node:os').userInfo().username === 'root';
if (isPublic && asRoot) console.log('Built as root: the personal-name check does not apply (no personal user name).');
if (isPublic && onGitHub) console.log('Built on GitHub Actions (user "runner"): the personal-name check is not needed.');
if (isPublic && !onGitHub && !asRoot) {
  const os = require('node:os');
  const unpacked = path.join(root, 'release', linux ? 'linux-unpacked' : arm ? 'win-arm64-unpacked' : 'win-unpacked');
  const needles = [os.userInfo().username, os.homedir()].filter((x) => x && x.length >= 3)
    .flatMap((x) => [Buffer.from(x, 'utf8'), Buffer.from(x, 'utf16le')]);
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { walk(f); continue; }
      if (/\.gguf$/i.test(e.name)) continue; // models: checked by their source
      // One open handle for the size check and the read, so both see the same file.
      const fd = fs.openSync(f, 'r');
      let b = null;
      try { if (fs.fstatSync(fd).size <= 64 * 1024 * 1024) b = fs.readFileSync(fd); } finally { fs.closeSync(fd); } // huge libraries: checked by their source
      if (b && needles.some((n) => b.includes(n))) found.push(path.relative(unpacked, f));
    }
  };
  if (fs.existsSync(unpacked)) walk(unpacked);
  if (found.length) {
    console.error(`\nThis public build contains this PC's user name or home folder in:\n  ${found.slice(0, 30).join('\n  ')}`);
    console.error('Do not hand it out. Fix the source of these files and build again.');
    process.exit(1);
  }
  console.log('Checked: no user name or home folder in the public build.');
}
console.log('\nDone: release/');
