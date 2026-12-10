# Changes

Each section below is also the text of that version's release on GitHub.

## 0.2.1

LM Manager LMZH 0.2.1: a free, open source app that runs AI chat models on your own PC, offline.

**Install:** download `LMZH-Setup-0.2.1.exe` and run it. It installs for your Windows user only, with no admin prompt. Windows may warn that the installer is from an unknown publisher, because it is not code-signed yet: choose "More info", then "Run anyway". This installer was built by GitHub from the public source code; `SHA256SUMS-0.2.1.txt` lists every file's checksum.

**New in 0.2.1**
- **Downloads survive sleep and dropped connections.** A model download keeps what it already has and continues from there, tries again by itself for about half an hour, then pauses with a Resume button. Waking the PC tries again at once. Pause, Resume and Try now buttons too.
- **A simpler Discover.** Sort, Fit and Size stay in view; the other filters fold under "More filters", and each filter in use shows as a chip you can remove. Each model card shows its maker's picture, its license and one suggested version; a click shows every version.
- **Only real models in the list.** Small helper files (drafts, patches, old heads) are listed with the add-ons. "For Colibri" appears only on giant models Colibri can really run.
- **Too-big versions can still be downloaded,** after a warning that they may not run.
- **Choose where downloads go** with "Change…", remembered between visits, with a warning for network folders.
- **Your sidebar, your order:** reorder, hide or reset the sidebar's places (Settings › Appearance, or right-click a place).
- **Report a problem** from a new button in the sidebar, and **by email** if you have no GitHub account (your own email app opens; LMZH sends nothing itself).
- **Spelling mistakes are understood:** chats tell the model you may misspell words (Settings › General, on by default).
- **Colibri** explains when a model file is in a network folder and offers to copy it to your PC.

**Windows on ARM (beta):** `LMZH-Setup-0.2.1-arm64-beta.exe`, not yet tested on real ARM hardware.

**Linux (beta):** `LMZH-0.2.1-x86_64.AppImage`, not yet tested on many Linux systems.

**Needs:** Windows 10 or 11, 64-bit, 8 GB of RAM or more. A graphics card is optional.

LMZH ships no chat models. Each model you add comes under its own license from its maker.

## 0.2.0

- Windows Firewall keeps LMZH offline: with your OK, Windows blocks LMZH and the programs it runs from the internet while Internet access is off.
- Tools get their own Node.js, Python and uv. Tools from other makers stay off while you are offline, unless you choose "Run while offline" for one.
- "Don't allow" sticks: the model won't ask to use the same tool again in that reply.
- A cleaner installer: English, sharp on high-DPI screens, a license agreement page, and an "Offline mode" page.
- Discover shows that each model comes under its own license, and flags models with no license given.
- Many fixes from two rounds of bug and security checks, and Electron 45.7.0.
