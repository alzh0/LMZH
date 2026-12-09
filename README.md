# LMZH

![LMZH, a chat in the dark theme](assets/screenshot.png)

LMZH is a local AI chat app for Windows. It runs large language models on your own PC with
[llama.cpp](https://github.com/ggml-org/llama.cpp), so your chats never leave your computer.

- **Offline by default.** LMZH makes no internet connections unless you turn on the Internet
  access setting yourself (it is off by default and warns you first).
- **A calm chat window:** saved chats with search and stars, projects with their own instructions
  and files, styles, Thinking on or off, edit and retry with reply versions, light and dark themes,
  keyboard shortcuts and quick entry from anywhere.
- **Model controls:** load and unload GGUF models, see graphics and system memory, an automatic
  memory plan from llama.cpp, MoE experts on the CPU, flash attention and conversation memory type.
- **Giant models:** an optional Colibri section runs very large MoE models with experts streamed
  from a fast NVMe drive.
- **A local API server** that other programs on your PC can call (OpenAI-style, with a key).

## Bring your own models

LMZH ships no chat models, only a tiny built-in helper model (Qwen3.5 0.8B, Apache 2.0, off by default).
Add the folder where you keep your `.gguf` files on the Models page, or download models in Discover.
Each model comes under its own license, which you accept with the model's maker.

## Install

Download `LMZH-Setup-<version>.exe` from this repo's Releases and run it. It installs for your
Windows user only, with no admin prompt, and adds a Start menu entry and a desktop shortcut.
An NVIDIA graphics card (CUDA) is recommended.

## Build from source

LMZH is an Electron app written in TypeScript and React.

```powershell
npm ci
npm run build
npm start
```

The llama.cpp engine is not in this repo: put the official llama.cpp Windows CUDA build (with its
`cudart` files) in `bin/llama`, and optionally Colibri in `bin/colibri`. `npm run check` runs the
type check, the tests and the build.
`npm run installer:public` builds the Windows installer into `release/`.

## License

LMZH's own code is under the [MIT license](LICENSE). It uses other open source parts under their
own licenses, and NVIDIA's CUDA runtime files under NVIDIA's license: see
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) and the [licenses](licenses) folder.

LMZH is an independent project. It is not affiliated with, endorsed by or sponsored by NVIDIA,
Hugging Face, the llama.cpp project, any AI company or any model maker. Product names belong to
their owners.
