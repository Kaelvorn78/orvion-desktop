# Guide d'utilisation complet — Orvion v2.5

> Application bureau Windows **100 % locale et 100 % libre (GNU GPLv3)** pour installer, adapter à son matériel et piloter **Strata / Ollama**, **Hermes Telegram** et **Orvion Sense** (voix Piper FR, écoute Whisper CPU, miroir WebRTC et recherche web à la demande).

---

## 1. Présentation & Architecture

**Orvion** réunit dans une seule interface moderne trois briques complémentaires **100 % libres** (zéro jeton Hugging Face, zéro dépendance non commerciale) :
1. **Un moteur LLM local** : **Strata** (modèles hybrides VRAM/RAM/SSD comme `Qwen4-35B-A3B`) ou **Ollama** (compatible AMD, Intel Arc, NVIDIA, CPU seul) ou toute **API compatible OpenAI**.
2. **Une passerelle mobile (Hermes Telegram)** : discutez avec votre agent depuis votre téléphone et recevez un briefing matinal automatisé (rendez-vous, météo, horaires de train temps réel).
3. **Orvion Sense (Voix & Vision · GNU GPLv3)** : synthèse vocale **Piper TTS** (5 voix françaises libres, ~0,5 s CPU), reconnaissance vocale **faster-whisper** (MIT, 0 Mo VRAM), mot d'activation local (« Orvion »), miroir WebRTC (`127.0.0.1:8790`) et recherche web à la demande (`ddgs` + Wikipédia FR).

## 2. Installation et premier lancement

1. Lancez `Orvion-Setup-2.5.0.exe` (installation en français, sans droits administrateur).
2. Ouvrez **Orvion** depuis le Bureau ou le menu Démarrer.
3. L'**assistant de premier lancement (3 étapes)** s'ouvre automatiquement :
   - **Étape 1** : audit automatique de votre GPU, VRAM, RAM, CPU et disque libre.
   - **Étape 2** : choix de votre profil (*Chat local seul*, *Chat + Telegram*, ou *Pile complète Voix & Vision GPLv3*).
   - **Étape 3** : validation et accès immédiat au tableau de bord.
