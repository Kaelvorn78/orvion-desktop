# Orvion Swarm – orchestration locale

Swarm coordonne Orvi et des spécialistes de **réponse textuelle**. Il ne leur
donne pas le droit d'exécuter des commandes, de lire des fichiers, de parcourir
le Web ou d'utiliser le micro. Research, Dev, Analyst et Sense travaillent
uniquement à partir du contexte et des données fournis ; ils indiquent ce qui
reste à vérifier. Les opérations réelles restent dans l'agent supervisé
existant avec ses confirmations. Critic relit les rapports quand le plan
valide le demande et que deux spécialistes au moins ont terminé.

## Entrée et fonctionnement

`src/core/swarm.js` expose `runSwarm`, `resolveMode` et `validatePlan`.

- Auto choisit la réponse directe pour les questions usuelles, et la
  collaboration pour des demandes clairement combinées. Le mode équipe
  (`team`) force le planificateur ; le mode `direct` l'évite.
- L'appelant fournit le catalogue des seuls modèles et destinations déjà
  autorisés pour les données concernées. Le plan du LLM n'a jamais le droit
  de choisir ou de créer un serveur, une URL, des outils ou des commandes.
- Une réponse structurée stricte permet de sélectionner jusqu'à trois rôles
  distincts sur des tâches indépendantes. Un plan inconnu ou invalide est
  refusé sans lancer de spécialistes.
- Un seul travail par machine à la fois, y compris si plusieurs moteurs y
  tournent. Le parallélisme exige des nœuds distincts identifiés par
  l'appelant. En présence d'un nœud distant non identifié, tous les travaux
  deviennent séquentiels.
- Les rapports effectivement obtenus sont relus puis synthétisés. Un échec
  est visible ; aucun rapport n'est inventé pour le remplacer.
- Limites : objectif de 4 000 caractères, contexte de 6 000 caractères,
  trois spécialistes, un critique, un plan et une synthèse ; réponses
  intermédiaires plafonnées (max. 850 tokens par spécialiste), délai global
  de 240 secondes par défaut et 300 secondes au plus. Les plafonds de
  caractères limitent aussi les moteurs ne respectant pas le plafond de tokens.
  Le moteur doit propager le signal d'annulation jusqu'à la requête.
- Aucun stockage, accès réseau ou exécution d'outil par le cœur Swarm.
  Le contexte est traité comme donnée, sans autorité pour accorder des
  permissions. L'appelant est responsable du filtrage de confidentialité
  avant de fournir un catalogue distant.

## Adaptateur

`selectTarget(task, targets)` retourne un identifiant ou objet du catalogue ;
le cœur le lie au modèle canonique connu. Le descripteur de tâche contient
`agent`, `kind`, `goal`, `complexity` et `usedNodeIds` permettant de
privilégier des nœuds encore libres. L'adaptateur
`generate(target,{messages,maxTokens,signal,format?})` retourne
`{text,metrics?}`. Le planificateur fournit un schéma JSON dans `format`
(à adapter au moteur Ollama ou à son API compatible OpenAI). La validation
locale reste obligatoire même si le serveur ne gère pas le schéma.
`onProgress` transmet les états et les métadonnées des tâches, jamais leurs
rapports intermédiaires.

La sortie contient `{ok,text,mode,steps,error?,partial?}`. Les états sont
`pending`, `running`, `complete`, `failed`, `cancelled`. Chaque étape
sélectionnée expose notamment `targetId`, `targetLabel`, `model`,
`engine`, `remote` et, si disponibles, des mesures numériques.
`ok:true,partial:true` indique une synthèse produite malgré des échecs
signalés. `ok:false,partial:true` signifie que la synthèse est indisponible
mais que les rapports obtenus restent disponibles dans le résultat.

## Vérification

```sh
node scripts/test-swarm.js
```

Le test utilise des moteurs simulés déterministes, couvre réponse directe,
refus de plans/targets non autorisés, collaboration, ordonnancement par nœud,
échecs partiels, annulation et délai global. Il ne démontre ni les performances
réelles des LLM, ni le fonctionnement physique du réseau Mesh, ni la qualité
de jugement des modèles sur les données du client.
