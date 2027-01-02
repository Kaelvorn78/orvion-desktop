# Signature Windows (SignPath Foundation) & soumission WinGet

Les compilations de test sur une pull request restent non signées. Elles ne publient aucune version. Une fois SignPath activé, vérifier la signature du fichier publié avant de préparer WinGet.

## 1. Signature de code avec SignPath Foundation

En tant que projet open-source sous licence **GNU GPLv3 (`GPL-3.0-only`)**, **Orvion** est éligible à la signature gratuite de code via [SignPath Foundation](https://signpath.org/apply).

> Politique de signature publique requise : [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md)

### Champs prêts à copier pour la demande d'inscription (`https://signpath.org/apply`)

| Champ | Valeur |
|---|---|
| **Project name** | `Orvion` |
| **Repository URL** | `https://github.com/Kaelvorn78/orvion-desktop` |
| **License** | `GPL-3.0-only` (GNU General Public License v3.0) |
| **Code Signing Policy URL** | `https://github.com/Kaelvorn78/orvion-desktop/blob/main/CODE_SIGNING_POLICY.md` |
| **Build system** | GitHub Actions (GitHub-hosted `windows-latest` runners) |
| **Workflow file** | `.github/workflows/build.yml` |
| **Project slug** | `orvion-desktop` |
| **Artifact Configuration** | ZIP archive containing `Orvion-Setup-*.exe` (NSIS installer, x64) |
| **Signing policy slug** | `release-signing` (triggered on `refs/tags/v*`) |
| **Maintainers / Approvers** | `@Kaelvorn78` (MFA enabled on GitHub & SignPath) |

### Activation dans GitHub (une fois approuvé par SignPath)

1. Lier le dépôt `Kaelvorn78/orvion-desktop` à l'application GitHub **SignPath**, créer le projet `orvion-desktop`, l'Artifact Configuration pour `Orvion-Setup-*.exe`, et la politique `release-signing`.
2. Exécuter ces 3 commandes (ou les renseigner dans **Settings → Secrets and variables → Actions**) :
   ```powershell
   gh secret set SIGNPATH_API_TOKEN --repo Kaelvorn78/orvion-desktop
   gh secret set SIGNPATH_ORGANIZATION_ID --repo Kaelvorn78/orvion-desktop
   gh variable set SIGNPATH_ENABLED --body "true" --repo Kaelvorn78/orvion-desktop
   ```
3. Dès le prochain tag `v*`, les 3 étapes optionnelles de [`.github/workflows/build.yml`](../.github/workflows/build.yml) téléverseront l'installateur non signé, demanderont la signature via `signpath/github-action-submit-signing-request@v3`, remplaceront le `.exe` dans `dist/` **avant** le calcul de `SHA256SUMS.txt`, et publieront la Release signée.

## 2. Publier sur WinGet (`winget install Kaelvorn78.Orvion`)

À chaque nouvelle Release GitHub :
1. Récupérer le SHA-256 du binaire **publié** dans `SHA256SUMS.txt` de la Release, puis régénérer les manifestes :
   ```powershell
   powershell -File scripts/make-winget-manifest.ps1 -Version 3.0.1 -Sha256 <SHA256_DE_LA_RELEASE>
   ```
2. Valider la conformité :
   ```powershell
   winget validate --manifest packaging/winget
   ```
3. Pousser les 4 fichiers YAML sous `manifests/k/Kaelvorn78/Orvion/<VERSION>/` dans le fork `Kaelvorn78/winget-pkgs` et ouvrir la Pull Request vers [`microsoft/winget-pkgs`](https://github.com/microsoft/winget-pkgs).
