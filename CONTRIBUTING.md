# Guide de contribution

Merci de contribuer à **Orvion** !

## Signaler un bug ou proposer une fonctionnalité
1. Vérifiez d'abord que le ticket n'existe pas déjà dans les **Issues**.
2. Utilisez le modèle adapté (`.github/ISSUE_TEMPLATE/bug_report.md` ou `feature_request.md`).
3. Joignez un rapport exporté via **Journaux & Diagnostic → Copier diagnostic** *(jamais de tokens, d'IDs personnels ni de liens `.ics` privés !)*.

## Nomenclature des branches et des commits
- **Branches** :
  - `feat/<nom-court>` — nouvelle fonctionnalité
  - `fix/<nom-court>` — correction de bug
  - `docs/<nom-court>` — documentation
  - `refactor/<nom-court>` — refactorisation sans changement fonctionnel
  - `chore/<nom-court>` — maintenance, CI, dépendances
- **Commits** ([Conventional Commits](https://www.conventionalcommits.org/fr/)) :
  - Exemples : `feat: ajout du mode eco`, `fix: correction du calcul VRAM RTX 16 Go`, `docs: mise a jour FAQ`.

## Développement local

```powershell
npm install
node node_modules/electron/install.js
npm run icon
npm run test:core
npm start
```

## Liste de contrôle avant Pull Request
- [ ] Aucun secret, chemin personnel (`C:\Users\...`), email ou jeton dans le diff.
- [ ] `node --check` passe sur tous les fichiers JS modifiés.
- [ ] `npm run test:core` passe à 100 %.
- [ ] Pas d'utilisation de `innerHTML` avec des données dynamiques (garder `textContent` / `renderSafeMarkdown`).
- [ ] `CHANGELOG.md` mis à jour si le changement est visible pour l'utilisateur.
