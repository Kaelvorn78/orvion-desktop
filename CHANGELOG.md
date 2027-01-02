# Changelog

Toutes les modifications notables d'**Orvion** *(anciennement Mon IA Locale)* sont documentées dans ce fichier.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le versioning suit [SemVer](https://semver.org/lang/fr/).

## [3.0.1] — 2027-01-02

### Ajouté (Interface Antigravity, Guardian, Always-On & Intelligence locale)
- **Refonte complète de l’interface style Antigravity** (`src/renderer/index.html`, `styles.css`, `workspace.js`, `i18n.js`) :
  - Barre de titre unifiée, barre latérale de conversations épurée, sous-navigation *Paramètres* dédiée avec recherche instantanée, compositeur minimaliste et bascule thème clair/sombre.
  - Réactivité bilingue **FR / EN** en direct (`orvion:lang-change`) sur toutes les nouvelles modales, badges sémantiques, et raccourcis ajoutés à la palette **`Ctrl+K`**.
- **Compagnon Orvi & classement supervisé de fichiers** (`src/renderer/workspace.js`, `src/core/file_organizer.js`) : identité, avatar et état animé personnalisables, et classement de fichiers par copie vérifiée **SHA-256** sans suppression des originaux.
- **Guardian & Coffre système** (`src/core/guardian.js`, `src/renderer/guardian-ui.js`, `modules/orvion-sense/orvion_sense/guardian.py`) : courtier d’autorisation native (`dialog.showMessageBox`), arrêt d’urgence persistant, journal minimal, coffre chiffré système (**DPAPI** / **Keychain** sans repli en clair), lecteur web durci et preuve **HMAC** du pont Orvion Sense.
- **Orvi Always-On** (`src/core/always_on.js`, `src/renderer/alwayson-ui.js`) : planificateur local opt-in (rappels et réponses IA locales récurrentes, état chiffré, isolation par espace, arrêt coordonné par Guardian).
- **Orvion Intelligence locale** (`src/core/autopilot.js`, `swarm.js`, `mesh.js`, `intelligence.js`, `src/renderer/intelligence-ui.js`) :
  - **Autopilot** : sélection adaptative selon les ressources, le contexte et les microbenchmarks locaux (préserve les modèles déjà chargés en VRAM et désactive le *thinking* Qwen3/Qwen4 sur les tâches bornées).
  - **Swarm** : mode multi-agents structuré (planification, spécialistes, critique et synthèse) sans exécution arbitraire d’outils.
  - **Mesh privé** : nœuds explicitement configurés sur réseau privé avec autorisation par requête (aucun port public ouvert).
- **Orchestration intelligente Strata / Ollama** (`src/core/config.js`, `src/main.js`, `src/preload.js`) : Ollama reste éteint tant que **Strata** est actif pour économiser RAM/VRAM, redémarre automatiquement si Strata s’arrête, et ne se réveille temporairement aux côtés de Strata que dans l’**Arena**.

