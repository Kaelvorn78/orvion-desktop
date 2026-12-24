# SPDX-License-Identifier: GPL-3.0-only
"""Synthèse vocale locale hors-ligne via Piper TTS (GPL-3.0-or-later)."""

from __future__ import annotations

import inspect
import io
import threading
import time
import wave
from pathlib import Path
from typing import Any

from .voices import FRENCH_PIPER_VOICES


class TtsEngine:
    """Charge paresseusement un modèle ONNX Piper sur CPU et génère un WAV en mémoire."""

    def __init__(self, models_dir: Path) -> None:
        self.models_dir = models_dir
        self._voice: Any = None
        self._loaded_voice_id: str | None = None
        self._lock = threading.Lock()

    @property
    def loaded_voice_id(self) -> str | None:
        return self._loaded_voice_id

    def _ensure_loaded(self, voice_id: str) -> Any:
        if self._voice is not None and self._loaded_voice_id == voice_id:
            return self._voice

        if voice_id not in FRENCH_PIPER_VOICES:
            raise KeyError(f"Voix Piper inconnue : {voice_id}")
        spec = FRENCH_PIPER_VOICES[voice_id]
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

        t0 = time.perf_counter()
        buf = io.BytesIO()
        with self._lock:
            voice = self._ensure_loaded(voice_id)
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
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return buf.getvalue(), elapsed_ms
