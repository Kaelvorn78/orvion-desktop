#!/bin/bash
set -euo pipefail
module_root="$(cd "$(dirname "$0")/.." && pwd)"
venv_dir="${1:-$HOME/Library/Application Support/Orvion/sense/.venv}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p "$(dirname "$venv_dir")"
echo '[1/3] Vérification de uv / Python 3.12...'
if command -v uv >/dev/null; then
  echo '[2/3] Création de l’environnement virtuel avec uv...'
  uv venv --python 3.12 "$venv_dir"
  echo '[3/3] Installation des dépendances Sense...'
  uv pip install --python "$venv_dir/bin/python" -r "$module_root/requirements.txt"
elif command -v python3.12 >/dev/null; then
  echo '[2/3] Création de l’environnement virtuel avec Python 3.12...'
  python3.12 -m venv "$venv_dir"
  echo '[3/3] Installation des dépendances Sense...'
  "$venv_dir/bin/python" -m pip install -r "$module_root/requirements.txt"
else
  echo 'Installez uv ou Python 3.12 ARM64, puis relancez Installer Sense.' >&2
  exit 1
fi
"$venv_dir/bin/python" -c 'import fastapi, faster_whisper, piper'
echo '[OK] Orvion Sense prêt'
