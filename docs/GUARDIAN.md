# Orvion Guardian — protections avant l'autonomie

Ce correctif cumulatif étend la refonte 3.0.1 et Autopilot/Swarm/Mesh/Memory.
Il ne démarre aucun agent persistant supplémentaire, ni serveur public.
Il ne modifie pas les ACL Tailscale du propriétaire et ne donne aucun droit système
supplémentaire à Orvion. Lancer l'application en compte utilisateur standard.

## Utilisation

Le bouton **Guardian** sous le compagnon ouvre la protection, la mémoire chiffrée
et le journal. Le bouton d'arrêt (carré) est également visible sur le rail gauche
et dans le menu de la barre d'état (tray). La pause est persistante après
redémarrage ; réactiver Orvion exige une confirmation native. Le journal conserve
jusqu'à 250 événements : date, type d'opération, état, ID aléatoire. Ni texte
de demande, ni contenu de fichier, ni valeur de secret ne sont journalisés.

- Les étapes d'agent validées sont contrôlées dans le processus Electron principal.
  Un booléen transmis par le LLM ou le renderer ne suffit jamais à valider une
  opération sensible. Le dialogue natif présente les arguments effectivement
  validés, et une modification d'espace, une pause ou un refus empêche l'exécution.
- Les routines nécessitent validation du plan ; les étapes contrôlent l'arrêt.
  MCP demande validation pour la découverte (qui lance déjà le programme) et
  pour chaque outil. MCP n'hérite plus automatiquement des variables secrètes
  de l'environnement ; les anciennes configurations avec variables en clair
  sont bloquées jusqu'à reconfiguration. Ne mettez pas de jeton dans un argument.
  Un programme MCP préalablement approuvé reste un programme qui s'exécute avec
  les droits de votre utilisateur : il n'est pas isolé par un sandbox OS.
- Sense vérifie une autorisation HMAC à courte durée pour les commandes protégées.
  Le ticket lie la commande et son argument, expire en 30 secondes et ne peut
  être réutilisé dans le même processus Sense. La clé de liaison locale est
  créée avec des permissions restrictives, jamais transmise à Mesh. Les commandes
  média simples restent utilisables. Il ne faut pas considérer cette liaison
  comme une défense contre un logiciel déjà installé sous le même compte OS.
- Les actions clavier sensibles sans cible vérifiée (coller, écrire, fermer une
  fenêtre, enregistrer, Entrée, annuler, etc.) sont refusées. La dictée prépare
  le texte dans le presse-papiers après accord ; vous le collez dans l'application
  choisie. Cela évite de saisir au mauvais endroit si un dialogue prend le focus.
- Swarm reste consultatif : sous-agents isolés par leur contexte, rôle et absence
  d'outils d'exécution. Les résultats des modèles, documents et pages web ne
  constituent pas des autorisations.
- Le lecteur web refuse identifiants dans l'URL, destinations privées (dont CGNAT),
  IPv6 de transition, ports non standards, redirections et pages trop volumineuses.
  Il fixe l'adresse IPv4 publique vérifiée lors de la résolution DNS avant la
  connexion (pas de seconde résolution indépendante).
- Le stockage partagé historique et les outils manuels administratifs (configuration,
  lancement de services, etc.) restent distincts des capacités d'un sous-agent.
  La protection n'est pas un antivirus, un bac à sable OS ou un audit exhaustif.

## Pause et reprise

La pause bloque les nouveaux traitements d'inférence/agent couverts, les outils
supervisés, les contrôles Sense et les autorisations en attente. Elle demande
l'annulation des tâches compatibles (réseau, benchmark, MCP, classement),
arrête les captures et commandes gestuelles, libère le pointeur et suspend la
surveillance de dossiers et la relance automatique pendant la pause.
Les copies déjà réussies sont conservées. Les effets d'une action déjà
envoyée au système ne peuvent pas toujours être annulés. Le texte de réunion
déjà transcrit est préservé ; un fragment audio non transcrit peut être perdu.
Les autres processus déjà lancés (Ollama, Hermes, n8n, un enfant MCP, etc.)
ne sont pas arrêtés de force par Guardian. Les services tiers disposent de leur
propre arrêt. Un utilisateur peut toujours contrôler explicitement ses outils.

