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

$python = Join-Path $venvDir 'Scripts\python.exe'
$requirements = Join-Path $moduleRoot 'requirements.txt'
Write-Host "[1/3] Verification de uv / Python..."
if (-not (Test-Path -LiteralPath $python)) {
  if (-not (Get-Command uv -ErrorAction SilentlyContinue) -and -not (Get-Command python -ErrorAction SilentlyContinue)) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
      throw "Installez uv ou Python 3.11, 3.12 ou 3.13."
    }
    & winget install --id astral-sh.uv -e --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) { throw "Echec de l'installation de uv." }
    $env:Path += ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  }
  Write-Host "[2/3] Creation de l'environnement Python..."
  if (Get-Command uv -ErrorAction SilentlyContinue) {
    & uv venv --python $PythonVersion $venvDir
  } else {
    & python -m venv $venvDir
  }
  if ($LASTEXITCODE -ne 0) { throw "Creation de l'environnement impossible ($LASTEXITCODE)" }
} else {
  Write-Host "[2/3] Conservation de l'environnement existant."
}

& $python -I -c 'import sys; sys.exit(0 if (3, 11) <= sys.version_info[:2] < (3, 14) else 1)'
if ($LASTEXITCODE -ne 0) { throw "Python incompatible. Sense requiert Python 3.11, 3.12 ou 3.13." }
Write-Host "[3/3] Installation des dependances de Sense..."
if (Get-Command uv -ErrorAction SilentlyContinue) {
  & uv pip install --python $python -r $requirements
} else {
  & $python -I -m pip --version
  if ($LASTEXITCODE -ne 0) {
    & $python -I -m ensurepip
    if ($LASTEXITCODE -ne 0) { throw "Installez uv ou pip pour cet environnement." }
  }
  & $python -I -m pip install -r $requirements
}
if ($LASTEXITCODE -ne 0) { throw "Echec de l'installation ($LASTEXITCODE)" }
& $python -I (Join-Path $PSScriptRoot 'check_runtime.py')
if ($LASTEXITCODE -ne 0) { throw "Les dependances de Sense restent incompletes." }
Write-Host "[OK] Orvion Sense pret dans $venvDir"
