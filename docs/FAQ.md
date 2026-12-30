# FAQ & Dépannage — Orvion v2.5

## Général

### L'application est-elle vraiment gratuite, libre et privée ?
Oui. **Orvion** et son module voix/vision **Orvion Sense** sont 100 % open-source sous licence **GNU GPLv3**, sans aucune dépendance non commerciale ni jeton Hugging Face. Tous les services locaux écoutent sur `127.0.0.1` et aucune télémétrie n'est envoyée. Le **Mode Hors-Ligne strict** bloque même la recherche web à la demande et les requêtes externes depuis l'interface.

### Windows affiche « Windows a protégé votre ordinateur » (SmartScreen). Est-ce normal ?
Oui, tant que l'installateur `.exe` n'est pas signé par un certificat commercial (EV/OV). Vérifiez toujours l'origine du téléchargement (page **Releases** officielle + somme SHA-256) et cliquez sur **Informations complémentaires → Exécuter quand même**.

### Puis-je utiliser l'application sans carte graphique NVIDIA ?
Oui. Le détecteur matériel prend en charge **NVIDIA**, **AMD**, **Intel Arc** et **CPU seul**. Sans GPU dédié, installez **Ollama** et sélectionnez les modèles légers (`Gemma 4 E2B` ou `E4B`). **Orvion Sense** (Whisper + Piper) tourne intégralement sur CPU (**0 Mo de VRAM**).

### Quelle est la différence entre un modèle « Standard » et « Non censuré (Abliterated) » ?
Les modèles standards intègrent des filtres de refus ajoutés lors de l'alignement. Les modèles *abliterated* atténuent la direction interne de refus afin d'éviter les faux positifs (cybersécurité défensive, analyse de code, sujets sensibles). **L'utilisateur reste entièrement responsable d'un usage légal et éthique.**

---

## Modèles, VRAM & Performances

### Quelle taille de modèle choisir pour mon PC ?
| Matériel | Recommandation principale | Contexte / KV auto | Vitesse typique |
|---|---|---|---|
| **CPU seul / < 6 Go VRAM** | Ollama `Gemma 4 E2B / E4B Abliterated` | `8K`, `q4_0`, voix CPU | 10–35 tok/s |
| **8 Go VRAM** | Ollama `Gemma 4 12B Abliterated` | `16K–32K`, `q4_0` | 35–55 tok/s |
| **12–16 Go VRAM** | Strata `Qwen4-35B-A3B Compact` | `64K`, `q4_0`, voix/vision CPU | 70–165 tok/s |
| **24 Go+ VRAM** | Strata `Qwen4-35B-A3B Balanced-v3 / Ultra` | `128K`, `int8`, vision GPU | 90–200 tok/s |

### Pourquoi « Mode Jeu (Libérer VRAM) » ?
Un modèle hybride comme `Qwen4-35B-A3B Compact` occupe presque toute la mémoire vidéo (~15 Go sur 16 Go) pour maximiser la vitesse. Le **Mode Jeu** arrête proprement Strata/Ollama et Orvion Sense en un clic (depuis le tableau de bord ou la zone de notification Windows) afin de rendre instantanément la VRAM à vos jeux ou logiciels 3D.

### Que se passe-t-il si un téléchargement Strata est coupé ?
Le téléchargeur intégré conserve les fichiers partiels `.part` et reprend automatiquement là où il s'est arrêté grâce à l'en-tête HTTP `Range`. Une fois terminé, chaque fichier est vérifié par son empreinte **SHA-256** avant activation.

### Comment résoudre une erreur « HTTP 400: request exceeds the context window » ?
Hermes consomme ~13 000 tokens rien que pour son prompt système et ses outils. Passez Strata en **`64K` (`kv q4_0`)** et réglez `model.context_length: 65536` dans Hermes, ou envoyez **`/new`** dans Telegram pour repartir d'une session vierge.

---

## Orvion Sense (Voix, Écoute & Vision — 100 % GPLv3)

### Ai-je besoin de Localive, Cornelius ou d'un jeton Hugging Face ?
**Non.** Depuis la version **2.3.0**, Orvion repose à 100 % sur **Orvion Sense** (`faster-whisper` MIT + `piper-tts` GPL-3.0-or-later + voix FR libres + miroir WebRTC). Aucun compte Hugging Face ni jeton n'est requis.

### Comment installer Orvion Sense pour la première fois ?
Sur le **Tableau de bord**, cliquez sur le bouton **Installer Sense** de la carte *Orvion Sense*. L'environnement Python persistant est créé dans `%LOCALAPPDATA%\Orvion\sense\.venv` et survivra aux mises à jour de l'application.

