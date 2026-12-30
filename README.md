# Orvion

![Version](https://img.shields.io/badge/version-2.3.0-0284c7)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-1e293b)
![License](https://img.shields.io/badge/license-GPLv3-blue)
![Electron](https://img.shields.io/badge/Electron-45-38bdf8)

Application bureau Windows **100 % locale et 100 % libre (GNU GPLv3)** permettant d'installer, adapter à son matériel et piloter une pile complète d'intelligence artificielle privée : **LLM locaux (Strata, Ollama, LM Studio, API compatible OpenAI)**, **bot Telegram & briefing matinal**, et **Orvion Sense** (**voix Piper FR, écoute Whisper CPU, mot d'activation local, miroir WebRTC et recherche web à la demande** — sans dépendance non commerciale ni jeton Hugging Face).

> **Documentation complète** : consultez le [Guide d'utilisation PDF](docs/Guide-Utilisation-Orvion.pdf), la [version Markdown](docs/GUIDE.md) et la [FAQ](docs/FAQ.md).

---

## Fonctionnalités clés

- **100 % GPLv3, zéro jeton HF** : **Orvion Sense** (`modules/orvion-sense`) remplace intégralement les anciennes briques voix/vision externes non commerciales. Installation de l'environnement Python persistant en 1 clic depuis le tableau de bord (*Installer Sense*).
- **Adaptation matérielle universelle** : détecte automatiquement GPU/VRAM (**NVIDIA**, **AMD**, **Intel Arc**, ou **CPU seul**), RAM, threads CPU et disque libre, puis note chaque modèle (*Optimal*, *Fluide*, *Limite*, *Incompatible*) avec ses réglages auto-adaptés (`context`, `KV`, `vision`, `asrDevice`).
- **Modes en 1 clic** (tableau de bord et zone de notification Windows) :
  - **Mode IA Max** : LLM actif (Strata ou Ollama) + Hermes Telegram + Orvion Sense.
  - **Mode Jeu (Libérer VRAM)** : arrête proprement le LLM et Orvion Sense pour rendre la VRAM au GPU.
  - **Mode Bureau** : LLM + Telegram uniquement (micro et caméra coupés).
  - **Tout arrêter** : arrêt propre de toute la pile.
- **Sélecteur & téléchargeur de LLM** :
  - **Ollama** : démarrage/arrêt, téléchargement/suppression en direct et installation officielle via `winget`.
  - **Strata** : téléchargement intégré des packs `Compact` / `Balanced-v3` avec reprise (`.part`) et vérification **SHA-256**.
  - **API personnalisée** : compatible LM Studio, OpenRouter, vLLM, etc.
- **Voix & Style (Piper FR + Whisper CPU)** : 5 voix françaises libres **Piper** (*Siwis*, *Jessica UPMC*, *Pierre UPMC*, *Tom*, *Gilles* — téléchargement à la demande et aperçu audio hors-ligne intégré), réglage de la vitesse, choix du modèle **Whisper** (`tiny` → `large-v3-turbo`), mot d'activation mains libres (« Orvion ») et 7 styles/personnalités synchronisés entre **Chat IA**, **Orvion Sense** et **Hermes (`SOUL.md`)**.
- **Chat multimodal en streaming** : réponses mot à mot (SSE), Markdown sécurisé (blocs de code avec bouton *Copier*, tableaux, citations), glisser-déposer d'images, lecture vocale via **Piper CPU** et historique persistant.
- **Miroir WebRTC & recherche web** : caméra + micro locaux, détection de mouvement en RAM uniquement, streaming vocal phrase par phrase SSE et recherche web à la demande (`ddgs` + Wikipédia FR, bloquée en mode hors-ligne strict).
- **Telegram, calendriers `.ics` & briefing** : formulaires sans édition manuelle de `.env`, test du bot (`@username`), test des flux `.ics` (Google, iCloud, Outlook, autre), recherche dynamique de ville météo (Open-Meteo) et de gare Île-de-France.
- **Sécurité & fiabilité** : Watchdog (auto-relance avec backoff), **Doctor (« Tout tester »)**, sauvegardes automatiques + rollback (`config.toml`, `SOUL.md`, `.env`), coffre-fort chiffré Windows **DPAPI**, restriction ACL NTFS sur `.env`, verrouillage optionnel par code **PIN** (`scrypt`), **Mode Hors-Ligne strict**, **Export de diagnostic anonymisé** et **Palette `Ctrl+K`**.

## Architecture

```text
┌──────────────────────────────────────────────────────────┐
│                    Orvion (Electron)                     │
│  Tableau de bord · Modèles · Voix & Style · Chat · Doctor│
└─────┬─────────────────┬─────────────────┬────────────────┘
      │                 │                 │
      ▼                 ▼                 ▼
Strata / Ollama   Hermes Agent      Orvion Sense (8790)
(LLM local        (Telegram + Cron) 100 % GPLv3 · 0 Mo VRAM
 8080 / 11434)                      Whisper + Piper + WebRTC
                                    + Recherche web à la demande
```

## Prérequis

- **Windows 10 / 11 (64 bits)**
- **Node.js 20+** et **npm** (uniquement pour compiler depuis les sources)
- **Python 3.10+** (ou `uv`, utilisé automatiquement pour **Orvion Sense**)
- Optionnel selon le matériel :
  - **GPU NVIDIA** (recommandé dès 8 Go VRAM ; 16 Go+ idéal pour `Qwen4-35B-A3B Compact` sur Strata)
  - **GPU AMD / Intel Arc / CPU seul** (via **Ollama** avec modèles quantisés légers)

## Installation rapide

### Pour les utilisateurs (installateur `.exe`)
1. Téléchargez `Orvion-Setup-2.3.0.exe` depuis la page **Releases** du dépôt.
2. Lancez l'installateur (en français, sans droits administrateur requis).
3. Ouvrez **Orvion** depuis le Bureau ou le menu Démarrer : l'assistant analyse votre matériel et recommande le meilleur modèle.
4. Sur la carte **Orvion Sense**, cliquez sur **Installer Sense** une seule fois pour créer l'environnement Python local persistant (`%LOCALAPPDATA%\Orvion\sense\.venv`).

> **Note Windows SmartScreen** : tant que le binaire n'est pas signé par un certificat commercial, Windows peut afficher *« Windows a protégé votre ordinateur »*. Cliquez sur **Informations complémentaires → Exécuter quand même** uniquement si vous avez téléchargé l'installateur depuis une source de confiance (et vérifié sa somme SHA-256).

### Pour les développeurs (depuis les sources)

```powershell
git clone https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
npm install
node node_modules/electron/install.js
npm run icon
npm run test:core
npm start
```

Pour générer l'installateur Windows NSIS :

```powershell
npm run build
# Résultat : dist/Orvion-Setup-2.3.0.exe
```

## Structure du dépôt

```text
orvion-desktop/
├── .github/
│   ├── CODEOWNERS          # Revue obligatoire sur les fichiers sensibles
│   ├── dependabot.yml      # Mises à jour automatiques npm & GitHub Actions
│   ├── ISSUE_TEMPLATE/     # Modèles de tickets (bug & fonctionnalité)
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/build.yml # CI GitHub Actions (syntaxe, tests JS + pytest, build NSIS, SHA256SUMS)
├── assets/                 # Icône de l'application (PNG & ICO)
├── docs/
│   ├── FAQ.md              # Foire aux questions et dépannage
│   ├── GUIDE.md            # Guide complet (source Markdown)
│   └── Guide-Utilisation-Orvion.pdf
├── modules/
│   └── orvion-sense/       # Module voix, vision, WebRTC & recherche web (100 % GPLv3)
├── scripts/
│   ├── make-icon.py        # Générateur d'icône sans dépendance externe
│   ├── make-pdf.ps1        # Générateur du guide PDF via Edge headless
│   └── test-core.js        # Tests unitaires (matériel, catalogue, voix, TOML, sécurité)
├── src/
│   ├── core/               # Logique métier pure (config, hardware, catalog, voices, security, doctor, strata_dl, env_store, chats)
│   ├── renderer/           # Interface (index.html, styles.css, app.js, markdown.js)
│   ├── main.js             # Processus principal Electron + Tray + Watchdog + IPC
│   └── preload.js          # Pont sécurisé contextIsolation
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
- Voir [SECURITY.md](SECURITY.md) pour signaler une vulnérabilité.

## Écosystème & projets tiers (non redistribués)

Ce dépôt **ne versionne ni ne redistribue** aucun poids de modèle (`.gguf`, `.strata`, `.safetensors`, `.onnx`, `.bin`, `.pth`, `.pt`), ni aucun binaire d'un projet tiers. **Orvion** s'appuie uniquement sur des briques open-source installées à la demande par l'utilisateur depuis leurs sources officielles :

| Projet / Ressource | Rôle | Source officielle | Licence amont |
|---|---|---|---|
| **Strata** | Moteur LLM local haute vitesse | https://github.com/Niko1221/Strata | MIT (voir aussi notices tierces / ggml) |
| **Ollama** | Runtime LLM multi-GPU / CPU | https://ollama.com | MIT (modèles soumis à leurs licences propres) |
| **Hermes Agent** | Agent Telegram & tâches planifiées | https://github.com/NousResearch/hermes-agent | MIT |
| **Qwen4-35B-A3B-abliterated-Strata** | Poids LLM téléchargés par l'utilisateur | https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata | Apache-2.0 |
| **faster-whisper / Whisper** | Reconnaissance vocale CPU/CUDA (Orvion Sense) | https://github.com/SYSTRAN/faster-whisper | MIT |
| **Piper TTS** | Synthèse vocale locale (Orvion Sense) | https://github.com/rhasspy/piper | GPL-3.0-or-later |
| **Voix françaises Piper** | Modèles ONNX téléchargés à la demande | https://huggingface.co/rhasspy/piper-voices | CC BY 4.0 / CC BY-SA 4.0 / AGPLv3 / CC0 |
| **FastAPI / Pillow / ddgs** | API locale, vision RAM-only & recherche web | https://fastapi.tiangolo.com · https://python-pillow.org | MIT / MIT-CMU |
| **Open-Meteo** | Données météo pour le briefing | https://open-meteo.com | Voir conditions Open-Meteo |
| **enretardchef.fr** | Horaires / trafic Île-de-France | https://enretardchef.fr | Données IDFM (ODbL) |

## Contribuer

Les contributions sont les bienvenues ! Consultez [CONTRIBUTING.md](CONTRIBUTING.md) et [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Licence

Distribué sous licence [GNU GPLv3 (`GPL-3.0-only`)](LICENSE). Toute version dérivée redistribuée doit conserver cette licence libre (copyleft).
