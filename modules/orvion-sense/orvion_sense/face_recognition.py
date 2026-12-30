# SPDX-License-Identifier: GPL-3.0-only
"""Reconnaissance faciale 100 % locale (MediaPipe Face Landmarker 478 pts, Apache-2.0, CPU).
Ne stocke JAMAIS de photos brutes : uniquement des signatures géométriques anonymisées.
"""

from __future__ import annotations

import io
import json
import math
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from PIL import Image

FACE_MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
)
FACE_MODEL_FILENAME = "face_landmarker.task"

# Paires de points anatomiques canoniques MediaPipe Face Mesh (invariants échelle & translation)
_METRIC_PAIRS: list[tuple[int, int]] = [
    (33, 133),   # largeur oeil gauche
    (362, 263),  # largeur oeil droit
    (133, 362),  # espace inter-canthal
    (33, 1),     # coin oeil gauche -> bout du nez
    (263, 1),    # coin oeil droit -> bout du nez
    (168, 1),    # pont nasal -> bout du nez
    (129, 358),  # largeur ailes du nez
    (61, 291),   # largeur bouche
    (1, 13),     # nez -> lèvre supérieure
    (13, 14),    # ouverture bouche
    (1, 152),    # nez -> menton
    (10, 152),   # hauteur totale visage
    (234, 454),  # largeur pommettes / joues
    (58, 288),   # largeur mâchoire
    (70, 300),   # largeur sourcils
    (70, 159),   # sourcil gauche -> oeil gauche
    (300, 386),  # sourcil droit -> oeil droit
    (234, 152),  # tempe gauche -> menton
    (454, 152),  # tempe droite -> menton
    (10, 168),   # front -> pont nasal
    (33, 61),    # oeil gauche -> coin bouche gauche
    (263, 291),  # oeil droit -> coin bouche droit
    (234, 1),    # tempe gauche -> nez
    (454, 1),    # tempe droite -> nez
    (172, 397),  # largeur bas mâchoire
    (127, 356),  # largeur haut tempes
    (105, 334),  # milieu sourcils
    (168, 152),  # pont nasal -> menton
]


def _dist3d(a: dict[str, float], b: dict[str, float]) -> float:
    return math.sqrt(
        (float(a["x"]) - float(b["x"])) ** 2
        + (float(a["y"]) - float(b["y"])) ** 2
        + (float(a.get("z", 0.0)) - float(b.get("z", 0.0))) ** 2
    )


def compute_face_embedding(landmarks: list[dict[str, float]]) -> list[float]:
    """Calcule une signature géométrique 3D invariante à l'échelle et la translation."""
    if not landmarks or len(landmarks) < 460:
        raise ValueError("Maillage facial incomplet (460+ points requis).")
    base = _dist3d(landmarks[33], landmarks[263])  # distance inter-oculaire externe
    if base < 0.01:
        raise ValueError("Visage trop petit ou mal cadré.")
    return [round(_dist3d(landmarks[i], landmarks[j]) / base, 5) for i, j in _METRIC_PAIRS]


def face_similarity(emb_a: list[float], emb_b: list[float]) -> float:
    """Retourne un score de similarité borné dans [0, 1] (RMSE normalisé)."""
    if not emb_a or len(emb_a) != len(emb_b):
        return 0.0
    mse = sum((float(a) - float(b)) ** 2 for a, b in zip(emb_a, emb_b, strict=False)) / len(emb_a)
    rmse = math.sqrt(mse)
    return round(max(0.0, min(1.0, 1.0 - rmse / 0.14)), 4)


