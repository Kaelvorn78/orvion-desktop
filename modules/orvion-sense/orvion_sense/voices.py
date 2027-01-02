# SPDX-License-Identifier: GPL-3.0-only
"""Catalogue vérifié de voix libres Piper TTS (GPLv3/CC) et Kokoro-ONNX v1.0 (Apache-2.0)."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
import sys
from .macos_voice import VOICE_ID, find_french_voice
from typing import Any

import httpx

PIPER_BASE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main"
KOKORO_BASE_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
KOKORO_MODEL_FILE = "kokoro-v1.0.int8.onnx"
KOKORO_VOICES_FILE = "voices-v1.0.bin"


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
    engine: str = "piper"
    kokoro_voice: str = ""
    lang: str = "fr-fr"

    @property
    def onnx_url(self) -> str:
        if self.engine == "macos":
            return ""
        if self.engine == "kokoro":
            return f"{KOKORO_BASE_URL}/{KOKORO_MODEL_FILE}"
        return f"{PIPER_BASE_URL}/{self.source_path}/{self.id}.onnx"

    @property
    def config_url(self) -> str:
        if self.engine == "macos":
            return ""
        if self.engine == "kokoro":
            return f"{KOKORO_BASE_URL}/{KOKORO_VOICES_FILE}"
        return f"{PIPER_BASE_URL}/{self.source_path}/{self.id}.onnx.json"

    def local_paths(self, models_dir: Path) -> tuple[Path, Path]:
        if self.engine == "kokoro":
            base = models_dir / "kokoro"
            return base / KOKORO_MODEL_FILE, base / KOKORO_VOICES_FILE
        base = models_dir / "piper"
        return base / f"{self.id}.onnx", base / f"{self.id}.onnx.json"

    def to_status_dict(self, models_dir: Path) -> dict[str, Any]:
        if self.engine == "macos":
            installed = find_french_voice() is not None
        else:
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

KOKORO_VOICES: dict[str, VoiceSpec] = {
    "kokoro:ff_siwis": VoiceSpec(
        id="kokoro:ff_siwis",
        label="Kokoro Siwis (FR · Ultra-naturelle)",
        gender="female",
        quality="high",
        license="Apache-2.0",
        source_path="kokoro-v1.0",
        size_mb=115,
        engine="kokoro",
        kokoro_voice="ff_siwis",
        lang="fr-fr",
        description="Synthèse vocale française ultra-naturelle Kokoro-ONNX v1.0 (CPU int8, 0 Mo VRAM).",
    ),
    "kokoro:af_heart": VoiceSpec(
        id="kokoro:af_heart",
        label="Kokoro Heart (EN · Ultra-naturelle)",
        gender="female",
        quality="high",
        license="Apache-2.0",
        source_path="kokoro-v1.0",
        size_mb=115,
        engine="kokoro",
        kokoro_voice="af_heart",
        lang="en-us",
        description="Voix anglaise expressive Kokoro-ONNX v1.0 (partage les poids déjà téléchargés).",
    ),
    "kokoro:am_michael": VoiceSpec(
        id="kokoro:am_michael",
        label="Kokoro Michael (EN · Homme)",
        gender="male",
        quality="high",
        license="Apache-2.0",
        source_path="kokoro-v1.0",
        size_mb=115,
        engine="kokoro",
        kokoro_voice="am_michael",
        lang="en-us",
        description="Voix masculine anglaise posée Kokoro-ONNX v1.0 (partage les poids déjà téléchargés).",
    ),
}

MACOS_VOICES = {VOICE_ID: VoiceSpec(
    id=VOICE_ID, label="Voix française macOS", gender="male", quality="system",
    license="Voix système Apple (non redistribuée)", source_path="", size_mb=0,
    engine="macos", description="Synthèse locale avec une voix française déjà installée, sans télécharger de modèle."
)} if sys.platform == "darwin" else {}

ALL_VOICES: dict[str, VoiceSpec] = {**FRENCH_PIPER_VOICES, **KOKORO_VOICES, **MACOS_VOICES}


def list_voices_with_status(models_dir: Path, include_kokoro: bool = False) -> list[dict[str, Any]]:
    source = ALL_VOICES if include_kokoro else FRENCH_PIPER_VOICES
    return [spec.to_status_dict(models_dir) for spec in source.values()]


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


def download_voice(voice_id: str, models_dir: Path, timeout: float = 240.0) -> dict[str, Any]:
    if voice_id not in ALL_VOICES:
        raise KeyError(f"Voix inconnue : {voice_id}")
    spec = ALL_VOICES[voice_id]
    if spec.engine == "macos":
        if not find_french_voice():
            raise RuntimeError("Installez une voix française dans les réglages macOS.")
        return spec.to_status_dict(models_dir)
    model_path, aux_path = spec.local_paths(models_dir)

    with httpx.Client(timeout=timeout) as client:
        if not aux_path.exists():
            _download_with_resume(client, spec.config_url, aux_path)
        if not (model_path.exists() and model_path.stat().st_size > 100_000):
            _download_with_resume(client, spec.onnx_url, model_path)

    return spec.to_status_dict(models_dir)
