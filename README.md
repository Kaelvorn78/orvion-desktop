# Orvion

![Version](https://img.shields.io/badge/version-2.2.0-0284c7)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-1e293b)
![License](https://img.shields.io/badge/license-GPLv3-blue)
![Electron](https://img.shields.io/badge/Electron-35-38bdf8)

Application bureau Windows **100 % locale** permettant d'installer, adapter à son matériel et piloter une pile complète d'intelligence artificielle privée : **LLM locaux (Strata, Ollama, LM Studio, API compatible OpenAI)**, **bot Telegram & briefing matinal**, **voix & écoute hors-ligne (Localive / Phonon / Parakeet)** et **vision / miroir connecté (Cornelius)**.

> **Documentation complète** : consultez le [Guide d'utilisation PDF](docs/Guide-Utilisation-Orvion.pdf), la [version Markdown](docs/GUIDE.md) et la [FAQ](docs/FAQ.md).

---

## Fonctionnalités clés

- **Adaptation matérielle universelle** : détecte automatiquement GPU/VRAM (**NVIDIA**, **AMD**, **Intel Arc**, ou **CPU seul**), RAM, threads CPU et disque libre, puis note chaque modèle (*Optimal*, *Fluide*, *Limite*, *Incompatible*) avec ses réglages auto-adaptés (`context`, `KV`, `vision`, `asrDevice`).
- **Modes en 1 clic** (tableau de bord et zone de notification Windows) :
  - **Mode IA Max** : Strata + Hermes Telegram + Localive + Cornelius.
  - **Mode Jeu (Libérer VRAM)** : arrête proprement Strata pour rendre la VRAM au GPU.
  - **Mode Bureau** : LLM + Telegram uniquement (micro et caméra coupés).
  - **Tout arrêter** : arrêt propre de toute la pile.
- **Sélecteur & téléchargeur de LLM** :
  - **Ollama** : téléchargement/suppression en direct et installation officielle via `winget`.
  - **Strata** : téléchargement intégré des packs `Compact` / `Balanced-v3` avec reprise (`.part`) et vérification **SHA-256**.
  - **API personnalisée** : compatible LM Studio, OpenRouter, vLLM, etc.
- **Voix & Style** : 15 voix françaises **Phonon 40M** (aperçu audio hors-ligne intégré, support `.safetensors`), 7 styles/personnalités synchronisés entre **Chat IA**, **Hermes (`SOUL.md`)** et **Cornelius**.
- **Chat multimodal en streaming** : réponses mot à mot (SSE), Markdown sécurisé (blocs de code avec bouton *Copier*, tableaux, citations), glisser-déposer d'images, lecture vocale et historique persistant.
- **Test caméra & micro en direct** : aperçu webcam et vu-mètre audio local (rien n'est enregistré).
- **Telegram, calendriers `.ics` & briefing** : formulaires sans édition manuelle de `.env`, test du bot (`@username`), test des flux `.ics` (Google, iCloud, Outlook, autre), recherche dynamique de ville météo (Open-Meteo) et de gare Île-de-France.
- **Sécurité & fiabilité** : Watchdog (auto-relance avec backoff), **Doctor (« Tout tester »)**, sauvegardes automatiques + rollback, coffre-fort chiffré Windows **DPAPI**, restriction ACL NTFS sur `.env`, verrouillage optionnel par code **PIN** (`scrypt`), **Mode Hors-Ligne strict**, **Export de diagnostic anonymisé** et **Palette `Ctrl+K`**.

## Architecture

```text
┌──────────────────────────────────────────────────────────┐
│                    Orvion (Electron)                     │
│  Tableau de bord · Modèles · Voix & Style · Chat · Doctor│
└─────┬─────────────────┬─────────────────┬────────────────┘
      │                 │                 │
      ▼                 ▼                 ▼
Strata / Ollama   Hermes Agent        Localive (8787)
(LLM local 8080)  (Telegram + Cron)   Phonon CPU + Parakeet
                                          ▲
                                          │ WebRTC / Live API
                                      Cornelius (3000)
                                      Miroir + Vision + Outils
```

## Prérequis

- **Windows 10 / 11 (64 bits)**
- **Node.js 20+** et **npm** (uniquement pour compiler depuis les sources)
- **Python 3.10+** (recommandé pour les scripts de briefing et la synchronisation SQLite Cornelius)
- Optionnel selon le matériel :
  - **GPU NVIDIA** (recommandé dès 8 Go VRAM ; 16 Go+ idéal pour `Qwen4-35B-A3B Compact` sur Strata)
  - **GPU AMD / Intel Arc / CPU seul** (via **Ollama** avec modèles quantisés légers)

## Installation rapide

### Pour les utilisateurs (installateur `.exe`)
1. Téléchargez `Orvion-Setup-2.2.0.exe` depuis la page **Releases** du dépôt.
2. Lancez l'installateur (en français, sans droits administrateur requis).
3. Ouvrez **Orvion** depuis le Bureau ou le menu Démarrer : l'assistant analyse votre matériel et recommande le meilleur modèle.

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
# Résultat : dist/Orvion-Setup-2.2.0.exe
```

## Structure du dépôt

```text
orvion-desktop/
├── .github/
│   ├── CODEOWNERS          # Revue obligatoire sur les fichiers sensibles
│   ├── dependabot.yml      # Mises à jour automatiques npm & GitHub Actions
│   ├── ISSUE_TEMPLATE/     # Modèles de tickets (bug & fonctionnalité)
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/build.yml # CI GitHub Actions (syntaxe, tests, build NSIS, SHA256SUMS)
├── assets/                 # Icône de l'application (PNG & ICO)
├── docs/
│   ├── FAQ.md              # Foire aux questions et dépannage
│   ├── GUIDE.md            # Guide complet (source Markdown)
│   └── Guide-Utilisation-Orvion.pdf
├── scripts/
│   ├── make-icon.py        # Générateur d'icône sans dépendance externe
│   ├── make-pdf.ps1        # Générateur du guide PDF via Edge headless
│   └── test-core.js        # Tests unitaires (matériel, catalogue, sécurité)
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

- Écoute exclusivement sur `127.0.0.1` par défaut.
- Aucune télémétrie ni envoi de vos conversations à des serveurs tiers.
- Les modèles non censurés (*abliterated*) doivent être utilisés de manière légale et responsable.
- Voir [SECURITY.md](SECURITY.md) pour signaler une vulnérabilité.

## Écosystème & projets tiers (non redistribués)

Ce dépôt **ne versionne ni ne redistribue** aucun poids de modèle (`.gguf`, `.strata`, `.safetensors`, `.onnx`, `.bin`, `.pth`, `.pt`), ni aucun binaire d'un projet tiers. **Orvion** agit uniquement comme orchestrateur vers les projets externes installés par l'utilisateur depuis leurs sources officielles :

| Projet / Ressource | Rôle | Source officielle | Licence amont |
|---|---|---|---|
| **Strata** | Moteur LLM local haute vitesse | https://github.com/Niko1221/Strata | MIT (voir aussi notices tierces / ggml) |
| **Ollama** | Runtime LLM multi-GPU / CPU | https://ollama.com | MIT (modèles soumis à leurs licences propres) |
| **Hermes Agent** | Agent Telegram & tâches planifiées | https://github.com/NousResearch/hermes-agent | MIT |
| **Qwen4-35B-A3B-abliterated-Strata** | Poids LLM téléchargés par l'utilisateur | https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata | Apache-2.0 |
| **Gradium Phonon** | Synthèse vocale FR hors-ligne | https://huggingface.co/gradium | Variable selon modèle (Apache-2.0 / CC BY-NC 4.0) |
| **NVIDIA Parakeet / Parakeet Ultra** | Reconnaissance vocale (ASR) | https://huggingface.co/nvidia · https://huggingface.co/moondream/parakeet-ultra | CC-BY-4.0 |
| **Localive** | Passerelle vocale locale (externe, optionnel) | https://github.com/lfpoulain/localive | **PolyForm Noncommercial 1.0.0** |
| **Cornelius** | Miroir & vision IA (externe, optionnel) | https://github.com/lfpoulain/Cornelius | **PolyForm Noncommercial 1.0.0** |
| **Open-Meteo** | Données météo pour le briefing | https://open-meteo.com | Voir conditions Open-Meteo |
| **enretardchef.fr** | Horaires / trafic Île-de-France | https://enretardchef.fr | Données IDFM (ODbL) |

> **Important (`Cornelius` & `Localive`)** : ces deux projets tiers sont publiés sous **PolyForm Noncommercial 1.0.0**. Leur code et leurs binaires ne sont **jamais intégrés, copiés ni redistribués** dans ce dépôt ; seuls des liens vers leurs dépôts publics et un pilotage local d'installations fournies par l'utilisateur sont proposés.

### Alternative intégrée 100 % GPLv3 : **Orvion Sense**

Ce dépôt inclut désormais [`modules/orvion-sense`](modules/orvion-sense/README.md), un module voix + vision + miroir WebRTC **100 % compatible GNU GPLv3** (`faster-whisper` MIT, `piper-tts` GPL-3.0-or-later, voix FR `CC BY 4.0 / CC BY-SA 4.0 / AGPLv3 / CC0`, Pillow/NumPy/FastAPI), sans dépendance non commerciale ni jeton Hugging Face, écoutant exclusivement sur `127.0.0.1:8790`.

## Contribuer

Les contributions sont les bienvenues ! Consultez [CONTRIBUTING.md](CONTRIBUTING.md) et [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Licence

Distribué sous licence [GNU GPLv3 (`GPL-3.0-only`)](LICENSE). Toute version dérivée redistribuée doit conserver cette licence libre (copyleft).
