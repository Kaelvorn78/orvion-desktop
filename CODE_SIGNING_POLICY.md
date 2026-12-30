# Code Signing Policy

> *Résumé français : cette politique publique est exigée par la **SignPath Foundation** pour signer gratuitement les installateurs officiels `Orvion-Setup-*.exe` compilés par GitHub Actions depuis ce dépôt public sous licence GNU GPLv3 (`GPL-3.0-only`).*

## Attribution

**Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).**

*(Applies to official releases signed after SignPath Foundation onboarding.)*

## What Is Signed

Only official Windows installer artifacts built directly from this public GitHub repository (`https://github.com/Kaelvorn78/orvion-desktop`) are submitted for signing:

- **Signed artifacts**: `Orvion-Setup-*.exe` (NSIS x64 installer produced by `.github/workflows/build.yml` on GitHub-hosted `windows-latest` runners from tagged `v*` releases).
- **Not signed / excluded**:
  - Third-party executables or runtimes not built in this repository (e.g. Strata, Ollama, Hermes Agent, Python, `uv`).
  - AI model weights or voice models (`.gguf`, `.strata`, `.safetensors`, `.onnx`, `.bin`, `.pth`, `.pt`), which are never committed to or redistributed by this repository.
  - Developer builds compiled locally outside GitHub Actions.
  - Uncompiled source scripts and test fixtures.

## Build & Provenance

- All release artifacts are built exclusively on **GitHub-hosted runners** (`windows-latest`) via [`.github/workflows/build.yml`](.github/workflows/build.yml).
- Every build runs automated checks before packaging: `pytest` (Orvion Sense), JS syntax checks, `npm run test:core`, and Playwright E2E (`npm run test:e2e`).
- Unsigned installers are uploaded as GitHub workflow artifacts and submitted directly to SignPath via `signpath/github-action-submit-signing-request@v2` so SignPath independently verifies build provenance.
- Private signing keys are held exclusively in SignPath's Hardware Security Module (HSM); project maintainers never possess or access raw private key material.
- `SHA256SUMS.txt` is generated **after** signing so users can verify the integrity of the signed release binary.

## Team Roles & Multi-Factor Authentication

All roles with repository write access or signing approval authority enforce Multi-Factor Authentication (MFA) on both GitHub and SignPath:

- **Committers & Reviewers**: [`@Kaelvorn78`](https://github.com/Kaelvorn78) (project maintainer, enforced via `.github/CODEOWNERS`).
- **Signing Approvers**: [`@Kaelvorn78`](https://github.com/Kaelvorn78).

External contributions are accepted solely through public Pull Requests that pass automated CI checks and manual maintainer review prior to merging into `main`.

## Privacy Policy

**Orvion** is a 100% local Windows application:
- This software does **not** transfer any user information, conversations, voice recordings, camera frames, or telemetry to the authors or to SignPath.
- All local services bind to `127.0.0.1` by default.
- External network requests occur solely when explicitly enabled or triggered by the user (e.g. Telegram bot, Open-Meteo weather, `.ics` calendars, model downloads, opt-in GitHub update check, or on-demand web search), and can be blocked from the UI via **Strict Offline Mode**.

## Incident Response & Compromise Policy

If any repository compromise, malicious dependency, unauthorized workflow change, or suspicious signing request is detected or suspected:
1. Signing and release publishing are halted immediately (`SIGNPATH_ENABLED` disabled and API token revoked).
2. Maintainers investigate the root cause via GitHub Actions logs, commit history, and SignPath audit records.
3. **SignPath Foundation** is notified immediately to request certificate revocation if any compromised binary may have been signed.
4. Affected releases are clearly marked and withdrawn on GitHub Releases with a public security advisory.

## Vulnerability Reporting

Please report security issues privately using **GitHub Security Advisories** as described in [SECURITY.md](SECURITY.md).
