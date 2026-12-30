# SPDX-License-Identifier: GPL-3.0-only
"""Suivi de main 21 points 3D (MediaPipe Hand Landmarker, Apache-2.0, CPU) & moteur « Minority Report »."""

from __future__ import annotations

import io
import math
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from PIL import Image

HAND_MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
)
HAND_MODEL_FILENAME = "hand_landmarker.task"

# Connexions anatomiques des 21 points MediaPipe (pour le rendu HUD holographique)
HAND_CONNECTIONS: list[list[int]] = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
]

GESTURE_CHEATSHEET: list[dict[str, str]] = [
    {"gesture": "☝ Index seul", "action": "Déplacer le curseur (air mouse)"},
    {"gesture": "🤏 Pincement court (pouce+index)", "action": "Clic gauche"},
    {"gesture": "🤏 Pincement maintenu + bouger", "action": "Attraper & glisser (drag & drop)"},
    {"gesture": "👌 Pouce + majeur", "action": "Clic droit"},
    {"gesture": "✌ 2 doigts (index+majeur) haut/bas", "action": "Défiler la page"},
    {"gesture": "🤟 3 doigts maintenus", "action": "Vue des tâches (Win+Tab)"},
    {"gesture": "✊ Poing + lancer G/D/H/B", "action": "Ancrer / agrandir / réduire fenêtre"},
    {"gesture": "✋ Paume balayer G/D", "action": "Bureau virtuel suiv. / préc."},
    {"gesture": "✋ Paume maintenue", "action": "Lecture / Pause média"},
    {"gesture": "🤏🤏 2 mains pincées écarter/rapprocher", "action": "Zoom avant / arrière"},
    {"gesture": "✋✋ 2 paumes écarter", "action": "Afficher le bureau (Win+D)"},
]


def _dist2d(a: dict[str, float], b: dict[str, float]) -> float:
    return math.hypot(a["x"] - b["x"], a["y"] - b["y"])


def _finger_extended(lm: list[dict[str, float]], tip_idx: int, pip_idx: int, wrist_idx: int = 0) -> bool:
    return _dist2d(lm[tip_idx], lm[wrist_idx]) > _dist2d(lm[pip_idx], lm[wrist_idx]) * 1.12


def classify_hand_pose(landmarks: list[dict[str, float]]) -> dict[str, Any]:
    """Classifie géométriquement une main à 21 points normalisés (zéro dépendance externe)."""
    if not landmarks or len(landmarks) < 21:
        return {"pose": "unknown", "fingers": {}, "cursor": {"x": 0.5, "y": 0.5}, "palm": {"x": 0.5, "y": 0.5}}

    palm_scale = max(0.05, _dist2d(landmarks[0], landmarks[9]))
    index_pinch_d = _dist2d(landmarks[4], landmarks[8]) / palm_scale
    middle_pinch_d = _dist2d(landmarks[4], landmarks[12]) / palm_scale

    fingers = {
        "index": _finger_extended(landmarks, 8, 6),
        "middle": _finger_extended(landmarks, 12, 10),
        "ring": _finger_extended(landmarks, 16, 14),
        "pinky": _finger_extended(landmarks, 20, 18),
    }
    ext_count = sum(1 for v in fingers.values() if v)
    palm_cx = (landmarks[0]["x"] + landmarks[5]["x"] + landmarks[9]["x"] + landmarks[17]["x"]) / 4.0
    palm_cy = (landmarks[0]["y"] + landmarks[5]["y"] + landmarks[9]["y"] + landmarks[17]["y"]) / 4.0

    # Priorité : distinguer poing fermé (évite faux pincement si pouce proche de l'index replié)
    if ext_count == 0 and index_pinch_d > 0.16:
        pose = "fist"
    elif index_pinch_d < 0.42:
        pose = "pinch"
    elif middle_pinch_d < 0.40 and not fingers["ring"] and not fingers["pinky"]:
        pose = "right_pinch"
    elif fingers["index"] and not fingers["middle"] and not fingers["ring"] and not fingers["pinky"]:
        pose = "point"
    elif fingers["index"] and fingers["middle"] and not fingers["ring"] and not fingers["pinky"]:
        pose = "scroll"
    elif fingers["index"] and fingers["middle"] and fingers["ring"] and not fingers["pinky"]:
        pose = "task_view"
    elif ext_count == 0:
        pose = "fist"
    elif ext_count >= 4:
        pose = "open_palm"
    else:
        pose = "other"

    return {
        "pose": pose,
        "fingers": fingers,
        "index_pinch_dist": round(index_pinch_d, 3),
        "middle_pinch_dist": round(middle_pinch_d, 3),
        "cursor": {"x": landmarks[8]["x"], "y": landmarks[8]["y"]},
        "palm": {"x": palm_cx, "y": palm_cy},
    }


