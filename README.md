<a id="readme-top"></a>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/logo-dark.svg"><img alt="LM Manager LMZH" src="assets/readme/logo-light.svg" width="360"></picture>
</p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/headline-dark.svg"><img alt="AI models on your PC. Even the big ones. Nothing leaves it." src="assets/readme/headline-light.svg" width="391"></picture>
</p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/pill-offline-dark.svg"><img alt="Offline by default" src="assets/readme/pill-offline-light.svg" height="26"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/pill-gguf-dark.svg"><img alt="Runs .gguf models" src="assets/readme/pill-gguf-light.svg" height="26"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/pill-hardware-dark.svg"><img alt="NVIDIA, AMD, Intel or CPU" src="assets/readme/pill-hardware-light.svg" height="26"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/pill-account-dark.svg"><img alt="No account" src="assets/readme/pill-account-light.svg" height="26"></picture>
  <a href="LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/pill-mit-dark.svg"><img alt="MIT license" src="assets/readme/pill-mit-light.svg" height="26"></picture></a>
</p>

<p align="center">
  <a href="https://github.com/alzh0/LMZH/releases/latest"><b>Download</b></a> ·
  <a href="https://lmzh.app"><b>Website</b></a> ·
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#features"><b>Features</b></a> ·
  <a href="#faq"><b>FAQ</b></a> ·
  <a href="https://github.com/alzh0/LMZH/issues"><b>Report a problem</b></a>
</p>

