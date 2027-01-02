# Orvion Intelligence locale — aperçu de développement 3.0.1

Cette évolution prolonge la refonte du bureau, le compagnon Orvi et les commandes vocales.
Aucune dépendance npm d’inférence payante ni API cloud n’a été ajoutée.
Le cœur est portable Node.js/CommonJS et utilise les moteurs locaux déjà en service,
au lieu de remplacer les fonctions existantes par un moteur unique.

## Démarrer

1. Lancez votre serveur Ollama, Strata, LM Studio ou MLX local. Aucun poids n'est téléchargé par cette fonctionnalité.
2. Chat IA → **Options et outils** → **Machines & benchmarks** → **Actualiser localement**.
3. Examinez les modèles éligibles, les estimations de mémoire, les raisons de sélection. Mesurez un modèle ou utilisez **Comparer automatiquement 3 modèles locaux max.** (3 prompts synthétiques séquentiels par modèle, 90 secondes au plus par modèle, chargements possibles).
4. Choisissez **Autopilot**. Pour une question simple, une seule requête est envoyée au modèle retenu.
5. Pour une analyse composée, choisissez **Swarm – équipe automatique**, ou forcez l'équipe pour essayer explicitement les spécialistes. Suivez les états de planification, des travailleurs, de relecture et de synthèse.
6. **Modèle choisi** reste disponible et conserve le chemin de conversation/vision précédent. La sélection du mode est locale et persistante. L'autorisation Mesh est remise à zéro après chaque demande.

Swarm possède un registre de rôles : Orvi (planification/synthèse), Research
(informations et sources fournies), Dev (code et procédures proposés), Analyst (analyse),
Sense (procédures voix/appareils), Critic (lecture critique). Les spécialistes
produisent des réponses textuelles. Ils ne peuvent pas lancer une commande système,
ouvrir un navigateur, écrire un fichier ou prétendre avoir exécuté des tests.
Les outils réels restent ceux du mode **Agent** supervisé existant ; les plans
d'action y sont examinés séparément. Les demandes d'actions directes reconnues par
Sense conservent leurs confirmations existantes. Aucune action n'est déclenchée
par une réponse de sous-agent, et aucune tâche d'arrière-plan n'est ajoutée.

### Autopilot

- Interroge les serveurs démarrés et leurs modèles ; ne change pas le modèle installé ou le réglage de l'application.
- Estime le besoin en fonction de la taille si le moteur la renseigne, de la RAM disponible et de la VRAM mesurée (jamais additionnées aveuglément).
- Apple Silicon : préférence MLX lorsque disponible ; Ollama natif et autres moteurs compatibles restent utilisables. Le contexte est borné et ajusté d'après les ressources ; Ollama reçoit explicitement un contexte et un maintien en mémoire limités.
- Ne requiert pas plusieurs copies d'un modèle pour plusieurs agents. Swarm sérialise les inférences sur une même machine et peut les paralléliser entre nœuds distincts.
- Les benchmarks utilisent uniquement des instructions synthétiques fixes. Le débit mesuré est de bout en bout avec les vrais comptes de jetons, incluant la latence/chargement ; un débit inconnu reste inconnu. Trois mini-tests de qualité ne prouvent pas la supériorité générale d'un modèle.
- Les benchmarks sont déclenchés explicitement par l'utilisateur, individuellement ou en lot borné, sans acquisition de poids automatique. Le score est recalculé aux prochaines découvertes/requêtes. Pas de benchmark permanent à l'insu de l'utilisateur.

Pour un serveur MLX déjà installé et un modèle MLX déjà disponible, par exemple :

    mlx_lm.server --host 127.0.0.1 --port 8081 --model NOM_DU_MODELE_MLX

Remplacez le nom par votre modèle existant ; l'outil MLX peut télécharger un dépôt
s'il n'est pas déjà en cache. Enregistrez ensuite un nœud MLX local avec
http://127.0.0.1:8081/v1. Autopilot n'invoque pas cette commande lui-même.

### Mesh (réseau privé)

