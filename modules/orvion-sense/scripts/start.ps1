param(
  [switch]$NoBrowser,
  [int]$Port = 8790
)
$ErrorActionPreference = 'Stop'
$moduleRoot = Split-Path -Parent $PSScriptRoot
$venvPython = Join-Path $moduleRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPython)) {
  throw "Environnement introuvable. Lancez d'abord scripts\setup.ps1"
}

$env:ORVION_SENSE_HOST = '127.0.0.1'
$env:ORVION_SENSE_PORT = "$Port"
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = '1'
$env:PYTHONPATH = $moduleRoot

$url = "http://127.0.0.1:$Port"
if (-not $NoBrowser) {
  Start-Job -ScriptBlock {
    param($target)
    Start-Sleep -Seconds 2
    Start-Process $target
  } -ArgumentList $url | Out-Null
}

Write-Host "Demarrage d'Orvion Sense sur $url (127.0.0.1 uniquement)..."
& $venvPython -m orvion_sense
