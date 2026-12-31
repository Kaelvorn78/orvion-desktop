# Orvion 3 — Android ARM64 (préversion)
Application native Android à côté du projet Electron : pas de modification des builds Windows/macOS. Android 10+ ARM64, Kotlin, LiteRT-LM 0.21.0 de Google AI Edge, sans API payante et sans serveur distant imposé. Ce n'est pas une adaptation de toutes les fonctions bureau.

## Construire
JDK 21, SDK Android 35, Build Tools 35.0.0 et Gradle 8.14.3 : `cd android && gradle :app:testDebugUnitTest :app:assembleDebug`.
La CI Ubuntu produit une archive contenant l'APK **debug** signé (signature de test, pas une signature de distribution) et son SHA-256 si la compilation réussit. Les poids des modèles ne sont pas inclus.

## Mode réellement local
Orvion mesure RAM totale et disponible, stockage, ABI ARM64, mode mémoire faible et température. Le budget est le minimum de 66 % de la RAM physique et de la mémoire disponible moins 1 Gio. Les marges sont prudentes, les scores de classement sont des heuristiques (pas des benchmarks mesurés). Choisir Équilibre/Réactivité/Code/Qualité. Sur un Galaxy S26 Ultra 12 ou 16 Go, vérifier les ressources réellement libres ; Qwen3.5 2B/4B ou Gemma E2B/E4B sont des candidats, tandis qu'un 9B n'est proposé qu'avec une marge suffisante. Limite de contexte 1024–2048, sortie 384 tokens. Un moteur actif à la fois, libéré lors d'une nouvelle conversation ou d'un changement de mode.

1. Sélectionner un modèle compatible, ouvrir « Source » et récupérer le fichier .litertlm nommé dans le dialogue Importer (révision HF épinglée). Respecter sa licence. Pas de téléchargement automatique.
2. « Importer » puis choisir ce fichier dans Android. Il est copié dans le stockage privé de l'application ; taille et SHA-256 sont vérifiés avant activation. Prévoir le stockage de la copie plus l'original. L'original reste intact.
3. Poser une question. Le calcul se fait via LiteRT-LM CPU sur Android ; aucun envoi réseau dans ce mode. Les variantes GPU sont expérimentales et explicitement acceptées : pas de garantie GPU ni NPU Qualcomm ni basculement silencieux. L'interface affiche le temps de génération local, pas un débit de tokens fictif. La première initialisation peut durer.
4. Si la marge mémoire est trop faible ou le téléphone chaud, choisir plus petit ou attendre. Une conversation nouvelle libère le moteur, et l'historique n'est pas enregistré.
5. Validation sur appareil : mode avion après import, question française, modèles légers puis plus lourds, contrôle mémoire/thermique, fermeture/relance, GPU seulement après CPU.

## Mode Mac / PC privé
Ce mode distinct choisit un serveur OpenAI-compatible fourni explicitement, avec /v1/models et /v1/chat/completions. Il ne charge pas les poids 35B sur le téléphone. Préférer HTTPS privé Tailscale Serve avec contrôles d'accès. HTTP n'est accepté que pour IP privées/loopback/Tailscale, avec avertissement explicite ; ne jamais publier Ollama sur Internet ni ouvrir un port WAN. Aucun jeton API n'est requis ou enregistré dans cette préversion. Le serveur choisi reçoit les messages ; historique effacé lors d'un changement de trust boundary. Pas de basculement automatique local → distant. L'accès réseau de cette application n'est déclenché que par une action mode distant ou source de modèle.

## Limites / vérification
Le code intègre la bibliothèque LiteRT-LM officielle (Apache 2.0 ; licences/attributions du SDK et des modèles à conserver pour redistribution). Références officielles : https://github.com/google-ai-edge/LiteRT-LM/blob/main/docs/api/kotlin/getting_started.md et https://maven.google.com/web/index.html#com.google.ai.edge.litertlm:litertlm-android ; modèles officiels LiteRT Community épinglés dans le catalogue. Le SDK ne doit pas être confondu avec la validation sur un Galaxy. Pas encore de port Windows Hermes, Sense, voix, caméra, actions système, téléphone ou NPU. Test d'inférence physique et mesure réelle sur chaque modèle/pilote indispensables.