**LM Manager LMZH** ("LMZH" for short) is a free, open source app that runs AI chat models on your own
Windows PC, with [llama.cpp](https://github.com/ggml-org/llama.cpp) and any `.gguf` model you choose. It
starts offline, and with your OK, Windows Firewall keeps it that way until you say otherwise, so your
chats and files never leave your computer. Before you download a model, it tells you whether it will
fit and how fast it will run, and it can even run models too big for your graphics card.

<p align="center">
  <a href="https://github.com/alzh0/LMZH/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/download-dark.svg"><img alt="Download for Windows" src="assets/readme/download-light.svg" height="48"></picture></a>
  <br>
  <sub>Windows 10 and 11, 64-bit · installs for your user only, no admin prompt · <a href="#download">Windows on ARM and Linux in beta</a></sub>
</p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/demo-dark.gif"><img alt="A reply streaming in LMZH's dark chat window, offline" src="assets/readme/demo-light.gif" width="980"></picture>
  <br>
  <sub>A real reply from Gemma 2 9B on an RTX 5070 Ti, with Internet access off.</sub>
</p>

## Why LMZH

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="assets/readme/icon-offline.svg" width="40" height="40" alt=""><br>
      <b>Offline by default</b><br>
      Internet access starts off. With your OK, Windows Firewall keeps LMZH offline, and Privacy proof shows every connection it makes.
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/icon-fit.svg" width="40" height="40" alt=""><br>
      <b>Will it fit?</b><br>
      Type a model's file size and see the speed to expect and the longest context that fits, before you download.
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/icon-hardware.svg" width="40" height="40" alt=""><br>
      <b>Any graphics card, or none</b><br>
      NVIDIA, AMD, Intel or the processor alone. LMZH picks the engine for your hardware by itself.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src="assets/readme/icon-big.svg" width="40" height="40" alt=""><br>
      <b>Even the big ones</b><br>
      Models a little too big can spill into system memory, and Colibri runs giant mixture-of-experts models from a fast NVMe drive.
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/icon-skills.svg" width="40" height="40" alt=""><br>
      <b>Skills and tools that ask first</b><br>
      SKILL.md skills and MCP tools. LMZH asks before each tool runs, and NVIDIA SkillSpector scans everything you add.
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/icon-server.svg" width="40" height="40" alt=""><br>
      <b>Your models, for your programs</b><br>
      A local server on port 7020 speaks the standard chat API, only from this PC, with a key.
    </td>
  </tr>
</table>

## A closer look

### Privacy proof

One click reads every open connection of LMZH's programs from Windows itself and tells you, in plain
words, whether anything left your PC.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/shot-privacy-dark.png"><img alt="LMZH Settings, Privacy: offline enforced by Windows, Privacy proof saying no connection has left this PC, Allow files reading and Internet access both off" src="assets/readme/shot-privacy-light.png" width="760"></picture>
</p>

### Your hardware, measured

Graphics and system memory, the engine LMZH picked for your card, and Allow spilling to RAM for models
a little too big.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/shot-models-dark.png"><img alt="LMZH Models page: graphics and system memory in use, the engine set to Automatic: NVIDIA (CUDA), and Allow spilling to RAM" src="assets/readme/shot-models-light.png" width="760"></picture>
</p>

### Ask before a tool runs

You see exactly what the model wants to send, then allow it once, for the chat, or not at all.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/shot-tool-dark.png"><img alt="LMZH asking: Use the tool Test › add_numbers? with the values the model wants to send, and the buttons Allow this once, Always allow this tool in this chat and Don't allow" src="assets/readme/shot-tool-light.png" width="760"></picture>
</p>

### Skills, scanned first

Every skill and tool server you add is checked by NVIDIA SkillSpector, on your PC and offline, before it
can be used.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/shot-skills-dark.png"><img alt="LMZH Skills page: NVIDIA skill scanner on, Skills on, and Add a skill folder" src="assets/readme/shot-skills-light.png" width="760"></picture>
</p>

## Quick start

1. **Install.** Download `LMZH-<version>-windows-x64-setup.exe` from [Releases](https://github.com/alzh0/LMZH/releases/latest) and run it. It installs for
   your Windows user only, with no admin prompt.
2. **Add a model.** On the Models page, add the folder where you keep your `.gguf` files, or turn on
   Internet access for a moment and find one in Discover. Will it fit? shows how each one would run.
3. **Chat.** Pick the model at the bottom of the chat and write your first message.

> [!TIP]
> Turn Internet access off again when you are done in Discover, or never turn it on, for the strictest
> privacy. Models you downloaded keep working offline.

## Download

Every file is on the [Releases](https://github.com/alzh0/LMZH/releases/latest) page, built by GitHub
from this repository (see the [code signing policy](#code-signing-policy)).

| System | File | Notes |
| :-- | :-- | :-- |
| **Windows 10 and 11**, 64-bit | `LMZH-<version>-windows-x64-setup.exe` | Installs for your user only, with no admin prompt, and adds a Start menu entry and a desktop shortcut. |
| **Windows 11 on ARM** | `LMZH-<version>-windows-arm64-beta-setup.exe` | Beta. The skill scanner runs as an x64 program. |
| **Linux**, x86-64 | `LMZH-<version>-linux-x64-beta.AppImage` | Beta. Make it executable and run it. |

Releases up to 0.2.1 used the older names `LMZH-Setup-<version>.exe` and `LMZH-Setup-<version>-arm64-beta.exe`.
Each release lists every file's SHA-256 in `SHA256SUMS-<version>.txt`.

> [!NOTE]
> Beta builds have not yet been tested on real hardware of their kind. Please report what you find with
> Settings › Help › Report a problem.

## Requirements

| | Needed | Better |
| :-- | :-- | :-- |
| **System** | Windows 10 or 11, 64-bit | Windows 11 on ARM and Linux work too, in beta |
| **Memory** | 8 GB of RAM | 16 GB or more for 7B to 14B models |
| **Graphics card** | None: LMZH can run models on the processor | NVIDIA (CUDA), or any AMD, Intel or other card with Vulkan |
| **Disk** | About 2.5 GB for LMZH, plus your models | A fast NVMe drive for giant models in Colibri |

## Features

### Privacy

- **Offline by default.** LMZH makes no internet connections unless you turn on Internet access
  yourself. It starts off, and LMZH asks you to confirm before it goes on.
- **Enforced by Windows.** With your OK, Windows Firewall blocks LMZH and the programs it runs while
  Internet access is off, a second lock behind LMZH's own.
- **Privacy proof.** A check in Settings reads every open connection of LMZH's programs from Windows
  itself and shows whether anything left your PC.
- **Your files stay closed.** LMZH never opens files on your PC from a chat unless you turn on Allow
  files reading, and then it asks you in the chat first.

### A calm chat window

- Saved chats with search and stars, and projects with their own instructions and files.
- Styles, Thinking on or off, edit and retry with reply versions, and branches.
- Pictures for models that can see, light and dark themes, keyboard shortcuts and `/` commands.

### Models and hardware

- **Will it fit?** shows the expected speed and the longest context that fits, before you download.
- An automatic memory plan, Allow spilling to RAM (off by default), several models loaded at once, and
  draft models for faster writing (speculative decoding).
- The graphics card is freed when a model sits idle for 30 minutes (on by default).
- **Colibri** runs very large mixture-of-experts models, with experts streamed from a fast NVMe drive
  (Windows).

LMZH picks the engine for your hardware by itself:

| Hardware | Engine | In LMZH |
| :-- | :-- | :-- |
| NVIDIA graphics | CUDA | Included |
| AMD, Intel and other graphics | Vulkan | Included |
| No graphics card | Processor only | Included |
| AMD Radeon, faster | ROCm | Downloads when you ask |
| Intel Arc, faster | SYCL | Downloads when you ask |

### Skills and tools

- Skills in the open SKILL.md format, with a built-in skill maker.
- Tools from MCP servers. LMZH asks before each tool runs, and tools stay off while you are offline
  unless you choose "Run while offline" for one.
- The NVIDIA SkillSpector scanner checks every skill and tool server you add, on your PC, before it can
  be used.

### Images (beta)

- Make pictures on your PC with an open picture model (FLUX.2 [klein] 4B, Z-Image Turbo, SDXL and others), run
  by [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp), which downloads when you ask.
- Ask for a picture in a chat: the chat model writes the prompt, you see it and may change it before anything is
  made. Or type `/image` and your own words.
- Start from a picture (vary it, or edit it with FLUX.2 [klein]), enlarge pictures 2× or 4×, and add styles (LoRA).
- Prompts and pictures stay on your PC. Every picture carries a machine-readable "AI-generated" mark; your prompt
  goes into the file only if you turn that on.
- Picture models are separate downloads under their own licenses, shown before you download them. You are
  responsible for the pictures you make and how you use them.

### For developers

A local API server on port 7020 that other programs on your PC can call (OpenAI-style, with a key), plus
small Python and JavaScript clients and a command-line tool in [clients](clients).

```bash
curl http://127.0.0.1:7020/v1/chat/completions \
  -H "Authorization: Bearer $LMZH_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

## Bring your own models

LMZH ships no chat models, only a tiny built-in helper model (Qwen3.5 0.8B, Apache 2.0) that names chats
and explains words; it runs on the processor and can be turned off in Settings › Models. Add the folder
where you keep your `.gguf` files on the Models page, or download models in Discover.

> [!IMPORTANT]
> Each model comes under its own license, shown with it in Discover, which you accept with the model's
> maker.

## FAQ

<details>
<summary><b>Is LMZH really free?</b></summary>

Yes. LMZH is free and its code is open under the MIT license. There is no account, no subscription
and nothing locked behind a payment.

</details>

<details>
<summary><b>Does anything I type leave my computer?</b></summary>

Not while Internet access is off, which is how LMZH starts. Your chats, files and settings stay in
LMZH's folders on your PC. When Internet access is on, LMZH only reaches the sites you use it for:
Hugging Face for Discover, GitHub for engine downloads, and any tool server you added yourself.
Privacy proof in Settings shows every connection it has open, read from Windows itself.

</details>

<details>
<summary><b>Do I need a graphics card?</b></summary>

No, but it helps a lot. LMZH picks an engine for your hardware: CUDA for NVIDIA cards, Vulkan for AMD,
Intel and other graphics, or the processor alone. Will it fit? tells you before a download how a model
should run on your PC.

</details>

<details>
<summary><b>Why does Windows ask for permission when I switch Internet access?</b></summary>

Offline mode adds block rules to Windows Firewall for LMZH and the programs it ships. Changing firewall
rules needs administrator rights, so Windows shows its own prompt. If you say no, LMZH's own lock still
keeps it offline.

</details>

<details>
<summary><b>Windows warns me when I open the installer. Is that normal?</b></summary>

Yes, for now. The installer is not code-signed yet, so Windows SmartScreen can show "Windows protected
your PC" for a new download. Click More info, then Run anyway. Code signing is planned.

</details>

<details>
<summary><b>Is there a Mac version?</b></summary>

Not yet. LMZH is for Windows, with Windows on ARM and Linux builds in beta.

</details>

## Build from source

<details>
<summary>LMZH is an Electron app written in TypeScript and React. Show how to build it.</summary>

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

</details>

## Help and support

- **Something not working?** In LMZH, open Settings › Help › Report a problem (or type `/report` in a
  chat). It fills in the technical details for you and shows everything before you send it. You can also
  [open an issue](https://github.com/alzh0/LMZH/issues).
- **Support LMZH.** LMZH is free, with no account, no subscription and nothing locked behind a payment.
  If it is useful to you, you will soon be able to sponsor its work on GitHub Sponsors.

## Code signing policy

Windows releases are built by GitHub Actions from this repository and will be signed through the SignPath
Foundation (application pending). Free code signing provided by [SignPath.io](https://about.signpath.io),
certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [alzh0](https://github.com/alzh0)
- Approvers: [alzh0](https://github.com/alzh0)

Privacy: this program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it. See the [Privacy Policy](https://lmzh.app/privacy).

## License and third-party notices

LMZH's own code is under the [MIT license](LICENSE). It ships other open source parts under their own
licenses (llama.cpp, Electron, Node.js, Python, uv, NVIDIA SkillSpector and others), NVIDIA's CUDA
runtime files under NVIDIA's license, and the helper model under Apache 2.0: see
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) and the [licenses](licenses) folder.

LMZH is an independent project. It is not affiliated with, endorsed by or sponsored by NVIDIA,
AMD, Intel, Hugging Face, the llama.cpp project, any AI company or any model maker. Product names
belong to their owners.

<p align="center"><sub>LM Manager LMZH · free and open source, made by alzh0 · <a href="https://lmzh.app">lmzh.app</a> · <a href="#readme-top">Back to top</a></sub></p>
