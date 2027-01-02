param(
  [string]$Version = (Get-Content -Raw (Join-Path $PSScriptRoot '../package.json') | ConvertFrom-Json).version,
  [string]$Sha256 = '',
  [string]$InstallerPath = (Join-Path $PSScriptRoot "..\dist\Orvion-Setup-$Version.exe"),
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
ShortDescription: "100% local GPLv3 Windows AI hub: Strata/Ollama, Whisper/Piper voice, AirControl gestures, supervised MCP, universal dictation, meeting notes & RAG."
Description: |-
  Orvion is a 100% local, GPLv3-licensed Windows desktop hub that installs, auto-tunes for your hardware, and orchestrates a private AI stack:

  - Local LLMs & Model Arena: Strata, Ollama, LM Studio, or any OpenAI-compatible API with automatic VRAM/RAM/disk profiles, live PC resource charts, and side-by-side model benchmarking.
  - Orvion Sense (100% GPLv3): offline Piper TTS, faster-whisper CPU ASR, hands-free wake word ("Orvion"), WebRTC camera mirror, AirControl gesture control, and optional on-demand web search.
  - Productivity & Agents: universal Windows dictation (Ctrl+Alt+D), 100% local meeting transcription & summaries, custom routines, supervised local MCP tools, and assisted long-term memory.
  - Offline RAG & Security: BM25 local RAG with auto-watched folder and Windows OCR, localhost-only binding, Windows DPAPI vault, optional PIN lock, strict offline mode, and bilingual FR/EN UI.
Tags:
  - ai
  - llm
  - local-llm
  - ollama
  - whisper
  - piper-tts
  - mcp
  - dictation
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
ShortDescription: "Hub Windows IA 100 % local GPLv3 : Strata/Ollama, voix Whisper/Piper, gestes AirControl, MCP supervisé, dictée universelle, réunions et RAG local."
Description: |-
  Orvion est un hub de bureau Windows 100 % local sous licence GNU GPLv3 pour installer, adapter automatiquement à votre matériel et piloter votre pile IA privée :

  - LLM locaux et Arena : Strata, Ollama, LM Studio ou toute API compatible OpenAI avec profils auto-calculés (GPU/VRAM/RAM), graphes ressources PC en direct et comparateur côte à côte.
  - Orvion Sense (100 % GPLv3) : synthèse vocale Piper hors-ligne, reconnaissance vocale faster-whisper CPU, mot d'activation (« Orvion »), miroir caméra WebRTC, pilotage gestuel AirControl et recherche web à la demande.
  - Productivité et Agent : dictée universelle Windows (Ctrl+Alt+D), comptes-rendus de réunions 100 % locaux, routines personnalisées, outils MCP locaux supervisés et mémoire longue assistée.
  - RAG local et sécurité : RAG BM25 hors-ligne avec dossier surveillé et OCR Windows, écoute 127.0.0.1, coffre-fort DPAPI, verrouillage PIN, mode hors-ligne strict et interface bilingue FR/EN.
Tags:
  - ia
  - llm
  - local-llm
  - ollama
  - whisper
  - piper-tts
  - mcp
  - dictee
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
