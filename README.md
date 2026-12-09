# LM Manager LMZH

![LMZH, a chat in the dark theme](assets/screenshot.png)

LM Manager LMZH ("LMZH" for short) is a local AI chat app for Windows and Linux. It runs large
language models on your own PC with [llama.cpp](https://github.com/ggml-org/llama.cpp), so your
chats never leave your computer.

- **Offline by default.** LMZH makes no internet connections unless you turn on the Internet
  access setting yourself (it is off by default and warns you first). A privacy panel shows every
  connection it makes.
- **A calm chat window:** saved chats with search and stars, projects with their own instructions
  and files, styles, Thinking on or off, edit and retry with reply versions, branches, pictures for
  models that can see, light and dark themes, keyboard shortcuts and `/` commands.
- **Any graphics card:** LMZH picks the engine for your hardware by itself: NVIDIA (CUDA), Vulkan
  for AMD, Intel and other graphics, or the processor alone. Faster engines for AMD (ROCm) and
  Intel Arc (SYCL) download on request.
- **Model controls:** a "Will it fit?" meter with the expected speed and the longest context that
  fits, an automatic memory plan, "Allow spilling to RAM" (off by default), several models loaded
  at once, draft models for faster writing (speculative decoding), and auto-unload when idle.
- **Skills and tools:** skills in the open SKILL.md format (and a built-in skill maker), tools from
  MCP servers that ask before each use, and the NVIDIA SkillSpector scanner checking everything you add.
- **Giant models:** an optional Colibri section runs very large MoE models with experts streamed
  from a fast NVMe drive (Windows).
- **A local API server** on port 7020 that other programs on your PC can call (OpenAI-style, with
  a key), plus small Python and JavaScript clients and a command-line tool in [clients](clients).

## Bring your own models

LMZH ships no chat models, only a tiny built-in helper model (Qwen3.5 0.8B, Apache 2.0, off by default).
Add the folder where you keep your `.gguf` files on the Models page, or download models in Discover.
Each model comes under its own license, which you accept with the model's maker.

## Install

- **Windows:** download `LMZH-Setup-<version>.exe` from this repo's Releases and run it. It installs
  for your Windows user only, with no admin prompt, and adds a Start menu entry and a desktop shortcut.
- **Windows on ARM (beta):** `LMZH-Setup-<version>-arm64-beta.exe`.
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
from its official source and checks it against a fixed checksum (on Linux: `bash scripts/parts-linux.sh`).
`npm run check` runs the type check, the tests and the build; `npm run installer:public` builds the
Windows installer into `release/`.

## License

LMZH's own code is under the [MIT license](LICENSE). It uses other open source parts under their
own licenses, and NVIDIA's CUDA runtime files under NVIDIA's license: see
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) and the [licenses](licenses) folder.

LMZH is an independent project. It is not affiliated with, endorsed by or sponsored by NVIDIA,
AMD, Intel, Hugging Face, the llama.cpp project, any AI company or any model maker. Product names
belong to their owners.
