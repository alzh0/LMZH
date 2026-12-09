<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img alt="LM Manager LMZH" src="assets/logo-light.svg" width="360">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/alzh0/LMZH/releases/latest">Download</a> ·
  <a href="https://lmzh.app">Website</a> ·
  Sponsor on GitHub (coming soon)
</p>

LM Manager LMZH ("LMZH" for short) is a free, open source app that runs AI chat models on your own
Windows PC, using [llama.cpp](https://github.com/ggml-org/llama.cpp) and any `.gguf` model you choose,
on an NVIDIA, AMD or Intel graphics card or on the processor alone. It starts offline and stays that
way until you turn on Internet access yourself, and with your OK Windows Firewall enforces it, so your
chats and files never leave your computer. It tells you before you download a model whether it will fit
and how fast it will run, and it can even run models too big for your graphics card.

<p align="center">
  <img alt="A reply streaming in LMZH's dark chat window, offline" src="assets/demo.gif" width="900">
</p>

## Quick start

1. **Install:** download `LMZH-Setup-<version>.exe` from [Releases](https://github.com/alzh0/LMZH/releases/latest)
   and run it. It installs for your Windows user only, with no admin prompt.
2. **Add a model:** on the Models page, add the folder where you keep your `.gguf` files, or turn on
   Internet access for a moment and find one in Discover.
3. **Chat:** pick the model at the bottom of the chat and write your first message. Turn Internet access
   off again (or leave it off) for the strictest privacy.

## Requirements

- **Windows 10 or 11, 64-bit.** Windows 11 on ARM and Linux (AppImage) are in beta.
- **Memory:** 8 GB of RAM or more; 16 GB or more for 7B to 14B models.
- **Graphics card (optional):** NVIDIA (CUDA), or any AMD, Intel or other card with Vulkan. With none,
  LMZH runs models on the processor.
- **Disk:** about 2.5 GB for LMZH, plus room for the models you choose.

## What it does

- **Offline by default.** LMZH makes no internet connections unless you turn on the Internet access
  setting yourself (it is off by default and warns you first). With your OK, Windows Firewall blocks
  LMZH and the programs it runs while it is off. A privacy check shows every connection it makes.
- **A calm chat window:** saved chats with search and stars, projects with their own instructions
  and files, styles, Thinking on or off, edit and retry with reply versions, branches, pictures for
  models that can see, light and dark themes, keyboard shortcuts and `/` commands.
- **Any graphics card:** LMZH picks the engine for your hardware by itself: NVIDIA (CUDA), Vulkan
  for AMD, Intel and other graphics, or the processor alone. Faster engines for AMD (ROCm) and
  Intel Arc (SYCL) download on request.
- **Model controls:** a "Will it fit?" meter with the expected speed and the longest context that
  fits, an automatic memory plan, "Allow spilling to RAM" (off by default), several models loaded
  at once, draft models for faster writing (speculative decoding), and freeing the graphics card when
  the model sits idle for 30 minutes (on by default).
- **Skills and tools:** skills in the open SKILL.md format (and a built-in skill maker), tools from
  MCP servers that ask before each use and stay off while you are offline, and the NVIDIA SkillSpector
  scanner checking everything you add.
- **Giant models:** an optional Colibri section runs very large MoE models with experts streamed
  from a fast NVMe drive (Windows).
- **A local API server** on port 7020 that other programs on your PC can call (OpenAI-style, with
  a key), plus small Python and JavaScript clients and a command-line tool in [clients](clients).

## Bring your own models

LMZH ships no chat models, only a tiny built-in helper model (Qwen3.5 0.8B, Apache 2.0) that names chats and
explains words; it runs on the processor and can be turned off in Settings › Models.
Add the folder where you keep your `.gguf` files on the Models page, or download models in Discover.
Each model comes under its own license, shown with it in Discover, which you accept with the model's maker.

## Install

- **Windows:** download `LMZH-Setup-<version>.exe` from this repo's Releases and run it. It installs
  for your Windows user only, with no admin prompt, and adds a Start menu entry and a desktop shortcut.
- **Windows on ARM (beta):** `LMZH-Setup-<version>-arm64-beta.exe` (Windows 11: the skill scanner runs as an x64 program).
- **Linux (beta):** `LMZH-<version>-x86_64.AppImage`. Make it executable and run it.

Beta builds have not yet been tested on real hardware of their kind. Please report what you find
(Settings › Help › Report a problem).

## Build from source

LMZH is an Electron app written in TypeScript and React.

```powershell
npm ci
npm run build
npm start
```

The engines are not in this repo: `node scripts/fetch-parts.cjs win-x64` fetches every bundled part
from its official source (on Linux: `bash scripts/parts-linux.sh`). The engines, Node.js, uv, Python and
the helper model are checked against fixed checksums; the scanner's Python libraries are installed at
pinned versions. `npm run check` runs the type check, the tests and the build; `npm run installer:public`
builds the Windows installer into `release/`.

## Support LMZH

LMZH is free, with no account, no subscription and nothing locked behind a payment. If it is useful to
you, you will soon be able to sponsor its work on GitHub Sponsors.

## License and third-party notices

LMZH's own code is under the [MIT license](LICENSE). It ships other open source parts under their own
licenses (llama.cpp, Electron, Node.js, Python, uv, NVIDIA SkillSpector and others), NVIDIA's CUDA
runtime files under NVIDIA's license, and the helper model under Apache 2.0: see
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) and the [licenses](licenses) folder.

LMZH is an independent project. It is not affiliated with, endorsed by or sponsored by NVIDIA,
AMD, Intel, Hugging Face, the llama.cpp project, any AI company or any model maker. Product names
belong to their owners.
