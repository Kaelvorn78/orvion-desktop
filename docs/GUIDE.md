# Guide d'utilisation complet — Orvion v2.2

> Application bureau Windows **100 % locale** pour installer, adapter à son matériel et piloter **Strata / Ollama**, **Hermes Telegram**, **Localive (Voix & Écoute)** et **Cornelius (Miroir & Vision)**.

---

## 1. Présentation & Architecture

**Orvion** réunit dans une seule interface moderne :
1. **Un moteur LLM local** : **Strata** (modèles hybrides VRAM/RAM/SSD comme `Qwen4-35B-A3B`) ou **Ollama** (compatible AMD, Intel Arc, NVIDIA, CPU seul) ou toute **API compatible OpenAI**.
2. **Une passerelle mobile (Hermes Telegram)** : discutez avec votre agent depuis votre téléphone et recevez un briefing matinal automatisé (rendez-vous, météo, horaires de train temps réel, actualités).
3. **Une couche vocale hors-ligne (Localive)** : synthèse vocale **Phonon 40M FR** (15 voix françaises) et reconnaissance vocale **Parakeet Ultra** sur CPU ou GPU.
4. **Une interface miroir & vision (Cornelius)** : présence caméra, outils domotiques/info et conversation vocale naturelle via WebRTC.

## 2. Installation et premier lancement

1. Lancez `Orvion-Setup-2.2.0.exe` (installation en français, sans droits administrateur).
2. Ouvrez **Orvion** depuis le Bureau ou le menu Démarrer.
3. L'**assistant de premier lancement (3 étapes)** s'ouvre automatiquement :
   - **Étape 1** : audit automatique de votre GPU, VRAM, RAM, CPU et disque libre.
   - **Étape 2** : choix de votre profil (*Chat local seul*, *Chat + Telegram*, ou *Pile complète Voix & Vision*).
   - **Étape 3** : validation et accès immédiat au tableau de bord.

*(L'assistant peut être relancé à tout moment depuis **Journaux & Diagnostic → Relancer l'assistant**.)*

## 3. Tableau de bord & Modes en 1 clic

- **Mode IA Max** : démarre dans l'ordre **Strata → Hermes Telegram → Localive → Cornelius**.
- **Mode Jeu (Libérer VRAM)** : arrête proprement Strata, Localive et Cornelius pour rendre la VRAM au GPU.
- **Mode Bureau** : active uniquement **Strata + Telegram** (micro et caméra éteints).
- **Tout arrêter** : arrêt propre de toute la pile.
- **KPIs en direct** : jauge VRAM GPU, RAM libre, espace disque libre, dernière vitesse réelle (`tok/s`), état micro/caméra et interrupteur **Démarrage auto Windows**.
- **System Tray** : icône à côté de l'horloge Windows (changez de mode ou arrêtez tout en 1 clic ; la mise en pause intelligente du polling réduit la consommation CPU au repos).
- **Mode Simple / Expert** : basculez l'interrupteur en bas de la barre latérale pour masquer les options techniques avancées.
- **Palette de commandes (`Ctrl+K`)** : recherche instantanée pour déclencher n'importe quelle action au clavier.

## 4. Modèles & Adaptation matérielle

1. Cliquez sur **Analyser mon PC** pour rafraîchir le profil matériel (`CPU seul`, `4–6 Go`, `8 Go`, `10–12 Go`, `14–16 Go`, `24 Go+`).
2. Parcourez les recommandations classées : **Optimal**, **Fluide**, **Limite**, **Incompatible**.
3. Chaque carte affiche les réglages auto-calculés (`context`, `kv`, `vision`, `asrDevice`).
4. **Actions disponibles** :
   - **Ollama** : *Installer Ollama* (`winget`), *Télécharger*, *Activer & adapter*, *Supprimer*.
   - **Strata** : *Télécharger (SHA-256)* avec reprise automatique (`.part`) et vérification cryptographique des packs `Compact` et `Balanced-v3`.
   - **API personnalisée** : renseignez n'importe quelle URL compatible OpenAI (LM Studio, OpenRouter, vLLM) ; la clé éventuelle est stockée dans le **coffre-fort chiffré Windows DPAPI**.

## 5. Voix & Style de l'agent

