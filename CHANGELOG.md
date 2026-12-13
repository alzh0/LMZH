# Changes

Each section below is also the text of that version's release on GitHub.

## 0.3.0

LM Manager LMZH 0.3.0: a free, open source app that runs AI chat models on your own PC, offline.

### Which file do I need?

| Your computer | Download this file |
| :-- | :-- |
| **Windows 10 or 11** (most PCs) | `LMZH-0.3.0-windows-x64-setup.exe` |
| **Windows 11 on ARM** (for example Snapdragon laptops), beta | `LMZH-0.3.0-windows-arm64-beta-setup.exe` |
| **Linux**, x86-64, beta | `LMZH-0.3.0-linux-x64-beta.AppImage` |

Not sure? Take `LMZH-0.3.0-windows-x64-setup.exe`. `SHA256SUMS-0.3.0.txt` is for checking the files, and "Source code" is for developers. You can also download from [lmzh.app](https://lmzh.app), which picks the right file and shows how to install it.

**Install:** download `LMZH-0.3.0-windows-x64-setup.exe` and run it. It installs for your Windows user only, with no admin prompt, and an update keeps your chats and settings. Windows may warn that the installer is from an unknown publisher, because it is not code-signed yet: choose "More info", then "Run anyway". This installer was built by GitHub from the public source code; `SHA256SUMS-0.3.0.txt` lists every file's checksum.

**New in 0.3.0**
- **Images (beta).** Make pictures on your PC with open picture models: an Images page, and `/image` inside chats. Picture models are in Discover with each part's license shown before download. Enlarge 2x or 4x, start from a picture, and add styles. Every picture carries an "AI-generated" mark; your prompt is saved in the file only if you turn that on.
- **Deleting is real.** A deleted chat can be brought back with Undo for 10 seconds; after that its file is overwritten and removed. Deleted pictures, projects and voice recordings are overwritten and removed too. Delete all chats and Clear all memories (Settings › Privacy › Clear data) also clear the settings backup. Model files you delete still go to the Windows Recycle Bin.
- **Attachments:** Word, PowerPoint, Excel and PDF files are read as text. With an embedding model in your folders, long files are searched so only the parts that answer your question are sent.
- **Speech to text (Settings › General):** a microphone button in the message box. The speech engine and model download only when you ask; your voice is turned into text on this PC.
- **Code runner (Skills, off by default):** the model can ask to run a short JavaScript program in a locked box with no network and no files. It asks you each time, unless you choose "Always" for that chat.
- **Model library:** Cards or Table view, a filter, and a "…" menu per model (details, chat defaults, pin, show in folder, move to Recycle Bin).
- **Engines and hardware (Settings › Models):** see and switch llama.cpp engines, check for engine updates (only on a click, with Internet access on), a CUDA 12 engine for older NVIDIA drivers, a hardware overview, and in Advanced mode an on/off switch per graphics card.
- **More chat options:** min P, presence penalty, stop words, a thinking limit, a seed and what to do when a chat gets too long; a token count under the system prompt; many look and behaviour choices under Settings › Appearance and General.
- **Local server:** Messages and Responses style requests, token counts, embeddings, load on request, management requests and "Remember conversations", all on this PC and behind the key. The server page shows loaded models, examples and the engine log.
- **Check for LMZH updates** in Settings › Help (only on a click, with Internet access on; nothing downloads by itself).
- **A tidier sidebar:** New chat always at the top, less-used places under "More" (change it in Settings › Appearance), and the helper and Report a problem as small floating buttons.
- **Spell checking** in the message box (Settings › General, on): red lines and suggestions from your system's own spell checker, so nothing is downloaded.
- **Choose where to install** LMZH in the installer (your user's own folder is suggested; no admin rights needed).
- **Privacy:** the offline switch now also covers the app's own background connections; while Internet access is off, LMZH no longer searches the network for a proxy; maker pictures in Discover are plain letter tiles, so nothing is fetched for them.
- **Clear data** in Settings › Privacy, **Tools you allowed** (take back any "Always allow"), a downloads button, chat tabs and more, plus many fixes from security reviews.

**Windows on ARM (beta):** `LMZH-0.3.0-windows-arm64-beta-setup.exe`, not yet tested on real ARM hardware.

**Linux (beta):** `LMZH-0.3.0-linux-x64-beta.AppImage`, not yet tested on many Linux systems.

**Needs:** Windows 10 or 11, 64-bit, 8 GB of RAM or more. A graphics card is optional.

LMZH ships no chat or picture models. Each model you add comes under its own license from its maker.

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