- Ajoutez jusqu'à quatre nœuds en utilisant un serveur compatible déjà opérationnel.
  Seules les adresses de boucle locale et les IPv4 littérales de la plage Tailscale
  sont admissibles ; aucune découverte réseau par balayage ni redirection HTTP.
  Une adresse de cette plage ne prouve pas qu'un réseau Tailscale est bien actif :
  vérifiez la connexion, les ACL et le serveur avant de l'autoriser.
- N'exposez pas Ollama sur Internet. Préférez un serveur HTTPS avec certificat
  vérifiable si disponible ; une connexion HTTP est réservée à un tailnet privé
  correctement configuré. Ne désactivez pas la vérification TLS.
- **Tester les machines enregistrées** découvre seulement les métadonnées.
  Le partage d'une demande Mesh nécessite une case cochée ET une confirmation
  native affichant les nœuds enregistrés. Cette autorisation ne dure que le temps
  de la requête ; les benchmarks distants demandent également confirmation.
- Lorsque Mesh est autorisé, seuls le texte actuel et les résultats intermédiaires
  de cette demande sont transmis. Pas d'historique, de mémoire persistante, de
  documents indexés, de prompt personnalisé, d'image ou d'identité reconnue.
  Le mode hors ligne strict bloque les nœuds distants.
- Le serveur distant doit lui-même fonctionner en local. Les modèles cloud Ollama
  identifiables sont exclus ; un serveur compatible qui ferait office de proxy
  reste sous le contrôle de son propriétaire. Aucun basculement cloud n'est ajouté.

Un Mac ou un PC faisant tourner Ollama peut être enregistré avec son IPv4 Tailscale
et son port de service. Le Galaxy peut être client ou nœud de calcul **uniquement
si un serveur compatible tourne sur le téléphone**. L'APK Android privé actuel
est un client et moteur d'inférence local, pas un serveur Mesh entrant. Ce correctif
desktop n'installe pas de serveur Android ni de service réseau. Les appareils
éteints sont indisponibles : aucun Wake-on-LAN magique.

### Memory

Les notes existantes restent stockées, éditables et désactivables dans **Mémoire &
Documents**, par espace de travail. Le Chat local et la barre rapide sélectionnent
les notes lexicalement pertinentes ; Swarm/Autopilot exploitent un contexte texte
borné, et les extraits RAG locaux si activés (aucune nouvelle indexation ni embedding).
Une note sans mot commun peut ne pas être retrouvée. Aucun agent n'écrit
automatiquement dans la mémoire, n'ouvre un autre espace, ni ne transmet les notes
à Mesh. En cas de modèle à faible contexte, le contexte optionnel et les rapports
peuvent être condensés par troncature bornée, signalée.

## Compatibilité et tests

Ce correctif cumulatif est basé sur la préversion publique release/orvion-3.0.1 au commit
ff5c75906f5c1692daef0e800c312524b081fb15c1214cf5610e800af80d8b72.
Il comprend les correctifs de refonte et voix précédents ; n'appliquez pas ces
correctifs une deuxième fois. Si vous avez des modifications locales, vérifiez
leur contenu et intégrez sur une branche distincte ; n'utilisez pas reset/force.

    git apply --check Orvion-3.0.1-intelligence-locale.patch
    git apply Orvion-3.0.1-intelligence-locale.patch
    npm ci
    npm run test:core
    npm run test:intelligence
    npm start

Tests de sélection, gestion du JSON, mémoire, route HTTP réelle en boucle locale
avec serveur synthétique, annulation et refus de redirection, protection du contexte
privé en Mesh simulé, interface Chromium avec IPC simulés.
Les temps de réponse de ces tests ne mesurent aucun LLM physique.
Le binaire Windows, le DMG macOS (branche de portage séparée) et l'APK Android
ne sont pas recompilés ou publiés dans cette étape. Il faut intégrer avec le
travail local de l'utilisateur puis effectuer les essais matériels avant distribution.
Les automatisations n8n restent une intégration possible via les outils supervisés,
sans configuration d'un serveur ni exécution automatique de workflows dans cette version.
