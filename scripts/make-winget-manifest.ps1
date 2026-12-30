param(
  [string]$Version = '2.4.0',
  [string]$InstallerPath = (Join-Path $PSScriptRoot '..\dist\Orvion-Setup-2.4.0.exe'),
  [string]$OutDir = (Join-Path $PSScriptRoot '..\packaging\winget')
)
$ErrorActionPreference = 'Stop'

if (-not (Test-Path $InstallerPath)) {
  throw "Installateur introuvable : $InstallerPath"
}

$sha = (Get-FileHash -Algorithm SHA256 $InstallerPath).Hash.ToUpper()
$url = "https://github.com/Kaelvorn78/orvion-desktop/releases/download/v$Version/Orvion-Setup-$Version.exe"
$id = 'Kaelvorn78.Orvion'
$date = (Get-Date).ToString('yyyy-MM-dd')

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$versionYaml = @"
# Created with scripts/make-winget-manifest.ps1
PackageIdentifier: $id
PackageVersion: $Version
DefaultLocale: en-US
ManifestType: version
ManifestVersion: 1.6.0
"@

$installerYaml = @"
# Created with scripts/make-winget-manifest.ps1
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
Installers:
  - Architecture: x64
    InstallerUrl: $url
    InstallerSha256: $sha
ManifestType: installer
ManifestVersion: 1.6.0
"@

$enYaml = @"
# Created with scripts/make-winget-manifest.ps1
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
ShortDescription: 100% local open-source Windows AI hub (Strata, Ollama, Telegram, offline Whisper/Piper voice, WebRTC vision & local RAG).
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
ManifestVersion: 1.6.0
"@

$frYaml = @"
# Created with scripts/make-winget-manifest.ps1
PackageIdentifier: $id
PackageVersion: $Version
PackageLocale: fr-FR
Publisher: Kaelvorn78
PublisherUrl: https://github.com/Kaelvorn78
PublisherSupportUrl: https://github.com/Kaelvorn78/orvion-desktop/issues
PackageName: Orvion
PackageUrl: https://github.com/Kaelvorn78/orvion-desktop
License: GPL-3.0-only
LicenseUrl: https://github.com/Kaelvorn78/orvion-desktop/blob/main/LICENSE
ShortDescription: Hub Windows IA 100 % local et libre (Strata, Ollama, Telegram, voix Whisper/Piper hors-ligne, miroir WebRTC et RAG local).
ReleaseNotesUrl: https://github.com/Kaelvorn78/orvion-desktop/releases/tag/v$Version
ManifestType: locale
ManifestVersion: 1.6.0
"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.yaml"), $versionYaml, $utf8NoBom)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.installer.yaml"), $installerYaml, $utf8NoBom)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.locale.en-US.yaml"), $enYaml, $utf8NoBom)
[IO.File]::WriteAllText((Join-Path $OutDir "$id.locale.fr-FR.yaml"), $frYaml, $utf8NoBom)
Write-Host "WinGet manifests generated in $OutDir (SHA256: $sha)"