### Comment télécharger ou tester d'autres voix françaises ?
Ouvrez **Voix & Style** : vous y trouverez les 5 voix françaises libres (*Siwis*, *Jessica UPMC*, *Pierre UPMC*, *Tom*, *Gilles*). Cliquez sur **Télécharger** puis **Écouter**. Aucun fichier n'est envoyé sur Internet pour la synthèse : tout se passe en local sur CPU.

### Ma webcam ou mon micro ne sont pas détectés.
Ouvrez **Voix & Style → Test en direct : Caméra & Microphone**, puis vérifiez **Paramètres Windows → Confidentialité → Caméra / Microphone**. Dans le miroir WebRTC (`http://127.0.0.1:8790`), vous pouvez aussi choisir manuellement chaque périphérique caméra/micro dans les listes déroulantes.

### Puis-je bloquer la recherche web d'Orvion Sense ?
Oui : choisissez le mode **Off** dans le miroir WebRTC, ou activez le **Mode Hors-Ligne strict** dans **Journaux & Diagnostic** (l'endpoint `/api/search` renvoie alors `HTTP 403`).

---

## Telegram, Briefing & Calendriers

### Où trouver mon Bot Token Telegram et mon ID numérique ?
1. Dans Telegram, cherchez **`@BotFather`** (compte officiel avec coche bleue), envoyez `/newbot`, puis copiez le token (`123456789:AAH...`).
2. Cherchez **`@userinfobot`**, appuyez sur *Démarrer*, et notez votre **ID numérique** (`Id: ...`).
3. Collez-les dans **Orvion → Telegram & Calendriers → Bot Telegram**, cliquez sur **Enregistrer**, puis **Tester le bot**.

### Pourquoi ne jamais laisser `TELEGRAM_ALLOWED_USERS` vide ?
Sans ID numérique autorisé, n'importe quel utilisateur Telegram trouvant le nom de votre bot pourrait envoyer des commandes à votre agent local. Renseignez toujours votre propre ID.

### Mes calendriers privés ne s'affichent pas. Que vérifier ?
- **Google Calendar** : Paramètres → *Intégrer l'agenda* → **Adresse secrète au format iCal**.
- **Apple iCloud** : `icloud.com/calendar` → icône de partage → *Calendrier public* → copiez le lien `webcal://` (converti automatiquement en `https://`).
- **Outlook / Microsoft 365** : Paramètres → Calendrier → *Calendriers partagés* → *Publier un calendrier* → lien **ICS**.
- Cliquez sur **Tester les liens** dans l'onglet *Telegram & Calendriers* pour vérifier le nombre d'événements détectés.

### L'erreur `delivery platform 'slack' has no gateway credentials configured` apparaît dans Hermes.
Une ancienne tâche planifiée pointe encore vers `slack`. Redirigez-la vers Telegram via :
```powershell
hermes cron list
hermes cron edit <ID_DE_LA_TACHE> --deliver telegram:<VOTRE_ID>
```
Le diagnostic **Doctor (« Tout tester »)** signale automatiquement les tâches planifiées en échec.

---

## Sécurité, Sauvegardes & Support

### Où sont stockés mes réglages, voix, historiques et sauvegardes ?
- Configuration de l'application, discussions, coffre-fort DPAPI et sauvegardes automatiques : `%APPDATA%\orvion-desktop\` *(migré automatiquement depuis `%APPDATA%\mon-ia-locale\`)*
- Orvion Sense (`.venv`, `config.toml`, voix Piper, journaux) : `%LOCALAPPDATA%\Orvion\sense\`
- Mémoire longue & index RAG local : `%LOCALAPPDATA%\Orvion\memory.json` et `rag_index.json`
- Script de démarrage auto : `%LOCALAPPDATA%\Orvion\start-orvion.ps1`
- Secrets Hermes (`.env`), `SOUL.md` et script de briefing : `%LOCALAPPDATA%\hermes\`
- Modèles et moteur Strata : `%LOCALAPPDATA%\Strata\`

### J'ai fait une mauvaise manipulation dans la config Voix/Style. Comment revenir en arrière ?
Allez dans **Journaux & Diagnostic → Sauvegardes automatiques (Rollback)**, choisissez un point de restauration horodaté (`config.toml`, `SOUL.md`, `.env`) et cliquez sur **Restaurer**.

### Comment demander de l'aide sans exposer mes secrets ?
Ouvrez **Journaux & Diagnostic → Copier diagnostic** : le rapport généré masque automatiquement les tokens Telegram, en-têtes `Bearer`, IDs Telegram, URLs `.ics` et nom d'utilisateur Windows.

### Les modèles et outils tiers (Strata, Ollama, Whisper, Piper...) sont-ils inclus dans le dépôt ?
Non. Aucun poids de modèle ni binaire tiers n'est versionné ou redistribué dans le dépôt. Consultez le tableau des sources officielles et licences dans le `README.md`.
