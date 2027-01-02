# Orvion 3.0.1 — macOS ARM64, préversion
Cette branche ajoute une cible Apple Silicon sans modifier le script de build Windows. Elle intègre désormais le socle **3.0.1** (interface **Antigravity**, compagnon **Orvi**, **Guardian & Coffre Trousseau/Keychain**, **Orvi Always-On**, **Autopilot / Swarm / Mesh privé** avec détection native de **MLX local** sur `127.0.0.1:11435/v1`). Elle n'est ni une release stable ni une version notarisée. La CI macOS utilise un runner Apple Silicon macOS 26 ; la validation sur macOS 27 et M3 Max doit être faite séparément.

## Démarrage en développement, sur un Mac Apple Silicon
Prérequis : Node.js 22.12+ natif ARM64, Ollama déjà installé ou LM Studio via l'API personnalisée.
```bash
git clone --branch feature/macos-arm64 https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
node -p process.arch # arm64
npm ci
npm run test:platform
npm run test:core
npm start
```
Ollama : laisser le serveur existant disponible sur 127.0.0.1:11434 ; les modèles installés sont découverts via son API. Dans Modèles, sélectionner le modèle local existant. Aucun modèle n'est téléchargé au démarrage. Strata reste Windows uniquement dans cette préversion. Hermes existant reste externe : démarrage/arrêt depuis Orvion non activés. L'estimation mémoire réserve une marge pour le système et le contexte ; aucun chiffre VRAM dédié n'est inventé.

Sense : installer uv ou Python 3.12 ARM64 si nécessaire, puis cliquer sur Installer Sense. Le script crée un venv et installe les dépendances. Les fonctions voix, caméra et capture doivent être vérifiées sur le Mac avec les autorisations explicites de macOS. Les commandes Win32, gestes de contrôle, dictée système, OCR WinRT et capture du son système des réunions ne sont pas portés (micro seul possible après validation Sense). Une phase suivante prévoit des adaptateurs natifs macOS et leurs tests, sans contourner les permissions de sécurité.

Données : ~/Library/Application Support/Orvion, venv Sense persistant. Le profil Electron reste indépendant, les secrets utilisent safeStorage/Trousseau. Ne copiez pas le coffre-fort DPAPI Windows. Les services Ollama externes restent en place à l'arrêt d'Orvion. Les services démarrés par l'application sont arrêtés lors de sa fermeture.

## Compilation
```bash
npm run build:mac
```
Le workflow CI génère un DMG de préversion, sans publication GitHub Release. Une signature ad hoc ne vaut pas une notarisation Apple ; pour la diffusion, prévoir Developer ID et notarisation. Ne désactivez pas Gatekeeper. Valider sur le M3 Max : ouverture du bundle, connexion Ollama, chat, mémoire/RAG, puis Sense (micro/caméra), fermeture/réouverture et mémoire.

## MLX natif : choix adaptatif du modèle
Orvion conserve ses moteurs et son catalogue : Windows reste inchangé, Ollama (y compris les modèles déjà au format MLX) reste utilisable, et le Mac Apple Silicon peut sélectionner **MLX-LM 0.32.2** avec GPU Metal. Les recommandations ne prétendent pas démontrer qu'un moteur est toujours plus rapide : le débit dépend du modèle, de la quantification, du contexte et de la puce.

Dans **Modèles & Matériel**, choisissez une priorité : équilibre, réactivité, qualité ou programmation. Le budget utilise la mémoire unifiée (pas une VRAM dédiée) et réserve le maximum de 6 Gio ou 25 % au système ; les poids, une réserve spécifique au modèle et le disque libre sont vérifiés avant installation et démarrage. Le classement est une heuristique explicite, pas un résultat de benchmark inventé.

| Mémoire unifiée | Exemple de profil équilibré |
|---|---|
| 8 Gio | Qwen3 1.7B Q4, commandes simples |
| 16 Gio | Qwen3.5 9B Q4 |
| 24 Gio | Qwen3.5 9B ou Mistral Small 24B selon priorité et marge |
| 32/36 Gio | Qwen3.6 35B-A3B Q4, MoE, 20 Gio de poids environ |
| 48/64 Gio | Qwen3.6 35B-A3B ou alternative dense, selon priorité |
| 96/128 Gio | Qwen3.5 122B-A10B Q4 si qualité prioritaire et marge suffisante |

Le catalogue contient aussi Qwen2.5 Coder 7B/14B, Gemma 4 26B-A4B et Qwen3.6 27B. Les révisions Hugging Face sont explicitement épinglées ; seules les configurations, tokenizers et poids safetensors sont téléchargés. Modèles standard, mode texte dans cette préversion (pas de promesse de vision ou de tool calling natif). Les tailles sont arrondies en Gio, et les poids d'Ollama ne sont pas convertis ni dupliqués automatiquement.