- **15 voix françaises Phonon** : **9 féminines** (*Ninon*, *Noémie*, *Coralie*, *Tiphaine*, *Maëlys*, *Orianne*, *Solène*, *Lilou*, *Hélène*) et **6 masculines** (*Lucien*, *Augustin*, *Arnaud*, *Jules*, *Baptiste*, *Marius*). *Ninon* et *Lucien* sont prêtes hors-ligne par défaut ; vous pouvez aussi importer un fichier **`.safetensors`** personnalisé.
- **Bouton « Écouter »** : synthétise un vrai aperçu audio hors-ligne directement dans l'application.
- **Test Caméra & Micro en direct** : aperçu webcam et vu-mètre audio temps réel (aucun enregistrement, 100 % local).
- **7 styles / personnalités** (*Direct & concis*, *Chaleureux & naturel*, *Expert technique*, *Pédagogue*, *Dynamique & motivant*, *Esprit vif / Décalé*, *Personnalisé*), choix de la langue (`Français` / `English`) et tutoiement/vouvoiement.
- **Appliquer partout** : synchronise en un clic **Chat IA**, **Hermes (`SOUL.md`)**, **Localive (`localive.toml`)** et **Cornelius (`cornelius.sqlite`)**, avec sauvegarde automatique préalable.

## 6. Chat IA multimodal en streaming

- **Streaming SSE** en temps réel avec compteur **`tok/s`** et bouton **Stop**.
- **Markdown complet et sécurisé** : titres, gras/italique, listes, tableaux, citations et blocs de code avec bouton **Copier**.
- **Vision** : cliquez sur **`+`** ou **glissez-déposez une image** (PNG, JPG, WebP, max 8 Mo) pour l'analyser avec `strata-vision`.
- **Lecture vocale** : bouton **Lire à voix haute** sous chaque réponse (via Phonon FR CPU).
- **Historique persistant** dans la colonne de gauche (créer, rouvrir, supprimer des conversations).

## 7. Telegram, Calendriers & Briefing matinal

1. **Bot Telegram** : saisissez votre *Bot Token* (`@BotFather`) et votre *ID numérique* (`@userinfobot`), cliquez **Enregistrer**, puis **Tester le bot** (affiche `@username` sans jamais réexposer le token).
2. **Calendriers `.ics`** : renseignez vos liens privés **Google Calendar**, **Apple iCloud (`webcal://`)**, **Outlook** ou un fichier `.ics` local, puis cliquez **Tester les liens** pour vérifier le nombre d'événements détectés.
3. **Lieu du briefing** : recherchez n'importe quelle **ville météo** (Open-Meteo) et **gare Île-de-France** (`enretardchef.fr`, données officielles IDFM ODbL).
4. **Aperçu / Envoi immédiat** : testez le contenu brut ou déclenchez immédiatement l'envoi sur Telegram.

## 8. Sécurité, Watchdog, Doctor & Sauvegardes

- **Watchdog** : auto-relance douce (`15 s → 45 s → 120 s`, max 3 essais) avec notification Windows si un service actif s'interrompt.
- **Doctor (« Tout tester »)** : contrôle les conflits de ports, la VRAM libre, l'espace disque, Python, les tâches planifiées Hermes, l'exposition locale `127.0.0.1`, la sécurité Telegram et réalise un ping réel vers le LLM.
- **Coffre-fort DPAPI** : chiffre la clé API distante avec Windows `safeStorage`.
- **Droits `.env` (ACL NTFS)** : restreint `hermes\.env` au seul compte Windows courant.
- **Code PIN optionnel** : protège l'ouverture de l'application (`scrypt`).
- **Mode Hors-Ligne strict** : bloque toute requête réseau externe initiée depuis l'interface.
- **Sauvegardes automatiques (Rollback)** : conserve les 10 dernières versions de chaque fichier critique avant modification, restaurables en 1 clic.
- **Export / Import de profil `.json`** : partagez vos réglages sans jamais exporter vos secrets.
- **Export de diagnostic anonymisé** : copiez ou enregistrez un rapport technique nettoyé de tout secret et chemin personnel.

## 9. Licence & Projets tiers

- **Orvion** est distribué sous licence **GNU GPLv3 (`GPL-3.0-only`)**.
- Aucun poids de modèle ni binaire tiers n'est versionné ou redistribué dans le dépôt.
- Les projets **Strata**, **Ollama** et **Hermes Agent** sont sous licence MIT ; **Qwen4-35B-A3B-abliterated-Strata** sous Apache-2.0.
- **Localive** et **Cornelius** sont des outils externes optionnels sous **PolyForm Noncommercial 1.0.0** : consultez le tableau des liens officiels dans `README.md`.
