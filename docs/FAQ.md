# FAQ & Dépannage — Orvion v2.2

## Général

### L'application est-elle vraiment gratuite et privée ?
Oui. **Orvion** est open-source (licence **GNU GPLv3**), fonctionne en local sur `127.0.0.1` et n'envoie aucune télémétrie. Seuls les services externes que vous choisissez explicitement (Telegram, Open-Meteo, `enretardchef.fr`, calendriers `.ics`, téléchargement de modèles depuis Hugging Face/Ollama, ou une API distante personnalisée) contactent Internet — et le **Mode Hors-Ligne strict** bloque même ces appels depuis l'interface.

### Windows affiche « Windows a protégé votre ordinateur » (SmartScreen). Est-ce normal ?
Oui, tant que l'installateur `.exe` n'est pas signé par un certificat commercial (EV/OV). Vérifiez toujours l'origine du téléchargement (page **Releases** officielle) et cliquez sur **Informations complémentaires → Exécuter quand même**.

### Puis-je utiliser l'application sans carte graphique NVIDIA ?
Oui. Le détecteur matériel prend en charge **NVIDIA**, **AMD**, **Intel Arc** et **CPU seul**. Sans GPU dédié, installez **Ollama** et sélectionnez les modèles légers (`Gemma 4 E2B` ou `E4B`).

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
Un modèle hybride comme `Qwen4-35B-A3B Compact` occupe presque toute la mémoire vidéo (~15 Go sur 16 Go) pour maximiser la vitesse. Le **Mode Jeu** arrête proprement Strata, Localive et Cornelius en un clic (depuis le tableau de bord ou la zone de notification Windows) afin de rendre instantanément la VRAM à vos jeux ou logiciels 3D.

### Que se passe-t-il si un téléchargement Strata est coupé ?
Le téléchargeur intégré conserve les fichiers partiels `.part` et reprend automatiquement là où il s'est arrêté grâce à l'en-tête HTTP `Range`. Une fois terminé, chaque fichier est vérifié par son empreinte **SHA-256** avant activation.

### Comment résoudre une erreur « HTTP 400: request exceeds the context window » ?
Hermes consomme ~13 000 tokens rien que pour son prompt système et ses outils. Passez Strata en **`64K` (`kv q4_0`)** et réglez `model.context_length: 65536` dans Hermes, ou envoyez **`/new`** dans Telegram pour repartir d'une session vierge.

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

## Voix, Écoute & Vision (Localive & Cornelius)

### Localive affiche « La voix gradium/phonon-40m-fr demande un jeton Hugging Face ».
Une fois les modèles téléchargés une première fois, passez `[huggingface] offline = true` dans `localive.toml` (géré automatiquement par **Orvion**). Pour télécharger une des **13 autres voix françaises** (`Noémie`, `Arnaud`, `Hélène`, etc.), renseignez temporairement votre jeton HF dans l'administration Localive (`http://127.0.0.1:8787`), puis repassez en hors-ligne.

### Pourquoi `Parakeet Ultra` (écoute) tourne sur CPU avec Strata ?
Lorsque Strata utilise presque toute la VRAM d'une carte 16 Go, charger `Parakeet` en CUDA (`1,2 Go`) ou le routeur `d3-mini` (`4,9 Go`) provoque un dépassement mémoire (OOM). En mode **CPU**, `Parakeet` et `Phonon` n'utilisent **0 Mo de VRAM supplémentaire** tout en restant rapides sur un processeur moderne.

### Cornelius ne me voit ni ne m'entend.
Ouvrez **Voix & Style → Test en direct : Caméra & Microphone**. Si aucun périphérique n'apparaît, vérifiez que votre webcam USB / micro / casque est bien branché, allumé et autorisé dans **Paramètres Windows → Confidentialité → Caméra / Microphone**.

---

## Sécurité, Sauvegardes & Support

### Où sont stockés mes réglages, historiques et sauvegardes ?
- Configuration de l'application, discussions, coffre-fort DPAPI et sauvegardes automatiques : `%APPDATA%\orvion-desktop\` *(migré automatiquement depuis `%APPDATA%\mon-ia-locale\`)*
- Secrets Hermes (`.env`), `SOUL.md` et script de briefing : `%LOCALAPPDATA%\hermes\`
- Modèles et moteur Strata : `%LOCALAPPDATA%\Strata\`

### J'ai fait une mauvaise manipulation dans la config Voix/Style. Comment revenir en arrière ?
Allez dans **Journaux & Diagnostic → Sauvegardes automatiques (Rollback)**, choisissez un point de restauration horodaté (`localive.toml`, `SOUL.md`, `.env`, `cornelius.sqlite`) et cliquez sur **Restaurer**.

### Comment demander de l'aide sans exposer mes secrets ?
Ouvrez **Journaux & Diagnostic → Copier diagnostic** : le rapport généré masque automatiquement les tokens Telegram, en-têtes `Bearer`, IDs Telegram, URLs `.ics` et nom d'utilisateur Windows.

### Les modèles et outils tiers (Strata, Ollama, Localive, Cornelius...) sont-ils inclus dans le dépôt ?
Non. Aucun poids de modèle ni binaire tiers n'est versionné ou redistribué dans le dépôt. En particulier, **Localive** et **Cornelius** sont des projets externes optionnels sous licence **PolyForm Noncommercial 1.0.0** : installez-les directement depuis leurs dépôts officiels pour un usage non commercial. Consultez le tableau des licences dans le `README.md`.
