# Orvion Workspace — première proposition de refonte et compagnon

## Objectif

Une interface desktop originale, inspirée de la simplicité du mode Knowledge Work d’Antigravity : le chat comme écran d’accueil, une seule barre latérale, des commandes avancées à révéler si nécessaire et le contenu au centre. Aucun logo, code ou actif graphique provenant d’Antigravity n’est intégré.

La proposition est fondée sur la branche publique en attente de revue `release/orvion-3.0.1`, commit `ff5c75906f5c1692daef0e800c312524b081fb15c1214cf5610e800af80d8b72`. Elle ne suppose pas contenir les modifications graphiques locales de Cédric. Comparer les changements en cours avant d'intégrer le correctif. Ne pas remplacer un dossier de travail existant.

- Les 8 pages déjà disponibles sont conservées : chat, tableau de bord, modèles, mémoire et documents, agent, voix, intégrations, diagnostic.
- L’historique des discussions et les espaces sont réunis dans la colonne latérale ; les outils de conversation (prompts, exports, paramètres, RAG, agent et pilotage) restent accessibles.
- Les états activés restent signalés même lorsque les options sont repliées.
- La palette neutre claire/sombre, les contrastes, la réduction des animations, et le comportement à 960×640 sont explicitement pris en compte.
- Les éléments HTML déjà associés au renderer, aux tests et aux fonctions IPC sont préservés.
- Le bouton de modèle mène aux choix existants. Il présente le modèle **configuré**, pas une preuve d’inférence ou de débit.

## Orvi, première brique du compagnon persistant

L'identité locale est personnalisable (nom, couleur, animation) et sauvegardée dans le fichier de configuration normal d'Orvion. Elle est relue au démarrage. Le nom est intégré à la consigne de système des conversations de l’application desktop et de la mini-barre. La mémoire et les documents continuent d’utiliser les espaces existants. Le compagnon suit le vrai état des contrôles de chat (au repos, travail, écoute ou lecture vocale) ; l’avatar est dessiné en SVG/CSS, sans service tiers, image distante ni capteur supplémentaire.

Ce n'est pas encore un agent autonome fonctionnant quand Orvion est fermé. Aucun micro, caméra, téléchargement, action réseau, tâche de fond ou automatisation n'est activé par ce changement. Les permissions, validations d'agent, mode hors-ligne strict et routines existantes restent inchangés. Le nom n'est pas imposé à Hermes ou au serveur Sense indépendant.

## Tests

- `npm run test:core` : tests du cœur, dont lecture/écriture des nouvelles préférences, normalisation du nom et consigne de conversation.
- `node scripts/test-workspace-renderer.js` : test Chromium du HTML/CSS/JS de l'application, avec un pont IPC **simulé**. Installer Chromium Playwright si nécessaire (`npx playwright install chromium`) ou définir `ORVION_UI_CHROMIUM` vers un binaire compatible. `ORVION_UI_SCREENSHOTS` peut indiquer un dossier de captures.
- `npm run test:e2e` : à exécuter sur Windows et, après réintégration de la branche macOS, sur Apple Silicon. Le test E2E existant est adapté à la nouvelle navigation et vérifie aussi la personnalisation. Le test Chromium ne remplace pas un lancement Electron, l’inférence LLM, le son ou la caméra réels.

## Suite proposée

1. **Compagnon** : journal local des tâches, reprise après redémarrage, statuts et notifications, permissions explicites par type de tâche. Commencer par les tâches consultatives et les rappels, sans exécution silencieuse d'actions sensibles.
2. **Autopilot** : choisir parmi les modèles installés avec une politique mesurable et explicable, limites RAM/VRAM, latence, température et consommation ; ne jamais changer de moteur silencieusement en cas d’échec.
3. **Mesh** : profils d'appareils autorisés, réseau privé authentifié, découverte opt-in, choix utilisateur avant transfert de document ou de contexte, et repli explicite lorsque le nœud distant est absent.
4. **Studio** : aperçu et validation des documents et actions produits par l’agent, sans surcharger la conversation.

Ces quatre étapes sont à implémenter et tester séparément, sans promesse de performance non mesurée ni publication prématurée.

## Extension : pilotage vocal Windows du compagnon

Exemples dans le chat via le micro, le direct ou l'activation vocale déjà disponible dans Sense, avec le pilotage audio activé :
- « Orvi, ouvre mes fichiers », « Ouvre la calculatrice » ou « Ouvre Outlook » (Outlook **classique**, si installé).
- « Ouvre Word / Excel / PowerPoint / Chrome / Firefox » : applications autorisées, nom exact. Aucun chemin exécutable ni argument de commande arbitraire ne sont acceptés par cette extension.
- « Prépare un plan pour ouvrir Word et créer un document » : ouvre le circuit agent supervisé déjà existant, avec revue des étapes ; le texte du plan n'est pas une autorisation d'exécution.
- « Orvi, classe mes fichiers » : ouvre un sélecteur natif. Prévisualise les fichiers compatibles, puis le bouton « Créer les copies » ouvre une **deuxième confirmation native**. Le classement crée un nouveau sous-dossier, ne remplace ni ne supprime les originaux, ignore les liens symboliques, les sous-dossiers, les exécutables et les fichiers modifiés depuis l'aperçu. Limite de 60 fichiers et 512 Mio par lot, avec vérification SHA-256 des copies. Les noms et chemins de l'aperçu ne sont pas transmis au modèle ni enregistrés dans l'historique de chat.
- Les commandes existantes d'alimentation gardent leur confirmation. Écritures clavier, sauvegarde, couper/coller et annuler/rétablir demandent également confirmation. Le mode hors-ligne strict empêche désormais le lancement du navigateur ou une navigation Web par les commandes concernées.
- Les applications supplémentaires sont résolues dans les entrées Windows App Paths ou dans des répertoires d'installation prédéfinis ; l’absence d’un logiciel est signalée sans lancer une autre application. [Documentation officielle Microsoft : Application Registration](https://learn.microsoft.com/en-us/windows/win32/shell/app-registration).

Tests complémentaires : tests Node du classement (lecture seule avant validation, conservation des originaux, copie vérifiée, type refusé, changement concurrent et lot séparé) et
`PYTHONPATH=modules/orvion-sense python -m unittest discover -s modules/orvion-sense/tests -p test_voice_registered_apps.py -v`
pour les commandes exactes, la non-exécution, les confirmations et le comportement si l'application est absente. Le test Chromium simule la réponse IPC et vérifie que le bouton de copie n’actionne rien avant la décision. Le lancement Windows, la boîte de dialogue réelle, l'inférence et la reconnaissance vocale sur micro restent à valider sur le PC. Pas de nouveau lanceur réseau, pas de contrôle à distance sans autorisation.
