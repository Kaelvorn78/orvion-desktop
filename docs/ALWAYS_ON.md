# Orvi Always-On — prototype de planification locale

## Périmètre
Always-On est un ordonnanceur intégré au **processus principal Electron**. Le bouton
**Orvi Always-On** est visible sous le compagnon, à côté de Guardian. Il ne crée ni
serveur public ni service distant, ni agent capable d'exécuter des outils seul.

Deux types de tâche :
- **Rappel** : afficher une notification générique lorsque l'échéance arrive. Le texte exact est consultable dans Orvion.
- **Réponse IA locale** : générer une réponse texte à une consigne écrite par l'utilisateur, à l'aide d'un modèle local découvert et classé par Autopilot. Les ressources et la chauffe détectée limitent le choix ; aucun modèle n'est téléchargé ni installé automatiquement.

Répétition une fois, chaque jour ou chaque semaine selon l'heure locale. En cas de
changement de fuseau, une récurrence passe « À revoir » : recréez-la. Les échéances
de plus de 24 h sont signalées comme manquées et les cycles passés ne sont jamais
rejoués en série. Un résultat est conservé par tâche (dernier seulement), dans la
limite de 20 tâches tous espaces réunis.

## Utilisation
1. Ouvrir le panneau **Orvi Always-On**, choisir le type, le titre, la date/heure,
   la répétition et le texte.
2. Cliquer **Planifier avec Guardian** et vérifier la confirmation native.
3. Cliquer **Activer le planning** et confirmer. Cela active uniquement les tâches
   explicitement approuvées, dans tous les espaces ; les résultats visibles sont
   limités à l'espace actif.
4. Laisser Orvion tourner. Avec la préférence existante « réduire dans la zone de
   notification », on peut fermer la fenêtre sans quitter le processus.
5. Les notifications ne dévoilent ni le titre ni le texte ni le résultat sur
   l'écran verrouillé. Ouvrir le panneau pour lire le résultat.
6. Annuler une tâche encore planifiée ou en cours ; supprimer ensuite son historique.
   **Désactiver** ou utiliser le menu de la zone de notification pour stopper le planning.
7. Si Guardian est mis en pause ou si le mode Jeu/Tout arrêter est utilisé,
   Always-On est désactivé. Après réactivation de Guardian, réactiver le planning
   manuellement.

## Persistance et sécurité
- Stockage unique `always-on.json` dans le profil Orvion, chiffré via Electron
  safeStorage (DPAPI / Keychain lorsque disponible). Aucun repli en clair ; fichier
  corrompu ou clé indisponible => blocage. Écriture atomique, taille et schéma bornés.
- Chaque création est une opération distincte, approuvée par Guardian (titre,
  consigne, espace, date, fuseau, répétition). Activation également explicite.
- Le planning ne reçoit aucune instruction d'un LLM : pas d'outils, pas de shell,
  pas de web, pas de RAG, pas de coffre, pas de mémoire/historique, pas de Mesh.
  Seul le texte de la tâche est donné au moteur local, via les routes bornées
  de Mesh en mode hors-ligne strict (adresse loopback uniquement). Un serveur
  local mal configuré ou malveillant pourrait néanmoins transmettre des données ;
  utiliser uniquement des moteurs locaux de confiance. Pas de modèle Ollama cloud.
- Une tâche IA à la fois, report pendant les générations du chat, de l'Arena,
  du benchmark ou de la mini-barre. Les modèles sans taille connue et non chargés
  sont exclus lors du choix en arrière-plan. Un délai borne la requête.
- Guardian contrôle chaque exécution autorisée et journalise uniquement des
  métadonnées. L'arrêt coopératif interrompt les requêtes compatibles, sans tuer
  arbitrairement un serveur LLM externe ; ses propres journaux peuvent différer.
- Après un arrêt brutal, une exécution marquée en cours devient interrompue.
  Aucune relance automatique de cette même exécution. Les cycles futurs restent
  planifiés, seulement si le planning est activé et Guardian disponible.
- Les tâches et résultats ne sont pas exportés dans le profil ni partagés en réseau.
  La suppression d'un espace nettoie son planning ; si le stockage est illisible,
  l'opération est bloquée plutôt que de laisser des tâches orphelines.

**Limitations** : le planning ne fonctionne pas lorsque le processus est quitté
ou que l'ordinateur dort/est éteint ; uniquement une fois Orvion relancé/ordinateur
éveillé. Aucun nouveau démarrage automatique du système n'a été activé. Les
notifications et le chiffrement doivent être validés sur Windows/macOS réels.
Ce n'est pas encore un service OS indépendant, ni une automatisation e-mail,
domotique ou web, ni un orches­trateur d'outils autonomes. Ces capacités doivent
obtenir des permissions plus étroites et des tests de sécurité spécifiques.

## Validation
`npm run test:always-on` : activation explicite, échéances, report de calcul,
récurrences, changement de fuseau, chiffrement et refus du backend en clair,
résultats par espace, limite, arrêt Guardian, annulation et course, reprise
après interruption, requête HTTP loopback synthétique avec le vrai adaptateur.
`npm run test:guardian`, `npm run test:intelligence` et `npm run test:core` : non-régression.
Le test du renderer Chromium utilise un pont IPC simulé (aucune mesure physique).