1. Installer uv sur le Mac si absent (voir https://docs.astral.sh/uv/getting-started/installation/). Le bouton du catalogue crée un environnement Python 3.12 ARM64 sous `~/Library/Application Support/Orvion/mlx` et télécharge uniquement le modèle sélectionné. Pas de téléchargement au lancement, ni en mode Hors-Ligne strict.
2. Cliquer **Activer MLX & adapter**. Orvion lance un serveur MLX-LM local `127.0.0.1:11435/v1`, teste une génération courte, puis sélectionne ce moteur pour le chat et met à jour le point d'accès Sense. MLX-LM ne fournit pas un serveur sécurisé pour publication : ne jamais exposer ce port sur le réseau. Le serveur Orvion est limité au modèle local sélectionné, pas de code distant, ni adaptateurs/draft externes ; contexte initial 4K sur 8 Gio, 8K au-delà, sortie limitée à 2048 tokens, traitement unitaire, prefill par blocs de 512, cache borné.
3. Sur 36 Gio, ne pas charger deux gros modèles. Si un modèle Ollama est déjà chargé, le décharger volontairement (par exemple `ollama stop qwen-mac:latest`) avant MLX ; Orvion ne termine pas le serveur Ollama externe. Revenir à Ollama depuis le catalogue arrête MLX. Chaque modèle peut être téléchargé séparément et conservé sur disque.
4. Cliquez **Mesurer le moteur actif** pour mesurer le délai au premier texte, le temps total et le nombre de tokens/s effectifs d'après l'usage API sur un prompt commun. Arrêtez MLX avant de faire la même mesure sur Ollama. Ne comparez pas simultanément deux gros modèles dans l'Arena sur 36 Gio. Si l'API ne renvoie pas les tokens exacts, le débit est affiché comme indisponible.

Sources : https://github.com/ml-explore/mlx-lm et https://registry.ollama.com/blog/mlx ; poids et révisions détaillés dans `src/core/mlx_catalog.js`. Ollama peut lui-même utiliser MLX ; seule une mesure sur le M3 Max peut départager les deux chemins. Vérifier sur le Mac réel : installation, lancement, chat français, benchmark séquentiel, passage MLX → Ollama, arrêt/libération mémoire. Ces tests matériels ne sont pas remplacés par les tests unitaires ou la CI.

### Orvion Sense sur macOS 27 / M3
Le runtime Python 3.12 ARM64 est maintenant séparé des données utilisateur : `~/.local/share/orvion/sense/.venv` (dépendances Python) et `~/Library/Application Support/Orvion/sense` (configuration, modèles, journaux). L'installation vérifie les imports réels et refuse de déclarer prêt un venv partiellement créé. Les anciennes données de voix ne sont pas supprimées. Le bouton Installer Sense relance une installation propre ; aucune élévation de privilèges, chmod global ou désactivation des protections macOS ne sont requis.
Le moteur vocal système français est disponible dans Voix & Style, sans poids à télécharger ; ses voix Apple ne sont pas redistribuées. Piper et Kokoro restent disponibles. La transcription Whisper CPU int8 préserve la mémoire GPU/Metal pour le LLM ; le choix de modèle reste adaptatif et le mode hors ligne strict n'autorise aucun téléchargement. La voix et la caméra passent par les autorisations ordinaires macOS. L'analyse locale de mouvement est compatible ; la compréhension image nécessite un LLM multimodal (Ollama par ex.) et le serveur MLX-LM est textuel dans cette préversion.
Le contrôle Windows, la dictée système et les gestes système ne sont pas automatiquement activés sur Mac ; leur portage natif et la validation avec permissions spécifiques restent une étape séparée.

Le panneau Audio/vidéo utilise désormais les commandes locales macOS : volume +/- et muet, état du Mac et ouverture Edge. Les contrôles sont limités à une liste blanche, le pilotage par phrases est opt-in, les touches média et gestes système restent désactivés tant que leur portage n’est pas validé.

### Diagnostic local dans le Chat IA
Les demandes naturelles « Donne-moi l'état de mon Mac », « Quel est l'état de santé de mon ordinateur ? » ou « Combien de RAM libre ? » sont traitées directement par Orvion sans LLM, indépendamment du mode Agent ou du pilotage audio. Le rapport lit CPU, mémoire unifiée, stockage, batterie et services locaux, précise les télémétries indisponibles et ne prétend pas diagnostiquer la santé matérielle. Un NAS, un VPS ou un autre ordinateur ne sont jamais confondus avec le Mac local. Le bouton État Mac et la barre rapide utilisent les mêmes mesures.
