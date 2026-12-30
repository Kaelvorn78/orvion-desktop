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

Write-Host "[1/3] Verification de uv / Python..."
if (-not (Get-Command uv -ErrorAction SilentlyContinue) -and -not (Get-Command python -ErrorAction SilentlyContinue)) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "[1/3] Installation automatique d'uv via winget..."
    & winget install --id astral-sh.uv -e --accept-package-agreements --accept-source-agreements
  } else {
    throw "Ni uv ni Python n'est installe sur cette machine."
  }
}

if (Get-Command uv -ErrorAction SilentlyContinue) {
  Write-Host "[2/3] Creation de l'environnement virtuel Python $PythonVersion via uv..."
  & uv venv --python $PythonVersion $venvDir
  if ($LASTEXITCODE -ne 0) { throw "uv venv a echoue ($LASTEXITCODE)" }
  Write-Host "[3/3] Installation des dependances (Whisper, Piper, FastAPI, pypdf)..."
  & uv pip install --python (Join-Path $venvDir 'Scripts\python.exe') -r (Join-Path $moduleRoot 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { throw "uv pip install a echoue ($LASTEXITCODE)" }
} else {
  Write-Host "[2/3] Creation de l'environnement virtuel via python -m venv..."
  & python -m venv $venvDir
  if ($LASTEXITCODE -ne 0) { throw "python -m venv a echoue ($LASTEXITCODE)" }
  Write-Host "[3/3] Installation des dependances (Whisper, Piper, FastAPI, pypdf)..."
  & (Join-Path $venvDir 'Scripts\python.exe') -m pip install -r (Join-Path $moduleRoot 'requirements.txt')
  if ($LASTEXITCODE -ne 0) { throw "pip install a echoue ($LASTEXITCODE)" }
}

Write-Host "[OK] Orvion Sense pret dans $venvDir"
