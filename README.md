<p align="center"><img src="assets/icon.png" alt="Orvion" width="100"></p>

# Orvion 3

**Votre IA locale, optimisée pour votre machine.**

[![Dernière version](https://img.shields.io/github/v/release/Kaelvorn78/orvion-desktop?color=0284c7)](https://github.com/Kaelvorn78/orvion-desktop/releases/latest)
![Windows](https://img.shields.io/badge/Windows-x64%20%7C%20stable-0078D4)
[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%7C%20preview-64748b)](https://github.com/Kaelvorn78/orvion-desktop/pull/12)
[![Android](https://img.shields.io/badge/Android-ARM64%20%7C%20preview-3DDC84)](https://github.com/Kaelvorn78/orvion-desktop/pull/13)
[![Licence GPLv3](https://img.shields.io/badge/license-GPLv3-blue)](LICENSE)
[![CI Windows](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml/badge.svg)](https://github.com/Kaelvorn78/orvion-desktop/actions/workflows/build.yml)

**Français** · [English](README.en.md)

Orvion est une application libre (GNU GPLv3) qui réunit les outils d'intelligence artificielle locale dans une interface unique. Son objectif : exploiter au mieux **le matériel dont vous disposez**, plutôt que d'imposer un seul moteur, un seul modèle ou une configuration identique à tous.

Chat IA, voix, vision, mémoire, recherche documentaire locale, automatisations et supervision des services : tout est accessible depuis le tableau de bord. Aucun abonnement ni API payante n'est nécessaire pour l'inférence locale. Les services distants et la recherche web restent des options explicites.

**[Télécharger Orvion pour Windows](https://github.com/Kaelvorn78/orvion-desktop/releases/latest)** · **[Guide d'utilisation](docs/GUIDE.md)** · **[FAQ](docs/FAQ.md)** · **[Développement en cours](https://github.com/Kaelvorn78/orvion-desktop/pulls)**

## Une intelligence qui s'adapte à votre matériel

| Étape | Ce qu'Orvion fait |
|---|---|
| 1. Détecter | Processeur, RAM disponible, GPU et VRAM ou mémoire unifiée, stockage ; contraintes thermiques sur Android. |
| 2. Sélectionner | Recommander un moteur compatible et classer les modèles selon les ressources et l'objectif : équilibre, réactivité, code ou qualité. |
| 3. Optimiser | Proposer quantification, fenêtre de contexte et réglages adaptés. Préserver une marge mémoire pour le système. |
| 4. Mesurer | Comparer les modèles via l'Arena et les mesures de génération disponibles, sans promettre un débit théorique ni imposer un moteur unique. |

## Plateformes et disponibilité

| Plateforme | Moteurs et technologies | État |
|---|---|---|
| **Windows 10 / 11 x64** | Electron / Node.js, Python, Strata, Ollama, LM Studio et API compatibles OpenAI ; GPU NVIDIA, AMD, Intel Arc ou CPU. | **Version publiée** : [Releases](https://github.com/Kaelvorn78/orvion-desktop/releases/latest). |
| **macOS 15+ Apple Silicon (ARM64)** | Electron natif, MLX-LM avec Metal, Ollama, Orvion Sense et synthèse vocale native macOS. | **Préversion** : DMG compilé localement et tests réalisés sur M3 Max / macOS 27.3. [Portage #12](https://github.com/Kaelvorn78/orvion-desktop/pull/12). |
| **Android 10+ ARM64** | Kotlin natif, Google AI Edge LiteRT-LM (CPU, GPU expérimental), modèles locaux quantifiés ; option de serveur privé Mac/PC. | **Préversion en développement** : compilation Kotlin et tests unitaires validés ; APK et inférence sur appareil non encore validés. [Portage #13](https://github.com/Kaelvorn78/orvion-desktop/pull/13). |

> Les portages macOS et Android sont sur des branches dédiées. Ils ne sont pas inclus dans la version Windows. Les fonctionnalités et l'accélération dépendent de la plateforme, du moteur et du modèle.

## Aperçu de l'interface Windows

### Démo continue (49 s — 100 % locale, sans coupure)

![Démo Orvion v3.0.1 — interface Antigravity, Guardian, Always-On, Swarm & MCP](docs/demo/orvion-v3-demo.gif)

> [Télécharger / lire la vidéo HD 720p (MP4, 1,76 Mo)](docs/demo/orvion-v3-demo.mp4) — Chat IA style **Antigravity** (Orvi + `Autopilot / Swarm`), **Paramètres & Guardian** (DPAPI / Keychain, HMAC), **Intelligence locale & Always-On**, graphes PC en direct & Arena, RAG BM25/OCR + Réunions locales, MCP supervisé, Voix hors-ligne & Palette `Ctrl+K`.

| Tableau de bord (graphes PC temps réel) | Modèles & Adaptation matérielle |
|---|---|
| ![Tableau de bord Orvion](docs/screenshots/01-dashboard.png) | ![Modèles et matériel](docs/screenshots/02-models.png) |
| **Voix & Style (Piper + Kokoro + Whisper)** | **Mémoire longue & RAG local hors-ligne** |
| ![Voix et Style](docs/screenshots/03-voice-style.png) | ![Mémoire et RAG local](docs/screenshots/04-knowledge-rag.png) |
| **Chat IA Antigravity (Orvi, Autopilot/Swarm, RAG)** | **Agent supervisé, Lecteur Web, Visages & MCP** |
| ![Chat IA Antigravity](docs/screenshots/05-chat-ai.png) | ![Agent supervisé, Web, Visages et MCP](docs/screenshots/06-agent-web-faces.png) |
| **Paramètres Antigravity (Général)** | **Guardian & Coffre système chiffré** |
| ![Paramètres Antigravity](docs/screenshots/07-settings-antigravity.png) | ![Guardian et Coffre](docs/screenshots/08-guardian-alwayson.png) |

---

## Ce que vous pouvez faire

| Fonction | Utilisation |
|---|---|
| **Chat IA et Arena** | Discuter avec plusieurs LLM locaux, comparer les réponses, streamer le texte, analyser des images avec un modèle compatible. |
| **Orvion Sense** | Reconnaissance vocale Whisper, synthèse Piper/Kokoro et voix macOS dans le portage ; contrôle caméra et micro à la demande. |
| **Mémoire et RAG** | Indexer les documents TXT, MD, PDF, DOCX et code, interroger vos sources locales et retrouver vos conversations. |
| **Agent supervisé et MCP** | Utiliser des outils locaux avec validation humaine, routines, recherche web facultative et Hermes dans la version Windows. |
| **Supervision** | Voir les ressources réelles, adapter les modèles, démarrer ou arrêter les services ; diagnostic d'état du Mac sans LLM dans la préversion macOS. |
| **Productivité et interface** | Modes de travail, profils, espaces isolés, palette de commandes, export de conversations, tableau de bord modulable, FR/EN. |

<details>
<summary><strong>Liste détaillée des fonctionnalités de la version Windows 3.0.1</strong></summary>

- **Interface Antigravity, Guardian, Always-On & Intelligence locale (v3.0.1)** : nouvelle interface épurée style **Antigravity** (barre de titre unifiée, barre latérale conversations + sous-navigation Paramètres dédiée avec recherche, thème clair/sombre, réactivité FR/EN temps réel), compagnon **Orvi**, courtier d’autorisation natif **Guardian & Coffre système** (DPAPI / Keychain, arrêt d’urgence persistant, journal minimal, pont Sense signé HMAC), planificateur local chiffré **Orvi Always-On**, classement supervisé par copie vérifiée **SHA-256**, **Autopilot / Swarm / Mesh** privé, **orchestration intelligente Strata / Ollama** (Ollama maintenu éteint tant que Strata tourne, bascule automatique si Strata s’arrête, réveil commun uniquement dans l’Arena), et résolution directe `npx` / `.cmd` via `node.exe` (`shell: false`) pour les serveurs MCP Windows.

- **100 % GPLv3, zéro jeton HF** : **Orvion Sense** (`modules/orvion-sense`) s'installe en **1 clic** depuis le tableau de bord (*Installer Sense*, barre de progression en direct + installation auto d'`uv` si absent + `.venv` persistant dans `%LOCALAPPDATA%\Orvion\sense\.venv`).
- **Mémoire longue locale & RAG hors-ligne** :
  - **Mémoire éditable** (`%LOCALAPPDATA%\Orvion\memory.json`) partagée entre **Chat IA**, **Orvion Sense** et **Hermes Telegram (`SOUL.md`)**, activable/supprimable en 1 clic.
  - **RAG local BM25** (`.txt`, `.md`, `.pdf`, `.docx`, code) : glisser-déposer de fichiers ou dossiers, recherche instantanée sans cloud, citations `Doc : ...` dans le Chat et `rag_sources` dans Orvion Sense.
- **Adaptation matérielle Windows** : détecte automatiquement GPU/VRAM (**NVIDIA**, **AMD**, **Intel Arc**, ou **CPU seul**), RAM, threads CPU et disque libre, puis note chaque modèle (*Optimal*, *Fluide*, *Limite*, *Incompatible*) avec ses réglages auto-adaptés (`context`, `KV`, `vision`, `asrDevice`).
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

</details>

## Architecture

```text
        Orvion : interface · sélection · orchestration · supervision
                                  |
                 Détection des ressources et recommandations
                   /              |                 \
           Windows x64       macOS ARM64        Android ARM64
          Strata / Ollama     MLX-LM / Ollama    LiteRT-LM CPU/GPU*
            Electron            Electron             Kotlin
                |                  |
       Orvion Sense / Python    Sense / voix native
       Hermes / RAG / MCP       Diagnostic local

       * Accélération GPU expérimentale sur Android.
```

La version de bureau conserve un socle commun Electron/Node.js et des modules Python lorsque ce choix est adapté. Les tâches d'inférence utilisent les moteurs spécialisés de chaque plateforme ; Android s'appuie sur Kotlin et un runtime natif. Le choix du langage et du moteur d'inférence dépend du matériel et de la tâche : JavaScript/Node.js pour l'interface et l'orchestration, Python pour les modules spécialisés, Kotlin pour Android et les runtimes natifs pour le calcul accéléré.

## Installation Windows

- **Windows 10 / 11 (64 bits)**
- **Node.js 20+** et **npm** (uniquement pour compiler depuis les sources)
- **Python 3.11 à 3.13** ou **`uv`** (installé automatiquement via `winget` si absent lors du clic sur *Installer Sense*)
- Optionnel selon le matériel :
  - **GPU NVIDIA** (recommandé dès 8 Go VRAM ; 16 Go+ idéal pour `Qwen4-35B-A3B Compact` sur Strata)
  - **GPU AMD / Intel Arc / CPU seul** (via **Ollama** avec modèles quantisés légers)

### Installation rapide

#### Pour les utilisateurs (installateur `.exe`)
1. Téléchargez `Orvion-Setup-<version>.exe` depuis la page [**Releases**](https://github.com/Kaelvorn78/orvion-desktop/releases/latest).
2. Lancez l'installateur (en français, sans droits administrateur requis).
3. Ouvrez **Orvion** depuis le Bureau ou le menu Démarrer : l'assistant analyse votre matériel et recommande le meilleur modèle.
4. Sur la carte **Orvion Sense**, cliquez sur **Installer Sense** une seule fois pour créer l'environnement Python local persistant (`%LOCALAPPDATA%\Orvion\sense\.venv`).

### Mettre à jour Sense à partir de la version 3.0.1

Orvion vérifie localement les dépendances de Sense. Si une mise à jour est nécessaire, ouvrez **Tableau de bord → Services**, arrêtez Sense, cliquez sur **Mettre à jour Sense** puis redémarrez-le. Le mode hors ligne strict bloque le téléchargement. L’environnement Python, les modèles et les réglages sont conservés.

Pour la version 3.0.0, les deux lignes du fichier `SHA256SUMS.txt` sont accolées. Comparez le résultat de `Get-FileHash .\Orvion-Setup-3.0.0.exe` à l’empreinte SHA-256 affichée sur GitHub pour cet installateur.

> **Note Windows SmartScreen** : tant que la signature gratuite **SignPath Foundation** n'est pas encore activée (voir [docs/RELEASE_SIGNING.md](docs/RELEASE_SIGNING.md)), Windows peut afficher *« Windows a protégé votre ordinateur »*. Vérifiez la provenance et le fichier `SHA256SUMS.txt` avant toute décision d'exécution.

#### Pour les développeurs (depuis les sources)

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

Pour générer l'installateur Windows NSIS :

```powershell
npm run build
# Résultat : dist/Orvion-Setup-3.0.1.exe
```

## Essayer les portages en préversion

### macOS (Apple Silicon)

[Consulter le code et l'état du portage](https://github.com/Kaelvorn78/orvion-desktop/pull/12). La branche `feature/macos-arm64` produit un DMG ARM64 sur un Mac, sans GitHub Actions obligatoire ni compte Apple Developer payant.

```bash
git clone --branch feature/macos-arm64 https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
npm ci
node node_modules/electron/install.js
npm run test:core
npm run test:platform
npm run build:mac -- --config.mac.identity=- --config.mac.notarize=false
# dist/Orvion-3.0.1-mac-arm64.dmg (signature locale, non notarié)
```

Le portage intègre un catalogue MLX adaptatif et conserve Ollama ; l'inférence MLX réelle reste à mesurer sur les modèles et les machines ciblés. Sense a été testé en local (ASR Whisper, synthèse française native et API vision sur données de test). Les autorisations micro/caméra et les opérations sensibles restent contrôlées par macOS. La parité avec les fonctions spécifiques à Windows (AirControl, dictée système, OCR WinRT, audio WASAPI, Hermes) n'est pas acquise.

### Android

[Consulter le guide Android](https://github.com/Kaelvorn78/orvion-desktop/blob/feature/android-arm64/docs/ANDROID.md) et le [portage #13](https://github.com/Kaelvorn78/orvion-desktop/pull/13). La branche propose un moteur local LiteRT-LM, un catalogue adapté à la RAM et à la température, et l'import explicite de modèles .litertlm avec vérification SHA-256. Les poids ne sont pas distribués avec l'application. L'option distante vers un serveur choisi par l'utilisateur est distincte du mode local ; elle ne se déclenche jamais automatiquement.

## Confidentialité et sécurité

- En mode local, les conversations et les documents restent sur l'appareil. Les services locaux écoutent sur la boucle locale par défaut.
- Un serveur distant explicitement choisi reçoit les requêtes qui lui sont envoyées ; la recherche web utilise Internet. Le mode hors-ligne strict est prévu pour les fonctionnalités compatibles.
- Pas de télémétrie intégrée ; les accès et licences des moteurs/modèles tiers peuvent différer.
- Voir [SECURITY.md](SECURITY.md), la [politique de signature](CODE_SIGNING_POLICY.md) et le [guide signature / WinGet](docs/RELEASE_SIGNING.md). Vérifier l'origine et l'intégrité de tout installateur.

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

Les portages ajoutent [MLX-LM](https://github.com/ml-explore/mlx-lm) (macOS) et [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM) (Android). Les licences des modèles et bibliothèques restent applicables.

## Contribuer

Les contributions sont les bienvenues ! Consultez [CONTRIBUTING.md](CONTRIBUTING.md) et [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Licence

Distribué sous licence [GNU GPLv3 (`GPL-3.0-only`)](LICENSE). Toute version dérivée redistribuée doit conserver cette licence libre (copyleft).
