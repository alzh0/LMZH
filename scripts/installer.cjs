// Builds the LMZH installer: release/LMZH-Setup-<version>.exe. With --arm64: the Windows on ARM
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
if (arm) env.LMZH_ARCH = 'arm64';
run('icon', [path.join(root, 'scripts', 'make-ico.cjs'), path.join(root, 'build', linux ? 'icon.png' : 'icon.ico')], 60000);
// `--public` (npm run installer:public): an installer to hand out. It records no project folder, so it
// carries no path from this PC; the installed app then reads the folders the user adds.
const projectFolder = process.argv.includes('--public') ? '' : root;
fs.writeFileSync(path.join(root, 'build-info.json'), `${JSON.stringify({ projectFolder, built: new Date().toISOString() }, null, 2)}\n`);
console.log(`build-info.json: projectFolder = ${projectFolder || '(none: public build)'}`);
run('notices', [path.join(root, 'scripts', 'notices.cjs')], 60000);
run('window files', [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], 180000);
run('installer', [path.join(root, 'node_modules', 'electron-builder', 'cli.js'), ...(linux ? ['--linux', '--x64'] : ['--win', arm ? '--arm64' : '--x64']),
  '--config', path.join(root, 'electron-builder.config.cjs')], 20 * 60000);
console.log('\nDone: release/');
