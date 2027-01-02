# Orvion Memory — rappel sélectif

Orvion dispose déjà d'une mémoire longue durée locale, modifiable par l'utilisateur
(faits, préférences, projets, notes et expiration optionnelle). La récupération
sélective complète cette mémoire existante : elle ne crée pas une deuxième base.

## API interne

```js
const { loadMemory, selectRelevantMemory, formatRelevantMemory } = require('./memory');
const memory = loadMemory(activeWorkspaceMemoryFile);
const items = selectRelevantMemory(memory, userQuery, { maxItems: 5, maxChars: 1600 });
const context = formatRelevantMemory(memory, userQuery, { maxItems: 5, maxChars: 1600 });
```

- Entrée : uniquement les données mémoire du workspace actif et la requête.
- Les mots distincts sont comparés en français/anglais, sans casse ni accents, en
  ignorant les mots génériques et en rapprochant certaines formes plurielles.
- Les correspondances rares et multiples sont prioritaires. Si aucune entrée
  n'est pertinente, la fonction renvoie un contexte vide.
- Une mémoire désactivée, une entrée expirée ou sans texte, ne sera pas rappelée.
  Toute expiration non interprétable est écartée par prudence.
- Au plus cinq notes par défaut (plafond dix), 1 600 caractères de contexte par
  défaut (plafond 4 000, délimiteurs et sérialisation inclus). Les doublons sont
  écartés. Le résultat est déterministe à données et heure identiques.
- Cette sélection n'effectue ni appel réseau, ni calcul d'embedding, ni écriture
  sur disque. Elle ne modifie pas les notes et n'enregistre pas la conversation.
  Le format historique de la mémoire, les commandes d'ajout/suppression et la
  synchronisation Hermes/SOUL.md existante restent compatibles.
- Le texte est sérialisé comme des données non autorisantes. Les délimiteurs
  insérés par une entrée ne peuvent pas fermer le bloc mémoire. Cela ne constitue
  pas à lui seul une protection complète contre les instructions trompeuses.

## Limites et confidentialité

La recherche est lexicale : les synonymes, la paraphrase et les associations
sémantiques ne sont pas garanties. Elle sélectionne les informations explicitement
enregistrées, et ne doit pas servir de coffre-fort à identifiants. Le code appelant
doit contrôler l'endpoint de destination : ne pas transmettre automatiquement
ces notes à une machine distante ou un service tiers. Le changement de workspace
requiert de charger le fichier mémoire correspondant, jamais de fusionner les
données de plusieurs espaces.

Tests hors ligne : `node scripts/test-memory-retrieval.js`.
