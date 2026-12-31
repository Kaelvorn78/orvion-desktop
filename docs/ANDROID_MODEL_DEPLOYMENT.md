# Orvion Android — Recherche et déploiement des modèles

Cette préversion diagnostique distincte ne contient pas QAIRT propriétaire et ne remplace pas l'APK privé. Les profils CPU/GPU/NPU, le chat vocal local et les contrôles d'intégrité restent en place.

## Réutilisation locale
- **Autoriser un dossier local (lecture seule)** : sélecteur système SAF, accès persistant uniquement aux fournisseurs de documents locaux système Android. Quatre dossiers maximum ; retirer les autorisations à tout moment. Android 11+ interdit notamment Android/data et la sélection de certaines racines dont Téléchargements. Autoriser un sous-dossier ou utiliser **Sélectionner plusieurs fichiers locaux** (20 maximum). Les fichiers privés d'une autre application nécessitent son export officiel. Aucun accès global ni contournement.
- Au démarrage, Orvion affiche les métadonnées mises en cache et lance une recherche rapide uniquement dans les dossiers déjà autorisés. Elle parcourt au maximum 600 entrées, profondeur 4, 40 résultats, budget de 5 secondes contrôlé entre les requêtes. Les fournisseurs de documents peuvent prendre plus longtemps pour répondre ; aucun travail de lecture des poids ni réseau direct pendant la découverte. On peut rechercher à la demande dans un sous-dossier plus précis.
- La taille et l'extension .litertlm signalent seulement les candidats ; jamais un modèle identifié ou autorisé par le nom seul. Le cache ne contient aucune empreinte et ne sert pas à charger un modèle. L'import vérifie les SHA-256 exactes, et éventuellement une seconde fois lors de la copie. Si la copie privée déjà présente est identique elle est réutilisée sans duplication. Les formats GGUF/.task/autres ne sont pas chargés ; utiliser l'import direct pour les métadonnées inconnues. L'original utilisateur demeure inchangé.
- **Afficher les fichiers détectés** puis cocher les candidats à importer. Le lot vérifie chaque fichier, signale les refus et peut être annulé. Les copies déjà finalisées sont conservées.

## Déploiement direct
Choisir un profil Qwen public Apache 2.0 du catalogue et **Télécharger et installer le modèle choisi**, lire le modèle exact, source et taille, puis confirmer. Les liens officiels sont figés au commit et à l'empreinte du catalogue. Le flux HTTPS n'accepte que des redirections vers les hôtes HF/CDN connus, impose la taille et la SHA-256, vérifie les marges RAM/température/stockage, et refuse 401/403/429 au lieu de demander des identifiants. Aucun compte, token ou téléchargement spontané. Pour Gemma/LFM et modèles à conditions spécifiques, lire les conditions via **Source** et importer manuellement. Aucun poids téléchargé pour les tests.

L'annulation est coopérative (au plus une lecture réseau en attente, délai de lecture maximal 10 secondes) ; le passage en arrière-plan annule l'opération. Pas de reprise automatique ni poids incomplet finalisé, aucun fallback de moteur. Les modèles déjà importés sont conservés.

## Mac / PC
Le menu des huit dernières adresses privées effectivement vérifiées pré-remplit l'adresse sélectionnée sans requête. Le bouton de connexion vérifie de nouveau le serveur et liste ses modèles /v1/models ; aucune détection réseau ni téléchargement de poids vers Android. Le texte seul part vers le serveur choisi, jamais les enregistrements vocaux.

## Vérification
Tests synthétiques des limites, tailles, cache, accès local, redirections et révisions, annulation et stockage, liste des serveurs. CI diagnostique ARM64 + signature et absence de QAIRT. Les en-têtes HTTP des 13 révisions du catalogue ont été contrôlés sans téléchargement des poids ; le transfert réel, le sélecteur SAF et les performances Galaxy restent à tester sur l'appareil.

Références : [Android SAF](https://developer.android.com/training/data-storage/shared/documents-files), [Hugging Face Hub – fichiers épinglés](https://huggingface.co/docs/huggingface_hub/package_reference/file_download), [Xet bridge](https://huggingface.co/blog/migrating-the-hub-to-xet).
