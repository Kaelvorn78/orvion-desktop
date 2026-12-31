# SPDX-License-Identifier: GPL-3.0-only
"""Synthèse vocale locale hors-ligne : Piper TTS (GPLv3) & Kokoro-ONNX v1.0 (Apache-2.0, CPU)."""

from __future__ import annotations

import inspect
import io
import threading
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np

from .voices import ALL_VOICES
from .macos_voice import synthesize as synthesize_macos


def _pcm_float_to_wav_bytes(samples: Any, sample_rate: int) -> bytes:
    arr = np.asarray(samples, dtype=np.float32).flatten()
    arr = np.clip(arr, -1.0, 1.0)
    pcm = (arr * 32767.0).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(int(sample_rate))
        wav_file.writeframes(pcm.tobytes())
    return buf.getvalue()


class TtsEngine:
    """Charge paresseusement Piper TTS ou Kokoro-ONNX sur CPU (0 Mo VRAM) et génère un WAV en mémoire."""

    def __init__(self, models_dir: Path) -> None:
        self.models_dir = models_dir
        self._voice: Any = None
        self._loaded_voice_id: str | None = None
        self._kokoro: Any = None
        self._kokoro_model_path: str | None = None
        self._lock = threading.Lock()

    @property
    def loaded_voice_id(self) -> str | None:
        return self._loaded_voice_id

    def _ensure_piper_loaded(self, voice_id: str) -> Any:
        if self._voice is not None and self._loaded_voice_id == voice_id:
            return self._voice

        spec = ALL_VOICES[voice_id]
        onnx_path, cfg_path = spec.local_paths(self.models_dir)
        if not (onnx_path.exists() and cfg_path.exists()):
            raise FileNotFoundError(
                f"La voix '{voice_id}' n'est pas encore téléchargée. "
                f"Utilisez POST /api/voices/{voice_id}/download."
            )

        from piper import PiperVoice

        voice = PiperVoice.load(str(onnx_path), config_path=str(cfg_path))
        self._voice = voice
        self._loaded_voice_id = voice_id
        return voice

    def _ensure_kokoro_loaded(self, voice_id: str) -> Any:
        spec = ALL_VOICES[voice_id]
        model_path, voices_path = spec.local_paths(self.models_dir)
        if not (model_path.exists() and voices_path.exists()):
            raise FileNotFoundError(
                f"Les poids Kokoro-ONNX ne sont pas encore téléchargés ({model_path.name} / {voices_path.name}). "
                f"Utilisez POST /api/voices/{voice_id}/download."
            )

        key = str(model_path)
        if self._kokoro is not None and self._kokoro_model_path == key:
            self._loaded_voice_id = voice_id
            return self._kokoro

        try:
            from kokoro_onnx import Kokoro
        except ImportError as exc:
            raise RuntimeError(
                "Le paquet optionnel 'kokoro-onnx' n'est pas installé dans l'environnement Orvion Sense "
                "(uv pip install kokoro-onnx)."
            ) from exc

        kokoro = Kokoro(str(model_path), str(voices_path))
        self._kokoro = kokoro
        self._kokoro_model_path = key
        self._loaded_voice_id = voice_id
        return kokoro

    def synthesize_wav(
        self,
        text: str,
        voice_id: str,
        speaker_id: int | None = None,
        length_scale: float = 1.0,
    ) -> tuple[bytes, float]:
        clean = (text or "").strip()
        if not clean:
            raise ValueError("Texte vide pour la synthèse vocale.")
        if len(clean) > 2000:
            raise ValueError("Texte trop long (maximum 2000 caractères).")
        if voice_id not in ALL_VOICES:
            raise KeyError(f"Voix inconnue : {voice_id}")

        spec = ALL_VOICES[voice_id]
        t0 = time.perf_counter()

        with self._lock:
            if spec.engine == "macos":
                wav_bytes = synthesize_macos(clean, length_scale)
                self._loaded_voice_id = voice_id
            elif spec.engine == "kokoro":
                kokoro = self._ensure_kokoro_loaded(voice_id)
                speed = max(0.5, min(2.0, round(1.0 / max(0.5, min(2.0, float(length_scale))), 3)))
                samples, sr = kokoro.create(
                    clean,
                    voice=spec.kokoro_voice or "ff_siwis",
                    speed=speed,
                    lang=spec.lang or "fr-fr",
                )
                wav_bytes = _pcm_float_to_wav_bytes(samples, int(sr))
            else:
                buf = io.BytesIO()
                voice = self._ensure_piper_loaded(voice_id)
                with wave.open(buf, "wb") as wav_file:
                    sig = inspect.signature(voice.synthesize_wav)
                    if "syn_config" in sig.parameters:
                        from piper.config import SynthesisConfig

                        syn_cfg = SynthesisConfig(
                            speaker_id=speaker_id,
                            length_scale=max(0.5, min(2.0, float(length_scale))),
                        )
                        voice.synthesize_wav(clean, wav_file, syn_config=syn_cfg)
                    else:
                        voice.synthesize_wav(
                            clean,
                            wav_file,
                            speaker_id=speaker_id,
                            length_scale=max(0.5, min(2.0, float(length_scale))),
                        )
                wav_bytes = buf.getvalue()

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return wav_bytes, elapsed_ms
