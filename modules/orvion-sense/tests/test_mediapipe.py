# SPDX-License-Identifier: GPL-3.0-only
"""Exercise the actual optional API without a camera or a model download."""

import io
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def test_mediapipe_image_and_landmarker_options(tmp_path):
    mp = pytest.importorskip("mediapipe")
    from mediapipe.tasks.python import vision
    from orvion_sense.hand_tracker import MediaPipeHandEngine
    from orvion_sense.face_recognition import MediaPipeFaceEngine

    stream = io.BytesIO()
    Image.new("RGB", (16, 16)).save(stream, "JPEG")
    for engine, detector, method, result, expected in (
        (MediaPipeHandEngine(tmp_path), vision.HandLandmarker, "detect_jpeg",
         SimpleNamespace(hand_landmarks=[], handedness=[]), []),
        (MediaPipeFaceEngine(tmp_path), vision.FaceLandmarker, "detect_embedding",
         SimpleNamespace(face_landmarks=[]), None),
    ):
        engine.model_path.parent.mkdir(parents=True, exist_ok=True)
        engine.model_path.touch()
        with patch.object(detector, "create_from_options") as create:
            create.return_value.detect.return_value = result
            assert getattr(engine, method)(stream.getvalue()) == expected
            options = create.call_args.args[0]
            assert options.running_mode == vision.RunningMode.IMAGE
            image = create.return_value.detect.call_args.args[0]
            assert isinstance(image, mp.Image)
            assert image.width == image.height == 16
