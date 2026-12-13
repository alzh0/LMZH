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
// From each llama.cpp engine folder LMZH ships only what it runs: llama-server and llama-fit-params
// with their libraries (the other llama.cpp tools are left out).
const ENGINE_FILES = ['**/*', '!ggml-rpc-server.exe', '!llama-batched-bench*', '!llama-bench*', '!llama-cli*',
  '!llama-completion*', '!llama-connect.exe', '!llama-gemma3-cli.exe', '!llama-gguf-split.exe', '!llama-imatrix.exe',
  '!llama-llava-cli.exe', '!llama-minicpmv-cli.exe', '!llama-mtmd-*', '!llama-perplexity*', '!llama-quantize*',
  '!llama-qwen2vl-cli.exe', '!llama-results.exe', '!llama-tokenize.exe', '!llama-tts.exe', '!llama.exe',
  '!llama-batched-bench-impl.dll', '!llama-bench-impl.dll', '!llama-cli-impl.dll', '!llama-completion-impl.dll',
  '!llama-perplexity-impl.dll', '!llama-quantize-impl.dll'];
// (Linux names have no .exe: the same programs, matched without it.)
ENGINE_FILES.push(...ENGINE_FILES.filter((f) => f.endsWith('.exe')).map((f) => f.slice(0, -4)));

module.exports = {
  appId: 'local.lmzh.app',
  // The full name; LMZH stays the short name, the program file (LMZH.exe), the data folder
  // (%APPDATA%\\LMZH, so settings and chats carry over) and the app id.
  productName: 'LM Manager LMZH',
  copyright: 'Copyright (c) 2026 alzh0',
  directories: { output: 'release', buildResources: 'build' },
  // The window files are already bundled by Vite and the main process needs no npm package,
  // so node_modules stays out.
  // Public builds leave out the self-tests (they only run from the project).
  files: ['dist/**/*', 'electron/**/*', 'package.json', 'build-info.json', '!node_modules/**/*',
    ...(process.env.LMZH_PUBLIC === '1' ? ['!electron/selftest*.cjs'] : [])],
  // LMZH's license and every third-party notice, next to LMZH.exe (scripts/notices.cjs).
  extraFiles: ['LICENSE', 'THIRD_PARTY_NOTICES.txt', { from: 'licenses', to: 'licenses' }, { from: 'clients', to: 'clients' }, { from: 'build/legal', to: 'legal' }], // clients: Python and JavaScript for the local server; legal: offline copies of the Terms of Use and Privacy Policy
  // Shared by every build: the example skills, the skill scanner and the helper AI.
  extraResources: [
    { from: 'skills', to: 'skills', filter: ['**/*'] }, // LMZH's own example skills (off until turned on)
    // NVIDIA SkillSpector and its Python. Left out: pip's launcher programs in lib/bin (never used; they
    // record the path of the Python that installed them) and the libraries' own tests.
    { from: 'bin/skillspector', to: 'bin/skillspector', filter: ['**/*', '!**/__pycache__/**', '!osv-empty/**', '!lib/bin/**', '!**/tests/**'] },
    { from: 'bin/helper', to: 'bin/helper', filter: ['Qwen3.5-0.8B-Q4_K_M.gguf'] }, // the built-in helper AI, the only model shipped
  ],
  electronVersion: '45.7.0',
  // The copy already in the project (nothing downloaded); Windows on ARM needs Electron's arm64 build.
  ...(!ARM && require('node:fs').existsSync(require('node:path').join(__dirname, 'node_modules/electron/dist')) ? { electronDist: 'node_modules/electron/dist' } : {}),
  asar: true,
  publish: null,
  // Electron's switches for a shipped app: it cannot be run as plain Node.js, take code from
  // NODE_OPTIONS or a debugger flag, or load an app.asar that was changed after the build.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
    enableCookieEncryption: true,
  },
  win: {
    target: [{ target: 'nsis', arch: [ARM ? 'arm64' : 'x64'] }],
    icon: 'build/icon.ico',
    executableName: 'LMZH',
    // The engines: NVIDIA (CUDA), Vulkan for any graphics, and processor only; Colibri. Windows on
    // ARM has no CUDA or Colibri build: its Vulkan and processor engines come from bin-arm64.
    // Both also ship LMZH's own Node.js, Python and uv for tool servers (scripts/runtimes.cjs prepares
    // them), so the firewall's offline rules cover the tools too; Windows on ARM runs these x64 builds.
    extraResources: [
      ...(ARM
        ? [
          { from: 'bin-arm64/llama-vulkan', to: 'bin/llama-vulkan', filter: ENGINE_FILES },
          { from: 'bin-arm64/llama-cpu', to: 'bin/llama-cpu', filter: ENGINE_FILES },
        ]
        : [
          { from: 'bin/llama', to: 'bin/llama', filter: ENGINE_FILES },
          { from: 'bin/llama-vulkan', to: 'bin/llama-vulkan', filter: ENGINE_FILES }, // any graphics (AMD, Intel, others)
          { from: 'bin/llama-cpu', to: 'bin/llama-cpu', filter: ENGINE_FILES }, // processor only
          { from: 'bin/colibri', to: 'bin/colibri', filter: ['**/*', '!**/__pycache__/**'] },
        ]),
      { from: 'bin/node', to: 'bin/node', filter: ['**/*'] },
      { from: 'bin/python', to: 'bin/python', filter: ['**/*', '!**/__pycache__/**'] },
      { from: 'bin/uv', to: 'bin/uv', filter: ['**/*'] },
    ],
  },
  // Linux (beta): an AppImage with the Vulkan and processor engines; NVIDIA, AMD and Intel Arc
  // engines download on request. Built on Linux, where bin/ holds the Linux builds.
  linux: {
    target: [{ target: 'AppImage', arch: ['x64'] }],
    icon: 'build/icon.png',
    category: 'Utility',
    executableName: 'lmzh',
    artifactName: 'LMZH-${version}-linux-x64-beta.AppImage',
    extraResources: [
      { from: 'bin/llama-vulkan', to: 'bin/llama-vulkan', filter: ENGINE_FILES },
      { from: 'bin/llama-cpu', to: 'bin/llama-cpu', filter: ENGINE_FILES },
      { from: 'dictionaries', to: 'dictionaries', filter: ['*.bdic'] }, // offline spell checking (English)
    ],
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: true, // a folder page (the per-user folder suggested; no admin rights asked)
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'LM Manager LMZH',
    uninstallDisplayName: 'LM Manager LMZH',
    deleteAppDataOnUninstall: false,
    // One language (English) whatever Windows' own, and LMZH's look: a dark header and side picture
    // (scripts/installer-art.cjs draws them at twice the size, so they stay sharp when Windows scales up).
    multiLanguageInstaller: false,
    language: '1033',
    installerHeader: 'build/installerHeader.bmp',
    installerSidebar: 'build/installerSidebar.bmp',
    uninstallerSidebar: 'build/installerSidebar.bmp',
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    include: 'build/installer.nsh',
    artifactName: ARM ? 'LMZH-${version}-windows-arm64-beta-setup.exe' : 'LMZH-${version}-windows-x64-setup.exe',
  },
};
