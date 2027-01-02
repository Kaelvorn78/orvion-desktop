#!/bin/bash
set -euo pipefail
module_root="$(cd "$(dirname "$0")/.." && pwd)"
venv_dir="${1:-${ORVION_SENSE_RUNTIME_DIR:-$HOME/.local/share/orvion/sense}/.venv}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
mkdir -p "$(dirname "$venv_dir")"
if [[ "$(uname -m)" != arm64 ]]; then
  echo 'Orvion Sense macOS nécessite un Python et un processus Apple Silicon ARM64 natifs.' >&2
  exit 1
fi
echo '[1/3] Vérification de uv / Python 3.12...'
marker="$venv_dir/.orvion-sense-ready"
if [[ -f "$marker" && -x "$venv_dir/bin/python" ]]; then
  if "$venv_dir/bin/python" -B -c 'import platform, fastapi, uvicorn, av, ctranslate2, numpy, PIL, faster_whisper, piper; assert platform.machine()=="arm64"'; then
    echo '[OK] Orvion Sense déjà installé et vérifié'
    exit 0
  fi
fi
if [[ -e "$venv_dir" ]]; then
  if [[ ! -f "$venv_dir/pyvenv.cfg" ]]; then
    echo 'Le dossier cible existe mais ne ressemble pas à un environnement Python ; aucun fichier remplacé.' >&2; exit 1
  fi
  backup_dir="$(mktemp -d "$venv_dir-incomplete.XXXXXX")"
  rmdir "$backup_dir"
  mv "$venv_dir" "$backup_dir"
  echo "Ancien environnement incomplet conservé : $backup_dir"
fi
echo '[2/3] Création de l’environnement virtuel ARM64...'
if command -v uv >/dev/null; then
  uv venv --python 3.12 "$venv_dir"
  "$venv_dir/bin/python" -B -c 'import platform; assert platform.machine()=="arm64", "Python ARM64 requis"'
  echo '[3/3] Installation des dépendances Sense dans le runtime isolé...'
  uv pip install --link-mode copy --python "$venv_dir/bin/python" -r "$module_root/requirements.txt"
elif command -v python3.12 >/dev/null; then
  python3.12 -m venv "$venv_dir"
  "$venv_dir/bin/python" -B -c 'import platform; assert platform.machine()=="arm64", "Python ARM64 requis"'
  echo '[3/3] Installation des dépendances Sense...'
  "$venv_dir/bin/python" -m pip install -r "$module_root/requirements.txt"
else
  echo 'Installez uv ou Python 3.12 ARM64, puis relancez Installer Sense.' >&2; exit 1
fi
"$venv_dir/bin/python" -B -c 'import platform, fastapi, uvicorn, av, ctranslate2, numpy, PIL, faster_whisper, piper; assert platform.machine()=="arm64"'
printf 'arm64:verified\n' > "$marker"
echo '[OK] Orvion Sense installé et imports vérifiés'
