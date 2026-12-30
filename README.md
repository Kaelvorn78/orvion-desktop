# Orvion

[![CI & Build Windows](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml/badge.svg)](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml)
![Version](https://img.shields.io/badge/version-3.0.0-0284c7)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-1e293b)
![License](https://img.shields.io/badge/license-GPLv3-blue)
![Electron](https://img.shields.io/badge/Electron-45-38bdf8)

**Français** · [English](README.en.md)

Application bureau Windows **100 % locale et 100 % libre (GNU GPLv3)** permettant d'installer, adapter à son matériel et piloter une pile complète d'intelligence artificielle privée : **LLM locaux (Strata, Ollama, LM Studio, API compatible OpenAI)**, **mémoire longue locale & RAG hors-ligne (TXT/MD/PDF/DOCX)**, **bot Telegram & briefing matinal**, et **Orvion Sense** (**voix Piper FR, écoute Whisper CPU, mot d'activation local, miroir WebRTC et recherche web à la demande** — sans dépendance non commerciale ni jeton Hugging Face).

> **Documentation complète** : consultez le [Guide d'utilisation PDF](docs/Guide-Utilisation-Orvion.pdf), la [version Markdown](docs/GUIDE.md), la [FAQ](docs/FAQ.md) et le guide [Signature & WinGet](docs/RELEASE_SIGNING.md).

## Aperçu

### Démo continue (47 s — 100 % locale, sans coupure)

![Démo Orvion v3.0.0 — 47 s sans coupure](docs/demo/orvion-v3-demo.gif)

> [Télécharger / lire la vidéo HD 720p (MP4, 1,9 Mo)](docs/demo/orvion-v3-demo.mp4) — Dashboard & graphes PC en direct, Arena locale, Chat IA (Voix / AirControl / Slash Prompts), RAG BM25 + Réunions locales, MCP supervisé & Palette `Ctrl+K`.

| Tableau de bord (4 services GPLv3) | Modèles & Adaptation matérielle |
|---|---|
| ![Tableau de bord Orvion](docs/screenshots/01-dashboard.png) | ![Modèles et matériel](docs/screenshots/02-models.png) |
| **Voix & Style (Piper + Whisper)** | **Mémoire longue & RAG local hors-ligne** |
| ![Voix et Style](docs/screenshots/03-voice-style.png) | ![Mémoire et RAG local](docs/screenshots/04-knowledge-rag.png) |
| **Chat IA (Direct, Voice, Agent, RAG)** | **Agent supervisé, Lecteur Web & Visages** |
| ![Chat IA](docs/screenshots/05-chat-ai.png) | ![Agent supervisé, Web et Visages](docs/screenshots/06-agent-web-faces.png) |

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
- **Productivité quotidienne (v3.0.0)** : **Dictée universelle Windows (`Ctrl+Alt+D`)** dans n'importe quelle application sans voler le focus (Whisper CPU + `SendInput` Unicode 1 200 car.), **Compte-rendu de réunions 100 % local** (WASAPI loopback + micro → synthèse structurée → auto-indexation RAG, sans bot externe), **Routines & Scénarios** en 1 clic ou à la voix (4 presets + personnalisées) et **Alertes intelligentes ressources PC** (VRAM/RAM/Température GPU/CPU avec action corrective 1 clic).
- **Intelligence, Agent & RAG avancés (v3.0.0)** : **Serveurs MCP locaux supervisés** (client JSON-RPC 2.0 `stdio` pur Node.js — Filesystem, SQLite, Git, Obsidian, Home Assistant — validation humaine/vocale obligatoire sur chaque appel), **Watch Folder RAG + OCR local Windows WinRT** (`fr-FR`/`en-GB`, 0 Mo VRAM), **Mémoire longue assistée** (*« Mémoriser ? »* + expiration TTL `24 h / 7 j / 30 j`) et **Arena locale côte à côte** (comparaison qualité, TTFT et `tok/s` entre 2 modèles).
- **Confort UX & Multi-écrans (v3.0.0)** : **Drag & Drop** des catégories du tableau de bord + **préréglages nommés** (*Dev*, *Streaming*, *Monitoring* + profils perso), **bibliothèque de prompts slash** par espace (`/resume`, `/mail`, `/trad`, `/code-review` + perso), **export Markdown / PDF** des discussions, **sélecteur d'écran cible** (*Mode Veille*, *AirControl*, *Mini-widget*), **mini-widget bureau flottant** (horloge, micro, CPU/VRAM) et **choix au 1er lancement** (*Interface Essentielle recommandée* vs *Complète Expert*).
- **Tableau de bord modulable & graphes PC temps réel (v2.10.0)** : **5 catégories repliables et filtrables** (*Modes*, *Ressources*, *Services*, *Outils*, *Actions*), **4 dispositions** (*Classique*, *Monitoring PC*, *2 colonnes*, *Essentiel*), **3 modes d'affichage** (*Cartes*, *Compact*, *Liste*), et **4 graphes en direct 100 % locaux** (**CPU**, **RAM**, **GPU/VRAM + température**, **Disque & tok/s**) en *Courbes*, *Barres* ou *Jauges* (pur Canvas HiDPI, zéro dépendance externe).
- **Pilotage complet PC, Windows & Microsoft Edge à la voix et aux gestes** : **66 actions sécurisées** (liste blanche Win32 `ctypes`, aucune commande shell libre) — volume, médias, état PC (RAM/batterie/heure), raccourcis système, édition clavier Unicode, apps/dossiers/paramètres, **19 commandes Edge** (anti-SSRF + garde anti-fermeture accidentelle) et confirmation vocale obligatoire (*« d'accord »* / *« ok »*) pour les actions sensibles (veille, redémarrage, extinction, fermeture fenêtre).
- **Orvion AirControl — Mode Minority Report (`Ctrl+Shift+M`)** : suivi de main 21 points 3D (MediaPipe Apache-2.0, CPU, 0 Mo VRAM, filtre **1€**, hystérésis de pincement, pose *pouce levé*, arc de progression HUD) + mode dédié **Navigateur Edge**.
- **Agent supervisé, Lecteur Web & Reconnaissance faciale (onglet dédié + intégré au Chat IA)** : `/agent <objectif>` avec validation humaine obligatoire à chaque étape, `/web <url>` avec anti-SSRF et liste blanche de domaines, et reconnaissance faciale **478 points 100 % locale** (0 photo stockée, bascule automatique d'espace isolé).
- **Mini-barre globale (`Alt+Espace`), Mode Direct temps réel & *Dis « Orvion »*** : dictée WAV 16 kHz mono + pre-roll 450 ms + VAD adaptatif (`Whisper Small` CPU multithreadé + filtre anti-hallucinations), voix **Piper** (GPLv3) & **Kokoro-ONNX** (Apache-2.0), streaming vocal phrase par phrase avec barge-in, **RAG hybride**, **espaces isolés** (`Perso` / `Travail` / `Code`), et **thème clair/sombre**.
- **UX professionnelle & sécurité Electron durcie (v2.9.0)** : rendu streaming throttlé `requestAnimationFrame` (60 fps), recherche instantanée dans les discussions, 4 cartes de démarrage rapide, raccourcis **Confidentialité Caméra / Micro**, notification de mise à jour **opt-in**, gardes `will-navigate` / `setWindowOpenHandler` / `will-attach-webview` sur toutes les fenêtres, permissions de session strictes, `crash.log` avec rotation 5 Mo et masquage automatique des secrets, Watchdog, sauvegardes + rollback, **DPAPI**, ACL `.env`, **PIN** (`scrypt`), **Mode Hors-Ligne strict** et **`Ctrl+K`**.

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
1. Téléchargez `Orvion-Setup-3.0.0.exe` depuis la page [**Releases**](https://github.com/Kaelvorn78/orvion-desktop/releases/latest).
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
# Résultat : dist/Orvion-Setup-3.0.0.exe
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
