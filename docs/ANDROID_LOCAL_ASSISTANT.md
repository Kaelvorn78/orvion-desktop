# Orvion Local Android — GGUF, LiteRT-LM et chat vocal
Préversion intégrée distincte, branche source sans publication Android publique.
Interface Orvion originale : Chat / Modèles / Réglages, modèles locaux et
accès Mac/PC privé volontaire. Aucun cloud payant ou modèle préchargé.

- Dans Modèles, autorise un dossier local (SAF lecture seule), ou importe un
  fichier GGUF entier de confiance. La recherche automatique ne lit que les
  métadonnées des dossiers autorisés ; import avec SHA-256 et déduplication.
- Recherche publique Hugging Face explicitement lancée, dépôts non gated,
  licences permissives confirmées, fichiers monofichiers GGUF <=4 Gio,
  taille et SHA LFS épinglées ; rien téléchargé sans confirmation.
- Sélectionne un GGUF CPU, contexte 512–4096, puis Chat. Le moteur llama.cpp
  utilise le template du modèle, la SHA-256 est recontrôlée à chaque requête.
  Historique borné aux 7 derniers échanges et 32 000 octets UTF-8 ; si
  tronqué, l'UI l'indique. Pas d'extension de contexte silencieuse.
- Le bouton Annuler arrête le worker isolé, sans basculer vers réseau ou
  autre moteur. La vérification + chargement font partie du temps bout en
  bout affiché, pas un débit de génération pur. Le passage en arrière-plan
  annule l'inférence GGUF ; les modèles installés restent.
- CPU/GPU/NPU LiteRT-LM restent indépendants. Pour revenir à un profil
  LiteRT-LM, choisir le modèle puis « Utiliser ce modèle LiteRT-LM ».
  L'accélération NPU n'est pas revendiquée pour GGUF.
- Dictée et lecture locales sur appareil si services Android compatibles.
  Mac/PC : adresse privée volontairement vérifiée, liste /v1/models,
  poids conservés sur l'ordinateur, audio non envoyé.
- Moteur natif MIT : llama.cpp v1.2.0, commit et SHA détaillés dans
  ANDROID_GGUF_ENGINE.md ; aucun binaire QNN propriétaire dans GitHub.
- Tests locaux du moteur : 39 JUnit réussis, Kotlin SDK35 et JNI AArch64
  liés avec NDK r28c. Smoke test x86_64 même fonction C++ avec petit
  modèle SmolLM2-135M-Instruct Q4_K_M public Apache-2.0 :
  32 jetons produits ; preuve de passage du moteur, pas preuve de qualité
  ou de performance sur Galaxy. Poids temporaires non inclus dans les
  livrables ni le CI. Tests combinés annoncés séparément après assemblage.
- À tester sur Galaxy : permissions SAF, acquisition réelle des modèles,
  dialogue GGUF ARM64, annulation et thermique, audio, NPU LiteRT,
  connexion Mac/PC. Un APK de test n'est pas une application de production.
