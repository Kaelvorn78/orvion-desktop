# Orvion

[![CI & Build Windows](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml/badge.svg)](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml)
![Version](https://img.shields.io/badge/version-3.0.0-0284c7)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-1e293b)
![License](https://img.shields.io/badge/license-GPLv3-blue)
![Electron](https://img.shields.io/badge/Electron-45-38bdf8)

[Français](README.md) · **English**

**100% local, 100% free (GNU GPLv3)** Windows desktop hub to install, auto-tune for your hardware, and orchestrate a private AI stack: **local LLMs (Strata, Ollama, LM Studio, any OpenAI-compatible API)**, **shared long-term memory & offline local RAG (TXT/MD/PDF/DOCX)**, **Telegram bot & morning briefing**, and **Orvion Sense** (**offline Piper TTS, Whisper CPU ASR, local wake word, WebRTC mirror & on-demand web search** — zero noncommercial dependencies, zero Hugging Face token required).

> **Documentation** (French): [User Guide PDF](docs/Guide-Utilisation-Orvion.pdf) · [Markdown Guide](docs/GUIDE.md) · [FAQ](docs/FAQ.md) · [Code Signing & WinGet](docs/RELEASE_SIGNING.md)

## Screenshots

### Uncut 47-Second Local Demo

![Orvion v3.0.0 — 47s Uncut Local Demo](docs/demo/orvion-v3-demo.gif)

> [Watch / download 720p HD MP4 (1.9 MB)](docs/demo/orvion-v3-demo.mp4) — Live Dashboard & PC telemetry charts, Local Model Arena, AI Chat (Voice / AirControl / Slash Prompts), Offline BM25 RAG & Local Meeting Notes, Supervised MCP & `Ctrl+K` Command Palette.

| Dashboard (4 GPLv3 services) | Models & Hardware Auto-Tuning |
|---|---|
| ![Orvion Dashboard](docs/screenshots/01-dashboard.png) | ![Models and Hardware](docs/screenshots/02-models.png) |
| **Voice & Style (Piper + Whisper)** | **Shared Memory & Offline Local RAG** |
| ![Voice and Style](docs/screenshots/03-voice-style.png) | ![Memory and Local RAG](docs/screenshots/04-knowledge-rag.png) |
| **AI Chat (Live, Voice, Agent, RAG)** | **Supervised Agent, Web Reader & Faces** |
| ![AI Chat](docs/screenshots/05-chat-ai.png) | ![Supervised Agent, Web and Faces](docs/screenshots/06-agent-web-faces.png) |

---

## Key Features

- **100% GPLv3, zero HF token**: **Orvion Sense** (`modules/orvion-sense`) installs in **1 click** from the dashboard (*Install Sense*, live progress bar, auto-installs `uv` via `winget` if missing, persistent `.venv` under `%LOCALAPPDATA%\Orvion\sense\.venv`).
- **Editable Long-Term Memory & Offline Local RAG**:
  - **Shared memory** (`%LOCALAPPDATA%\Orvion\memory.json`) synced across **AI Chat**, **Orvion Sense**, and **Hermes Telegram (`SOUL.md`)**, toggle or delete items in 1 click.
  - **Offline BM25 RAG** (`.txt`, `.md`, `.pdf`, `.docx`, source code): drag-and-drop files or folders, instant local search, source badges in Chat, and `rag_sources` in Orvion Sense.
- **Universal Hardware Adaptation**: detects GPU/VRAM (**NVIDIA**, **AMD**, **Intel Arc**, or **CPU-only**), RAM, CPU threads, and free disk, ranking models (*Optimal*, *Good*, *Tight*, *Incompatible*) with tuned `context`, `KV`, `vision`, and `asrDevice` defaults.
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

## Quick Start

### End Users (Windows Installer)
1. Download `Orvion-Setup-3.0.0.exe` from the latest [**Release**](https://github.com/Kaelvorn78/orvion-desktop/releases/latest).
2. Run the installer (user scope, no admin rights required).
3. Launch **Orvion** and click **Install Sense** once on the *Orvion Sense* card.

> **SmartScreen note**: until free OSS code signing via **SignPath Foundation** is enabled (see [docs/RELEASE_SIGNING.md](docs/RELEASE_SIGNING.md)), verify `SHA256SUMS.txt` and click *More info → Run anyway*.

### Developers (from source)

```powershell
git clone https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
npm install
node node_modules/electron/install.js
npm run icon
npm run test:core
npm run test:e2e
npm start
```

Build the Windows NSIS installer:

```powershell
npm run build
# Output: dist/Orvion-Setup-3.0.0.exe
```

## Testing & CI

Every push and PR runs on `windows-latest`:
- `pytest modules/orvion-sense/tests/test_sense.py -v` (16 Python tests: localhost guard, Piper/Kokoro catalog, motion detection, fuzzy wake word, ASR preprocessing & anti-hallucination filter, SSE sentence splitting, web search & offline guard, shared memory & RAG, Minority Report 1€ filter & hysteresis, face embeddings, Edge & full Windows voice control)
- `npm run test:core` (20 test suites: hardware tiers, recommendations, secret redaction, Piper/Kokoro voices, TOML patcher, autostart generator, SemVer, memory CRUD, hybrid RAG, workspaces, wake-word, web reader anti-SSRF, supervised agent & confirmation parser)
- `npm run test:e2e` (Playwright Electron E2E test: light/dark & FR/EN toggles, all tabs, chat controls & search, memory CRUD, `Ctrl+K`)
- NSIS installer build + `SHA256SUMS.txt` + automatic GitHub Release on `v*` tags

## Security & Privacy

- Local services bind to `127.0.0.1` only (DNS-rebinding `Host` guard on Orvion Sense).
- Zero telemetry, zero cloud chat storage.
- Uncensored (*abliterated*) models must be used legally and responsibly.
- See [SECURITY.md](SECURITY.md) to report a vulnerability and [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) for our **SignPath Foundation** signing policy *(free code signing provided by SignPath.io, certificate by SignPath Foundation)*.

## License

Licensed under [GNU GPLv3 (`GPL-3.0-only`)](LICENSE).
