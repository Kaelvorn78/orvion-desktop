# SPDX-License-Identifier: GPL-3.0-only
"""Traitement d'images et détection de présence / mouvement en mémoire (Pillow + NumPy)."""

from __future__ import annotations

import base64
import io
import threading
from typing import Any

import numpy as np
from PIL import Image, ImageOps


class MotionDetector:
    """Détecte les mouvements entre deux images successives sans jamais écrire sur disque."""

    def __init__(self, threshold: float = 0.045) -> None:
        self.threshold = float(threshold)
        self._prev_gray: np.ndarray | None = None
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._prev_gray = None

    def analyze(self, image_bytes: bytes) -> dict[str, Any]:
        if not image_bytes:
            raise ValueError("Image vide.")
        with Image.open(io.BytesIO(image_bytes)) as img:
            img = ImageOps.exif_transpose(img).convert("L").resize((160, 120))
            curr = np.asarray(img, dtype=np.float32) / 255.0

        with self._lock:
            if self._prev_gray is None or self._prev_gray.shape != curr.shape:
                self._prev_gray = curr
                return {
                    "score": 0.0,
                    "motion": False,
                    "brightness": round(float(curr.mean()), 3),
                    "initialized": True,
                }
            diff = np.abs(curr - self._prev_gray)
            self._prev_gray = curr

        score = float(diff.mean())
        return {
            "score": round(score, 4),
            "motion": score >= self.threshold,
            "brightness": round(float(curr.mean()), 3),
            "threshold": self.threshold,
        }


def prepare_vision_data_url(image_bytes: bytes, max_side: int = 768, quality: int = 82) -> str:
    """Redimensionne et réencode une image caméra en JPEG base64 sûr (data URI)."""
    if not image_bytes:
        raise ValueError("Image vide.")
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img).convert("RGB")
        img.thumbnail((max_side, max_side))
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=quality, optimize=True)
    b64 = base64.b64encode(out.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"
