<p align="center"><img src="assets/icon.png" alt="Orvion" width="100"></p>

# Orvion 3

**Your local AI, optimized for your hardware.**

[![Latest release](https://img.shields.io/github/v/release/Kaelvorn78/orvion-desktop?color=0284c7)](https://github.com/Kaelvorn78/orvion-desktop/releases/latest)
![Windows](https://img.shields.io/badge/Windows-x64%20%7C%20stable-0078D4)
[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%7C%20preview-64748b)](https://github.com/Kaelvorn78/orvion-desktop/pull/12)
[![Android](https://img.shields.io/badge/Android-ARM64%20%7C%20preview-3DDC84)](https://github.com/Kaelvorn78/orvion-desktop/pull/13)
[![GPLv3 license](https://img.shields.io/badge/license-GPLv3-blue)](LICENSE)
[![CI Windows](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml/badge.svg)](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml)

[Français](README.md) · **English**

Orvion is a free and open-source (GNU GPLv3) application that brings local AI tools together in one interface. Its goal is to make the most of **the hardware you actually have**, rather than imposing a single engine, model or configuration on every device.

AI chat, voice, vision, memory, local document retrieval, automation and service monitoring are available from the dashboard. Local inference needs no paid subscription or API. Remote services and web search are explicit options.

**[Download Orvion for Windows](https://github.com/Kaelvorn78/orvion-desktop/releases/latest)** · **[User guide (FR)](docs/GUIDE.md)** · **[FAQ (FR)](docs/FAQ.md)** · **[Development in progress](https://github.com/Kaelvorn78/orvion-desktop/pulls)**

## AI that adapts to your hardware

| Step | What Orvion does |
|---|---|
| 1. Detect | CPU, available RAM, GPU and VRAM or unified memory, storage; thermal constraints on Android. |
| 2. Select | Recommend compatible engines and rank models by resources and goal: balanced, responsiveness, coding or quality. |
| 3. Optimize | Suggest quantization, context size and suitable settings with headroom for the operating system. |
| 4. Measure | Compare models in the Arena and use available generation metrics, rather than promising theoretical throughput or imposing a universal engine. |

## Platforms and availability

| Platform | Engines and technologies | Status |
|---|---|---|
| **Windows 10 / 11 x64** | Electron / Node.js, Python, Strata, Ollama, LM Studio and OpenAI-compatible APIs; NVIDIA, AMD, Intel Arc or CPU. | **Stable release**: [Releases](https://github.com/Kaelvorn78/orvion-desktop/releases/latest). |
| **macOS 15+ Apple Silicon (ARM64)** | Native Electron, MLX-LM with Metal, Ollama, Orvion Sense and native macOS TTS. | **Preview**: locally built DMG and tests on M3 Max / macOS 27.3. [Port #12](https://github.com/Kaelvorn78/orvion-desktop/pull/12). |
| **Android 10+ ARM64** | Native Kotlin, Google AI Edge LiteRT-LM (CPU, experimental GPU), quantized local models; optional private Mac/PC server. | **Development preview**: Kotlin compilation and unit tests passed; APK and on-device inference are not yet validated. [Port #13](https://github.com/Kaelvorn78/orvion-desktop/pull/13). |

> macOS and Android are separate development branches, not part of the Windows release. Features and acceleration depend on platform, engine and model.

## Windows interface preview

### Uncut 49-Second Local Demo (v3.0.1 — Antigravity UI)

![Orvion v3.0.1 — Antigravity UI, Guardian, Always-On, Swarm & MCP](docs/demo/orvion-v3-demo.gif)

> [Watch / download 720p HD MP4 (1.76 MB)](docs/demo/orvion-v3-demo.mp4) — **Antigravity** AI Chat (Orvi + `Autopilot / Swarm`), **Settings & Guardian** (DPAPI / Keychain, HMAC bridge), **Local Intelligence & Always-On**, Live PC Telemetry & Arena, Offline BM25/OCR RAG + Local Meeting Notes, Supervised MCP, Offline Voice & `Ctrl+K` Command Palette.

| Dashboard (Live PC Telemetry) | Models & Hardware Auto-Tuning |
|---|---|
| ![Orvion Dashboard](docs/screenshots/01-dashboard.png) | ![Models and Hardware](docs/screenshots/02-models.png) |
| **Voice & Style (Piper + Kokoro + Whisper)** | **Shared Memory & Offline Local RAG** |
| ![Voice and Style](docs/screenshots/03-voice-style.png) | ![Memory and Local RAG](docs/screenshots/04-knowledge-rag.png) |
| **Antigravity AI Chat (Orvi, Autopilot/Swarm, RAG)** | **Supervised Agent, Web Reader, Faces & MCP** |
| ![Antigravity AI Chat](docs/screenshots/05-chat-ai.png) | ![Supervised Agent, Web, Faces and MCP](docs/screenshots/06-agent-web-faces.png) |
| **Antigravity Settings (General)** | **Guardian & Encrypted System Vault** |
| ![Antigravity Settings](docs/screenshots/07-settings-antigravity.png) | ![Guardian and System Vault](docs/screenshots/08-guardian-alwayson.png) |

---

## What you can do

| Feature | Use case |
|---|---|
| **AI Chat and Arena** | Chat with local LLMs, compare responses, stream text and analyze images with a compatible model. |
| **Orvion Sense** | Whisper speech recognition, Piper/Kokoro speech synthesis and native macOS voice in the port; user-controlled camera and mic. |
| **Memory and RAG** | Index TXT, MD, PDF, DOCX and code, query your local sources and revisit conversations. |
| **Supervised agents and MCP** | Local tools with human approval, routines, optional web search and Hermes in the Windows release. |
| **Monitoring** | Inspect actual resources, select suitable models and start or stop services; Mac system diagnostics without an LLM in the macOS preview. |
| **Productivity and interface** | Work modes, profiles, isolated workspaces, command palette, chat export, configurable dashboard and FR/EN. |

<details>
<summary><strong>Detailed feature list for Windows v3.0.1</strong></summary>

- **Antigravity UI, Guardian, Always-On & Local Intelligence (v3.0.1)**: clean **Antigravity-style** interface (unified title bar, conversation sidebar + dedicated searchable Settings sub-navigation, light/dark theme, live FR/EN reactivity), **Orvi** companion, native **Guardian & System Vault** broker (DPAPI / Keychain, persistent emergency stop, minimal audit log, HMAC-signed Sense bridge), encrypted opt-in **Orvi Always-On** scheduler, **SHA-256**-verified copy-only file organizer, **Autopilot / Swarm / Private Mesh**, **smart Strata / Ollama orchestration** (keeps Ollama off while Strata runs, auto-fails over if Strata stops, wakes both only in **Arena**), and direct `node.exe` resolution for Windows `npx` / `.cmd` MCP servers (`shell: false`).

- **100% GPLv3, zero HF token**: **Orvion Sense** (`modules/orvion-sense`) installs in **1 click** from the dashboard (*Install Sense*, live progress bar, auto-installs `uv` via `winget` if missing, persistent `.venv` under `%LOCALAPPDATA%\Orvion\sense\.venv`).
- **Editable Long-Term Memory & Offline Local RAG**:
  - **Shared memory** (`%LOCALAPPDATA%\Orvion\memory.json`) synced across **AI Chat**, **Orvion Sense**, and **Hermes Telegram (`SOUL.md`)**, toggle or delete items in 1 click.
  - **Offline BM25 RAG** (`.txt`, `.md`, `.pdf`, `.docx`, source code): drag-and-drop files or folders, instant local search, source badges in Chat, and `rag_sources` in Orvion Sense.
- **Windows Hardware Adaptation**: detects GPU/VRAM (**NVIDIA**, **AMD**, **Intel Arc**, or **CPU-only**), RAM, CPU threads, and free disk, ranking models (*Optimal*, *Good*, *Tight*, *Incompatible*) with tuned `context`, `KV`, `vision`, and `asrDevice` defaults.
- **Bilingual UI (FR / EN)**: instant `FR | EN` toggle persisted in config.
- **1-Click Modes** (Dashboard & System Tray):
  - **Max AI Mode**: active LLM (Strata or Ollama) + Hermes Telegram + Orvion Sense.
  - **Game Mode (Free VRAM)**: cleanly stops the LLM and Orvion Sense to give VRAM back to your GPU.
  - **Desk Mode**: LLM + Telegram only (mic & camera off).
  - **Stop all**: cleanly shuts down the whole stack.
- **Model Selector & Downloader**: Ollama (`winget` install, live pull/rm), Strata (`Compact` / `Balanced-v3` with `.part` resume & **SHA-256** verification), or any custom OpenAI-compatible API.
- **Voice & Style (Piper + Whisper CPU)**: 5 free French Piper voices (on-demand download + offline preview), speed control, Whisper model selector (`tiny` → `large-v3-turbo`), local hands-free wake word ("Orvion"), and 7 personality presets synced everywhere.
- **Full-Screen Main-Display Standby Mode** (`Ctrl+Shift+O`, Dashboard, or System Tray): ambient clock, local weather, animated Orvion orb, presence-aware wake, hands-free *"Orvion"* wake word, and large streaming spoken replies.
- **Screen Vision & Local Video Analysis**: 1-click **Screen** capture in AI Chat / **Look at my screen** in Orvion Sense (RAM-only), plus **Analyze video** in *Memory & Documents* (PyAV keyframes + local Whisper transcript → indexed into local RAG).
- **Daily Productivity Suite (v3.0.0)**: **Universal Windows Dictation (`Ctrl+Alt+D`)** into any app without stealing focus (Whisper CPU + Win32 `SendInput` Unicode up to 1,200 chars), **100% Local Meeting Notes** (WASAPI loopback + mic → structured Markdown summary → auto-indexed into RAG, zero external bot), **1-Click / Voice Routines** (4 built-in presets + custom routines), and **Smart PC Resource Alerts** (configurable VRAM/RAM/GPU temp/CPU thresholds with 1-click fixes).
- **Intelligence, Agent & RAG Suite (v3.0.0)**: **Supervised Local MCP Client** (pure Node.js JSON-RPC 2.0 `stdio` — Filesystem, SQLite, Git, Obsidian, Home Assistant — mandatory human/voice approval on every tool call), **RAG Watch Folder + Local WinRT OCR** (`fr-FR`/`en-GB`, 0 MB VRAM), **Assisted Long-Term Memory** (1-click *"Remember?"* suggestions + expiring TTL memories), and **Side-by-Side Local Model Arena** (streaming comparison with TTFT and `tok/s` winner).
- **UX, Prompts & Multi-Monitor (v3.0.0)**: **Drag & drop** dashboard categories + **named presets** (*Dev*, *Streaming*, *Monitoring* + custom), per-workspace **slash prompt library** (`/resume`, `/mail`, `/trad`, `/code-review` + custom), **Markdown / PDF chat export**, **target display selector** (*Standby*, *AirControl*, *Mini-widget*), floating **desktop mini-widget** (clock, mic, CPU/VRAM), and first-launch **Essential (recommended) vs Expert UI** choice.
- **Customizable Categorized Dashboard & Live PC Charts (v2.10.0)**: **5 collapsible, filterable categories** (*Modes*, *Resources*, *Services*, *Tools*, *Actions*), **4 layouts** (*Classic*, *PC Monitoring*, *2-Column*, *Essential*), **3 display modes** (*Cards*, *Compact*, *List*), and **4 real-time local Canvas charts** (**CPU**, **RAM**, **GPU/VRAM + temperature**, **Disk & tok/s**) rendered as *Curves*, *Bars*, or *Gauges* (zero external dependencies, dark/light theme aware).
- **Full PC, Windows & Microsoft Edge Voice + Gesture Control**: **66 allowlisted Win32 actions** (volume, media, PC status via `GlobalMemoryStatusEx`/`GetSystemPowerStatus`, system shortcuts, Unicode editing, apps/folders/settings, **19 Edge browser commands** with anti-SSRF & accidental-close guard) with mandatory voice confirmation (*"d'accord"* / *"ok"*) for sensitive actions (sleep, restart, shutdown, close window).
- **Orvion AirControl — Minority Report Mode (`Ctrl+Shift+M`)**: 21-point 3D hand tracking (MediaPipe Apache-2.0, CPU, 0 MB VRAM, **1€ filter**, pinch hysteresis, thumb-up pose, HUD hold reticle) + dedicated **Edge Browser** gesture mode.
- **Supervised Agent, Safe Web Reader & Local Face Recognition**: `/agent <goal>` (mandatory per-step human approval), `/web <url>` (anti-SSRF + domain allowlist), and **478-point local face recognition** (zero photos stored, automatic workspace switching) both in a dedicated tab and directly inside **AI Chat**.
- **Global QuickBar (`Alt+Space`), Live Voice Mode & *Hey Orvion***: 16 kHz mono WAV capture + 450 ms pre-roll + adaptive EMA VAD (`Whisper Small` CPU + anti-hallucination filter), **Piper** (GPLv3) & **Kokoro-ONNX** (Apache-2.0) voices, sentence-by-sentence streaming TTS with barge-in, **hybrid RAG**, **isolated workspaces**, and **light/dark theme**.
- **Professional UI & Hardened Electron Security (v2.9.0)**: `requestAnimationFrame`-throttled Markdown streaming (60 fps), chat history search, 4 quick-start cards, strict session permissions, `will-navigate` / `setWindowOpenHandler` / `will-attach-webview` guards on all windows, 5 MB rotated secret-redacted `crash.log`, **Camera / Mic Privacy** shortcuts, opt-in updates, Watchdog, rollback backups, **DPAPI** vault, `.env` ACLs, **PIN lock**, **Strict Offline Mode**, and **`Ctrl+K` Command Palette**.

</details>

## Architecture

```text
        Orvion: interface · selection · orchestration · monitoring
                                   |
                 Hardware detection and recommendations
                   /              |                 \
           Windows x64       macOS ARM64        Android ARM64
          Strata / Ollama     MLX-LM / Ollama    LiteRT-LM CPU/GPU*
            Electron            Electron             Kotlin
                |                  |
       Orvion Sense / Python    Sense / native voice
       Hermes / RAG / MCP       Local diagnostics

       * Experimental GPU acceleration on Android.
```

Desktop shares an Electron/Node.js core and Python modules where appropriate. Specialized inference engines handle computation on each platform; Android uses Kotlin and a native runtime. Hardware and workload guide the choice of language and engine: JavaScript/Node.js for the interface and orchestration, Python for specialized modules, Kotlin for Android, and native runtimes for accelerated computation.

## Windows installation

### End Users (Windows Installer)
1. Download `Orvion-Setup-<version>.exe` from the latest [**Release**](https://github.com/Kaelvorn78/orvion-desktop/releases/latest).
2. Run the installer (user scope, no admin rights required).
3. Launch **Orvion** and click **Install Sense** once on the *Orvion Sense* card.

### Updating Sense from 3.0.1 onward

Sense uses Python 3.11 through 3.13 or `uv`. Orvion checks dependencies locally. If an update is needed, stop Sense on the dashboard, choose **Update Sense**, then start it again. Strict offline mode blocks downloads. The update preserves the Python environment, models and settings.

The 3.0.0 checksum file joins two entries on one line. For that version compare `Get-FileHash .\Orvion-Setup-3.0.0.exe` with the installer's SHA-256 digest on GitHub.

> **SmartScreen note**: until free OSS code signing via **SignPath Foundation** is enabled (see [docs/RELEASE_SIGNING.md](docs/RELEASE_SIGNING.md)), verify the source and `SHA256SUMS.txt` before deciding whether to run the installer.

### Developers (from source)

```powershell
git clone https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
npm ci
node node_modules/electron/install.js
npm run icon
npm run test:core
npm run test:e2e
npm start
```

Build the Windows NSIS installer:

```powershell
npm run build
# Output: dist/Orvion-Setup-3.0.1.exe
```

## Try the preview ports

### macOS (Apple Silicon)

[View the port source and status](https://github.com/Kaelvorn78/orvion-desktop/pull/12). The `feature/macos-arm64` branch builds an ARM64 DMG locally on a Mac with no required GitHub Actions or paid Apple Developer account.

```bash
git clone --branch feature/macos-arm64 https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
npm ci
node node_modules/electron/install.js
npm run test:core
npm run test:platform
npm run build:mac -- --config.mac.identity=- --config.mac.notarize=false
# dist/Orvion-3.0.1-mac-arm64.dmg (locally signed, not notarized)
```

The port includes an adaptive MLX catalog and retains Ollama; actual MLX inference still needs benchmarking on target models and machines. Sense was tested locally (Whisper ASR, native French TTS and vision API with test data). macOS controls access to the microphone, camera and sensitive operations. Windows-specific features (AirControl, system-wide dictation, WinRT OCR, WASAPI audio, Hermes) have not reached parity.

### Android

See the [Android guide](https://github.com/Kaelvorn78/orvion-desktop/blob/feature/android-arm64/docs/ANDROID.md) and [port #13](https://github.com/Kaelvorn78/orvion-desktop/pull/13). This branch provides a local LiteRT-LM engine, RAM- and thermal-aware model recommendations, and explicit import of .litertlm models with SHA-256 verification. Model weights are not bundled. The separate remote option uses a server explicitly chosen by the user; it is never an automatic fallback.

## Testing & CI

The Windows workflow runs on `windows-latest`:
- `pytest modules/orvion-sense/tests -v` (Python tests covering localhost guard, Piper/Kokoro catalog, motion detection, fuzzy wake word, ASR preprocessing & anti-hallucination filter, SSE sentence splitting, web search & offline guard, shared memory & RAG, Minority Report 1€ filter & hysteresis, face embeddings, Edge & full Windows voice control)
- `npm run test:core`, `npm run test:guardian`, `npm run test:always-on`, `npm run test:intelligence`, and `node scripts/test-workspace-renderer.js` (covering hardware tiers, recommendations, secret redaction, Piper/Kokoro voices, TOML patcher, autostart generator, SemVer, memory CRUD, hybrid RAG, workspaces, wake-word, web reader anti-SSRF, supervised agent & confirmation parser, Guardian broker & vault, Always-On scheduler, Autopilot/Swarm/Mesh, Windows MCP `npx`/`.cmd` resolution, and Antigravity UI wiring)
- `npm run test:e2e` (Playwright Electron E2E test: light/dark & FR/EN toggles, all tabs, chat controls & search, memory CRUD, `Ctrl+K`)
- NSIS installer build + `SHA256SUMS.txt` + automatic GitHub Release on `v*` tags

## Security & privacy

- In local mode, conversations and documents stay on the device. Local services bind to loopback by default.
- An explicitly chosen remote server receives the requests sent to it; web search uses the internet. Strict offline mode is available for compatible features.
- No built-in telemetry; third-party engine and model access requirements and licenses may differ.
- See [SECURITY.md](SECURITY.md), [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) and [Code signing & WinGet guide](docs/RELEASE_SIGNING.md). Verify the origin and integrity of installers.

## Ecosystem and contributions

Desktop integrates [Strata](https://github.com/Niko1221/Strata), [Ollama](https://ollama.com), [Hermes Agent](https://github.com/NousResearch/hermes-agent), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and [Piper](https://github.com/rhasspy/piper). The preview ports add [MLX-LM](https://github.com/ml-explore/mlx-lm) and [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM). Third-party software and model licenses apply.

Contributions are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md).

## License

Licensed under [GNU GPLv3 (`GPL-3.0-only`)](LICENSE).