def _map_active_box(val: float, low: float = 0.14, high: float = 0.86) -> float:
    return max(0.0, min(1.0, (val - low) / max(0.05, high - low)))


class MinorityGestureController:
    """Machine à états temps réel transformant 1 ou 2 mains 21 points en curseur & actions Windows."""

    def __init__(self) -> None:
        self._smooth_x: float | None = None
        self._smooth_y: float | None = None
        self._pinch_start_at: float | None = None
        self._dragging: bool = False
        self._scroll_last_y: float | None = None
        self._task_view_start: float | None = None
        self._palm_hold_start: float | None = None
        self._palm_hist: deque[tuple[float, float, float]] = deque(maxlen=16)
        self._fist_hist: deque[tuple[float, float, float]] = deque(maxlen=16)
        self._two_pinch_prev_dist: float | None = None
        self._two_palm_prev_dist: float | None = None
        self._cooldowns: dict[str, float] = {}
        self._last_seen_at: float = 0.0

    def _ready(self, key: str, now: float, cooldown_sec: float) -> bool:
        if now - self._cooldowns.get(key, 0.0) >= cooldown_sec:
            self._cooldowns[key] = now
            return True
        return False

    def reset(self) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []
        if self._dragging:
            events.append({"type": "drag_end"})
        self._dragging = False
        self._pinch_start_at = None
        self._scroll_last_y = None
        self._task_view_start = None
        self._palm_hold_start = None
        self._palm_hist.clear()
        self._fist_hist.clear()
        self._two_pinch_prev_dist = None
        self._two_palm_prev_dist = None
        return events

    @property
    def dragging(self) -> bool:
        return self._dragging

    def update(
        self,
        hands: list[dict[str, Any]],
        mode: str = "full",
        now: float | None = None,
    ) -> dict[str, Any]:
        ts = time.monotonic() if now is None else float(now)
        full_mode = mode != "windows_only"
        events: list[dict[str, Any]] = []
        actions: list[dict[str, str]] = []
        hud_label = ""

        # Main perdue → relâcher immédiatement tout glisser-déposer !
        if not hands:
            if ts - self._last_seen_at > 0.28:
                events.extend(self.reset())
            return {"events": events, "actions": actions, "hud_label": hud_label, "dragging": self._dragging}

        self._last_seen_at = ts

        # --- Gestes à 2 mains (prioritaires) ---
        if len(hands) >= 2:
            h0, h1 = hands[0], hands[1]
            p0, p1 = h0["pose"], h1["pose"]
            d_palms = math.hypot(h0["palm"]["x"] - h1["palm"]["x"], h0["palm"]["y"] - h1["palm"]["y"])

            if p0 == "pinch" and p1 == "pinch":
                # Annuler le drag 1 main pendant le zoom 2 mains
                if self._dragging:
                    events.append({"type": "drag_end"})
                    self._dragging = False
                if self._two_pinch_prev_dist is not None:
                    dd = d_palms - self._two_pinch_prev_dist
                    if abs(dd) >= 0.028:
                        dy = int(max(-180, min(180, dd * 1800)))
                        if full_mode:
                            events.append({"type": "zoom_wheel", "dy": dy})
                        else:
                            actions.append({"action": "zoom_in" if dd > 0 else "zoom_out", "label": "Zoom +" if dd > 0 else "Zoom −"})
                        hud_label = "Zoom avant" if dd > 0 else "Zoom arrière"
                self._two_pinch_prev_dist = d_palms
                self._two_palm_prev_dist = None
                return {"events": events, "actions": actions, "hud_label": hud_label or "Zoom 2 mains", "dragging": False}

            self._two_pinch_prev_dist = None
            if p0 == "open_palm" and p1 == "open_palm":
                if self._two_palm_prev_dist is not None and (d_palms - self._two_palm_prev_dist) >= 0.14:
                    if self._ready("show_desktop", ts, 1.8):
                        actions.append({"action": "show_desktop", "label": "2 paumes → Afficher bureau"})
                        hud_label = "Afficher le bureau"
                        self._two_palm_prev_dist = None
                        return {"events": events, "actions": actions, "hud_label": hud_label, "dragging": self._dragging}
                self._two_palm_prev_dist = d_palms
            else:
                self._two_palm_prev_dist = None
        else:
            self._two_pinch_prev_dist = None
            self._two_palm_prev_dist = None

        # --- Gestes à 1 main (main principale) ---
        h = hands[0]
        pose = h["pose"]
        palm = h["palm"]
        cursor = h["cursor"]

        # Pincement pouce + index -> clic court ou glisser-déposer maintenu
        if pose == "pinch":
            self._scroll_last_y = None
            self._task_view_start = None
            self._palm_hold_start = None
            if full_mode:
                nx = _map_active_box(cursor["x"])
                ny = _map_active_box(cursor["y"], 0.14, 0.82)
                self._apply_smooth_move(nx, ny, events)
                if self._pinch_start_at is None:
                    self._pinch_start_at = ts
                    hud_label = "Pincement…"
                elif not self._dragging and (ts - self._pinch_start_at) >= 0.30:
                    self._dragging = True
                    events.append({"type": "drag_start"})
                    hud_label = "Attraper / Glisser"
                elif self._dragging:
                    hud_label = "Glisser actif"
            return {"events": events, "actions": actions, "hud_label": hud_label, "dragging": self._dragging}

        # Sortie du pincement
        if self._pinch_start_at is not None:
            held = ts - self._pinch_start_at
            self._pinch_start_at = None
            if self._dragging:
                events.append({"type": "drag_end"})
                self._dragging = False
                hud_label = "Relâché"
            elif full_mode and held < 0.30 and self._ready("left_click", ts, 0.25):
                events.append({"type": "left_click"})
                hud_label = "Clic gauche"

        # Clic droit (pouce + majeur)
        if pose == "right_pinch" and full_mode and self._ready("right_click", ts, 0.70):
            events.append({"type": "right_click"})
            hud_label = "Clic droit"

        # Air mouse fluide (index seul)
        if pose == "point" and full_mode:
            nx = _map_active_box(cursor["x"])
            ny = _map_active_box(cursor["y"], 0.14, 0.82)
            self._apply_smooth_move(nx, ny, events)
            hud_label = hud_label or "Curseur"

        # Défilement vertical (2 doigts)
        if pose == "scroll" and full_mode:
            if self._scroll_last_y is not None:
                dy_norm = self._scroll_last_y - palm["y"]
                if abs(dy_norm) >= 0.012:
                    wheel = int(max(-240, min(240, dy_norm * 2400)))
                    events.append({"type": "scroll", "dy": wheel})
                    hud_label = "Défilement ↑" if wheel > 0 else "Défilement ↓"
            self._scroll_last_y = palm["y"]
        else:
            self._scroll_last_y = None

        # 3 doigts maintenus -> Vue des tâches (Win+Tab)
        if pose == "task_view":
            if self._task_view_start is None:
                self._task_view_start = ts
            elif (ts - self._task_view_start) >= 0.42 and self._ready("task_view", ts, 1.5):
                actions.append({"action": "task_view", "label": "3 doigts → Vue des tâches"})
                hud_label = "Vue des tâches"
                self._task_view_start = None
        else:
            self._task_view_start = None

        # Poing + lancer directionnel -> Ancrer / Agrandir / Réduire fenêtre
        if pose == "fist":
            self._fist_hist.append((ts, palm["x"], palm["y"]))
            while self._fist_hist and ts - self._fist_hist[0][0] > 0.45:
                self._fist_hist.popleft()
            if len(self._fist_hist) >= 3:
                t0, x0, y0 = self._fist_hist[0]
                t1, x1, y1 = self._fist_hist[-1]
                dx, dy = x1 - x0, y1 - y0
                if (t1 - t0) >= 0.08:
                    if abs(dx) >= 0.16 and abs(dx) > abs(dy) * 1.4 and self._ready("snap", ts, 1.2):
                        act = "snap_right" if dx > 0 else "snap_left"
                        lbl = "Ancrer à droite" if dx > 0 else "Ancrer à gauche"
                        actions.append({"action": act, "label": lbl})
                        hud_label = lbl
                        self._fist_hist.clear()
                    elif abs(dy) >= 0.14 and abs(dy) > abs(dx) * 1.4 and self._ready("snap", ts, 1.2):
                        act = "window_maximize" if dy < 0 else "window_minimize"
                        lbl = "Agrandir fenêtre" if dy < 0 else "Réduire fenêtre"
                        actions.append({"action": act, "label": lbl})
                        hud_label = lbl
                        self._fist_hist.clear()
        else:
            self._fist_hist.clear()

        # Paume ouverte -> balayage G/D bureau virtuel OU maintien lecture/pause
        if pose == "open_palm":
            self._palm_hist.append((ts, palm["x"], palm["y"]))
            while self._palm_hist and ts - self._palm_hist[0][0] > 0.48:
                self._palm_hist.popleft()
            swiped = False
            if len(self._palm_hist) >= 3:
                t0, x0, y0 = self._palm_hist[0]
                t1, x1, y1 = self._palm_hist[-1]
                dx, dy = x1 - x0, y1 - y0
                if (t1 - t0) >= 0.10 and abs(dx) >= 0.22 and abs(dx) > abs(dy) * 1.5 and self._ready("desktop_swipe", ts, 1.3):
                    act = "desktop_next" if dx > 0 else "desktop_prev"
                    lbl = "Bureau suivant" if dx > 0 else "Bureau précédent"
                    actions.append({"action": act, "label": lbl})
                    hud_label = lbl
                    self._palm_hist.clear()
                    self._palm_hold_start = None
                    swiped = True
            if not swiped:
                if self._palm_hold_start is None:
                    self._palm_hold_start = ts
                elif (ts - self._palm_hold_start) >= 0.90 and self._ready("palm_hold", ts, 1.6):
                    actions.append({"action": "media_play_pause", "label": "Paume → Lecture / Pause"})
                    hud_label = "Lecture / Pause"
                    self._palm_hold_start = None
        else:
            self._palm_hist.clear()
            self._palm_hold_start = None

        return {"events": events, "actions": actions, "hud_label": hud_label, "dragging": self._dragging}

    def _apply_smooth_move(self, nx: float, ny: float, events: list[dict[str, Any]]) -> None:
        if self._smooth_x is None or self._smooth_y is None:
            self._smooth_x, self._smooth_y = nx, ny
        else:
            dist = math.hypot(nx - self._smooth_x, ny - self._smooth_y)
            # Lissage adaptatif : très stable à l'arrêt, réactif en mouvement rapide
            alpha = 0.22 if dist < 0.018 else (0.55 if dist > 0.09 else 0.36)
            self._smooth_x += (nx - self._smooth_x) * alpha
            self._smooth_y += (ny - self._smooth_y) * alpha
        events.append({"type": "move", "x": self._smooth_x, "y": self._smooth_y})


