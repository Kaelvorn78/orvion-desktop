# Politique de sécurité

## Signaler une vulnérabilité
Ne publiez **pas** de faille de sécurité dans une Issue publique. Contactez les mainteneurs en privé (via **GitHub Security Advisories → Report a vulnerability**) en décrivant :
- la version concernée,
- les étapes de reproduction,
- l'impact potentiel.

## Modèle de sécurité d'Orvion
- **Local d'abord** : les services écoutent sur `127.0.0.1` uniquement par défaut.
- **Isolation Electron** : `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP stricte et liste blanche d'URLs locales.
- **Secrets** :
  - Les clés gérées par l'application (ex. API externe) sont chiffrées via Windows **DPAPI** (`safeStorage`).
  - Les jetons externes nécessaires à Hermes (`.env`) ne sont jamais renvoyés à l'interface ni affichés dans les journaux ; l'application propose de restreindre leurs droits NTFS au seul compte Windows courant.
  - Les exports de diagnostic masquent automatiquement les tokens Telegram, en-têtes `Bearer`, IDs Telegram, URLs `.ics` et nom d'utilisateur Windows.
- **Vérification d'intégrité** : les packs Strata téléchargés via l'application sont contrôlés par **SHA-256** avant activation.
- **Signature de code (SignPath Foundation)** : consultez [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) (*Free code signing provided by SignPath.io, certificate by SignPath Foundation*).
- **Avertissement modèles non censurés** : l'utilisateur demeure responsable de l'usage légal et éthique des modèles locaux installés.
