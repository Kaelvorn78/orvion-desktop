param(
  [string]$Version = '2.4.0',
  [string]$Sha256 = '',
  [string]$InstallerPath = (Join-Path $PSScriptRoot '..\dist\Orvion-Setup-2.4.0.exe'),
  [string]$OutDir = (Join-Path $PSScriptRoot '..\packaging\winget')
)
$ErrorActionPreference = 'Stop'

if (-not [string]::IsNullOrWhiteSpace($Sha256)) {
  $sha = $Sha256.Trim().ToUpper()
  if ($sha -notmatch '^[0-9A-F]{64}$') {
    throw "Empreinte SHA-256 invalide : $Sha256"
  }
} else {
  if (-not (Test-Path $InstallerPath)) {
    throw "Installateur introuvable : $InstallerPath"
  }
  $sha = (Get-FileHash -Algorithm SHA256 $InstallerPath).Hash.ToUpper()
}

$url = "https://github.com/Kaelvorn78/orvion-desktop/releases/download/v$Version/Orvion-Setup-$Version.exe"
$id = 'Kaelvorn78.Orvion'
$date = (Get-Date).ToString('yyyy-MM-dd')

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$versionYaml = @"
# Created with scripts/make-winget-manifest.ps1
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.version.1.28.0.schema.json

PackageIdentifier: $id
PackageVersion: $Version
DefaultLocale: en-US
ManifestType: version
ManifestVersion: 1.28.0

"@

$installerYaml = @"
# Created with scripts/make-winget-manifest.ps1
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json

PackageIdentifier: $id
PackageVersion: $Version
InstallerType: nullsoft
Scope: user
InstallModes:
  - interactive
  - silent
  - silentWithProgress
UpgradeBehavior: install
ReleaseDate: $date
AppsAndFeaturesEntries:
  - DisplayName: Orvion
    Publisher: Kaelvorn78
    DisplayVersion: $Version
    InstallerType: nullsoft
Installers:
  - Architecture: x64
    InstallerUrl: $url
    InstallerSha256: $sha
ManifestType: installer
ManifestVersion: 1.28.0

"@

$enYaml = @"
# Created with scripts/make-winget-manifest.ps1
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.defaultLocale.1.28.0.schema.json

PackageIdentifier: $id
PackageVersion: $Version
PackageLocale: en-US
Publisher: Kaelvorn78
PublisherUrl: https://github.com/Kaelvorn78
PublisherSupportUrl: https://github.com/Kaelvorn78/orvion-desktop/issues
PackageName: Orvion
PackageUrl: https://github.com/Kaelvorn78/orvion-desktop
License: GPL-3.0-only
LicenseUrl: https://github.com/Kaelvorn78/orvion-desktop/blob/main/LICENSE
Copyright: Copyright (c) 2026 Kaelvorn78
ShortDescription: 100% local open-source Windows AI hub (Strata, Ollama, Telegram, offline Whisper/Piper voice, WebRTC vision & local RAG).
Description: |-
  Orvion is a 100% local, GPLv3-licensed Windows desktop hub that installs, auto-tunes for your hardware, and orchestrates a private AI stack:

  - Local LLMs: Strata, Ollama, LM Studio, or any OpenAI-compatible API with automatic VRAM/RAM/disk recommendations.
  - Orvion Sense (100% GPLv3): offline Piper TTS, faster-whisper CPU ASR, local hands-free wake word, WebRTC camera mirror, and optional on-demand web search.
  - Shared long-term memory and offline BM25 local RAG (TXT, Markdown, PDF, DOCX, source code) across AI Chat, Orvion Sense, and Hermes Telegram.
  - Security & UX: localhost-only binding, Windows DPAPI vault, optional PIN lock, strict offline mode, Doctor checks, timestamped rollback backups, and bilingual FR/EN UI.
Tags:
  - ai
  - llm
  - local-llm
  - ollama
  - whisper
  - piper-tts
  - privacy
  - rag
  - gplv3
ReleaseNotesUrl: https://github.com/Kaelvorn78/orvion-desktop/releases/tag/v$Version
ManifestType: defaultLocale
ManifestVersion: 1.28.0

"@

$frYaml = @"
# Created with scripts/make-winget-manifest.ps1
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.locale.1.28.0.schema.json

PackageIdentifier: $id
PackageVersion: $Version
PackageLocale: fr-FR
ShortDescription: Hub Windows IA 100 % local et libre (Strata, Ollama, Telegram, voix Whisper/Piper hors-ligne, miroir WebRTC et RAG local).
Description: |-
  Orvion est un hub de bureau Windows 100 % local sous licence GNU GPLv3 pour installer, adapter automatiquement à votre matériel et piloter votre pile IA privée :

  - LLM locaux : Strata, Ollama, LM Studio ou toute API compatible OpenAI avec profils auto-calculés selon GPU, VRAM, RAM et disque.
  - Orvion Sense (100 % GPLv3) : synthèse vocale Piper hors-ligne, reconnaissance vocale faster-whisper sur CPU, mot d'activation local, miroir caméra WebRTC et recherche web à la demande.
  - Mémoire longue locale éditable et RAG hors-ligne BM25 (TXT, Markdown, PDF, DOCX, code) partagés entre Chat IA, Orvion Sense et Hermes Telegram.
  - Sécurité et ergonomie : écoute locale 127.0.0.1, coffre-fort Windows DPAPI, verrouillage PIN optionnel, mode hors-ligne strict, diagnostic Doctor, sauvegardes avec rollback et interface bilingue FR/EN.
Tags:
  - ia
  - llm
  - local-llm
  - ollama
  - whisper
  - piper-tts
  - confidentialite
  - rag
  - gplv3
ReleaseNotesUrl: https://github.com/Kaelvorn78/orvion-desktop/releases/tag/v$Version
ManifestType: locale
ManifestVersion: 1.28.0

"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$normalizeLf = { param($s) ($s -replace "`r`n", "`n").TrimEnd("`n") + "`n" }
[IO.File]::WriteAllText((Join-Path $OutDir "$id.yaml"), (& $normalizeLf $versionYaml), $utf8NoBom)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.installer.yaml"), (& $normalizeLf $installerYaml), $utf8NoBom)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.locale.en-US.yaml"), (& $normalizeLf $enYaml), $utf8NoBom)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.locale.fr-FR.yaml"), (& $normalizeLf $frYaml), $utf8NoBom)
Write-Host "WinGet manifests generated (schema 1.28.0) in $OutDir (SHA256: $sha)"
