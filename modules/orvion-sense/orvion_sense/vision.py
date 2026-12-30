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


def capture_screen_data_url(max_side: int = 1280, quality: int = 80) -> str:
    """Capture l'écran principal en RAM uniquement et retourne un JPEG data URI."""
    from PIL import ImageGrab

    img = ImageGrab.grab()
    img = img.convert("RGB")
    img.thumbnail((max_side, max_side))
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=quality, optimize=True)
    b64 = base64.b64encode(out.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def extract_video_keyframes_and_audio(video_bytes: bytes, max_frames: int = 6) -> dict[str, Any]:
    """Extrait durée, vignettes JPEG clés et piste audio 16 kHz mono d'une vidéo via PyAV (RAM)."""
    import wave

    import av

    if not video_bytes:
        raise ValueError("Vidéo vide.")

    bio = io.BytesIO(video_bytes)
    keyframes: list[dict[str, Any]] = []
    duration_sec = 0.0
    audio_wav_bytes = b""

    with av.open(bio, mode="r") as container:
        if container.duration is not None:
            duration_sec = round(float(container.duration) / float(av.time_base), 2)

        v_stream = next((s for s in container.streams if s.type == "video"), None)
        if v_stream is not None:
            total_frames = int(v_stream.frames or 0)
            step = max(1, total_frames // max(1, max_frames)) if total_frames > 0 else 45
            prev_small: np.ndarray | None = None
            idx = 0
            for frame in container.decode(v_stream):
                if len(keyframes) >= max_frames:
                    break
                if idx % step == 0 or prev_small is None:
                    pil_img = frame.to_image().convert("RGB")
                    small = np.asarray(pil_img.convert("L").resize((64, 36)), dtype=np.float32) / 255.0
                    is_distinct = prev_small is None or float(np.abs(small - prev_small).mean()) >= 0.035
                    if is_distinct:
                        prev_small = small
                        ts = round(float(frame.pts * v_stream.time_base), 1) if (frame.pts is not None and v_stream.time_base) else float(len(keyframes))
                        thumb = pil_img.copy()
                        thumb.thumbnail((640, 360))
                        buf = io.BytesIO()
                        thumb.save(buf, format="JPEG", quality=76, optimize=True)
                        keyframes.append({
                            "timestamp_sec": ts,
                            "data_url": f"data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}",
                        })
                idx += 1

        # Audio stream extraction (16 kHz mono int16 WAV)
        bio.seek(0)
        with av.open(bio, mode="r") as a_container:
            a_stream = next((s for s in a_container.streams if s.type == "audio"), None)
            if a_stream is not None:
                resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
                pcm_parts: list[bytes] = []
                for frame in a_container.decode(a_stream):
                    for resampled in resampler.resample(frame):
                        arr = resampled.to_ndarray()
                        pcm_parts.append(arr.astype(np.int16).tobytes())
                if pcm_parts:
                    wbuf = io.BytesIO()
                    with wave.open(wbuf, "wb") as wf:
                        wf.setnchannels(1)
                        wf.setsampwidth(2)
                        wf.setframerate(16000)
                        wf.writeframes(b"".join(pcm_parts))
                    audio_wav_bytes = wbuf.getvalue()

    return {
        "duration_sec": duration_sec,
        "keyframes": keyframes,
        "audio_wav_bytes": audio_wav_bytes,
    }