class FaceStore:
    """Stockage JSON local de profils faciaux (vecteurs anonymisés uniquement)."""

    def __init__(self, store_path: Path) -> None:
        self.store_path = store_path

    def _load(self) -> list[dict[str, Any]]:
        if not self.store_path.exists():
            return []
        try:
            raw = json.loads(self.store_path.read_text(encoding="utf-8"))
            return raw.get("faces", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
        except Exception:
            return []

    def _save(self, items: list[dict[str, Any]]) -> None:
        self.store_path.parent.mkdir(parents=True, exist_ok=True)
        self.store_path.write_text(json.dumps({"faces": items[:30]}, indent=2, ensure_ascii=False), encoding="utf-8")

    def list_profiles(self) -> list[dict[str, Any]]:
        return [
            {
                "id": str(item.get("id", "")),
                "name": str(item.get("name", "")),
                "workspace_id": str(item.get("workspace_id", "")),
                "created_at": str(item.get("created_at", "")),
                "samples": len(item.get("embeddings") or []),
            }
            for item in self._load()
        ]

    def enroll(self, name: str, embedding: list[float], workspace_id: str = "") -> dict[str, Any]:
        clean_name = (name or "").strip()[:48]
        if not clean_name:
            raise ValueError("Nom du visage vide.")
        items = self._load()
        existing = next((x for x in items if str(x.get("name", "")).lower() == clean_name.lower()), None)
        if existing is not None:
            embs = list(existing.get("embeddings") or [])
            embs.append(embedding)
            existing["embeddings"] = embs[-5:]
            if workspace_id:
                existing["workspace_id"] = workspace_id
            record = existing
        else:
            record = {
                "id": str(uuid.uuid4()),
                "name": clean_name,
                "workspace_id": (workspace_id or "").strip()[:32],
                "embeddings": [embedding],
                "created_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            }
            items.append(record)
        self._save(items)
        return {
            "id": record["id"],
            "name": record["name"],
            "workspace_id": record.get("workspace_id", ""),
            "samples": len(record["embeddings"]),
        }

    def identify(self, embedding: list[float], threshold: float = 0.78) -> dict[str, Any]:
        items = self._load()
        best: dict[str, Any] | None = None
        best_score = 0.0
        for item in items:
            embs = item.get("embeddings") or []
            if not embs:
                continue
            score = max(face_similarity(embedding, e) for e in embs)
            if score > best_score:
                best_score = score
                best = item
        matched = best is not None and best_score >= float(threshold)
        return {
            "matched": matched,
            "score": round(best_score, 4),
            "threshold": float(threshold),
            "profile": (
                {
                    "id": str(best.get("id", "")),
                    "name": str(best.get("name", "")),
                    "workspace_id": str(best.get("workspace_id", "")),
                }
                if matched and best is not None
                else None
            ),
        }

    def delete(self, face_id: str) -> bool:
        items = self._load()
        next_items = [x for x in items if str(x.get("id", "")) != str(face_id)]
        if len(next_items) == len(items):
            return False
        self._save(next_items)
        return True


class MediaPipeFaceEngine:
    """Wrapper paresseux autour de MediaPipe FaceLandmarker (CPU, 0 Mo VRAM, 478 points 3D)."""

    def __init__(self, models_dir: Path) -> None:
        self.models_dir = models_dir
        self._landmarker: Any = None
        self._lock = threading.Lock()

    @property
    def model_path(self) -> Path:
        return self.models_dir / "mediapipe" / FACE_MODEL_FILENAME

    def mediapipe_installed(self) -> bool:
        try:
            import mediapipe  # noqa: F401
            return True
        except ImportError:
            return False

    def status(self) -> dict[str, Any]:
        mp_ok = self.mediapipe_installed()
        model_ok = self.model_path.exists() and self.model_path.stat().st_size > 1_000_000
        return {
            "mediapipe_installed": mp_ok,
            "model_installed": model_ok,
            "model_path": str(self.model_path),
            "ready": mp_ok and model_ok,
        }

    def download_model(self, timeout: float = 180.0) -> dict[str, Any]:
        target = self.model_path
        target.parent.mkdir(parents=True, exist_ok=True)
        part = target.with_suffix(".task.part")
        existing = part.stat().st_size if part.exists() else 0
        headers = {"Range": f"bytes={existing}-"} if existing > 0 else {}
        with httpx.Client(timeout=timeout) as client:
            with client.stream("GET", FACE_MODEL_URL, headers=headers, follow_redirects=True) as resp:
                if resp.status_code == 416 and existing > 0:
                    part.replace(target)
                else:
                    resp.raise_for_status()
                    mode = "ab" if (resp.status_code == 206 and existing > 0) else "wb"
                    with part.open(mode) as fh:
                        for chunk in resp.iter_bytes(chunk_size=131_072):
                            if chunk:
                                fh.write(chunk)
                    part.replace(target)
        return self.status()

    def _ensure_loaded(self) -> Any:
        if self._landmarker is not None:
            return self._landmarker
        if not self.mediapipe_installed():
            raise RuntimeError("Le paquet optionnel 'mediapipe' n'est pas installé.")
        if not self.model_path.exists():
            raise FileNotFoundError(
                "Le modèle 'face_landmarker.task' n'est pas encore téléchargé (POST /api/faces/download)."
            )
        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision as mp_vision

        opts = mp_vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(self.model_path)),
            running_mode=mp_vision.RunningMode.IMAGE,
            num_faces=1,
            min_face_detection_confidence=0.55,
            min_face_presence_confidence=0.55,
        )
        self._landmarker = mp_vision.FaceLandmarker.create_from_options(opts)
        return self._landmarker

    def detect_embedding(self, image_bytes: bytes) -> list[float] | None:
        import mediapipe as mp

        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        rgb = np.asarray(img, dtype=np.uint8)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        with self._lock:
            detector = self._ensure_loaded()
            result = detector.detect(mp_image)
        if not result.face_landmarks:
            return None
        pts = [
            {"x": float(p.x), "y": float(p.y), "z": float(p.z)}
            for p in result.face_landmarks[0]
        ]
        return compute_face_embedding(pts)
