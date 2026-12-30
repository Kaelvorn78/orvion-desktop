# Orvion

[![CI & Build Windows](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml/badge.svg)](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml)
![Version](https://img.shields.io/badge/version-2.5.0-0284c7)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-1e293b)
![License](https://img.shields.io/badge/license-GPLv3-blue)
![Electron](https://img.shields.io/badge/Electron-45-38bdf8)

**Français** · [English](README.en.md)

Application bureau Windows **100 % locale et 100 % libre (GNU GPLv3)** permettant d'installer, adapter à son matériel et piloter une pile complète d'intelligence artificielle privée : **LLM locaux (Strata, Ollama, LM Studio, API compatible OpenAI)**, **mémoire longue locale & RAG hors-ligne (TXT/MD/PDF/DOCX)**, **bot Telegram & briefing matinal**, et **Orvion Sense** (**voix Piper FR, écoute Whisper CPU, mot d'activation local, miroir WebRTC et recherche web à la demande** — sans dépendance non commerciale ni jeton Hugging Face).

> **Documentation complète** : consultez le [Guide d'utilisation PDF](docs/Guide-Utilisation-Orvion.pdf), la [version Markdown](docs/GUIDE.md), la [FAQ](docs/FAQ.md) et le guide [Signature & WinGet](docs/RELEASE_SIGNING.md).

## Aperçu

| Tableau de bord (4 services GPLv3) | Modèles & Adaptation matérielle |
|---|---|
| ![Tableau de bord Orvion](docs/screenshots/01-dashboard.png) | ![Modèles et matériel](docs/screenshots/02-models.png) |
| **Voix & Style (Piper + Whisper)** | **Mémoire longue & RAG local hors-ligne** |
| ![Voix et Style](docs/screenshots/03-voice-style.png) | ![Mémoire et RAG local](docs/screenshots/04-knowledge-rag.png) |

---

## Fonctionnalités clés

- **100 % GPLv3, zéro jeton HF** : **Orvion Sense** (`modules/orvion-sense`) s'installe en **1 clic** depuis le tableau de bord (*Installer Sense*, barre de progression en direct + installation auto d'`uv` si absent + `.venv` persistant dans `%LOCALAPPDATA%\Orvion\sense\.venv`).
- **Mémoire longue locale & RAG hors-ligne** :
  - **Mémoire éditable** (`%LOCALAPPDATA%\Orvion\memory.json`) partagée entre **Chat IA**, **Orvion Sense** et **Hermes Telegram (`SOUL.md`)**, activable/supprimable en 1 clic.
  - **RAG local BM25** (`.txt`, `.md`, `.pdf`, `.docx`, code) : glisser-déposer de fichiers ou dossiers, recherche instantanée sans cloud, citations `Doc : ...` dans le Chat et `rag_sources` dans Orvion Sense.
- **Adaptation matérielle universelle** : détecte automatiquement GPU/VRAM (**NVIDIA**, **AMD**, **Intel Arc**, ou **CPU seul**), RAM, threads CPU et disque libre, puis note chaque modèle (*Optimal*, *Fluide*, *Limite*, *Incompatible*) avec ses réglages auto-adaptés (`context`, `KV`, `vision`, `asrDevice`).
- **Interface bilingue FR / EN** : bascule instantanée `FR | EN` dans la barre latérale (préférence persistée).
- **Modes en 1 clic** (tableau de bord et zone de notification Windows) :
  - **Mode IA Max** : LLM actif (Strata ou Ollama) + Hermes Telegram + Orvion Sense.
  - **Mode Jeu (Libérer VRAM)** : arrête proprement le LLM et Orvion Sense pour rendre la VRAM au GPU.
  - **Mode Bureau** : LLM + Telegram uniquement (micro et caméra coupés).
  - **Tout arrêter** : arrêt propre de toute la pile.
- **Sélecteur & téléchargeur de LLM** :
  - **Ollama** : démarrage/arrêt, téléchargement/suppression en direct et installation officielle via `winget`.
  - **Strata** : téléchargement intégré des packs `Compact` / `Balanced-v3` avec reprise (`.part`) et vérification **SHA-256**.
  - **API personnalisée** : compatible LM Studio, OpenRouter, vLLM, etc.
- **Voix & Style (Piper FR + Whisper CPU)** : 5 voix françaises libres **Piper** (*Siwis*, *Jessica UPMC*, *Pierre UPMC*, *Tom*, *Gilles* — téléchargement à la demande et aperçu audio hors-ligne), réglage de vitesse, choix du modèle **Whisper** (`tiny` → `large-v3-turbo`), mot d'activation mains libres (« Orvion ») et 7 styles/personnalités synchronisés partout.
- **Chat multimodal en streaming** : réponses mot à mot (SSE), Markdown sécurisé (code avec bouton *Copier*, tableaux, citations), glisser-déposer d'images, case **Docs locaux (RAG)**, lecture vocale **Piper CPU** et historique persistant.
- **Miroir WebRTC & recherche web** : caméra + micro locaux, détection de mouvement en RAM uniquement, streaming vocal phrase par phrase SSE et recherche web à la demande (`ddgs` + Wikipédia FR, bloquée en mode hors-ligne strict).
- **Mode Veille plein écran (écran principal)** : lancez-le depuis le tableau de bord, le System Tray ou **`Ctrl+Shift+O`** (horloge ambiante, météo locale, orbe animé, réveil sur présence caméra, veille vocale *« Dis Orvion »* et réponses vocales en grand format).
- **Vision d'écran & analyse vidéo locale** : bouton **Écran** dans le Chat IA / **Regarder mon écran** dans Orvion Sense (capture RAM uniquement), et bouton **Analyser vidéo** dans *Mémoire & Documents* (extraction audio Whisper + images clés PyAV → indexation immédiate dans le RAG local).
- **Pilotage Windows à la voix & par gestes (liste blanche sécurisée)** : volume, médias, `Alt+Tab`, bureau (`Win+D`), ouverture d'applications autorisées et verrouillage écran (avec **confirmation obligatoire**), en FR/EN via la voix ou via gestes webcam opt-in (`gestures.js`, 0 Mo VRAM, OSD visuel + cooldown anti-rebond).
- **UX zéro friction & sécurité** : raccourcis directs **Confidentialité Caméra / Micro** (`ms-settings:privacy-*`) dans le tableau de bord et **Doctor**, notification de mise à jour GitHub **strictement opt-in**, Watchdog, sauvegardes automatiques + rollback (`config.toml`, `SOUL.md`, `.env`), coffre-fort **DPAPI**, ACL NTFS `.env`, code **PIN** (`scrypt`), **Mode Hors-Ligne strict**, **Export diagnostic anonymisé** et **Palette `Ctrl+K`**.

## Architecture

```text
┌──────────────────────────────────────────────────────────────┐
│                     Orvion (Electron)                        │
│  Dashboard · Models · Voice · Chat · Memory/RAG · Doctor     │
└─────┬─────────────────┬─────────────────┬────────────────────┘
      │                 │                 │
      ▼                 ▼                 ▼
Strata / Ollama   Hermes Agent      Orvion Sense (8790)
(LLM local        (Telegram + Cron  100 % GPLv3 · 0 Mo VRAM
 8080 / 11434)     + SOUL.md mem)   Whisper + Piper + WebRTC
                                    + Web search + Shared RAG
```

## Prérequis

- **Windows 10 / 11 (64 bits)**
- **Node.js 20+** et **npm** (uniquement pour compiler depuis les sources)
- **Python 3.10+** ou **`uv`** (installé automatiquement via `winget` si absent lors du clic sur *Installer Sense*)
- Optionnel selon le matériel :
  - **GPU NVIDIA** (recommandé dès 8 Go VRAM ; 16 Go+ idéal pour `Qwen4-35B-A3B Compact` sur Strata)
  - **GPU AMD / Intel Arc / CPU seul** (via **Ollama** avec modèles quantisés légers)

## Installation rapide

### Pour les utilisateurs (installateur `.exe`)
1. Téléchargez `Orvion-Setup-2.5.0.exe` depuis la page [**Releases**](https://github.com/Kaelvorn78/orvion-desktop/releases/latest).
2. Lancez l'installateur (en français, sans droits administrateur requis).
3. Ouvrez **Orvion** depuis le Bureau ou le menu Démarrer : l'assistant analyse votre matériel et recommande le meilleur modèle.
4. Sur la carte **Orvion Sense**, cliquez sur **Installer Sense** une seule fois pour créer l'environnement Python local persistant (`%LOCALAPPDATA%\Orvion\sense\.venv`).

> **Note Windows SmartScreen** : tant que la signature gratuite **SignPath Foundation** n'est pas encore activée (voir [docs/RELEASE_SIGNING.md](docs/RELEASE_SIGNING.md)), Windows peut afficher *« Windows a protégé votre ordinateur »*. Cliquez sur **Informations complémentaires → Exécuter quand même** après avoir vérifié `SHA256SUMS.txt`.

### Pour les développeurs (depuis les sources)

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

Pour générer l'installateur Windows NSIS :

```powershell
npm run build
# Résultat : dist/Orvion-Setup-2.5.0.exe
```

## Structure du dépôt

```text
orvion-desktop/
├── .github/
│   ├── CODEOWNERS          # Revue obligatoire sur les fichiers sensibles
│   ├── dependabot.yml      # Mises à jour automatiques npm & GitHub Actions
│   ├── ISSUE_TEMPLATE/     # Modèles de tickets (bug & fonctionnalité)
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/build.yml # CI Windows (JS + pytest + Playwright E2E + NSIS + SignPath optionnel + SHA256SUMS)
├── assets/                 # Icône de l'application (PNG & ICO)
├── docs/
│   ├── screenshots/        # Captures d'écran propres (zéro PII)
│   ├── FAQ.md              # Foire aux questions et dépannage
│   ├── GUIDE.md            # Guide complet (source Markdown)
│   ├── RELEASE_SIGNING.md  # Guide SignPath Foundation & WinGet
│   └── Guide-Utilisation-Orvion.pdf
├── modules/
│   └── orvion-sense/       # Module voix, vision, WebRTC, recherche web & RAG/mémoire (100 % GPLv3)
├── scripts/
│   ├── capture-screenshots.js
│   ├── make-icon.py
│   ├── make-pdf.ps1
│   ├── make-winget-manifest.ps1
│   └── test-core.js
├── src/
│   ├── core/               # config, hardware, catalog, voices, memory, rag, security, doctor, strata_dl, env_store, chats
│   ├── renderer/           # index.html, styles.css, i18n.js, markdown.js, app.js
│   ├── main.js
│   └── preload.js
├── tests/e2e/              # Tests E2E Playwright (Electron)
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── LICENSE
├── SECURITY.md
└── package.json
```

## Sécurité et vie privée

- Écoute exclusivement sur `127.0.0.1` par défaut (garde anti-rebinding DNS sur Orvion Sense).
- Aucune télémétrie ni envoi de vos conversations à des serveurs tiers.
- Les modèles non censurés (*abliterated*) doivent être utilisés de manière légale et responsable.
- Voir [SECURITY.md](SECURITY.md) pour signaler une vulnérabilité et [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) pour la politique de signature **SignPath Foundation** *(free code signing provided by SignPath.io, certificate by SignPath Foundation)*.

## Écosystème & projets tiers (non redistribués)

| Projet / Ressource | Rôle | Source officielle | Licence amont |
|---|---|---|---|
| **Strata** | Moteur LLM local haute vitesse | https://github.com/Niko1221/Strata | MIT (voir aussi notices tierces / ggml) |
| **Ollama** | Runtime LLM multi-GPU / CPU | https://ollama.com | MIT (modèles soumis à leurs licences propres) |
| **Hermes Agent** | Agent Telegram & tâches planifiées | https://github.com/NousResearch/hermes-agent | MIT |
| **Qwen4-35B-A3B-abliterated-Strata** | Poids LLM téléchargés par l'utilisateur | https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata | Apache-2.0 |
| **faster-whisper / Whisper** | Reconnaissance vocale CPU/CUDA (Orvion Sense) | https://github.com/SYSTRAN/faster-whisper | MIT |
| **Piper TTS** | Synthèse vocale locale (Orvion Sense) | https://github.com/rhasspy/piper | GPL-3.0-or-later |
| **Voix françaises Piper** | Modèles ONNX téléchargés à la demande | https://huggingface.co/rhasspy/piper-voices | CC BY 4.0 / CC BY-SA 4.0 / AGPLv3 / CC0 |
| **FastAPI / Pillow / ddgs / pypdf** | API locale, vision RAM-only, recherche web & PDF | https://fastapi.tiangolo.com · https://python-pillow.org | MIT / MIT-CMU / BSD-3-Clause |
| **Open-Meteo** | Données météo pour le briefing | https://open-meteo.com | Voir conditions Open-Meteo |
| **enretardchef.fr** | Horaires / trafic Île-de-France | https://enretardchef.fr | Données IDFM (ODbL) |

## Contribuer

Les contributions sont les bienvenues ! Consultez [CONTRIBUTING.md](CONTRIBUTING.md) et [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Licence

Distribué sous licence [GNU GPLv3 (`GPL-3.0-only`)](LICENSE). Toute version dérivée redistribuée doit conserver cette licence libre (copyleft).
