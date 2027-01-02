# SPDX-License-Identifier: GPL-3.0-only
"""Synthèse avec les voix françaises déjà installées dans macOS (pas de poids redistribués)."""
from __future__ import annotations

import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from functools import lru_cache

VOICE_ID = "macos:fr-FR"

@lru_cache(maxsize=1)
def find_french_voice() -> str | None:
    if sys.platform != "darwin":
        return None
    try:
        # Fixed commands, only local installed voices, no network download.
        result = subprocess.run(["/usr/bin/say", "-v", "?"], capture_output=True, text=True, timeout=10, check=True)
    except (OSError, subprocess.SubprocessError):
        return None
    voices = []
    for line in result.stdout.splitlines():
        if " fr_FR " in line:
            voices.append(line.split(" fr_FR ", 1)[0].strip())
    return next((v for v in ("Jacques", "Thomas") if v in voices), voices[0] if voices else None)

def synthesize(text: str, length_scale: float = 1.0) -> bytes:
    voice = find_french_voice()
    if voice is None:
        raise RuntimeError("Aucune voix française macOS installée. Choisissez une voix dans Réglages Système > Accessibilité > Contenu énoncé.")
    rate = str(round(180 / max(0.5, min(2, float(length_scale)))))
    with tempfile.TemporaryDirectory(prefix="orvion-tts-") as temp:
        src, dst = Path(temp)/"phrase.txt", Path(temp)/"voice.wav"
        src.write_text(text, encoding="utf-8")
        try:
            subprocess.run(["/usr/bin/say", "-v", voice, "-r", rate, "-o", str(dst),
                            "--file-format=WAVE", "--data-format=LEI16@22050", "-f", str(src)],
                           check=True, capture_output=True, timeout=45)
            with wave.open(str(dst), "rb") as wav:
                if wav.getnframes() <= 0:
                    raise RuntimeError("La synthèse macOS n'a produit aucun échantillon.")
            return dst.read_bytes()
        except (OSError, subprocess.SubprocessError, wave.Error) as exc:
            raise RuntimeError("Échec de la synthèse macOS locale.") from exc