Le journal ne constitue pas un registre inviolable : le compte OS propriétaire
peut modifier les fichiers locaux. Une erreur de lecture/écriture du journal
bloque les opérations supervisées jusqu'à une reprise explicite ; il n'est
pas possible de garantir que le module Sense séparé reçoit un état non écrit
si le disque est défaillant.

## Mémoire protégée

Ajoutez des **notes chiffrées** par espace de travail dans Guardian. La couche
Electron safeStorage utilise le chiffrement du système (DPAPI Windows,
trousseau macOS, stockage Linux sécurisé si disponible). Aucun repli basic_text.
Le test d'enregistrement vérifie que le contenu peut être déchiffré avant
remplacement atomique. Un coffre illisible n'est jamais écrasé.

La mémoire partagée historique (fichier JSON, Hermes SOUL, anciennes notes) n'est
pas convertie automatiquement et reste en clair tant que vous ne migrez pas
vous-même les données souhaitées. Les anciennes configurations .env et les
sauvegardes historiques ne sont pas transformées. Les identifiants et mots de passe
doivent rester dans un gestionnaire de mots de passe ou le coffre système,
pas dans des prompts.

Pour consulter une note protégée, une ouverture native est requise. Pour
l'utiliser dans le Chat IA, cochez **Coffre pour cette demande** puis confirmez :
seules les notes pertinentes peuvent être envoyées au moteur sur cette machine.
La demande et sa réponse protégées sont temporaires et ne sont pas enregistrées
dans l'historique normal ni lues automatiquement. La case se remet à zéro.
Pas d'utilisation simultanée avec Mesh, pas de propagation à Hermes/Sense,
pas de synchronisation inter-appareils. Le moteur local peut avoir ses propres
journaux ; vérifier sa configuration avant de lui transmettre une donnée sensible.
Le chiffrement au repos ne protège pas une machine déverrouillée et compromise.

## Réseau privé

Mesh garde ses restrictions : métadonnées sur appareils enregistrés, accord
explicite pour une demande distante, aucun contexte caché transmis, mode
hors-ligne strict prioritaire. Garder les serveurs d'inférence sur la boucle
locale ou un réseau Tailscale privé explicitement restreint. Réserver les ports
aux seuls appareils autorisés ; aucun Funnel/port WAN. Voir la documentation
officielle Tailscale : https://tailscale.com/docs/features/access-control.
L'adresse CGNAT seule ne constitue pas une preuve d'identité du serveur.

## Tests et intégration

Base publique préversion release/orvion-3.0.1 :
ff5c75906f5c1692daef0e800c312524b081fb15c1214cf5610e800af80d8b72.
Le patch cumulatif contient les évolutions précédentes, ne pas appliquer
plusieurs fois les anciennes versions. Si la refonte précédente est déjà
appliquée, utiliser le correctif incrémental correspondant à cette base exacte.
Préserver et examiner les modifications locales avant toute application.

    git apply --check Orvion-3.0.1-guardian.patch
    git apply Orvion-3.0.1-guardian.patch
    npm ci
    npm run test:core
    npm run test:intelligence
    npm run test:guardian
    npm start

Test Sense après installation de ses dépendances et depuis le dépôt :

    PYTHONPATH=modules/orvion-sense python -m unittest discover -s modules/orvion-sense/tests -p test_guardian_bridge.py

Tests : annulation pendant confirmation, reprise persistante, refus d'action
inconnue, liaison/anti-rejeu réelle JS↔Python via TestClient en dry-run, refus
des adresses privées et des redirections, stockage chiffré simulé sans repli
en clair, interface Chromium/IPC simulés, résultats privés non enregistrés.
Ce n'est pas un test de pénétration indépendant. Les dialogues Electron natifs,
le chiffrement DPAPI/Keychain, les ACL Tailscale réelles, les builds Windows/macOS
et les appareils physiques restent à valider. Sur macOS intégrer le correctif
avec la branche de portage et vérifier que Sense et le bureau partagent exactement
le même dossier Orvion pour l'état Guardian. Aucun APK Android recompilé.

Le mode autonome permanent viendra seulement après ces vérifications,
avec un service à droits minimaux, des capacités explicites et une frontière
d'exécution séparée : Guardian est la première étape, pas un service autonome.
