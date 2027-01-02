# SPDX-License-Identifier: GPL-3.0-only
"""Tests unitaires pour Orvion Sense (sans télécharger de modèles lourds)."""

from __future__ import annotations

import io
import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from orvion_sense.config import SenseConfig, load_config, save_config
from orvion_sense.vision import MotionDetector, prepare_vision_data_url
from orvion_sense.voices import FRENCH_PIPER_VOICES, list_voices_with_status


def _make_png(color: tuple[int, int, int]) -> bytes:
    img = Image.new("RGB", (64, 48), color=color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_config_forces_localhost(tmp_path: Path) -> None:
    cfg_file = tmp_path / "config.toml"
    cfg = SenseConfig(host="0.0.0.0", port=8791, llm_api_key="secret-demo")
    save_config(cfg, cfg_file)
    loaded = load_config(cfg_file)
    assert loaded.host == "127.0.0.1"
    assert loaded.port == 8791
    public = loaded.to_public_dict()
    assert "llm_api_key" not in public
    assert public["llm_api_key_configured"] is True


def test_voice_catalog_all_free_licenses(tmp_path: Path) -> None:
    voices = list_voices_with_status(tmp_path)
    assert len(voices) == len(FRENCH_PIPER_VOICES) == 4
    for v in voices:
        assert "noncommercial" not in v["license"].lower()
        assert "nc" not in v["license"].lower().split()
        assert v["installed"] is False


def test_motion_detector_and_vision_prep() -> None:
    det = MotionDetector(threshold=0.05)
    black = _make_png((0, 0, 0))
    white = _make_png((255, 255, 255))

    first = det.analyze(black)
    assert first["motion"] is False
    assert first["initialized"] is True

    same = det.analyze(black)
    assert same["motion"] is False
    assert same["score"] == 0.0

    moved = det.analyze(white)
    assert moved["motion"] is True
    assert moved["score"] > 0.9

    data_url = prepare_vision_data_url(white, max_side=32)
    assert data_url.startswith("data:image/jpeg;base64,")


def test_fastapi_endpoints_and_host_guard(tmp_path: Path) -> None:
    os.environ["ORVION_SENSE_MODELS_DIR"] = str(tmp_path / "models")
    from orvion_sense.server import app

    client = TestClient(app)

    r_health = client.get("/health")
    assert r_health.status_code == 200
    body = r_health.json()
    assert body["ok"] is True
    assert body["service"] == "orvion-sense"
    assert body["license"] == "GPL-3.0-only"

    r_voices = client.get("/api/voices")
    assert r_voices.status_code == 200
    assert len(r_voices.json()["voices"]) == 4

    r_motion = client.post(
        "/api/vision/motion",
        files={"image": ("f.png", _make_png((10, 10, 10)), "image/png")},
    )
    assert r_motion.status_code == 200
    assert r_motion.json()["ok"] is True

    r_evil = client.get("/health", headers={"host": "evil.example.com"})
    assert r_evil.status_code == 403

    r_mirror = client.get("/")
    assert r_mirror.status_code == 200
    assert "Orvion Sense" in r_mirror.text


def test_tts_missing_voice_returns_409(tmp_path: Path) -> None:
    from orvion_sense import server

    server.models_path = tmp_path
    server.tts_engine.models_dir = tmp_path
    client = TestClient(server.app)
    resp = client.post("/api/tts", json={"text": "Bonjour Orvion", "voice": "fr_FR-siwis-medium"})
    assert resp.status_code == 409


def test_web_search_trigger_and_offline_guard() -> None:
    from orvion_sense import server
    from orvion_sense.search import format_search_context, should_trigger_web_search

    assert should_trigger_web_search("Cherche les dernières actualités sur Python") is True
    assert should_trigger_web_search("Quelle est la météo aujourd'hui ?") is True
    assert should_trigger_web_search("Explique-moi une boucle for") is False

    ctx = format_search_context(
        "test",
        [{"title": "Exemple", "url": "https://example.com", "snippet": "Extrait factuel"}],
    )
    assert "<web_results>" in ctx
    assert "https://example.com" in ctx

    prev = server.cfg.offline_strict
    try:
        server.cfg.offline_strict = True
        client = TestClient(server.app)
        resp = client.post("/api/search", json={"query": "python"})
        assert resp.status_code == 403
    finally:
        server.cfg.offline_strict = prev


def test_whisper_catalog_wake_word_and_sentence_split() -> None:
    from orvion_sense import server
    from orvion_sense.asr import WHISPER_MODELS, match_wake_word
    from orvion_sense.llm import pop_complete_sentences

    assert {"tiny", "base", "small", "medium", "large-v3-turbo"} <= set(WHISPER_MODELS.keys())

    ok, cmd = match_wake_word("Orvion, quelle heure est-il ?", "orvion")
    assert ok is True
    assert cmd == "quelle heure est-il ?"

    ok_alias, cmd_alias = match_wake_word("Salut Orion donne moi la météo", "orvion")
    assert ok_alias is True
    assert "météo" in cmd_alias

    ok_alone, cmd_alone = match_wake_word("Orvion.", "orvion")
    assert ok_alone is True
    assert cmd_alone == ""

    nope, _ = match_wake_word("Bonjour tout le monde", "orvion")
    assert nope is False

    ready, tail = pop_complete_sentences(
        "Bonjour, je suis Orvion Sense. Voici une deuxième phrase complète ! En cours"
    )
    assert len(ready) == 2
    assert ready[0].startswith("Bonjour")
    assert tail == "En cours"

    client = TestClient(server.app)
    r_models = client.get("/api/asr/models")
    assert r_models.status_code == 200
    assert len(r_models.json()["models"]) >= 5

    r_bad = client.post("/api/config", json={"asr_model": "modele-inexistant"})
    assert r_bad.status_code == 400


def test_shared_memory_and_rag_knowledge(tmp_path: Path) -> None:
    import json

    from orvion_sense import server
    from orvion_sense.knowledge import format_rag_context, load_memory_context, search_rag

    mem_file = tmp_path / "memory.json"
    mem_file.write_text(
        json.dumps({
            "enabled": True,
            "items": [{"id": "1", "category": "preference", "text": "Réponds toujours brièvement."}],
        }),
        encoding="utf-8",
    )
    mem_ctx = load_memory_context(tmp_path)
    assert "<user_memory>" in mem_ctx
    assert "brièvement" in mem_ctx

    rag_file = tmp_path / "rag_index.json"
    rag_file.write_text(
        json.dumps({
            "version": 1,
            "docs": [{"id": "d1", "name": "notes.md"}],
            "chunks": [
                {
                    "id": "d1:0",
                    "docId": "d1",
                    "docName": "notes.md",
                    "index": 0,
                    "text": "La sauvegarde locale d'Orvion utilise le port 8790 pour Orvion Sense.",
                    "tokens": ["sauvegarde", "locale", "orvion", "utilise", "port", "8790", "sense"],
                }
            ],
        }),
        encoding="utf-8",
    )
    hits = search_rag("quel port utilise orvion sense", tmp_path, top_k=3)
    assert len(hits) == 1
    assert hits[0]["doc_name"] == "notes.md"
    assert "<local_documents>" in format_rag_context(hits)

    os.environ["ORVION_DATA_DIR"] = str(tmp_path)
    try:
        client = TestClient(server.app)
        st = client.get("/api/knowledge/status")
        assert st.status_code == 200
        body = st.json()
        assert body["memory_items"] == 1
        assert body["rag_docs"] == 1
        assert body["rag_chunks"] == 1
    finally:
        os.environ.pop("ORVION_DATA_DIR", None)


def test_windows_voice_control_and_whitelist() -> None:
    import pytest

    from orvion_sense import server
    from orvion_sense.windows_control import execute_action, parse_voice_command

    assert parse_voice_command("Monte le volume s'il te plaît")["action"] == "volume_up"
    assert parse_voice_command("Turn down volume")["action"] == "volume_down"
    assert parse_voice_command("Piste suivante")["action"] == "media_next"
    assert parse_voice_command("Pause")["action"] == "media_play_pause"
    assert parse_voice_command("Regarde mon écran et explique")["action"] == "screen_vision"
    assert parse_voice_command("Active le mode veille")["action"] == "standby_on"
    assert parse_voice_command("Quitte la veille")["action"] == "standby_off"
    assert parse_voice_command("Verrouille mon PC")["action"] == "lock_screen"
    assert parse_voice_command("Ouvre la calculatrice") == {"action": "open_app", "arg": "calc"}
    assert parse_voice_command("Explique-moi une boucle for") is None

    with pytest.raises(ValueError):
        execute_action("rm_rf_shell", dry_run=True)

    with pytest.raises(ValueError):
        execute_action("open_app", arg="evil_script.exe", dry_run=True)

    os.environ["ORVION_CONTROL_DRY_RUN"] = "1"
    try:
        client = TestClient(server.app)

        r_list = client.get("/api/control/actions")
        assert r_list.status_code == 200
        assert len(r_list.json()["actions"]) >= 10

        r_ok = client.post("/api/control/execute", json={"action": "volume_up"})
        if sys.platform == "darwin":
            assert r_ok.status_code == 403
            assert r_list.json()["enabled"] is False
            return
        assert r_ok.status_code == 200
        assert r_ok.json()["executed"] is True

        r_confirm = client.post("/api/control/execute", json={"action": "lock_screen", "confirmed": False})
        assert r_confirm.status_code == 409
        assert r_confirm.json()["needs_confirmation"] is True

        r_bad = client.post("/api/control/execute", json={"action": "shell_exec"})
        assert r_bad.status_code == 400

        prev = server.cfg.windows_control_enabled
        try:
            server.cfg.windows_control_enabled = False
            r_off = client.post("/api/control/execute", json={"action": "volume_up"})
            assert r_off.status_code == 403
        finally:
            server.cfg.windows_control_enabled = prev
    finally:
        os.environ.pop("ORVION_CONTROL_DRY_RUN", None)


def test_kokoro_widgets_actions_and_workspace_pointer(tmp_path: Path) -> None:
    import json

    from orvion_sense import server
    from orvion_sense.actions import add_reminder, parse_ics_events, parse_reminder_command
    from orvion_sense.knowledge import load_memory_context
    from orvion_sense.voices import ALL_VOICES, KOKORO_VOICES

    assert "kokoro:ff_siwis" in KOKORO_VOICES
    assert ALL_VOICES["kokoro:ff_siwis"].license == "Apache-2.0"

    assert parse_reminder_command("Rappelle-moi dans 12 minutes de vérifier la compile")["delay_minutes"] == 12
    assert parse_reminder_command("Quel est mon agenda du jour ?")["type"] == "calendar"

    ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Point v2.6\r\nDTSTART:20261230T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    evts = parse_ics_events(ics, calendar_name="Test")
    assert len(evts) == 1 and evts[0]["summary"] == "Point v2.6"

    # Active workspace isolation pointer
    ws_dir = tmp_path / "workspaces" / "travail"
    ws_dir.mkdir(parents=True)
    ws_mem = ws_dir / "memory.json"
    ws_mem.write_text(json.dumps({"enabled": True, "items": [{"category": "project", "text": "Projet Alpha confidentiel"}]}), encoding="utf-8")
    (tmp_path / "active_workspace.json").write_text(
        json.dumps({"id": "travail", "name": "Travail", "memoryPath": str(ws_mem), "ragPath": str(ws_dir / "rag_index.json")}),
        encoding="utf-8",
    )
    assert "Projet Alpha" in load_memory_context(tmp_path)

    os.environ["ORVION_DATA_DIR"] = str(tmp_path)
    os.environ["ORVION_SENSE_CONFIG"] = str(tmp_path / "config.toml")
    prev_off = server.cfg.offline_strict
    try:
        server.cfg.offline_strict = True
        server.models_path = tmp_path / "models"
        server.tts_engine.models_dir = tmp_path / "models"
        client = TestClient(server.app)

        r_voices = client.get("/api/voices")
        assert r_voices.status_code == 200
        assert len(r_voices.json()["kokoro_voices"]) == 3
        assert len(r_voices.json()["all_voices"]) == (8 if sys.platform=="darwin" else 7)

        r_kokoro_tts = client.post("/api/tts", json={"text": "Test Kokoro", "voice": "kokoro:ff_siwis"})
        assert r_kokoro_tts.status_code == 409

        r_rem = client.post("/api/actions/reminders", json={"text": "Rappel pytest", "delay_minutes": 5})
        assert r_rem.status_code == 200

        r_w = client.get("/api/widgets")
        assert r_w.status_code == 200
        w = r_w.json()
        assert w["workspace"]["id"] == "travail"
        assert w["weather"] is None
        assert len(w["reminders"]) == 1

        r_theme = client.post("/api/config", json={"theme": "light"})
        assert r_theme.status_code == 200
        assert r_theme.json()["config"]["theme"] == "light"
    finally:
        server.cfg.offline_strict = prev_off
        server.cfg.theme = "dark"
        os.environ.pop("ORVION_DATA_DIR", None)
        os.environ.pop("ORVION_SENSE_CONFIG", None)


def _synth_hand(
    ext_index: bool = False,
    ext_middle: bool = False,
    ext_ring: bool = False,
    ext_pinky: bool = False,
    pinch_index: bool = False,
    pinch_middle: bool = False,
    dx: float = 0.0,
    dy: float = 0.0,
) -> list[dict[str, float]]:
    # Base hand centered around (0.5 + dx, 0.5 + dy), wrist at (0.5 + dx, 0.7 + dy)
    lm = [{"x": 0.5 + dx, "y": 0.7 + dy, "z": 0.0} for _ in range(21)]
    lm[9] = {"x": 0.5 + dx, "y": 0.5 + dy, "z": 0.0}
    lm[5] = {"x": 0.45 + dx, "y": 0.52 + dy, "z": 0.0}
    lm[17] = {"x": 0.56 + dx, "y": 0.54 + dy, "z": 0.0}
    lm[4] = {"x": 0.40 + dx, "y": 0.58 + dy, "z": 0.0}  # thumb tip

    def _set_finger(mcp: int, pip: int, tip: int, ox: float, extended: bool) -> None:
        lm[mcp] = {"x": ox + dx, "y": 0.52 + dy, "z": 0.0}
        lm[pip] = {"x": ox + dx, "y": 0.46 + dy, "z": 0.0}
        lm[tip] = {"x": ox + dx, "y": (0.28 if extended else 0.56) + dy, "z": 0.0}

    _set_finger(5, 6, 8, 0.44, ext_index)
    _set_finger(9, 10, 12, 0.49, ext_middle)
    _set_finger(13, 14, 16, 0.54, ext_ring)
    _set_finger(17, 18, 20, 0.59, ext_pinky)

    if pinch_index:
        lm[8] = {"x": lm[4]["x"] + 0.01, "y": lm[4]["y"], "z": 0.0}
    if pinch_middle:
        lm[12] = {"x": lm[4]["x"] + 0.01, "y": lm[4]["y"], "z": 0.0}
    return lm


def test_minority_report_hand_poses_controller_and_api() -> None:
    from orvion_sense import server
    from orvion_sense.hand_tracker import MinorityGestureController, classify_hand_pose
    from orvion_sense.windows_control import execute_action, execute_pointer_event

    assert classify_hand_pose(_synth_hand(ext_index=True))["pose"] == "point"
    assert classify_hand_pose(_synth_hand(pinch_index=True))["pose"] == "pinch"
    assert classify_hand_pose(_synth_hand(ext_index=True, pinch_middle=True))["pose"] == "right_pinch"
    assert classify_hand_pose(_synth_hand(ext_index=True, ext_middle=True))["pose"] == "scroll"
    assert classify_hand_pose(_synth_hand(ext_index=True, ext_middle=True, ext_ring=True))["pose"] == "task_view"
    assert classify_hand_pose(_synth_hand())["pose"] == "fist"
    assert classify_hand_pose(_synth_hand(True, True, True, True))["pose"] == "open_palm"

    ctrl = MinorityGestureController()
    # Short pinch -> left_click
    pinch = classify_hand_pose(_synth_hand(pinch_index=True))
    point = classify_hand_pose(_synth_hand(ext_index=True))
    ctrl.update([pinch], mode="full", now=1.0)
    r_click = ctrl.update([point], mode="full", now=1.12)
    assert any(e["type"] == "left_click" for e in r_click["events"])

    # Long pinch -> drag_start, hand lost -> drag_end
    ctrl.update([pinch], mode="full", now=2.0)
    r_drag = ctrl.update([pinch], mode="full", now=2.45)
    assert any(e["type"] == "drag_start" for e in r_drag["events"])
    r_rel = ctrl.update([], mode="full", now=2.90)
    assert any(e["type"] == "drag_end" for e in r_rel["events"])

    # 3-finger hold -> task_view (Win+Tab)
    tv = classify_hand_pose(_synth_hand(ext_index=True, ext_middle=True, ext_ring=True))
    ctrl.update([tv], mode="windows_only", now=4.0)
    r_tv = ctrl.update([tv], mode="windows_only", now=4.55)
    assert any(a["action"] == "task_view" for a in r_tv["actions"])

    # 2-hand pinch spread -> zoom_wheel
    h_l = classify_hand_pose(_synth_hand(pinch_index=True, dx=-0.12))
    h_r = classify_hand_pose(_synth_hand(pinch_index=True, dx=0.12))
    h_l2 = classify_hand_pose(_synth_hand(pinch_index=True, dx=-0.22))
    h_r2 = classify_hand_pose(_synth_hand(pinch_index=True, dx=0.22))
    ctrl.update([h_l, h_r], mode="full", now=6.0)
    r_z = ctrl.update([h_l2, h_r2], mode="full", now=6.1)
    assert any(e["type"] == "zoom_wheel" and e["dy"] > 0 for e in r_z["events"])

    # Dry-run Win32 spatial actions & pointer
    for act in ["task_view", "snap_left", "snap_right", "window_maximize", "desktop_next", "zoom_in"]:
        assert execute_action(act, dry_run=True)["ok"] is True
    assert execute_pointer_event("drag_start", dry_run=True)["dragging"] is True
    assert execute_pointer_event("release_all", dry_run=True)["dragging"] is False

    os.environ["ORVION_CONTROL_DRY_RUN"] = "1"
    prev_off = server.cfg.offline_strict
    try:
        client = TestClient(server.app)
        st = client.get("/api/gestures/status")
        assert st.status_code == 200
        assert len(st.json()["connections"]) == 21
        assert client.post("/api/gestures/release").status_code == 200
        server.cfg.offline_strict = True
        assert client.post("/api/gestures/download").status_code == 403
    finally:
        server.cfg.offline_strict = prev_off
        os.environ.pop("ORVION_CONTROL_DRY_RUN", None)


def test_face_recognition_embeddings_store_and_api(tmp_path: Path) -> None:
    from orvion_sense import server
    from orvion_sense.face_recognition import FaceStore, compute_face_embedding, face_similarity

    # Maillage synthétique 478 points (invariance échelle & translation)
    def _mk_face(scale: float = 1.0, ox: float = 0.0, oy: float = 0.0) -> list[dict[str, float]]:
        pts = [{"x": ox + (i % 17) * 0.01 * scale, "y": oy + (i // 17) * 0.01 * scale, "z": 0.0} for i in range(478)]
        pts[33] = {"x": ox + 0.35 * scale, "y": oy + 0.40 * scale, "z": 0.0}
        pts[263] = {"x": ox + 0.65 * scale, "y": oy + 0.40 * scale, "z": 0.0}
        pts[1] = {"x": ox + 0.50 * scale, "y": oy + 0.52 * scale, "z": -0.04 * scale}
        pts[152] = {"x": ox + 0.50 * scale, "y": oy + 0.78 * scale, "z": 0.0}
        return pts

    e1 = compute_face_embedding(_mk_face(scale=1.0, ox=0.0, oy=0.0))
    e2 = compute_face_embedding(_mk_face(scale=1.45, ox=0.2, oy=0.1))
    assert face_similarity(e1, e2) > 0.99

    store = FaceStore(tmp_path / "faces.json")
    rec = store.enroll("Alice", e1, workspace_id="travail")
    assert rec["name"] == "Alice"
    match = store.identify(e2, threshold=0.80)
    assert match["matched"] is True and match["profile"]["name"] == "Alice"
    assert store.delete(rec["id"]) is True
    assert store.list_profiles() == []

    os.environ["ORVION_DATA_DIR"] = str(tmp_path)
    prev_off = server.cfg.offline_strict
    try:
        client = TestClient(server.app)
        assert client.get("/api/faces/status").status_code == 200
        assert client.get("/api/faces").json()["faces"] == []
        server.cfg.offline_strict = True
        assert client.post("/api/faces/download").status_code == 403
    finally:
        server.cfg.offline_strict = prev_off
        os.environ.pop("ORVION_DATA_DIR", None)


def test_asr_preprocessing_hallucination_filter_and_fuzzy_wake(tmp_path: Path) -> None:
    import numpy as np

    from orvion_sense import server
    from orvion_sense.asr import (
        build_hotwords,
        build_initial_prompt,
        clean_transcript,
        match_wake_word,
        preprocess_audio_16k,
    )

    # 1. Silence numérique -> rejeté (anti-hallucinations)
    silent = np.zeros(16000, dtype=np.float32)
    _, has_speech = preprocess_audio_16k(silent)
    assert has_speech is False

    # 2. Signal faible avec offset DC -> DC retiré et niveau normalisé vers ~0.09 RMS
    t = np.linspace(0, 1.0, 16000, endpoint=False, dtype=np.float32)
    quiet = 0.015 * np.sin(2 * np.pi * 440.0 * t) + 0.02
    norm_pcm, has_speech2 = preprocess_audio_16k(quiet)
    assert has_speech2 is True
    assert abs(float(np.mean(norm_pcm))) < 0.005
    assert 0.05 < float(np.sqrt(np.mean(norm_pcm * norm_pcm))) < 0.14

    # 3. Filtre anti-hallucinations Whisper
    assert clean_transcript("Sous-titres réalisés par la communauté d'Amara.org") == ""
    assert clean_transcript("Merci d'avoir regardé cette vidéo !") == ""
    assert clean_transcript("[Musique] ...") == ""
    assert clean_transcript("Bonjour Orvion, quelle heure est-il ?") == "Bonjour Orvion, quelle heure est-il ?"

    # 4. Prompts & hotwords
    pr = build_initial_prompt("fr", wake_word="orvion", extra_hotwords="Alice, PyTorch")
    assert "Orvion" in pr and "Alice" in pr and "PyTorch" in pr
    hw = build_hotwords("orvion", "Alice, PyTorch")
    assert "Orvion" in hw and "Alice" in hw

    # 5. Wake-word flou / alias étendus + non-faux-positifs
    for phrase in ("Orvione", "Horion, monte le son", "Au rayon pause"):
        ok, _ = match_wake_word(phrase, "orvion")
        assert ok is True, f"devrait déclencher sur: {phrase}"
    ok_custom, rem_custom = match_wake_word("Jarviss ouvre la calculatrice", "jarvis")
    assert ok_custom is True and "calculatrice" in rem_custom
    ok_no, _ = match_wake_word("Quelle est la météo demain matin ?", "orvion")
    assert ok_no is False

    # 6. Validation /api/config pour beam_size et hotwords (config isolée dans tmp_path)
    prev_cfg_env = os.environ.get("ORVION_SENSE_CONFIG")
    prev_beam = server.cfg.asr_beam_size
    prev_hw = server.cfg.asr_hotwords
    os.environ["ORVION_SENSE_CONFIG"] = str(tmp_path / "config.toml")
    try:
        client = TestClient(server.app)
        r_ok = client.post("/api/config", json={"asr_beam_size": 3, "asr_hotwords": "Alice, Orvion"})
        assert r_ok.status_code == 200
        assert r_ok.json()["config"]["asr_beam_size"] == 3
        assert "Alice" in r_ok.json()["config"]["asr_hotwords"]
        r_bad = client.post("/api/config", json={"asr_beam_size": 9})
        assert r_bad.status_code == 422
    finally:
        server.cfg.asr_beam_size = prev_beam
        server.cfg.asr_hotwords = prev_hw
        if prev_cfg_env is None:
            os.environ.pop("ORVION_SENSE_CONFIG", None)
        else:
            os.environ["ORVION_SENSE_CONFIG"] = prev_cfg_env


def test_gesture_one_euro_hysteresis_thumb_up_and_hold_progress() -> None:
    from orvion_sense.hand_tracker import MinorityGestureController, OneEuroFilter1D, classify_hand_pose

    # 1. Filtre 1€ : amortit les micro-oscillations tout en suivant un grand déplacement
    f = OneEuroFilter1D(min_cutoff=1.1, beta=0.45, d_cutoff=1.0)
    assert f.filter(0.5, 0.0) == 0.5
    jitter_out = f.filter(0.51, 0.04)
    assert 0.5 < jitter_out < 0.506
    jump_out = f.filter(0.80, 0.08)
    assert jump_out > jitter_out + 0.08

    # 2. Pose thumb_up
    th = _synth_hand()
    th[4] = {"x": 0.43, "y": 0.30, "z": 0.0}
    th[2] = {"x": 0.45, "y": 0.48, "z": 0.0}
    assert classify_hand_pose(th)["pose"] == "thumb_up"

    # 3. Hystérésis de pincement : distance 0.43 reste en pincement une fois engagé
    ctrl = MinorityGestureController()
    pinch_in = {**classify_hand_pose(_synth_hand(pinch_index=True)), "index_pinch_dist": 0.25}
    pinch_hold_hyst = {**classify_hand_pose(_synth_hand(ext_index=True)), "index_pinch_dist": 0.43}
    ctrl.update([pinch_in], mode="full", now=1.0, sensitivity=1.2)
    r_hyst = ctrl.update([pinch_hold_hyst], mode="full", now=1.15, sensitivity=1.2)
    assert r_hyst["hold_progress"] > 0.0
    assert not any(e["type"] == "left_click" for e in r_hyst["events"])
    r_drag = ctrl.update([pinch_hold_hyst], mode="full", now=1.35, sensitivity=1.2)
    assert r_drag["dragging"] is True
    assert any(e["type"] == "drag_start" for e in r_drag["events"])

    # 4. hold_progress sur maintien 3 doigts (Vue des tâches)
    tv = classify_hand_pose(_synth_hand(ext_index=True, ext_middle=True, ext_ring=True))
    ctrl2 = MinorityGestureController()
    ctrl2.update([tv], mode="windows_only", now=5.0)
    r_mid = ctrl2.update([tv], mode="windows_only", now=5.21)
    assert 0.4 <= r_mid["hold_progress"] <= 0.6
    assert r_mid["hold_label"] == "Vue tâches"


def test_edge_voice_and_gesture_control() -> None:
    from orvion_sense.hand_tracker import MinorityGestureController, classify_hand_pose
    from orvion_sense.windows_control import execute_action, parse_voice_command

    # 1. Commandes vocales Microsoft Edge FR
    assert parse_voice_command("Ouvre Edge")["action"] == "edge_open"
    s = parse_voice_command("Cherche sur Edge météo Paris")
    assert s["action"] == "edge_search" and "meteo paris" in s["arg"]
    w = parse_voice_command("Va sur wikipedia")
    assert w["action"] == "edge_open_url" and "wikipedia.org" in w["arg"]
    assert parse_voice_command("Nouvel onglet")["action"] == "browser_new_tab"
    assert parse_voice_command("Ferme l'onglet")["action"] == "browser_close_tab"
    assert parse_voice_command("Page précédente")["action"] == "browser_back"
    assert parse_voice_command("Actualise la page")["action"] == "browser_refresh"
    assert parse_voice_command("Descends la page")["action"] == "browser_scroll_down"
    assert parse_voice_command("Lis la page dans Edge")["action"] == "browser_read_aloud"

    # 2. Anti-SSRF sur edge_open_url
    try:
        execute_action("edge_open_url", arg="http://127.0.0.1:8790/health", dry_run=True)
        raise AssertionError("devrait bloquer 127.0.0.1")
    except ValueError:
        pass
    assert execute_action("edge_open_url", arg="https://fr.wikipedia.org", dry_run=True)["ok"] is True

    # 3. Exécution dry-run des actions navigateur & recherche
    for act in [
        "edge_open", "browser_new_tab", "browser_close_tab", "browser_reopen_tab",
        "browser_next_tab", "browser_prev_tab", "browser_back", "browser_forward",
        "browser_refresh", "browser_scroll_down", "browser_scroll_up",
        "browser_top", "browser_bottom", "browser_zoom_reset", "browser_fullscreen",
        "browser_read_aloud", "browser_find",
    ]:
        assert execute_action(act, dry_run=True)["ok"] is True
    assert execute_action("edge_search", arg="Orvion", dry_run=True)["ok"] is True

    # 4. Mode gestuel dédié Edge (mode='edge')
    ctrl = MinorityGestureController()
    # Poing gauche -> browser_back
    f0 = classify_hand_pose(_synth_hand(dx=0.10))
    f1 = classify_hand_pose(_synth_hand(dx=0.00))
    f2 = classify_hand_pose(_synth_hand(dx=-0.12))
    ctrl.update([f0], mode="edge", now=1.0)
    ctrl.update([f1], mode="edge", now=1.08)
    r_back = ctrl.update([f2], mode="edge", now=1.16)
    assert any(a["action"] == "browser_back" for a in r_back["actions"])

    # Poing haut -> browser_new_tab
    u0 = classify_hand_pose(_synth_hand(dy=0.10))
    u1 = classify_hand_pose(_synth_hand(dy=0.00))
    u2 = classify_hand_pose(_synth_hand(dy=-0.10))
    ctrl2 = MinorityGestureController()
    ctrl2.update([u0], mode="edge", now=2.0)
    ctrl2.update([u1], mode="edge", now=2.08)
    r_new = ctrl2.update([u2], mode="edge", now=2.16)
    assert any(a["action"] == "browser_new_tab" for a in r_new["actions"])

    # Paume balayer droite -> browser_next_tab
    p0 = classify_hand_pose(_synth_hand(True, True, True, True, dx=-0.14))
    p1 = classify_hand_pose(_synth_hand(True, True, True, True, dx=0.00))
    p2 = classify_hand_pose(_synth_hand(True, True, True, True, dx=0.14))
    ctrl3 = MinorityGestureController()
    ctrl3.update([p0], mode="edge", now=3.0)
    ctrl3.update([p1], mode="edge", now=3.08)
    r_tab = ctrl3.update([p2], mode="edge", now=3.16)
    assert any(a["action"] == "browser_next_tab" for a in r_tab["actions"])

    # 3 doigts maintenus -> browser_refresh
    tv = classify_hand_pose(_synth_hand(True, True, True, False))
    ctrl4 = MinorityGestureController()
    ctrl4.update([tv], mode="edge", now=4.0)
    r_ref = ctrl4.update([tv], mode="edge", now=4.50)
    assert any(a["action"] == "browser_refresh" for a in r_ref["actions"])

    # Pouce levé maintenu -> browser_read_aloud
    th = _synth_hand()
    th[4] = {"x": 0.43, "y": 0.30, "z": 0.0}
    th[2] = {"x": 0.45, "y": 0.48, "z": 0.0}
    th_p = classify_hand_pose(th)
    ctrl5 = MinorityGestureController()
    ctrl5.update([th_p], mode="edge", now=5.0)
    r_read = ctrl5.update([th_p], mode="edge", now=5.55)
    assert any(a["action"] == "browser_read_aloud" for a in r_read["actions"])

    # 2 paumes écartées -> browser_reopen_tab
    pl0 = classify_hand_pose(_synth_hand(True, True, True, True, dx=-0.10))
    pr0 = classify_hand_pose(_synth_hand(True, True, True, True, dx=0.10))
    pl1 = classify_hand_pose(_synth_hand(True, True, True, True, dx=-0.22))
    pr1 = classify_hand_pose(_synth_hand(True, True, True, True, dx=0.22))
    ctrl6 = MinorityGestureController()
    ctrl6.update([pl0, pr0], mode="edge", now=6.0)
    r_re = ctrl6.update([pl1, pr1], mode="edge", now=6.12)
    assert any(a["action"] == "browser_reopen_tab" for a in r_re["actions"])


def test_pc_windows_voice_control_and_power_guards() -> None:
    from orvion_sense.windows_control import execute_action, parse_voice_command

    # 1. Distinction stricte sleep_pc vs standby_on + autres commandes PC
    assert parse_voice_command("Mets le PC en veille")["action"] == "sleep_pc"
    assert parse_voice_command("Active le mode veille")["action"] == "standby_on"
    assert parse_voice_command("Redémarre l'ordinateur")["action"] == "restart_pc"
    assert parse_voice_command("Éteins le PC")["action"] == "shutdown_pc"
    assert parse_voice_command("Ferme la fenêtre")["action"] == "window_close"
    assert parse_voice_command("État du PC")["action"] == "pc_status"
    assert parse_voice_command("Recherche Windows")["action"] == "windows_search"
    assert parse_voice_command("Paramètres rapides")["action"] == "quick_settings"
    assert parse_voice_command("Capture d'écran")["action"] == "screenshot_tool"
    assert parse_voice_command("Historique presse-papiers")["action"] == "clipboard_history"
    assert parse_voice_command("Nouveau bureau virtuel")["action"] == "new_desktop"
    assert parse_voice_command("Ferme le bureau virtuel")["action"] == "close_desktop"
    assert parse_voice_command("Active Minority Report")["action"] == "minority_on"
    assert parse_voice_command("Copie")["action"] == "copy"
    assert parse_voice_command("Colle")["action"] == "paste"
    assert parse_voice_command("Ctrl Z")["action"] == "undo"
    assert parse_voice_command("Sauvegarde")["action"] == "save_file"
    tt = parse_voice_command("Tape au clavier bonjour")
    assert tt["action"] == "type_text" and tt["arg"] == "bonjour"
    assert parse_voice_command("Ouvre Téléchargements") == {"action": "open_app", "arg": "downloads"}
    assert parse_voice_command("Ouvre Paint") == {"action": "open_app", "arg": "paint"}
    assert parse_voice_command("Ouvre paramètres Bluetooth") == {"action": "open_app", "arg": "bluetooth_settings"}

    # Ne doit jamais intercepter une demande LLM normale
    assert parse_voice_command("Écris-moi un poème") is None

    # 2. Confirmation obligatoire sans confirmed=True pour actions sensibles
    for act in ["sleep_pc", "restart_pc", "shutdown_pc", "window_close", "close_desktop"]:
        res = execute_action(act, confirmed=False, dry_run=True)
        assert res["ok"] is False and res["needs_confirmation"] is True
        res_ok = execute_action(act, confirmed=True, dry_run=True)
        assert res_ok["ok"] is True

    # 3. pc_status renvoie un résumé parlé non vide
    st = execute_action("pc_status", dry_run=True)
    assert st["ok"] is True and bool(st["spoken_reply"])
    assert execute_action("type_text", arg="Bonjour Orvion", confirmed=True, dry_run=True)["ok"] is True
    long_multiline = ("Ligne de dictée universelle Orvion. " * 14).strip() + "\nDeuxième ligne validée."
    assert len(long_multiline) > 500
    assert execute_action("type_text", arg=long_multiline, confirmed=True, dry_run=True)["ok"] is True

def test_macos_native_voice_and_silent_asr(tmp_path):
    import pytest
    if sys.platform != "darwin":
        pytest.skip("voix système macOS")
    import wave
    from orvion_sense.macos_voice import find_french_voice, synthesize
    from orvion_sense.asr import AsrEngine
    voice = find_french_voice()
    if voice is not None:
        wav_bytes = synthesize("Bonjour, test local Orvion.", 1.0)
        with wave.open(io.BytesIO(wav_bytes), "rb") as wav:
            assert wav.getnframes() > 0
            assert wav.getframerate() == 22050
    # ASR preprocesses silence without loading or downloading a Whisper model.
    wav_buf = io.BytesIO()
    with wave.open(wav_buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes(b"\x00\x00" * 16000)
    engine = AsrEngine("tiny","cpu","int8",tmp_path)
    assert engine.transcribe_bytes(wav_buf.getvalue(), local_files_only=True)["text"] == ""
    assert not engine.loaded
