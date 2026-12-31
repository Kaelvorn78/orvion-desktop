# Orvion Android — Qualcomm NPU expérimental (Galaxy S26 Ultra)

Cette branche est séparée de la version Android ARM64. L'application a l'identifiant
`io.github.kaelvorn78.orvion.mobile.npu`, version 3.0.0-npu-experimental ; elle
n'écrase pas l'APK Android existant (stockages modèles distincts).
**L'APK public de CI est une préversion de diagnostic : aucun moteur NPU opérationnel
n'y est garanti.** CPU, GPU expérimental et connexion distante restent disponibles.
Le NPU n'est jamais choisi au démarrage ni utilisé comme repli automatique.

## Choix matériel, modèle et provenance

* Le téléphone doit être ARM64, Android 12+, avec `Build.SOC_MODEL` égal à
  SM8850 ou SM8850-AC. On vérifie le SoC et non le nom du téléphone. Snapdragon
  8 Elite Gen 5 et Hexagon HTP v81 sont les cibles de ce paquet ; aucun support
  Exynos, autre SoC, NPU Samsung ou AICore n'est déclaré.
* LFM2.5 1.2B Instruct AOT Qualcomm SM8850, fichier
  `LFM2.5-1.2B-Instruct_Qualcomm_SM8850.litertlm` (1 349 289 216 octets),
  SHA-256 `86f17dbcd82ccfcf651d36a2c1712e9cef99bec740e2eea17c918142d55c8a0e`,
  révision Hugging Face `67763498b4299e912a83984906c3a7f54e5256ef`.
  [Source et licence LFM Open License v1.0](https://huggingface.co/litert-community/LFM2.5-1.2B-Instruct/tree/67763498b4299e912a83984906c3a7f54e5256ef).
  Le développeur/utilisateur doit respecter les termes du modèle. Les poids ne
  sont ni téléchargés automatiquement ni redistribués avec l'APK.
* Le modèle est un paquet AOT pour cette puce, pas un modèle portable CPU/GPU.
  Sa fiche demande QAIRT 2.52.0.261104 ou ultérieur ; QAIRT 2.47 est incompatible.
  Pour éviter de mélanger des ABI, on épingle **QAIRT 2.53.0.261127**, la version
  déclarée par [LiteRT 2.5.0](https://github.com/google-ai-edge/LiteRT/blob/v2.5.0/third_party/qairt/workspace.bzl).
  LiteRT-LM [0.21.0](https://github.com/google-ai-edge/LiteRT-LM/blob/v0.21.0/docs/api/kotlin/getting_started.md)
  utilise LiteRT-ynnpack 2.5.0 ; on n'ajoute pas le runtime monolithique en double.
  Google Maven [litert-npu-runtime-qualcomm:2.5.0](https://maven.google.com/web/index.html#com.google.ai.edge.litert:litert-npu-runtime-qualcomm)
  fournit le dispatch/compilateur Qualcomm sous Apache 2.0. L'AAR Google vérifié
  ne contient **pas** le runtime QAIRT propriétaire. Le SHA-256 du dispatch
  `libLiteRtDispatch_Qualcomm.so` dans cet AAR est
  `fd9bf0a5f08ead80557e8a51f29381abdec750e3db49f18985354a0b5cde126e`.
* Les estimations de mémoire (4 Gio pour le test NPU) sont prudentes, pas des
  mesures matérielles. Les contraintes de RAM, espace, température et ABI
  continuent de s'appliquer. La présence d'un runtime n'atteste pas sa compatibilité.

Sources : [Google, exécution LLM NPU](https://developers.google.com/edge/litert/next/litert_lm_npu),
[Guide NPU et runtime](https://developers.google.com/edge/litert/next/npu),
[fiche modèle AOT](https://huggingface.co/litert-community/LFM2.5-1.2B-Instruct/blob/67763498b4299e912a83984906c3a7f54e5256ef/README.md).
Des erreurs de dispatch et des SIGABRT ont été observés dans des configurations
antérieures ; la compatibilité effective de ce couple sur le S26 Ultra reste à tester.

## APK de diagnostic public (CI)

```bash
cd android
gradle :app:testDebugUnitTest :app:assembleDebug
```

Le workflow Ubuntu produit un APK debug signé de diagnostic, avec SHA256.
Il vérifie explicitement qu'aucune bibliothèque QAIRT/dispatch privée ni fiche
runtime privée ne se trouve dans l'APK. Ne pas le confondre avec un APK NPU prêt
à l'emploi. « Diagnostic NPU » affiche le SoC réellement détecté et le blocage.
La case NPU est un choix volontaire ; l'essai est interdit tant que le runtime manque.

## Assemblage NPU privé (développeur, droits vérifiés)

Le runtime Qualcomm est soumis à ses propres conditions, distinctes de la
licence GPL-3 d'Orvion. Ni le projet GitHub ni CI ne télécharge/récupère ou
redistribue ces bibliothèques. Le développeur obtient le SDK officiel QAIRT
2.53.0.261127 depuis [Qualcomm Software Center](https://softwarecenter.qualcomm.com/)
et contrôle son authenticité, ses droits d'utilisation et tout droit nécessaire
avant toute redistribution ; ce guide ne constitue pas un avis juridique.
Ne pas exposer les bibliothèques propriétaires en public. **Aucun fichier
exécutable ne peut être importé via l'application.**

L'assembleur demande le dossier officiel extrait `qairt/2.53.0.261127` et un
fichier de propriétés hors dépôt, attestant l'origine officielle et les SHA-256
des cinq fichiers précis. Les valeurs sont calculées *après* vérification du SDK
authentique par le développeur, jamais inventées ni prises d'une source tierce :

```bash
SDK=/chemin/qairt/2.53.0.261127
SIG=/chemin/prive/orvion-qairt-hashes.properties
{
  echo qairt.version=2.53.0.261127
  echo 'provenance=https://softwarecenter.qualcomm.com/'
  for n in libQnnHtp.so libQnnSystem.so libQnnHtpPrepare.so libQnnHtpV81Stub.so; do
    echo "sha256.$n=$(shasum -a 256 "$SDK/lib/aarch64-android/$n" | awk '{print $1}')"
  done
  n=libQnnHtpV81Skel.so
  echo "sha256.$n=$(shasum -a 256 "$SDK/lib/hexagon-v81/unsigned/$n" | awk '{print $1}')"
} > "$SIG"
cd android
gradle :app:testDebugUnitTest :app:assembleDebug \
  -PorvionNpuSdkRoot="$SDK" -PorvionNpuSdkHashes="$SIG" \
  -PorvionNpuRightsConfirmed=true
```

La confirmation indique exclusivement que le développeur dispose des droits ;
ne pas l'utiliser comme contournement de licence. Conserver les licences/avis
du SDK dans l'environnement de développement. La tâche de construction vérifie
les chemins, la version, les SHA-256 et copie les cinq seuls fichiers vers
`app/build/generated/orvion-npu`. Elle nettoie ces sorties pour chaque build
afin qu'un assemblage public ne réutilise jamais les anciens binaires privés.
Le dispatch Google Maven épinglé est inclus seulement avec cette option.
L'application exige leurs fichiers natifs extraits, puis les vérifie par hash
avant d'initialiser le backend NPU. Elle demande l'accès optionnel à
`libcdsprpc.so` et définit ADSP_LIBRARY_PATH seulement dans le processus NPU.
Le statut pilote/FastRPC et l'ABI doivent être vérifiés sur le téléphone
(la construction d'un APK ne valide aucun appel HTP).

## Essai explicite sur le Galaxy

1. Installer l'APK privé à côté d'Orvion Android. Ouvrir Diagnostic NPU et
   vérifier le SoC SM8850. Ne pas lancer un essai si le runtime est absent.
2. Afficher le profil NPU, choisir explicitement LFM2.5 1.2B Qualcomm AOT.
   Récupérer le fichier officiel et l'importer via le sélecteur. La taille et
   le hash épinglés sont contrôlés, revérifiés dans le processus NPU.
3. Fermer les autres moteurs, attendre un téléphone froid. Poser une seule
   question ou utiliser « Mesurer ce modèle (prompt commun) ». Le service
   non-exporté `:npu` vérifie les ressources et demande explicitement
   `Backend.NPU(nativeLibraryDir=...)`. Aucun autre backend ou réseau n'est
   sollicité en cas d'erreur. Un abort natif doit affecter le processus service
   seulement ; Binder signale l'échec. Au dépassement du délai, le service
   s'arrête lui-même ; si l'arrêt n'est pas confirmé, les autres inférences
   locales sont bloquées jusqu'au redémarrage complet.
4. Le résultat affiche le temps mesuré de chargement/création de session et
   génération. Il signifie que l'appel demandé a renvoyé du texte, **pas** que
   les opérations HTP ont été effectivement déléguées ni que toutes les
   opérations ont tourné en NPU. Pour l'attester, contrôler les traces
   LiteRT-LM/Qualcomm, HTP/dispatch et erreurs FastRPC dans logcat de l'essai ;
   ne partager aucune donnée de chat sensible. Utiliser uniquement un prompt
   synthétique. Vérifier qualité de réponse, crash, mémoire et température.
5. Pour comparer à CPU/GPU, importer LFM2.5 1.2B CPU int8 et GPU int4 depuis
   le même dépôt. Choisir tour à tour chaque profil et lancer le bouton de
   mesure. Chaque mesure libère le moteur, même prompt, un seul modèle actif,
   cache disque non effacé. Quantifications et formats différents : pas une
   comparaison strictement isolée du matériel. Aucune mesure énergétique,
   aucun débit ou gain de batterie estimé. Le NPU est testé en mode une question
   indépendante ; CPU/GPU conservent leurs sessions de conversation normales.

## Limites

L'essai NPU physique, l'accès FastRPC, la délégation réelle et les performances
restent non vérifiés tant qu'un Galaxy compatible n'a pas passé ce plan.
Une préversion de diagnostic compilée ne prouve en rien l'activation du NPU.
Si l'ABI ne correspond pas malgré les versions alignées, examiner les traces
et utiliser un couple runtime/dispatch construit du même arbre officiel ;
aucune substitution de fichiers arbitraires. Pas de NPU par défaut, pas
de promesse de performance, pas de dépendance à AICore ou un service payant.