### Corrigé & Amélioré (Windows, MCP, Sense & CI)
- **Serveurs MCP Windows (`npx` / `.cmd`)** (`src/core/mcp.js`) : résolution directe vers `node.exe` + point d’entrée JS avec `shell: false` (rejet fail-closed des scripts `.cmd`/`.bat` arbitraires) et délai de découverte par défaut porté à `30 s`.
- **Watch Folder RAG & annulation Guardian** (`src/main.js`, `src/renderer/app.js`) : retour propre de `blockedByGuardian()` lors de l’activation du Watch Folder pendant une pause Guardian, et conservation des listes affichées lorsqu’une suppression est annulée.
- **Orvion Sense & publication** : détection des dépendances manquantes et mise à jour sur place (`pypdf==7.4.2`, `python-multipart==0.0.37`), compatibilité `pytest 9` et `MediaPipe 1`, guide PDF et manifeste WinGet synchronisés sur la version du paquet, `SHA256SUMS.txt` multi-lignes, et ajout des suites `test:guardian`, `test:always-on`, `test:intelligence` et `test-workspace-renderer.js` dans la CI.
- **Portage macOS ARM64** : alignement de la branche `feature/macos-arm64` (PR #12) sur la version `3.0.1` (interface Antigravity, Guardian/Keychain, Always-On, Swarm/Mesh et MLX).

## [3.0.0] — 2026-12-30

### Ajouté (Productivité & Usage quotidien)
- **Dictée universelle Windows (`Ctrl+Alt+D`)** (`src/renderer/dictation.html`, `dictation.js`, `windows_control.py`, System Tray) :
  - Pilule flottante non intrusive (`focusable: false`, `showInactive()`) qui **ne vole jamais le focus** de votre application active (Word, Outlook, VS Code, Discord, Edge).
  - Capture 16 kHz mono WAV (`audio_vad.js`) → **Whisper CPU** → injection directe via Win32 `SendInput` Unicode (limite étendue à **1 200 caractères** avec support des sauts de ligne `\n → Entrée`, repli presse-papiers si Sense est arrêté).
- **Compte-rendu de réunions 100 % local (Audio PC WASAPI loopback + Micro)** (`src/core/meetings.js`, onglet *Mémoire & Documents*) :
  - Mixage WebAudio temps réel du son système (`setDisplayMediaRequestHandler` `audio: 'loopback'` restreint à `file://`) + microphone, transcription glissante **Whisper CPU** toutes les 25 s, synthèse structurée Markdown (*Résumé exécutif*, *Décisions prises*, *Actions à mener*, *Points ouverts*) enregistrée dans `%LOCALAPPDATA%\Orvion\meetings\` et **auto-indexée dans le RAG local**, sans aucun bot externe.
- **Routines & Scénarios en 1 clic / à la voix** (`src/core/routines.js`, carte `#routines-card`) :
  - 4 routines intégrées (*Mode Travail*, *Mode Soirée / Jeu*, *Briefing Matinal*, *Deep Focus*) + création/suppression de routines personnalisées (`routines.json`), déclenchables aussi à la voix (*« Lance la routine Mode Travail »*).
- **Alertes intelligentes sur les ressources PC** (`src/core/alerts.js`) :
  - Seuils configurables (`VRAM ≥ 95 %`, `RAM ≥ 92 %`, `GPU ≥ 82 °C`, `CPU ≥ 95 %`) avec anti-spam par cooldown, bandeau inline dans le tableau de bord proposant une action 1 clic (*Mode Jeu*, *Modèles & Matériel*) et notification native Windows.

### Ajouté (Intelligence, Agent & RAG — v3.0.0)
- **Support MCP (Model Context Protocol) local & supervisé** (`src/core/mcp.js`, `src/core/agent.js`, carte `#mcp-card`) :
  - Client JSON-RPC 2.0 `stdio` pur Node.js (zéro dépendance externe) avec modèles prêts à l'emploi (*Filesystem*, *SQLite*, *Git*, *Obsidian*, *Home Assistant*, *Personnalisé*).
  - Découverte automatique `tools/list`, intégration directe à `/agent` (`mcp_tool`), et **validation humaine obligatoire** (`approved === true`, 1 clic ou vocale *« d'accord »*) sur chaque appel `tools/call`.
- **Dossier RAG surveillé automatiquement (Watch Folder) + OCR local Windows WinRT** (`src/core/ocr.js`, `src/core/rag.js`) :
  - OCR natif hors-ligne via `Windows.Media.Ocr.OcrEngine` (`fr-FR` / `en-GB`, 0 Mo téléchargé, 0 Mo VRAM) indexant `.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp`, `.tif`.
  - Surveillance temps réel `fs.watch` avec debounce `1,5 s` indexant automatiquement tout document ou capture déposé dans le dossier choisi.
- **Mémoire longue assistée & expiration optionnelle** (`src/core/memory.js`, Chat IA `#chat-memory-suggest`) :
  - Détection automatique des préférences, faits et notes temporaires en fin d'échange avec bandeau *« Mémoriser ? »* (**Permanent**, **7 jours**, ou **Ignorer**), sélecteur TTL (`Permanent`, `24 h`, `7 j`, `30 j`) et purge automatique des souvenirs expirés.
- **Comparateur local de modèles (*Arena* côte à côte)** (`src/main.js` `arena-*`, onglet *Modèles & Matériel*) :
  - Streaming simultané (parallèle si moteurs distincts, séquentiel sinon) de deux modèles locaux avec TTFT, tokens, `tok/s` et mise en évidence du modèle le plus rapide.

### Ajouté (Tableau de bord, Chat & Confort UX — v3.0.0)
- **Réorganisation Drag & Drop + Préréglages nommés** (`config.ui.dashboardOrder`, `dashboardPresets`) : glissez-déposez librement les 5 catégories du tableau de bord (`⠿`) et basculez entre les profils intégrés (**💻 Dev**, **🎙 Streaming**, **📊 Monitoring**) ou vos profils personnalisés (`💾`).
- **Bibliothèque de prompts & commandes slash par espace + Export Markdown / PDF** (`src/core/prompts.js`, `#prompts-modal`) : commandes `/resume`, `/mail`, `/trad`, `/code-review` + commandes personnalisées par espace (`Perso`, `Travail`, `Code`) et export direct de toute discussion en **Markdown (`.md`)** ou **PDF (`.pdf`)**.
- **Gestion multi-écrans & Mini-widget bureau** (`src/renderer/widget.html`, `widget.js`, `#dash-display-select`) : choix de l'écran cible pour *Mode Veille*, *AirControl* et *Mini-widget*, plus widget flottant discret (horloge, jauges CPU/VRAM, dictée `🎙`, ouverture rapide et fermeture).
- **Assistant de premier lancement anti-surcharge** : choix à l'étape 3/3 entre **✨ Interface Essentielle (recommandé)** (disposition *Essentiel* + *Mode simple*, graphes masqués au démarrage) et **⚙ Interface Complète (Expert)** (tableau de bord complet avec graphes PC, alertes, Drag & Drop, MCP, Arena et réglages avancés).

## [2.10.0] — 2026-12-30

### Ajouté (Tableau de bord modulable & Graphes PC temps réel)
- **5 catégories repliables & filtrables** (`Tout`, `Modes`, `Ressources`, `Services`, `Outils`, `Actions`) avec pastilles de synthèse en direct (`CPU/RAM/VRAM` et `X / 4 actifs`) et mémorisation des sections repliées.
- **4 dispositions** (`#dash-layout-select`, persistées dans `config.ui.dashboardLayout`) : *Classique*, *Monitoring PC* (ressources & graphes mis en avant en grand format), *2 colonnes* (poste de contrôle sur grand écran) et *Essentiel* (vue épurée).
- **3 modes d'affichage / densité** (`#dash-view-select`, persistés dans `config.ui.dashboardView`) : *Cartes*, *Compact* (grille 4 colonnes sur écran large) et *Liste* (lignes horizontales façon console).
- **Graphes temps réel des ressources PC 100 % locaux** (`src/renderer/charts.js`, IPC `get-system-metrics`, `src/core/hardware.js`) :
  - **4 graphiques** sur historique glissant de 2 min (échantillonnage 2 s, pause automatique quand l'onglet ou la fenêtre est masqué) : **CPU**, **Mémoire RAM**, **GPU & VRAM** (+ température `°C` sur NVIDIA), et **Disque & Vitesse LLM**.
  - **3 styles de rendu** pur `<canvas>` HiDPI (zéro dépendance externe, compatible CSP et thème clair/sombre) : *Courbes*, *Barres* et *Jauges*.

## [2.9.0] — 2026-12-30

### Amélioré (Interface, Performances & Sécurité)
- **Refonte visuelle professionnelle** (`src/renderer/styles.css`, `index.html`) :
  - Fond ambiant subtil à dégradés radiaux, élévation des cartes et transitions douces au survol, scrollbars fines 6 px, `tabular-nums`, anneaux `:focus-visible`, animation `@keyframes tabFadeIn` et mode responsive (`<= 1120px`).
  - Navigation latérale enrichie d'icônes (préservées lors de la bascule FR/EN) avec barre d'état active cyan, et pastille d'état dynamique (`#global-status-dot`).
  - **Chat IA réorganisé** : barre de recherche en direct des discussions (`#chat-search-input`), bandeau de modes compact (`.chat-mode-strip`) et écran d'accueil avec **4 cartes de démarrage rapide** (*État de mon PC*, *Planifier une action*, *Résumer Wikipédia*, *Mode Direct*).
- **Optimisation du streaming LLM (60 fps)** (`src/renderer/app.js`) : rendu Markdown throttlé via `requestAnimationFrame` (~35 ms) avec flush garanti en fin de réponse.
- **Durcissement de sécurité Electron** (`src/main.js`) :
  - Gardes `hardenWebContents()` appliqués aux **4 fenêtres** (`mainWindow`, `quickBarWindow`, `standbyWindow`, `minorityWindow`) : `setWindowOpenHandler`, `will-navigate` (bloqué hors `file://`), `will-attach-webview`, `render-process-gone` (auto-reload protégé) et `unresponsive`.
  - Politique de permissions de session stricte (`setPermissionRequestHandler` & `setPermissionCheckHandler`) limitée à `file://` et `{'media', 'clipboard-sanitized-write'}`.
  - Journalisation des plantages avec **rotation 5 Mo** et **masquage automatique des secrets** (`%LOCALAPPDATA%\Orvion\logs\crash.log`) + handlers `uncaughtException` / `unhandledRejection` et erreurs renderer.
- **Nettoyage confidentialité (PII)** : suppression des exemples nominatifs personnels dans les placeholders et tests unitaires.
- **Documentation & captures** : `README.md`, `README.en.md`, `Guide-Utilisation-Orvion.pdf` et **6 captures d'écran propres** (`docs/screenshots/01`–`06`).

## [2.8.5] — 2026-12-30

### Ajouté
- **Pilotage complet PC & Windows à la voix (66 actions)** (`windows_control.py`, `src/core/actions.js`, `src/core/agent.js`) : état PC Win32 (heure, RAM, batterie), raccourcis système, édition clavier (Unicode `SendInput`), apps/dossiers/paramètres, mode AirControl, et **confirmation vocale obligatoire** pour *veille*, *redémarrage*, *extinction*, *fermeture fenêtre* et *fermeture bureau*.

## [2.8.4] — 2026-12-30

### Ajouté
- **Pilotage Microsoft Edge à la voix et aux gestes (19 actions)** : `edge_open`, `edge_search`, `edge_open_url` (anti-SSRF strict), raccourcis d'onglets/navigation avec garde `_focus_edge_window()`, mode dédié **Navigateur Edge** dans *Orvion AirControl* (`Ctrl+Shift+M`) et sélecteur cible `Windows` / `Edge` dans Chat IA.

## [2.8.3] — 2026-12-30

### Ajouté
- **Validation vocale *« d'accord »* / *« ok »*** (`parseConfirmationReply()`) sur les confirmations et cartes d'étapes d'agent dans Chat IA.
- **Gestes haute précision** : filtre **1€**, hystérésis de pincement, pose `thumb_up`, sensibilité réglable, arc de progression HUD et détection optique adaptative monotone.

## [2.8.2] — 2026-12-30

### Ajouté
- **Reconnaissance vocale haute précision** : `audio_vad.js` (WAV 16 kHz mono + pre-roll 450 ms + VAD adaptatif EMA), **Whisper Small** multithreadé CPU (0 Mo VRAM), `beam_size` configurable, `initial_prompt`/`hotwords`, prétraitement audio NumPy, filtre anti-hallucinations et wake-word flou Levenshtein.

## [2.8.1] — 2026-12-30

### Ajouté
- **Intégration Agent supervisé, Lecteur Web & Reconnaissance faciale dans Chat IA** : commandes `/agent`, `/web`, bascule **Mode Agent**, cartes d'étapes inline, badge `#chat-face-badge`, *« Qui suis-je ? »* et injection de l'interlocuteur reconnu.

## [2.8.0] — 2026-12-30

### Ajouté
- **Reconnaissance faciale 100 % locale** (`modules/orvion-sense/orvion_sense/face_recognition.py`, endpoints `/api/faces/*`) :
  - Maillage **MediaPipe Face Landmarker 478 points 3D** (Apache-2.0, CPU, 0 Mo VRAM, téléchargement à la demande, jamais versionné dans Git).
  - Stockage exclusif de **signatures géométriques anonymisées** dans `%LOCALAPPDATA%\Orvion\sense\faces.json` (aucune photo brute enregistrée).
  - Salutation vocale automatique (*« Bonjour <Prénom> ! »*) et **bascule automatique d'espace isolé** (`Perso` / `Travail` / `Code`) à la reconnaissance.
- **Lecteur Web sécurisé avec autorisation** (`src/core/web_reader.js`, IPC `web-*`) :
  - Garde anti-SSRF strict (bloque `localhost`, `127.*`, `10.*`, `192.168.*`, `172.16–31.*`, `169.254.*`, `::1`, `*.local`, `file://`), respect absolu de `offlineStrict` et liste blanche de domaines autorisés (`config.web.allowedDomains`).
  - Extraction lisible d'articles HTML, **résumé LLM local**, **lecture audio à voix haute** et **indexation directe dans le RAG local**.
- **Agent autonome encadré (Web & Windows — validation obligatoire)** (`src/core/agent.js`, nouvel onglet **Agent, Web & Visages**, IPC `agent-*`) :
  - Planification en étapes atomiques strictement typées (`web_search`, `web_fetch`, `web_open_browser`, `search_local_docs`, `windows_action`, `create_reminder`, `prepare_draft`, `speak_text`).
  - **Exécution refusée sans confirmation humaine explicite** (`approved === true`) sur chaque étape, synthèse finale et lecture vocale.

## [2.7.0] — 2026-12-30

### Ajouté
- **Orvion AirControl — Mode Minority Report (`Ctrl+Shift+M`)** :
  - **Suivi de main 21 points 3D en temps réel** (`modules/orvion-sense/orvion_sense/hand_tracker.py`) basé sur **MediaPipe Hand Landmarker** (`hand_landmarker.task` Apache-2.0, CPU, 0 Mo VRAM, 2 mains, téléchargement à la demande, jamais versionné dans Git).
  - **HUD holographique flottant cyan néon** (`src/renderer/minority.html`, `minority.js`) : squelette 21 articulations, halo énergétique de pincement, badge de pose, FPS, sélecteur de mode (*Complet* / *Fenêtres & Médias seuls*), installateur 1 clic MediaPipe et arrêt d'urgence **`Échap`**.
  - **Pilotage spatial Windows étendu** (`windows_control.py`, `execute_pointer_event`) :
    - **Air mouse fluide** (index seul, lissage adaptatif), **clic gauche** (pincement court), **attraper / glisser** (pincement maintenu, relâchement automatique si main perdue), **clic droit** (pouce + majeur), **défilement** (2 doigts).
    - **Vue des tâches** (`Win+Tab`, 3 doigts maintenus), **ancrer / agrandir / réduire fenêtre** (`Win+←/→/↑/↓`, poing lancé), **bureaux virtuels** (`Ctrl+Win+←/→`, paume G/D), **lecture/pause** (paume maintenue).
    - **2 mains** : double pincement = **zoom avant/arrière** ; 2 paumes écartées = **afficher le bureau (`Win+D`)**.
  - Nouveaux endpoints FastAPI : `GET /api/gestures/status`, `POST /api/gestures/download` (bloqué en `offline_strict`), `POST /api/gestures/release`, `POST /api/gestures/frame`.
  - Extra optionnel `gestures = ["mediapipe>=0.10.20,<1.0.0"]` dans `modules/orvion-sense/pyproject.toml`.

## [2.6.3] — 2026-12-30

### Ajouté
- **Réponse vocale immédiate au mot d'activation *« Orvion »*** dans le **Chat IA** (`👂 Dis « Orvion »`, IPC `sense-wake-check`), le **Mode Veille** et le **miroir Orvion Sense** :
  - Dites *« Orvion »* seul : bip discret + réponse vocale immédiate (**« Oui, je t'écoute ! »** / *« Oui, je vous écoute ! »* / *"Yes, I'm listening!"*) et écoute armée pendant 18 s pour enchaîner votre question ou commande sans rien toucher.
  - Dites *« Orvion, [question/commande] »* en une seule phrase : Orvion répond ou exécute la commande audio/PC immédiatement à la voix.
  - Alias phonétiques enrichis (`orvion`, `orion`, `orbion`, `orvian`, `orvillon`, `horvion`, `orvions`, `aurion`, `orvyon`, `orviyon`) dans `asr.py` et `src/core/actions.js`.

## [2.6.2] — 2026-12-30

### Ajouté
- **Mode Direct (conversation vocale en temps réel dans le Chat IA)** :
  - Bouton 1 clic **🎙 Direct** (`#btn-chat-live`) + barre d'état animée (`#chat-live-bar` : écoute / vous parlez / réflexion / Orvion parle) avec boutons **Interrompre** et **Quitter le direct**.
  - **Streaming vocal phrase par phrase avec pré-synthèse (prefetch)** pendant que le LLM génère encore ses tokens (`onChatChunk` → file TTS FIFO).
  - **Tour de parole VAD continu avec annulation d'écho matérielle** (`echoCancellation`, `noiseSuppression`, `autoGainControl`) et **barge-in naturel** (parler coupe immédiatement la réponse en cours et reprend l'écoute).
  - **Prompt oral concis** (`oralMode: true` → `buildSenseSystemPrompt`, `max_tokens: 550`) et démarrage automatique d'**Orvion Sense** s'il est arrêté.

## [2.6.1] — 2026-12-30

### Ajouté
- **Communication audio & visuelle directe dans le Chat IA** :
  - Bouton **🎙 Parler** (`#btn-chat-mic`) : dictée vocale locale via `MediaRecorder` + IPC `sense-transcribe-audio` (Whisper CPU) avec envoi automatique dans la discussion.
  - **Réponse vocale automatique** (`#chat-auto-speak`, Piper / Kokoro-ONNX via file de lecture séquentielle + bouton `⏹ Audio`).
  - **Panneau Audio / Vidéo intégré** (`#btn-chat-av-toggle`, `#chat-av-panel`) : aperçu webcam en miroir, bouton **Regarder & décrire**, option **Joindre vue caméra** (capture automatique à l'envoi), vu-mètre micro temps réel, **Gestes Windows** (0 Mo VRAM) et **Mains libres VAD** local.
- **Pilotage audio & système intégré au Chat IA** :
  - Parseur `parseAudioControlCommand()` dans `src/core/actions.js` + IPC `chat-audio-command` (volume `+/-`/muet, lecture/pause, piste suiv./préc., `Alt+Tab`, `Win+D`, applications autorisées, verrouillage avec confirmation explicite, Mode Veille, Vision écran, rappels & agenda `.ics`).
  - Barre **Audio Windows** en 1 clic (`⏮`, `⏯`, `⏭`, `🔉 -`, `🔊 +`, `🔇`) directement dans le Chat IA.

## [2.6.0] — 2026-12-30

### Ajouté
- **Mini-barre globale Windows (`Alt+Space` / `Ctrl+Alt+Space`)** (`src/renderer/quickbar.html`, `quickbar.js`, bouton *Mini-barre* & System Tray) : barre flottante Spotlight/Raycast 100 % locale avec dictée vocale Whisper CPU, lecture du presse-papiers en 1 clic (*Résumer*, *Traduire FR/EN*, *Corriger*, *Expliquer*) et streaming LLM.
- **Voix ultra-naturelles Kokoro-ONNX v1.0 (Apache-2.0, CPU, 0 Mo VRAM, issue `#7`)** : catalogue étendu (`kokoro:ff_siwis`, `kokoro:af_heart`, `kokoro:am_michael`) côté Node & Python (`modules/orvion-sense/orvion_sense/voices.py`, `tts.py`), téléchargement à la demande dans `%LOCALAPPDATA%\Orvion\sense\models\kokoro\`, badges moteur et dépendance optionnelle `kokoro`.
- **Actions locales encadrées** (`src/core/actions.js`, `modules/orvion-sense/orvion_sense/actions.py`) : rappels/minuteurs locaux avec notification Windows, lecture RFC 5545 des agendas `.ics` du jour (sans exposer d'URL secrète), résumé sécurisé en lecture seule d'un dossier local, et création de brouillon Markdown soumise à confirmation explicite en 1 clic.
- **RAG hybride sémantique (BM25 + embeddings Ollama optionnels)** (`src/core/rag.js`, `knowledge.py`) : vectorisation à la demande (`nomic-embed-text`, `bge-m3`, `mxbai-embed-large`), fusion `0.55` cosinus + `0.45` BM25 avec repli automatique sur BM25, bouton **Ouvrir** sur chaque source indexée et badges `Doc : ...` cliquables dans **Chat IA**.
- **Espaces / Profils isolés (`Perso`, `Travail`, `Code`, personnalisés)** (`src/core/workspaces.js`) : sélecteur dans la barre latérale + pointeur `active_workspace.json` lu automatiquement par **Orvion Sense** pour isoler totalement mémoire longue et index RAG.
- **Mode Kiosque / Widgets dans le miroir Orvion Sense + Thème clair/sombre (issue `#8`)** : `GET /api/widgets`, horloge, météo locale (respectant `offlineStrict`), prochains rendez-vous `.ics`, rappels actifs, mode Kiosque (`F` / `Échap`) et thème `[data-theme="light"]` complet synchronisé entre l'app bureau, la mini-barre et le miroir.

## [2.5.0] — 2026-12-30

### Ajouté
- **Mode Veille plein écran (écran principal)** (`src/renderer/standby.html`, `standby.js`, raccourci global **`Ctrl+Shift+O`**, entrée System Tray & bouton *Mode Veille*) : horloge géante, date, météo locale Open-Meteo (désactivée en mode hors-ligne strict), orbe animé, détection de présence caméra, veille vocale *« Dis Orvion »* et réponses vocales en grand format.
- **Vision d'écran & analyse vidéo locale** :
  - `POST /api/vision/screen` (RAM uniquement) + bouton **Écran** dans le Chat IA (`desktopCapturer` Electron) et **Regarder mon écran** dans Orvion Sense.
  - `POST /api/vision/video/analyze` (PyAV images clés + piste audio 16 kHz Whisper) + bouton **Analyser vidéo** dans *Mémoire & Documents* (indexation directe dans le RAG local).
- **Pilotage Windows sécurisé à la voix & par gestes** (`modules/orvion-sense/orvion_sense/windows_control.py`, `gestures.js`, `GET /api/control/actions`, `POST /api/control/execute`) :
  - Liste blanche stricte Win32 `ctypes` (volume, médias, `Alt+Tab`, `Win+D`, applications autorisées, verrouillage écran avec confirmation obligatoire `HTTP 409`, aucune commande shell libre).
  - Moteur de gestes webcam pur JS hors-ligne (opt-in, 0 Mo VRAM, OSD visuel, cooldown 1,5 s : balayage droite/gauche = piste suiv./préc., haut/bas = volume +/-, paume haute = lecture/pause).
- **Tests** : nouveau test Python `test_windows_voice_control_and_whitelist` (9 tests `pytest`) + assertions Playwright E2E `v2.5`.

## [2.4.0] — 2026-12-30

### Ajouté
- **Mémoire longue locale éditable** (`src/core/memory.js`, onglet *Mémoire & Documents*) : partagée 100 % hors-ligne entre **Chat IA**, **Orvion Sense** (`modules/orvion-sense/orvion_sense/knowledge.py`) et **Hermes Telegram** (bloc délimité dans `SOUL.md`), avec ajout/suppression 1 clic et interrupteur global.
- **RAG local hors-ligne BM25** (`src/core/rag.js`) : indexation de fichiers ou dossiers (`.txt`, `.md`, `.pdf`, `.docx` via extracteur ZIP pur JS + fallback `pypdf` BSD-3-Clause, code), glisser-déposer, recherche instantanée, badges `Doc : ...` dans **Chat IA** et `rag_sources` dans **Orvion Sense** (`GET /api/knowledge/status`).
- **Interface bilingue FR / EN (`#5`)** : module `src/renderer/i18n.js` + bouton `FR | EN` dans la barre latérale (préférence persistée dans `config.language`).
- **Tests E2E Playwright (`#6`)** : `playwright.config.js`, `tests/e2e/app.spec.js` (`npm run test:e2e`) et exécution automatique dans la CI Windows.
- **Installation Orvion Sense améliorée** : barre de progression en direct (`sense-setup-progress`) et installation automatique d'`uv` via `winget` si absent.
- **Raccourcis Confidentialité Windows** : boutons directs vers `ms-settings:privacy-webcam` et `ms-settings:privacy-microphone` dans le tableau de bord et **Doctor**.
- **Notifications de mise à jour opt-in** : vérification légère `/releases/latest` (désactivée par défaut et bloquée en mode hors-ligne strict) + bannière non intrusive.
- **Packaging WinGet & SignPath** : générateur `scripts/make-winget-manifest.ps1`, guide `docs/RELEASE_SIGNING.md` et étape optionnelle SignPath dans `.github/workflows/build.yml`.
- **Captures d'écran propres & `README.en.md`** : 4 captures sans PII (`docs/screenshots/*.png`), badge CI GitHub Actions vert et documentation anglaise complète.

## [2.3.0] — 2026-12-30

### Modifié (Migration 100 % GPLv3 — Orvion Sense)
- **Suppression complète de toute dépendance à Localive et Cornelius** dans l'application bureau (`src/main.js`, `src/preload.js`, `src/core/`, `src/renderer/`), les modes opérationnels (*IA Max*, *Mode Jeu*, *Mode Bureau*, *Tout arrêter*), le Watchdog, **Doctor**, les journaux et le démarrage automatique Windows (`Orvion.lnk` + `%LOCALAPPDATA%\Orvion\start-orvion.ps1`).
- **Tableau de bord 4 services 100 % libres** : **Strata** (`:8080`), **Ollama** (`:11434`, avec boutons *Démarrer* / *Arrêter*), **Hermes Telegram**, et **Orvion Sense** (`:8790`, avec bouton **Installer Sense** créant un `.venv` persistant dans `%LOCALAPPDATA%\Orvion\sense\.venv`).
- **Onglet Voix & Style refondu pour Piper TTS (GPLv3)** : catalogue des 5 voix françaises libres (*Siwis*, *Jessica UPMC*, *Pierre UPMC*, *Tom*, *Gilles* — badges licence + taille + téléchargement à la demande + aperçu audio hors-ligne), vitesse vocale, sélecteur **Whisper** (`tiny` → `large-v3-turbo`), mot d'activation mains libres (« Orvion ») et synchronisation à chaud vers **Orvion Sense** (`POST /api/config` + `config.toml`), **Hermes (`SOUL.md`)** et **Chat IA**.
- **Chat IA « Lire à voix haute »** : passe désormais par **Orvion Sense / Piper CPU** (jusqu'à 600 caractères, Markdown nettoyé, zéro jeton HF).
- **Doctor & diagnostic anonymisé** : contrôle **Ollama**, **Orvion Sense** (voix/Whisper/sécurité `127.0.0.1` + mode hors-ligne) et ping LLM réel sur Strata ou Ollama.
- Documentation complète (`README.md`, `docs/GUIDE.md`, `docs/FAQ.md`, `scripts/make-pdf.ps1`) et PDF mis à jour en **v2.3.0**.

### Ajouté
- **Orvion Sense — Enrichissement voix & mains libres** :
  - **Streaming vocal SSE (`POST /api/interact/stream`)** : affichage token par token + synthèse vocale Piper phrase par phrase avec file audio FIFO et bouton *Stop audio*.
  - **Mot d'activation local (« Orvion »)** : écoute mains libres par VAD WebAudio (0 % CPU en silence), endpoint `POST /api/wake/check` avec variantes phonétiques (*Orvion / Orion*), bip discret et pause automatique pendant la réponse.
  - **Sélecteur Whisper & Langue dans l'UI** (`GET /api/asr/models`) : choix direct entre `tiny`, `base`, `small`, `medium` et `large-v3-turbo` (MIT), langue (`fr` / `en` / `auto`) et mot d'activation personnalisable.
- **`modules/orvion-sense/scripts/setup.ps1`** : paramètre optionnel `-VenvDir` pour installer un `.venv` persistant hors du dossier d'installation NSIS.
- **CI GitHub Actions** : exécution automatique de `pytest modules/orvion-sense/tests/test_sense.py -v` sur chaque push/PR.
- **Tests unitaires JS** : couverture du catalogue Piper libre, repli des anciens profils Phonon, `patchSenseConfigToml()` et `generateStartOrvionScript()`.

## [2.2.1] — 2026-12-30

### Sécurité
- Mise à jour de **Electron** (`35.7.5 → 45.8.3`), **electron-builder** (`26.18.1`), et **Pillow** (`12.3.0 → 13.0.0`) dans `modules/orvion-sense` pour résorber les alertes critiques et hautes Dependabot (zéro vulnérabilité critique restante ; seules subsistent des dépendances transitives de build `tar`/`minimatch`/`semver` non embarquées dans le runtime).

### Modifié
- Renommage complet du projet **Mon IA Locale → Orvion** (dépôt `orvion-desktop`, `package.json`, interface, System Tray, installateur `Orvion-Setup-2.2.0.exe`, guide PDF, CI/CD) avec migration automatique et non destructive des données depuis `%APPDATA%\mon-ia-locale` vers `%APPDATA%\orvion-desktop`.
- Passage de la licence du projet de `MIT` à **GNU GPLv3 (`GPL-3.0-only`)** (`LICENSE`, `package.json`, `README.md`, `docs/FAQ.md`, guide PDF).

### Corrigé
- **Démarrage / arrêt Strata sous Windows** : contournement de l'erreur Node.js `spawn EINVAL` sur `strata.cmd` (CVE-2024-27980) en invoquant directement le runtime Python intégré `<Strata>\python\python.exe strata.py` (fallback sécurisé `cmd.exe /d /s /c`) sur l'ensemble des actions (*Démarrer*, *Arrêter*, *Mode Jeu*, *Mode Bureau*, *Watchdog*).
- **Démarrage / arrêt Orvion Sense depuis l'application** : lancement direct de `.venv\Scripts\python.exe -m orvion_sense` avec redirection vers `%LOCALAPPDATA%\Orvion\sense\logs\orvion-sense.log` (évite la fermeture silencieuse sous Windows sans console / `stdio: ignore`) et filtrage strict `python*` dans `scripts/stop.ps1`.
- **Démarrage Cornelius, Localive, Mode IA Max et Watchdog** : remplacement de `stdio: 'ignore'` sur les 5 lancements `powershell.exe -File *.ps1` par le helper `spawnPsScriptDetached()` redirigeant les sorties vers `%LOCALAPPDATA%\Orvion\logs\*.log`.
- **Recherche web à la demande (Orvion Sense)** : ajout de `orvion_sense/search.py` (`ddgs` MIT + repli Wikipedia FR sans clé API, `POST /api/search`, mode `Auto / Toujours / Off` dans le miroir, citations cliquables, protection anti-injection et blocage strict en `offline_strict = true`).
- **Détection caméra (Logitech C920 / classe `Image`)** : `getMediaDevices()` dans `src/main.js` reconnaît désormais les webcams USB classées `Image` sous Windows, et le miroir Orvion Sense intègre des sélecteurs de périphériques caméra/micro avec repli séparé et diagnostic des paramètres de confidentialité Windows.
- Durcissement de la CI GitHub Actions : `permissions` minimales (`contents: read` par défaut, job `publish-release` séparé avec `contents: write`), génération de `dist/SHA256SUMS.txt` et publication du guide PDF dans les artefacts et Releases.

### Ajouté
- **Orvion Sense (`modules/orvion-sense`)** : module voix & vision **100 % GPLv3** remplaçant optionnellement Localive et Cornelius (`faster-whisper` MIT CPU, `piper-tts` GPL-3.0-or-later avec 4 voix FR libres, détection de mouvement Pillow/NumPy, miroir WebRTC `127.0.0.1:8790`, endpoints compatibles OpenAI `/v1/audio/speech` & `/v1/audio/transcriptions`, tests `pytest` et carte intégrée au tableau de bord).
- `.github/CODEOWNERS` (revue obligatoire sur les fichiers sensibles pour `@Kaelvorn78`).
- `.github/dependabot.yml` (mises à jour automatiques `npm` et `github-actions`).
- Tableau vérifié **Écosystème & projets tiers (non redistribués)** dans `README.md` (avec mention explicite **PolyForm Noncommercial 1.0.0** pour Localive et Cornelius).
- Durcissement de `.gitignore` (`*.bin`, `*.onnx`, `*.pth`, `*.pt`, `*.whl`) pour exclure tout poids ou binaire tiers.

## [2.2.0] — 2026-12-24

### Ajouté
- **Watchdog** : surveillance et auto-relance progressive (`15 s → 45 s → 120 s`, max 3 essais) avec notifications Windows.
- **Diagnostic complet (`Doctor`)** : vérification des ports, GPU/VRAM libre, disque, Python, tâches cron Hermes, sécurité Localive, Telegram et ping LLM réel.
- **Coffre-fort chiffré Windows DPAPI** (`safeStorage`) pour les clés API externes.
- **Restriction ACL NTFS** sur `hermes\.env` via `icacls` (compte courant uniquement).
- **Sauvegardes automatiques horodatées + restauration** avant chaque modification de `localive.toml`, `SOUL.md`, `.env` et `cornelius.sqlite`.
- **Verrouillage optionnel par code PIN** (`scrypt` + comparaison temps constant).
- **Mode Hors-Ligne strict** bloquant toute requête réseau externe depuis l'interface.
- **Modes en 1 clic** (tableau de bord et icône Tray) : *IA Max*, *Mode Jeu (Libérer VRAM)*, *Mode Bureau*, *Tout arrêter*.
- **Mode Simple / Mode Expert** et **Palette de commandes (`Ctrl+K`)**.
- **Export / Import de profil `.json`** (sans secrets).
- **Téléchargeur Strata intégré** (`Compact` et `Balanced-v3`) avec reprise (`.part` / HTTP Range), barre de progression, pause et vérification **SHA-256**.
- **Chat multimodal** : bouton `+` et glisser-déposer d'images, tableaux et citations Markdown XSS-safe, bouton **Lire à voix haute**.
- **Test Caméra & Micro en direct** (aperçu webcam `<video>` + vu-mètre WebAudio `<canvas>`).
- **Polling intelligent** : mise en pause quand la fenêtre est réduite ou masquée dans le Tray.
- **Documentation complète PDF + FAQ + structure GitHub standard**.

## [2.1.0] — 2026-12-24

### Ajouté
- Nouvel onglet **Voix & Style** avec les **15 voix françaises Phonon** (`gradium/phonon-voices`), filtre genre, sélection `.safetensors` et bouton **Écouter** hors-ligne.
- **7 styles / personnalités** (*Direct & concis*, *Chaleureux & naturel*, *Expert technique*, *Pédagogue*, *Dynamique & motivant*, *Esprit vif / Décalé*, *Personnalisé*), langue et tutoiement/vouvoiement synchronisés sur **Chat IA**, **Hermes (`SOUL.md`)**, **Localive (`localive.toml`)** et **Cornelius (`cornelius.sqlite`)**.

## [2.0.0] — 2026-12-24

### Ajouté
- **Détecteur matériel universel** (NVIDIA, AMD, Intel Arc, CPU seul, RAM, disque).
- **Catalogue LLM & recommandation adaptative** (Strata & Ollama) avec calcul automatique de `context`, `kv`, `vision` et `asrDevice`.
- **Assistant de premier lancement (3 étapes)** et configuration dynamique dans `%APPDATA%\Mon IA Locale\config.json`.
- **Chat IA en streaming SSE**, rendu Markdown sécurisé et historique persistant.
- **Formulaires Telegram & calendriers `.ics`**, test du bot (`getMe`), test des flux `.ics`, recherche ville météo et gare Île-de-France.
- **Icône dans la zone de notification (System Tray)**, instance unique et **export de diagnostic anonymisé**.
- Suite de tests unitaires `npm run test:core`.

## [1.0.0] — 2026-12-24

### Ajouté
- Première version compilée en installateur Windows NSIS : tableau de bord des 4 services (**Strata**, **Hermes Telegram**, **Localive**, **Cornelius**), chat Qwen4, statut `.env`, aperçu briefing, journaux et démarrage automatique Windows.
