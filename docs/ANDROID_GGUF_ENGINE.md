# Orvion Android — moteur GGUF natif (préversion)
Branche technique séparée, base déploiement. L'interface de gestion GGUF et
l'intégration chat sont traitées dans une autre branche ; ce moteur seul ne
rend pas encore un modèle GGUF sélectionnable dans l'écran principal.
Les moteurs LiteRT-LM CPU/GPU/NPU et l'accès distant demeurent distincts.

## Provenance et compilation
- llama.cpp stable v1.2.0, commit officiel `7b923e60af99239b876f33c192b736623ab573cf`, MIT
  ; archive source GitHub SHA-256 `f9de435f3b356d0be32198a3db551c100dcf2f6a4c85afb9c0f69a986a422fc0`.
- NDK Android r28c 28.2.13676358, CMake 3.22.1, Gradle 8.14.3, SDK 35,
  Java 21. CMake FetchContent vérifie le SHA de l'archive officielle. Pour
  compilation hors ligne, passer `-PorvionLlamaSource=/chemin/source` uniquement
  pour cette même archive préalablement vérifiée. Aucune source propriétaire,
  aucun poids, aucune API commerciale n'est ajouté au code ou au CI.
- ARM64 CPU portable, optimisation native release, quatre threads max.
  Pas d'OpenCL/Vulkan/KleidiAI dans cette préversion, pas de prétention NPU GGUF.
  Les optimisations Snapdragon doivent être un développement et une mesure
  ultérieurs ; NPU LiteRT-LM conserve son propre runtime.

## Contrat et protection
- `GgufClient.infer(file,sha256,history,contextTokens,maxTokens):Reply` hors UI.
  Modèle `filesDir/gguf/<sha256>.gguf`, vérification taille 24 octets–4 Gio,
  en-tête GGUF v2/v3 et SHA-256 du descripteur avant chaque exécution.
- Service non exporté `:gguf` avec `isolatedProcess=true` : UID isolé
  sans permissions de l'application ; seulement un descripteur de fichier
  en lecture seule, pas de chemin ni accès direct aux données privées.
  Le moteur utilise `llama_model_load_from_file_ptr`, pas de chargement
  d'extensions ou binaires arbitraires. Un modèle malformé peut faire échouer
  ou planter le worker ; Android et Binder permettent de récupérer l'UI.
- Modèles texte à décodeur seul, un seul fichier, gabarit de chat embarqué et
  supporté par llama.cpp. Rôles utilisateur/assistant alternés. 16 tours
  max et 32 000 octets UTF-8 ; contexte 512/1024/2048/4096, 512 jetons de
  sortie max (moitié du contexte au maximum). Pas de découpage silencieux.
- Marge RAM conservatrice (estimation, pas mesure) : poids ×1,35 + 1 Gio +
  256 Kio/jeton de contexte. Calcul réel sur modèle compatible reste à mesurer.
  Contrôle température avant et pendant l'inférence. Délai max 240 s.
- Chargement effectif du modèle, template, tokenisation, préremplissage en lots,
  génération auto-régressive, échantillonnage et conversion jetons/texte UTF-8.
  RAII ferme le contexte, le modèle et descripteur à chaque requête.
  `cancel()` arrête le processus isolé ; aucune bascule de moteur ou réseau
  automatique. En cas d'arrêt non confirmé, le client bloque les nouvelles
  inférences locales jusqu'à redémarrage de l'application.
- Chat intégration doit appeler `cancel()` lors d'une action utilisateur ou
  passage en arrière-plan, et `ensureNoOutstanding()` avant autre moteur local.

## Tests
Tests synthétiques du budget/format/paramètres, compilation JNI ARM64 et APK.
Ni compilation ni tests ne prouvent le débit et la qualité sur le Galaxy.
La première inférence réelle, compatibilité du gabarit, thermique, annulation
sur appareil et performances doivent être testées sur le matériel disponible.

Sources : https://github.com/ggml-org/llama.cpp/releases/tag/v1.2.0
et https://github.com/ggml-org/llama.cpp/blob/7b923e60af99239b876f33c192b736623ab573cf/docs/android.md
