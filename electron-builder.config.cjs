// The Windows installer, built by electron-builder: `npm run installer`
// (scripts/installer.cjs writes the icon and build-info.json first).
// - Per user, no admin prompt: installs to %LOCALAPPDATA%\Programs\LMZH, Start menu entry and a
//   desktop shortcut, an uninstaller in Windows Settings -> Apps.
// - Inside: the app, llama.cpp and Colibri (resources\bin). Never any model file.
// - The user's data (%APPDATA%\LMZH) stays on reinstall; uninstall asks before removing it
//   (build/installer.nsh), and the answer is No unless the user picks Yes.
// - No auto-update and no publishing: the installed app stays offline.
module.exports = {
  appId: 'local.lmzh.app',
  productName: 'LMZH',
  copyright: 'Copyright (c) 2026 alzh0',
  directories: { output: 'release', buildResources: 'build' },
  // The window files are already bundled by Vite and the main process needs no npm package,
  // so node_modules stays out.
  files: ['dist/**/*', 'electron/**/*', 'package.json', 'build-info.json', '!node_modules/**/*'],
  // LMZH's license and every third-party notice, next to LMZH.exe (scripts/notices.cjs).
  extraFiles: ['LICENSE', 'THIRD_PARTY_NOTICES.txt', { from: 'licenses', to: 'licenses' }],
  extraResources: [
    { from: 'bin/llama', to: 'bin/llama', filter: ['**/*'] },
    { from: 'bin/colibri', to: 'bin/colibri', filter: ['**/*', '!**/__pycache__/**'] },
    { from: 'bin/helper', to: 'bin/helper', filter: ['Qwen3.5-0.8B-Q4_K_M.gguf'] }, // the built-in helper AI, the only model shipped
  ],
  electronVersion: '45.6.1',
  electronDist: 'node_modules/electron/dist', // the copy already in the project: nothing downloaded
  asar: true,
  publish: null,
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    executableName: 'LMZH',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'LMZH',
    uninstallDisplayName: 'LMZH',
    deleteAppDataOnUninstall: false,
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    include: 'build/installer.nsh',
    artifactName: 'LMZH-Setup-${version}.exe',
  },
};
