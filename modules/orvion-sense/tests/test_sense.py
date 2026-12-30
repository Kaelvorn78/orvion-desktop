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
        assert len(r_voices.json()["all_voices"]) == 7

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