class MediaPipeHandEngine:
    """Wrapper paresseux autour de MediaPipe Tasks HandLandmarker (CPU, 0 Mo VRAM, 2 mains)."""

    def __init__(self, models_dir: Path) -> None:
        self.models_dir = models_dir
        self._landmarker: Any = None
        self._lock = threading.Lock()

    @property
    def model_path(self) -> Path:
        return self.models_dir / "mediapipe" / HAND_MODEL_FILENAME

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
            with client.stream("GET", HAND_MODEL_URL, headers=headers, follow_redirects=True) as resp:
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
            raise RuntimeError(
                "Le paquet optionnel 'mediapipe' n'est pas installé. Cliquez sur « Installer MediaPipe »."
            )
        if not self.model_path.exists():
            raise FileNotFoundError(
                "Le modèle 'hand_landmarker.task' n'est pas encore téléchargé (POST /api/gestures/download)."
            )
        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision as mp_vision

        opts = mp_vision.HandLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(self.model_path)),
            running_mode=mp_vision.RunningMode.IMAGE,
            num_hands=2,
            min_hand_detection_confidence=0.55,
            min_hand_presence_confidence=0.55,
            min_tracking_confidence=0.55,
        )
        self._landmarker = mp_vision.HandLandmarker.create_from_options(opts)
        return self._landmarker

    def detect_jpeg(self, image_bytes: bytes) -> list[dict[str, Any]]:
        import mediapipe as mp

        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        # Miroir horizontal (vue selfie naturelle alignée avec l'écran)
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
        rgb = np.asarray(img, dtype=np.uint8)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

        with self._lock:
            detector = self._ensure_loaded()
            result = detector.detect(mp_image)

        hands_out: list[dict[str, Any]] = []
        raw_hands = result.hand_landmarks or []
        raw_handed = result.handedness or []
        for idx, lm_list in enumerate(raw_hands):
            pts = [{"x": round(float(p.x), 4), "y": round(float(p.y), 4), "z": round(float(p.z), 4)} for p in lm_list]
            cls = classify_hand_pose(pts)
            handed_label = ""
            if idx < len(raw_handed) and raw_handed[idx]:
                handed_label = str(raw_handed[idx][0].category_name or "")
            hands_out.append({
                "handedness": handed_label,
                "landmarks": pts,
                **cls,
            })
        return hands_out
