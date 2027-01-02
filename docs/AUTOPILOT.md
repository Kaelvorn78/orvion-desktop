# Autopilot — sélection adaptative des modèles

Autopilot classe les modèles locaux déjà découverts. Il n'installe aucun poids, ne change pas la configuration du serveur et n'active pas les services cloud. Le choix reste explicable : les raisons et les mesures connues sont incluses dans chaque candidat. Les nœuds Mesh explicitement autorisés peuvent participer ; leur mémoire n'est jamais confondue avec celle de la machine locale.

## Principes

- La mémoire libre d'un accélérateur discret, lorsqu'elle est réellement mesurée, et la RAM ne sont pas additionnées : le moteur doit être compatible avec le mode d'allocation estimé.
- Les poids d'un modèle déjà chargé ne sont pas recomptés dans la mémoire libre, mais une marge reste nécessaire pour la génération.
- La taille installée multipliée par 1,25 est une estimation conservatrice de départ, et non une prédiction exacte de la mémoire nécessaire. La mémoire des caches dépend du modèle et du contexte ; une allocation peut encore échouer. Si une donnée manque, le classement le signale explicitement.
- Apple Silicon : préférence légère pour MLX natif lorsque le moteur est réellement découvert ; Ollama reste un candidat. Une préférence moteur ne représente jamais une mesure de vitesse.
- Les réponses rapides privilégient des poids légers. Les tâches code/raisonnement valorisent les capacités déclarées et les mesures de qualité disponibles. Un modèle gros n'est pas automatiquement considéré meilleur.
- Le profil par requête propose une limite de contexte (2K/4K/8K selon tâche et marge) et de génération, et un keep-alive court pour Ollama. Ces recommandations doivent être adaptées aux options réellement supportées par le moteur ; pas de changement global des réglages, pas d'approximation du débit.

## Benchmark local

Trois petits prompts synthétiques FR : format de liste exact, arithmétique et lecture de code simple. Le test ne transmet aucune donnée utilisateur, aucun document, aucun identifiant de compte. Les appels sont séquentiels, bornés à 48 jetons chacun et à 90 secondes au total. L'annulation est transmise à l'adaptateur. Le score de qualité représente seulement le taux de réussite de ces instructions minimales, pas les performances sur un corpus représentatif ni la qualité générale du LLM.

Le débit calculé est **de bout en bout** (chargement, traitement des prompts, génération et, sur Mesh, réseau). Il n'est connu que si le moteur renvoie les vrais nombres de jetons générés pour les trois appels ; le nombre de caractères et le nombre de chunks ne sont jamais présentés comme des jetons. Le temps jusqu'au premier jeton reste inconnu si l'adaptateur ne le mesure pas. Les mesures de plus de 14 jours, d'un protocole de benchmark différent ou d'un digest de modèle modifié ne servent pas au classement. Un benchmark échoué ne remplace pas un benchmark réussi ; les résultats sauvegardés peuvent être limités à 100.

## Interface du module

`rankTargets(targets, {task,hardware,metrics,preferredId,allowRemote})` : liste éligible classée. L'adaptateur doit fournir une liste de cibles autorisées et réellement découvertes ; l'option Mesh n'autorise pas les URL personnalisées en général. Chaque résultat conserve les champs de la cible et contient `score`, `reasons`, `profile`, `benchmark`.

`benchmarkTarget(target,{signal,generate})` : l'adaptateur `generate(target,{messages,temperature,maxTokens,signal})` doit respecter l'annulation et renvoyer `{text, completionTokens?, ttftMs?}`. Les résultats contiennent `ok`, `targetId`, `measuredAt`, `quality`, `latencyMs`, `tokPerSec`, `ttftMs` et les résultats des cas sans leur texte.

`recordBenchmark(metrics,result)` fusionne un résultat valide dans une nouvelle table de mesures. Aucun stockage implicite.

## Validation

```sh
node scripts/test-autopilot.js
```

Tests unitaires sur matériel simulé et adaptateur simulé : séparation RAM/VRAM, Apple Silicon, modèle chargé, inconnues, capacité, refus des cibles non autorisées, benchmark, comptage des jetons et annulation. Aucun débit physique du Mac, du PC ou du Galaxy n'a été vérifié dans ce test. Il faudra lancer les benchmarks sur les machines réelles avant de conclure à un gain de performance.
