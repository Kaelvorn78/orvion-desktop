# Orvion 3.0.0 — macOS ARM64, préversion
Cette branche ajoute une cible Apple Silicon sans modifier le script de build Windows. Elle n'est ni une release stable ni une version notarizée. La CI macOS utilise un runner Apple Silicon macOS 26 ; la validation sur macOS 27 et M3 Max doit être faite séparément.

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
