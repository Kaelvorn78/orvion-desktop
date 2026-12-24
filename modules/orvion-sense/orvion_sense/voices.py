# SPDX-License-Identifier: GPL-3.0-only
"""Catalogue vérifié de voix françaises Piper TTS (100 % libres / compatibles GPLv3)."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import httpx

PIPER_BASE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main"


@dataclass(frozen=True)
class VoiceSpec:
    id: str
    label: str
    gender: str
    quality: str
    license: str
    source_path: str
    size_mb: int
    speakers: tuple[str, ...] = ()
    description: str = ""

    @property
    def onnx_url(self) -> str:
        return f"{PIPER_BASE_URL}/{self.source_path}/{self.id}.onnx"

    @property
    def config_url(self) -> str:
        return f"{PIPER_BASE_URL}/{self.source_path}/{self.id}.onnx.json"

    def local_paths(self, models_dir: Path) -> tuple[Path, Path]:
        base = models_dir / "piper"
        return base / f"{self.id}.onnx", base / f"{self.id}.onnx.json"

    def to_status_dict(self, models_dir: Path) -> dict[str, Any]:
        onnx_path, cfg_path = self.local_paths(models_dir)
        installed = onnx_path.exists() and onnx_path.stat().st_size > 100_000 and cfg_path.exists()
        data = asdict(self)
        data["speakers"] = list(self.speakers)
        data["installed"] = installed
        data["onnx_url"] = self.onnx_url
        return data


FRENCH_PIPER_VOICES: dict[str, VoiceSpec] = {
    "fr_FR-siwis-medium": VoiceSpec(
        id="fr_FR-siwis-medium",
        label="Siwis (FR · Femme)",
        gender="female",
        quality="medium",
        license="CC BY 4.0",
        source_path="fr/fr_FR/siwis/medium",
        size_mb=63,
        description="Voix féminine française claire et naturelle (dataset SIWIS, Université d'Édimbourg).",
    ),
    "fr_FR-upmc-medium": VoiceSpec(
        id="fr_FR-upmc-medium",
        label="UPMC Jessica / Pierre (FR · Multi)",
        gender="multi",
        quality="medium",
        license="CC BY-SA 4.0",
        source_path="fr/fr_FR/upmc/medium",
        size_mb=77,
        speakers=("jessica", "pierre"),
        description="Deux locuteurs français (0 = Jessica, 1 = Pierre) issus de MaryTTS / UPMC.",
    ),
    "fr_FR-tom-medium": VoiceSpec(
        id="fr_FR-tom-medium",
        label="Tom (FR · Homme)",
        gender="male",
        quality="medium",
        license="AGPLv3",
        source_path="fr/fr_FR/tom/medium",
        size_mb=63,
        description="Voix masculine française expressive et posée.",
    ),
    "fr_FR-gilles-low": VoiceSpec(
        id="fr_FR-gilles-low",
        label="Gilles (FR · Homme · Léger)",
        gender="male",
        quality="low",
        license="CC0",
        source_path="fr/fr_FR/gilles/low",
        size_mb=20,
        description="Domaine public, ultra-légère et instantanée sur tout CPU.",
    ),
}


def list_voices_with_status(models_dir: Path) -> list[dict[str, Any]]:
    return [spec.to_status_dict(models_dir) for spec in FRENCH_PIPER_VOICES.values()]


def _download_with_resume(client: httpx.Client, url: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_suffix(target.suffix + ".part")
    existing = part.stat().st_size if part.exists() else 0
    headers = {"Range": f"bytes={existing}-"} if existing > 0 else {}

    with client.stream("GET", url, headers=headers, follow_redirects=True) as resp:
        if resp.status_code == 416 and existing > 0:
            part.replace(target)
            return
        resp.raise_for_status()
        mode = "ab" if (resp.status_code == 206 and existing > 0) else "wb"
        with part.open(mode) as fh:
            for chunk in resp.iter_bytes(chunk_size=131_072):
                if chunk:
                    fh.write(chunk)
    part.replace(target)


def download_voice(voice_id: str, models_dir: Path, timeout: float = 180.0) -> dict[str, Any]:
    if voice_id not in FRENCH_PIPER_VOICES:
        raise KeyError(f"Voix inconnue : {voice_id}")
    spec = FRENCH_PIPER_VOICES[voice_id]
    onnx_path, cfg_path = spec.local_paths(models_dir)

    with httpx.Client(timeout=timeout) as client:
        if not cfg_path.exists():
            _download_with_resume(client, spec.config_url, cfg_path)
        if not (onnx_path.exists() and onnx_path.stat().st_size > 100_000):
            _download_with_resume(client, spec.onnx_url, onnx_path)

    return spec.to_status_dict(models_dir)
