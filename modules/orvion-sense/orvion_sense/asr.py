# SPDX-License-Identifier: GPL-3.0-only
"""Reconnaissance vocale locale via faster-whisper (MIT) + OpenAI Whisper (MIT)."""

from __future__ import annotations

import io
import re
import threading
import time
import unicodedata
from pathlib import Path
from typing import Any

import numpy as np

WHISPER_MODELS: dict[str, dict[str, Any]] = {
    "tiny": {"id": "tiny", "label": "Whisper Tiny (ultra-rapide)", "size_mb": 75, "license": "MIT"},
    "base": {"id": "base", "label": "Whisper Base (équilibré)", "size_mb": 145, "license": "MIT"},
    "small": {"id": "small", "label": "Whisper Small (précis FR)", "size_mb": 465, "license": "MIT"},
    "medium": {"id": "medium", "label": "Whisper Medium (haute précision)", "size_mb": 1500, "license": "MIT"},
    "large-v3-turbo": {"id": "large-v3-turbo", "label": "Whisper Large-v3-Turbo (max)", "size_mb": 1600, "license": "MIT"},
}

_DEFAULT_WAKE_ALIASES: dict[str, tuple[str, ...]] = {
    "orvion": (
        "orvion", "orion", "orbion", "orvian", "orvillon",
        "horvion", "orvions", "aurion", "orvyon", "orviyon",
    ),
}


def _strip_accents(text: str) -> str:
    norm = unicodedata.normalize("NFD", text or "")
    return "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")


def match_wake_word(transcript: str, wake_word: str = "orvion") -> tuple[bool, str]:
    """Détecte le mot d'activation (avec variantes phonétiques) et renvoie (trouvé, commande_restante)."""
    raw = (transcript or "").strip()
    if not raw:
        return False, ""
    target = _strip_accents(wake_word).lower().strip() or "orvion"
    variants = list(_DEFAULT_WAKE_ALIASES.get(target, (target,)))
    if target not in variants:
        variants.insert(0, target)

    norm_raw = _strip_accents(raw)
    pattern = r"\b(?:" + "|".join(re.escape(v) for v in variants) + r")\b[\s,.:;!?-]*"
    m = re.search(pattern, norm_raw, flags=re.IGNORECASE)
    if not m:
        return False, ""

    # Conserve la commande après le mot d'activation dans le texte original (avec accents)
    remainder = raw[m.end():].lstrip(" ,.:;!?-\t\n").strip()
    return True, remainder


def decode_audio_16k_mono(audio_bytes: bytes) -> np.ndarray:
    """Décode WAV/WebM/OGG/MP3 en mono 16 kHz float32 (compatible PyAV 12–19+)."""
    import av

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks: list[np.ndarray] = []
    with av.open(io.BytesIO(audio_bytes), mode="r") as container:
        audio_stream = next((s for s in container.streams if s.type == "audio"), None)
        if audio_stream is None:
            raise ValueError("Aucune piste audio trouvée dans le flux.")
        for frame in container.decode(audio_stream):
            for resampled in resampler.resample(frame):
                arr = resampled.to_ndarray()
                chunks.append(arr.reshape(-1))
        for resampled in resampler.resample(None):
            arr = resampled.to_ndarray()
            chunks.append(arr.reshape(-1))

    if not chunks:
        raise ValueError("Flux audio vide après décodage.")
    pcm = np.concatenate(chunks).astype(np.float32) / 32768.0
    return pcm


class AsrEngine:
    """Charge paresseusement faster-whisper sur CPU (int8) pour préserver la VRAM du LLM."""

    def __init__(self, model_name: str, device: str, compute_type: str, models_dir: Path) -> None:
        self.model_name = model_name
        self.device = device
        self.compute_type = compute_type
        self.models_dir = models_dir
        self._model: Any = None
        self._loaded_key: tuple[str, str, str] | None = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def reconfigure(self, model_name: str, device: str, compute_type: str) -> None:
        key = (model_name, device, compute_type)
        with self._lock:
            self.model_name = model_name
            self.device = device
            self.compute_type = compute_type
            if self._loaded_key != key:
                self._model = None
                self._loaded_key = None

    def _ensure_loaded(self, local_files_only: bool = False) -> Any:
        key = (self.model_name, self.device, self.compute_type)
        if self._model is not None and self._loaded_key == key:
            return self._model

        from faster_whisper import WhisperModel

        download_root = self.models_dir / "whisper"
        download_root.mkdir(parents=True, exist_ok=True)
        model = WhisperModel(
            self.model_name,
            device=self.device,
            compute_type=self.compute_type,
            download_root=str(download_root),
            local_files_only=local_files_only,
        )
        self._model = model
        self._loaded_key = key
        return model

    def transcribe_bytes(
        self,
        audio_bytes: bytes,
        language: str = "fr",
        local_files_only: bool = False,
    ) -> dict[str, Any]:
        if not audio_bytes:
            raise ValueError("Flux audio vide.")
        t0 = time.perf_counter()
        audio_16k = decode_audio_16k_mono(audio_bytes)
        with self._lock:
            model = self._ensure_loaded(local_files_only=local_files_only)
            segments, info = model.transcribe(
                audio_16k,
                language=language or None,
                vad_filter=True,
                beam_size=1,
            )
            text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {
            "text": text,
            "language": getattr(info, "language", language),
            "duration_sec": round(float(getattr(info, "duration", 0.0)), 2),
            "elapsed_ms": elapsed_ms,
        }
