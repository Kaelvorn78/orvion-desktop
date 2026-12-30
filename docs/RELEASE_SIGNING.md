# Signature Windows (SignPath) & soumission WinGet

## 1. Supprimer l'alerte SmartScreen gratuitement avec SignPath Foundation

En tant que projet open-source sous licence **GNU GPLv3**, **Orvion** est éligible à la signature gratuite de code via [SignPath Foundation](https://signpath.org/).

### Étapes d'activation
1. Créer un compte organisation sur [SignPath.io](https://signpath.io/) et soumettre le dépôt public `Kaelvorn78/orvion-desktop`.
2. Une fois approuvé, créer :
   - un projet `orvion-desktop` lié au workflow `.github/workflows/build.yml`,
   - une *Artifact Configuration* couvrant `dist/Orvion-Setup-*.exe`,
   - une *Signing Policy* `release-signing` (validation manuelle ou tag protégé).
3. Dans GitHub → **Settings → Secrets and variables → Actions** :
   - Ajouter les secrets : `SIGNPATH_API_TOKEN`, `SIGNPATH_ORGANIZATION_ID`.
   - Ajouter la variable de dépôt : `SIGNPATH_ENABLED = true`.
4. Dès le tag suivant, l'étape optionnelle `Sign Windows installer (SignPath)` de [`.github/workflows/build.yml`](../.github/workflows/build.yml) s'activera automatiquement et recalculera `SHA256SUMS.txt` sur le binaire signé.

## 2. Publier sur WinGet (`winget install Kaelvorn78.Orvion`)

À chaque nouvelle Release GitHub :
1. Générer les manifestes à jour depuis l'installateur compilé :
   ```powershell
   powershell -File scripts/make-winget-manifest.ps1 -Version 2.4.0
   ```
2. Vérifier la conformité avec :
   ```powershell
   winget validate --manifest packaging/winget
   ```
3. Forker [`microsoft/winget-pkgs`](https://github.com/microsoft/winget-pkgs), copier les 4 fichiers YAML dans `manifests/k/Kaelvorn78/Orvion/2.4.0/`, puis ouvrir une Pull Request.
