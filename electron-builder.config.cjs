// The installers, built by electron-builder: `npm run installer` (Windows x64),
// `node scripts/installer.cjs --arm64` (Windows on ARM, beta) and `--linux` (an AppImage, beta, built on Linux).
// scripts/installer.cjs writes the icon and build-info.json first.
// - Per user, no admin prompt: installs to %LOCALAPPDATA%\Programs\LMZH, Start menu entry and a
//   desktop shortcut, an uninstaller in Windows Settings -> Apps.
// - Inside: the app, llama.cpp and Colibri (resources\bin). Never any model file.
// - The user's data (%APPDATA%\LMZH) stays on reinstall; uninstall asks before removing it
//   (build/installer.nsh), and the answer is No unless the user picks Yes.
// - No auto-update and no publishing: the installed app stays offline.
const ARM = process.env.LMZH_ARCH === 'arm64';

module.exports = {
  appId: 'local.lmzh.app',
  // The full name; LMZH stays the short name, the program file (LMZH.exe), the data folder
  // (%APPDATA%\\LMZH, so settings and chats carry over) and the app id.
  productName: 'LM Manager LMZH',
  copyright: 'Copyright (c) 2026 alzh0',
  directories: { output: 'release', buildResources: 'build' },
  // The window files are already bundled by Vite and the main process needs no npm package,
  // so node_modules stays out.
  files: ['dist/**/*', 'electron/**/*', 'package.json', 'build-info.json', '!node_modules/**/*'],
  // LMZH's license and every third-party notice, next to LMZH.exe (scripts/notices.cjs).
  extraFiles: ['LICENSE', 'THIRD_PARTY_NOTICES.txt', { from: 'licenses', to: 'licenses' }, { from: 'clients', to: 'clients' }], // clients: Python and JavaScript for the local server
  // Shared by every build: the example skills, the skill scanner and the helper AI.
  extraResources: [
    { from: 'skills', to: 'skills', filter: ['**/*'] }, // LMZH's own example skills (off until turned on)
    { from: 'bin/skillspector', to: 'bin/skillspector', filter: ['**/*', '!**/__pycache__/**', '!osv-empty/**'] }, // NVIDIA SkillSpector and its Python
    { from: 'bin/helper', to: 'bin/helper', filter: ['Qwen3.5-0.8B-Q4_K_M.gguf'] }, // the built-in helper AI, the only model shipped
  ],
  electronVersion: '45.6.1',
  // The copy already in the project (nothing downloaded); Windows on ARM needs Electron's arm64 build.
  ...(!ARM && require('node:fs').existsSync(require('node:path').join(__dirname, 'node_modules/electron/dist')) ? { electronDist: 'node_modules/electron/dist' } : {}),
  asar: true,
  publish: null,
  win: {
    target: [{ target: 'nsis', arch: [ARM ? 'arm64' : 'x64'] }],
    icon: 'build/icon.ico',
    executableName: 'LMZH',
    // The engines: NVIDIA (CUDA), Vulkan for any graphics, and processor only; Colibri. Windows on
    // ARM has no CUDA or Colibri build: its Vulkan and processor engines come from bin-arm64.
    extraResources: ARM
      ? [
        { from: 'bin-arm64/llama-vulkan', to: 'bin/llama-vulkan', filter: ['**/*'] },
        { from: 'bin-arm64/llama-cpu', to: 'bin/llama-cpu', filter: ['**/*'] },
      ]
      : [
        { from: 'bin/llama', to: 'bin/llama', filter: ['**/*'] },
        { from: 'bin/llama-vulkan', to: 'bin/llama-vulkan', filter: ['**/*'] }, // any graphics (AMD, Intel, others)
        { from: 'bin/llama-cpu', to: 'bin/llama-cpu', filter: ['**/*'] }, // processor only
        { from: 'bin/colibri', to: 'bin/colibri', filter: ['**/*', '!**/__pycache__/**'] },
      ],
  },
  // Linux (beta): an AppImage with the Vulkan and processor engines; NVIDIA, AMD and Intel Arc
  // engines download on request. Built on Linux, where bin/ holds the Linux builds.
  linux: {
    target: [{ target: 'AppImage', arch: ['x64'] }],
    icon: 'build/icon.png',
    category: 'Utility',
    executableName: 'lmzh',
    artifactName: 'LMZH-${version}-x86_64.AppImage',
    extraResources: [
      { from: 'bin/llama-vulkan', to: 'bin/llama-vulkan', filter: ['**/*'] },
      { from: 'bin/llama-cpu', to: 'bin/llama-cpu', filter: ['**/*'] },
      { from: 'dictionaries', to: 'dictionaries', filter: ['*.bdic'] }, // offline spell checking (English)
    ],
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'LM Manager LMZH',
    uninstallDisplayName: 'LM Manager LMZH',
    deleteAppDataOnUninstall: false,
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    include: 'build/installer.nsh',
    artifactName: ARM ? 'LMZH-Setup-${version}-arm64-beta.exe' : 'LMZH-Setup-${version}.exe',
  },
};
