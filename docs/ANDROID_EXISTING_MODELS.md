# Orvion Android — Réutiliser les modèles existants

Préversion diagnostique séparée « Orvion Modèles existants », ID `io.github.kaelvorn78.orvion.mobile.npuvoice.models`. Ne remplace pas les applications précédentes ou l'APK privé QAIRT. Les fonctions voix et NPU expérimental restent présentes ; le diagnostic public n'inclut aucun runtime propriétaire Qualcomm. Aucun téléchargement de poids par Orvion.

## Modèle déjà téléchargé sur le Galaxy
1. Ouvrir **Importer un modèle déjà téléchargé** et choisir le fichier **local** dans le sélecteur système Android. Ne sélectionner qu'un fichier accessible que tu connais ; Android ne donne pas accès aux répertoires privés des autres applications. Si un autre logiciel conserve le fichier en privé, utiliser son export officiel vers un dossier local visible ou son serveur local s'il en fournit un. Ne pas chercher à contourner ces autorisations.
2. Le nom n'est pas une preuve : Orvion compare la taille et la SHA-256 exacte au catalogue LiteRT-LM épinglé. Un .litertlm renommé reste reconnu si ses octets correspondent. Un fichier arbitraire, une taille/empreinte différente, un GGUF ou un autre format n'est jamais chargé. L'option Android EXTRA_LOCAL_ONLY demande des données locales au sélecteur ; elle ne permet pas de vérifier les mécanismes internes d'un fournisseur de documents tiers. Choisir les fichiers réellement présents sur le téléphone, pas une ressource cloud.
3. Si la copie **dans cette application** est déjà identique (empreinte recontrôlée), elle est réutilisée sans duplication. Sinon, le runtime natif exige une copie privée vérifiée ; Orvion ouvre à nouveau le fichier, recontrôle la taille et l'empreinte pendant l'import, et ne finalise pas un modèle différent. La source n'est jamais modifiée ou supprimée. Les modèles des autres APK restent dans leurs propres données privées. Les contrôles RAM, espace, température, NPU et opt-in restent en vigueur ; reconnaître un fichier n'implique pas que ce téléphone puisse l'exécuter.
4. Le profil reconnu apparaît comme installé dans le catalogue. Choisir le profil adapté ; les accélérateurs restent expérimentaux et demandent confirmation.

## Mac / PC
Dans **Mac / PC privé**, renseigner l'adresse du serveur déjà en service via ton LAN privé de confiance / Tailscale (par exemple serveur Ollama compatible OpenAI **/v1**). Cliquer **Connecter et lister les modèles installés**, confirmer l'adresse, puis sélectionner un modèle réellement retourné par le serveur. Les poids restent sur l'ordinateur ; seul le texte explicitement soumis est transmis, l'audio demeure local.

La dernière adresse vérifiée et le nom sélectionné sont conservés dans les préférences privées d'Orvion. Aucune connexion au démarrage ou détection automatique sur le réseau. Après une nouvelle vérification explicitement lancée, le modèle précédent est sélectionné s'il figure encore dans la liste du même serveur. Le bouton **Oublier ce serveur** efface ces préférences et la session distante. La liste /v1/models dépend du serveur ; Orvion ne lance aucune commande de téléchargement ou démarrage de modèle.

## Validation
Tests de reconnaissance par taille/SHA, fichiers modifiés, format non pris en charge, origine mutable, déduplication et contrôle ressources avant copie, reprise de serveur déjà vérifié. CI compile l'APK diagnostique arm64, vérifie signature, checksum et absence des bibliothèques Qualcomm privées. Ne pas confondre ces tests avec la validation sur Galaxy ou la connexion effective au Mac/PC ; ces essais restent à faire.

Référence Android : [Access documents and files from shared storage](https://developer.android.com/training/data-storage/shared/documents-files).
