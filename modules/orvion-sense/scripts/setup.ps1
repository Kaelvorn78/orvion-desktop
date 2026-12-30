param(
  [string]$PythonVersion = '3.12',
  [string]$VenvDir = ''
)
$ErrorActionPreference = 'Stop'
$moduleRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($VenvDir)) {
  $venvDir = Join-Path $moduleRoot '.venv'
} else {
  $venvDir = $VenvDir
}
$venvParent = Split-Path -Parent $venvDir
if ($venvParent -and -not (Test-Path $venvParent)) {
  New-Item -ItemType Directory -Force -Path $venvParent | Out-Null
}

if (Get-Command uv -ErrorAction SilentlyContinue) {
  Write-Host "Creation de l'environnement virtuel Python $PythonVersion via uv..."
  & uv venv --python $PythonVersion $venvDir
  if ($LASTEXITCODE -ne 0) { throw "uv venv a echoue ($LASTEXITCODE)" }
  & uv pip install --python (Join-Path $venvDir 'Scripts\python.exe') -r (Join-Path $moduleRoot 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { throw "uv pip install a echoue ($LASTEXITCODE)" }
} else {
  Write-Host "uv introuvable, fallback sur python -m venv..."
  & python -m venv $venvDir
  if ($LASTEXITCODE -ne 0) { throw "python -m venv a echoue ($LASTEXITCODE)" }
  & (Join-Path $venvDir 'Scripts\python.exe') -m pip install -r (Join-Path $moduleRoot 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { throw "pip install a echoue ($LASTEXITCODE)" }
}

Write-Host "Orvion Sense pret dans $venvDir"
