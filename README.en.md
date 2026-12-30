# Orvion

[![CI & Build Windows](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml/badge.svg)](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml)
![Version](https://img.shields.io/badge/version-2.5.0-0284c7)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-1e293b)
![License](https://img.shields.io/badge/license-GPLv3-blue)
![Electron](https://img.shields.io/badge/Electron-45-38bdf8)

[Français](README.md) · **English**

**100% local, 100% free (GNU GPLv3)** Windows desktop hub to install, auto-tune for your hardware, and orchestrate a private AI stack: **local LLMs (Strata, Ollama, LM Studio, any OpenAI-compatible API)**, **shared long-term memory & offline local RAG (TXT/MD/PDF/DOCX)**, **Telegram bot & morning briefing**, and **Orvion Sense** (**offline Piper TTS, Whisper CPU ASR, local wake word, WebRTC mirror & on-demand web search** — zero noncommercial dependencies, zero Hugging Face token required).

> **Documentation** (French): [User Guide PDF](docs/Guide-Utilisation-Orvion.pdf) · [Markdown Guide](docs/GUIDE.md) · [FAQ](docs/FAQ.md) · [Code Signing & WinGet](docs/RELEASE_SIGNING.md)

## Screenshots

| Dashboard (4 GPLv3 services) | Models & Hardware Auto-Tuning |
|---|---|
| ![Orvion Dashboard](docs/screenshots/01-dashboard.png) | ![Models and Hardware](docs/screenshots/02-models.png) |
| **Voice & Style (Piper + Whisper)** | **Shared Memory & Offline Local RAG** |
| ![Voice and Style](docs/screenshots/03-voice-style.png) | ![Memory and Local RAG](docs/screenshots/04-knowledge-rag.png) |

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
- **Safe Windows Voice & Gesture Control (strict whitelist)**: volume, media keys, `Alt+Tab`, Show Desktop (`Win+D`), allowlisted apps, and Lock Screen (**mandatory confirmation**), driven by FR/EN voice commands or opt-in webcam gestures (`gestures.js`, 0 MB VRAM, OSD overlay + anti-bounce cooldown).
- **Zero-Friction UX & Security**: direct **Camera / Mic Privacy** shortcuts (`ms-settings:privacy-*`) in Dashboard & **Doctor**, **opt-in** GitHub update notifications, Watchdog auto-restart, timestamped backups & rollback, Windows **DPAPI** secret vault, `.env` NTFS ACL hardening, optional **PIN lock** (`scrypt`), **Strict Offline Mode**, **anonymized diagnostic export**, and **`Ctrl+K` Command Palette**.

## Quick Start

### End Users (Windows Installer)
1. Download `Orvion-Setup-2.5.0.exe` from the latest [**Release**](https://github.com/Kaelvorn78/orvion-desktop/releases/latest).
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
# Output: dist/Orvion-Setup-2.5.0.exe
```

## Testing & CI

Every push and PR runs on `windows-latest`:
- `pytest modules/orvion-sense/tests/test_sense.py -v` (8 Python tests: localhost guard, Piper catalog, motion detection, wake word, SSE sentence splitting, web search & offline guard, shared memory & RAG)
- `npm run test:core` (hardware tiers, recommendations, secret redaction, Piper voices, TOML patcher, autostart generator, SemVer, memory CRUD, RAG MD/DOCX/BM25)
- `npm run test:e2e` (Playwright Electron E2E test: FR/EN toggle, tab navigation, memory CRUD, `Ctrl+K`)
- NSIS installer build + `SHA256SUMS.txt` + automatic GitHub Release on `v*` tags

## Security & Privacy

- Local services bind to `127.0.0.1` only (DNS-rebinding `Host` guard on Orvion Sense).
- Zero telemetry, zero cloud chat storage.
- Uncensored (*abliterated*) models must be used legally and responsibly.
- See [SECURITY.md](SECURITY.md) to report a vulnerability and [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) for our **SignPath Foundation** signing policy *(free code signing provided by SignPath.io, certificate by SignPath Foundation)*.

## License

Licensed under [GNU GPLv3 (`GPL-3.0-only`)](LICENSE).