4. Sur la carte **Orvion Sense**, cliquez sur **Installer Sense** une seule fois : un environnement Python persistant est créé dans `%LOCALAPPDATA%\Orvion\sense\.venv` (conservé lors des mises à jour d'Orvion).
   Pour une installation existante à partir d’Orvion 3.0.1, arrêtez Sense si nécessaire, cliquez sur **Mettre à jour Sense** lorsque le bouton apparaît, puis redémarrez Sense. Cette opération requiert une connexion et Python 3.11 à 3.13. Elle conserve les modèles et la configuration.

*(L'assistant peut être relancé à tout moment depuis **Journaux & Diagnostic → Relancer l'assistant**.)*

## 3. Tableau de bord & Modes en 1 clic

- **Mode IA Max** : démarre dans l'ordre **LLM actif (Strata ou Ollama) → Hermes Telegram → Orvion Sense**.
- **Mode Veille (Écran principal)** : accessible via le bouton *Mode Veille*, le System Tray ou **`Ctrl+Shift+O`** (horloge, météo, présence humaine, *« Dis Orvion »* et gestes Windows).
- **Mode Jeu (Libérer VRAM)** : arrête proprement Strata/Ollama et Orvion Sense pour rendre la VRAM au GPU.
- **Mode Bureau** : active uniquement **LLM + Telegram** (micro et caméra éteints).
- **Tout arrêter** : arrêt propre de toute la pile.
- **KPIs en direct** : jauge VRAM GPU, RAM libre, espace disque libre, dernière vitesse réelle (`tok/s`), état micro/caméra et interrupteur **Démarrage auto Windows** (crée `%LOCALAPPDATA%\Orvion\start-orvion.ps1` et le raccourci `Orvion.lnk`).
- **System Tray** : icône à côté de l'horloge Windows (changez de mode ou arrêtez tout en 1 clic ; la mise en pause intelligente du polling réduit le CPU au repos).
- **Mode Simple / Expert** : l'interrupteur en bas à gauche masque les options techniques avancées.
- **Palette de commandes (`Ctrl+K`)** : recherche instantanée pour déclencher n'importe quelle action au clavier.

## 4. Modèles & Adaptation matérielle

1. Cliquez sur **Analyser mon PC** pour rafraîchir le profil matériel (`CPU seul`, `4–6 Go`, `8 Go`, `10–12 Go`, `14–16 Go`, `24 Go+`).
2. Parcourez les recommandations classées : **Optimal**, **Fluide**, **Limite**, **Incompatible**.
3. Chaque carte affiche les réglages auto-calculés (`context`, `kv`, `vision`, `asrDevice`).
4. **Actions disponibles** :
   - **Ollama** : *Installer Ollama* (`winget`), *Démarrer/Arrêter*, *Télécharger*, *Activer & adapter*, *Supprimer*.
   - **Strata** : *Télécharger (SHA-256)* avec reprise automatique (`.part`) et vérification cryptographique des packs `Compact` et `Balanced-v3`.
   - **API personnalisée** : renseignez n'importe quelle URL compatible OpenAI (LM Studio, OpenRouter, vLLM) ; la clé éventuelle est stockée dans le **coffre-fort chiffré Windows DPAPI**.

## 5. Voix & Style de l'agent (Orvion Sense / Piper)

- **5 voix françaises libres (Piper TTS)** — aucun compte ni jeton Hugging Face :
  - **Féminines** : *Siwis* (`CC BY 4.0`, 63 Mo), *Jessica UPMC* (`CC BY-SA 4.0`, 77 Mo).
  - **Masculines** : *Pierre UPMC* (`CC BY-SA 4.0`, 77 Mo), *Tom* (`AGPLv3`, 63 Mo), *Gilles* (`CC0`, 20 Mo ultra-léger).
- **Téléchargement à la demande & aperçu hors-ligne** : cliquez sur **Télécharger** puis **Écouter** directement dans l'application.
- **Réglages vocaux** : vitesse de lecture (`0.85×`, `1.0×`, `1.15×`), modèle **Whisper CPU** (`tiny`, `base`, `small`, `medium`, `large-v3-turbo`) et mot d'activation mains libres (défaut : `orvion`).
- **Test Caméra & Micro en direct** : aperçu webcam et vu-mètre audio temps réel (aucun enregistrement, 100 % local).
- **7 styles / personnalités** (*Direct & concis*, *Chaleureux & naturel*, *Expert technique*, *Pédagogue*, *Dynamique & motivant*, *Esprit vif / Décalé*, *Personnalisé*), choix de la langue (`Français` / `English`) et tutoiement/vouvoiement.
- **Appliquer partout** : synchronise en un clic **Orvion Sense** (à chaud si actif + `config.toml`), **Hermes (`SOUL.md`)** et **Chat IA**, avec sauvegarde automatique préalable.

## 6. Chat IA multimodal en streaming

- **Streaming SSE** en temps réel avec compteur **`tok/s`** et bouton **Stop**.
- **Markdown complet et sécurisé** : titres, gras/italique, listes, tableaux, citations et blocs de code avec bouton **Copier**.
- **Vision** : cliquez sur **`+`** ou **glissez-déposez une image** (PNG, JPG, WebP, max 8 Mo) pour l'analyser.
- **Docs locaux (RAG)** : activez la case *Docs locaux (RAG)* pour enrichir les réponses avec vos documents indexés (badges `Doc : ...`).
- **Lecture vocale** : bouton **Lire à voix haute** sous chaque réponse (via **Orvion Sense / Piper CPU**, Markdown nettoyé).
- **Historique persistant** dans la colonne de gauche (créer, rouvrir, supprimer des conversations).

## 6 bis. Mémoire longue locale & Documents RAG (v2.4)

- **Mémoire longue éditable** (`%LOCALAPPDATA%\Orvion\memory.json`) : enregistrez préférences, faits et projets en 1 clic — partagée hors-ligne avec **Chat IA**, **Orvion Sense** et **Hermes Telegram (`SOUL.md`)**.
- **RAG local hors-ligne** (`%LOCALAPPDATA%\Orvion\rag_index.json`) : glissez-déposez des fichiers ou dossiers (`.txt`, `.md`, `.pdf`, `.docx`, code) et testez votre recherche locale BM25 sans jamais quitter votre PC.
- **Interface FR / EN** : cliquez sur `FR | en` en bas à gauche pour basculer instantanément de langue.
- **Raccourcis Confidentialité Windows & Mises à jour opt-in** : boutons directs caméra/micro si absents, et vérification `/releases/latest` désactivée par défaut.

## 7. Telegram, calendriers `.ics` & briefing matinal

1. **Bot Telegram** : saisissez votre *Bot Token* (`@BotFather`) et votre *ID numérique* (`@userinfobot`), cliquez **Enregistrer**, puis **Tester le bot** (affiche `@username` sans jamais réexposer le token).
2. **Calendriers `.ics`** : renseignez vos liens privés **Google Calendar**, **Apple iCloud (`webcal://`)**, **Outlook** ou un fichier `.ics` local, puis cliquez **Tester les liens** pour vérifier le nombre d'événements détectés.
3. **Lieu du briefing** : recherchez n'importe quelle **ville météo** (Open-Meteo) et **gare Île-de-France** (`enretardchef.fr`, données officielles IDFM ODbL).
4. **Aperçu / Envoi immédiat** : testez le contenu brut ou déclenchez immédiatement l'envoi sur Telegram.

## 8. Sécurité, Watchdog, Doctor & Sauvegardes

- **Watchdog** : auto-relance douce (`15 s → 45 s → 120 s`, max 3 essais) avec notification Windows si un service actif s'interrompt (`strata`, `ollama`, `hermes`, `orvionSense`).
- **Doctor (« Tout tester »)** : contrôle les conflits de ports, la VRAM libre, l'espace disque, Python, Strata, Ollama, Orvion Sense (voix/Whisper/sécurité `127.0.0.1`), les tâches planifiées Hermes, Telegram et réalise un ping réel vers le LLM.
- **Coffre-fort DPAPI** : chiffre la clé API distante avec Windows `safeStorage`.
- **Droits `.env` (ACL NTFS)** : restreint `hermes\.env` au seul compte Windows courant.
- **Code PIN optionnel** : protège l'ouverture de l'application (`scrypt`).
- **Mode Hors-Ligne strict** : bloque toute requête réseau externe depuis l'interface et désactive la recherche web d'Orvion Sense (`403`).
- **Sauvegardes automatiques (Rollback)** : conserve les 10 dernières versions de chaque fichier critique (`config.toml`, `SOUL.md`, `.env`) avant modification, restaurables en 1 clic.
- **Export / Import de profil `.json`** : partagez vos réglages sans jamais exporter vos secrets.
- **Export de diagnostic anonymisé** : copiez ou enregistrez un rapport technique nettoyé de tout secret et chemin personnel.

## 9. Licence & Projets tiers

- **Orvion** et **Orvion Sense** sont distribués sous licence **GNU GPLv3 (`GPL-3.0-only`)**.
- Aucun poids de modèle ni binaire tiers n'est versionné ou redistribué dans le dépôt.
- Les projets **Strata**, **Ollama**, **Hermes Agent**, **faster-whisper**, **FastAPI** et **ddgs** sont sous licence MIT ; **Qwen4-35B-A3B-abliterated-Strata** sous Apache-2.0 ; **Piper TTS** sous GPL-3.0-or-later ; les voix FR Piper sous CC BY 4.0 / CC BY-SA 4.0 / AGPLv3 / CC0.
