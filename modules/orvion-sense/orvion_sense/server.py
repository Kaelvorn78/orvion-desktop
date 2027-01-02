# SPDX-License-Identifier: GPL-3.0-only
"""API HTTP locale FastAPI et interface miroir WebRTC pour Orvion Sense."""

from __future__ import annotations

import asyncio
import sys
import base64
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __license__, __version__
from .actions import (
    add_reminder,
    get_local_weather,
    get_upcoming_events,
    list_reminders,
    parse_reminder_command,
)
from .asr import WHISPER_MODELS, AsrEngine, match_wake_word
from .config import ALLOWED_LOCAL_HOSTS, load_config, save_config
from .face_recognition import FaceStore, MediaPipeFaceEngine
from .hand_tracker import (
    GESTURE_CHEATSHEET,
    HAND_CONNECTIONS,
    MediaPipeHandEngine,
    MinorityGestureController,
)
from .guardian import is_paused as guardian_paused, protected_control, verify_ticket, UNTARGETED
from .knowledge import orvion_data_dir, format_rag_context, knowledge_status, load_memory_context, resolve_active_workspace, search_rag
from .llm import LocalLlmClient, pop_complete_sentences
from .search import format_search_context, search_web, should_trigger_web_search
from .tts import TtsEngine
from .vision import (
    MotionDetector,
    capture_screen_data_url,
    extract_video_keyframes_and_audio,
    prepare_vision_data_url,
)
from .voices import ALL_VOICES, FRENCH_PIPER_VOICES, KOKORO_VOICES, MACOS_VOICES, download_voice, list_voices_with_status
from .windows_control import execute_action, execute_pointer_event, is_dry_run_env, is_network_control, list_actions, parse_voice_command

MAX_AUDIO_BYTES = 15 * 1024 * 1024
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_VIDEO_BYTES = 80 * 1024 * 1024
STATIC_DIR = Path(__file__).parent / "static"

cfg = load_config()
models_path = Path(cfg.models_dir)
asr_engine = AsrEngine(cfg.asr_model, cfg.asr_device, cfg.asr_compute_type, models_path)
tts_engine = TtsEngine(models_path)
motion_detector = MotionDetector(threshold=cfg.motion_threshold)
hand_engine = MediaPipeHandEngine(models_path)
face_engine = MediaPipeFaceEngine(models_path)
minority_ctrl = MinorityGestureController()
llm_client = LocalLlmClient()


def _face_store() -> FaceStore:
    from .knowledge import orvion_data_dir

    return FaceStore(orvion_data_dir() / "sense" / "faces.json")

app = FastAPI(
    title="Orvion Sense",
    version=__version__,
    description="Module local voix et vision 100 % GPLv3 pour Orvion.",
    docs_url="/api/docs",
    redoc_url=None,
)


def _is_allowed_host_header(host_header: str) -> bool:
    if not host_header:
        return True
    raw = host_header.strip().lower()
    # Support IPv6 [::1]:8790 et hôtes de test FastAPI ("testserver")
    if raw.startswith("["):
        hostname = raw.split("]", 1)[0].lstrip("[")
    else:
        hostname = raw.split(":", 1)[0]
    return hostname in ALLOWED_LOCAL_HOSTS or hostname == "testserver"


@app.middleware("http")
async def localhost_guard(request: Request, call_next: Any) -> Response:
    if not _is_allowed_host_header(request.headers.get("host", "")):
        return JSONResponse(
            status_code=403,
            content={"detail": "Accès refusé : Orvion Sense n'accepte que les requêtes locales."},
        )
    if guardian_paused(orvion_data_dir()) and request.method in {"POST", "PUT", "PATCH", "DELETE"} and request.url.path not in {"/api/gestures/release"}:
        return JSONResponse(status_code=423, content={"detail": "Orvion Guardian est en pause."})
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class TtsRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    voice: str | None = None
    speaker_id: int | None = None
    length_scale: float | None = Field(default=None, ge=0.5, le=2.0)


class OpenAiSpeechRequest(BaseModel):
    model: str = "piper"
    input: str = Field(..., min_length=1, max_length=2000)
    voice: str | None = None
    speed: float = Field(default=1.0, ge=0.5, le=2.0)


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=200)
    max_results: int = Field(default=5, ge=1, le=8)


class ControlExecuteRequest(BaseModel):
    action: str = Field(..., min_length=2, max_length=40)
    arg: str = Field(default="", max_length=240)
    confirmed: bool = False


class ReminderCreateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=200)
    delay_minutes: float = Field(default=10.0, gt=0.05, le=10080.0)


class ConfigUpdateRequest(BaseModel):
    llm_base_url: str | None = None
    llm_model: str | None = None
    llm_reasoning_none: bool | None = None
    system_prompt: str | None = None
    asr_model: str | None = None
    asr_device: str | None = None
    asr_language: str | None = None
    asr_beam_size: int | None = Field(default=None, ge=1, le=5)
    asr_hotwords: str | None = Field(default=None, max_length=240)
    asr_vad_threshold: float | None = Field(default=None, ge=0.15, le=0.85)
    wake_word: str | None = None
    tts_voice: str | None = None
    tts_speaker_id: int | None = None
    tts_length_scale: float | None = Field(default=None, ge=0.5, le=2.0)
    motion_threshold: float | None = Field(default=None, ge=0.005, le=0.5)
    web_search_enabled: bool | None = None
    web_search_auto: bool | None = None
    windows_control_enabled: bool | None = None
    gestures_enabled: bool | None = None
    offline_strict: bool | None = None
    theme: str | None = None
    weather_city: str | None = None
    weather_lat: float | None = None
    weather_lon: float | None = None
    ollama_port: int | None = Field(default=None, ge=1024, le=65535)
    rag_embeddings_enabled: bool | None = None
    rag_embedding_model: str | None = None


@app.get("/", include_in_schema=False)
async def serve_mirror() -> FileResponse:
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "orvion-sense",
        "version": __version__,
        "license": __license__,
        "host": cfg.host,
        "port": cfg.port,
    }


@app.get("/api/status")
async def status() -> dict[str, Any]:
    llm_state = await llm_client.probe(cfg)
    voices = list_voices_with_status(Path(cfg.models_dir), include_kokoro=True)
    return {
        "ok": True,
        "version": __version__,
        "license": __license__,
        "config": cfg.to_public_dict(),
        "llm": llm_state,
        "asr": {
            "model": cfg.asr_model,
            "device": cfg.asr_device,
            "compute_type": cfg.asr_compute_type,
            "language": cfg.asr_language,
            "beam_size": cfg.asr_beam_size,
            "hotwords": cfg.asr_hotwords,
            "vad_threshold": cfg.asr_vad_threshold,
            "wake_word": cfg.wake_word,
            "loaded": asr_engine.loaded,
            "models": list(WHISPER_MODELS.values()),
        },
        "tts": {
            "voice": cfg.tts_voice,
            "loaded_voice_id": tts_engine.loaded_voice_id,
            "installed_voices": sum(1 for v in voices if v["installed"]),
        },
    }


@app.get("/api/asr/models")
async def get_asr_models() -> dict[str, Any]:
    return {
        "active": cfg.asr_model,
        "language": cfg.asr_language,
        "beam_size": cfg.asr_beam_size,
        "hotwords": cfg.asr_hotwords,
        "vad_threshold": cfg.asr_vad_threshold,
        "wake_word": cfg.wake_word,
        "models": list(WHISPER_MODELS.values()),
    }


class AsrPreloadRequest(BaseModel):
    model: str | None = None


@app.post("/api/asr/preload")
async def api_asr_preload(req: AsrPreloadRequest | None = None) -> dict[str, Any]:
    target = (req.model if req and req.model else cfg.asr_model) or cfg.asr_model
    if target not in WHISPER_MODELS:
        raise HTTPException(status_code=400, detail=f"Modèle Whisper inconnu : {target}")
    if target != cfg.asr_model:
        cfg.asr_model = target
        asr_engine.reconfigure(cfg.asr_model, cfg.asr_device, cfg.asr_compute_type)
        save_config(cfg)
    try:
        info = await asyncio.to_thread(asr_engine.preload, cfg.offline_strict)
        return {"ok": True, **info}
    except Exception as exc:
        if cfg.offline_strict:
            raise HTTPException(
                status_code=403,
                detail=f"Mode hors-ligne strict : modèle « {target} » absent du cache local.",
            ) from exc
        raise HTTPException(status_code=500, detail=f"Préchargement Whisper impossible : {exc}") from exc


@app.get("/api/knowledge/status")
async def api_knowledge_status() -> dict[str, Any]:
    return {"ok": True, **knowledge_status()}


@app.get("/api/voices")
async def get_voices() -> dict[str, Any]:
    piper_list = list_voices_with_status(Path(cfg.models_dir), include_kokoro=False)
    kokoro_list = [spec.to_status_dict(Path(cfg.models_dir)) for spec in KOKORO_VOICES.values()]
    macos_list = [spec.to_status_dict(Path(cfg.models_dir)) for spec in MACOS_VOICES.values()]
    return {
        "active": cfg.tts_voice,
        "voices": piper_list,
        "kokoro_voices": kokoro_list,
        "macos_voices": macos_list,
        "all_voices": piper_list + kokoro_list + macos_list,
    }


@app.post("/api/voices/{voice_id:path}/download")
async def api_download_voice(voice_id: str) -> dict[str, Any]:
    if cfg.offline_strict:
        raise HTTPException(
            status_code=403,
            detail="Mode hors-ligne strict activé : téléchargement bloqué.",
        )
    if voice_id not in ALL_VOICES:
        raise HTTPException(status_code=404, detail=f"Voix inconnue : {voice_id}")
    try:
        info = download_voice(voice_id, Path(cfg.models_dir))
        return {"ok": True, "voice": info}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Téléchargement impossible : {exc}") from exc


@app.get("/api/widgets")
async def api_widgets() -> dict[str, Any]:
    from datetime import datetime

    now = datetime.now().astimezone()
    ws = resolve_active_workspace()
    weather = await asyncio.to_thread(
        get_local_weather,
        cfg.weather_city,
        cfg.weather_lat,
        cfg.weather_lon,
        cfg.offline_strict,
    )
    events = await asyncio.to_thread(get_upcoming_events, None, cfg.offline_strict, 2)
    reminders = list_reminders()
    return {
        "ok": True,
        "now_iso": now.isoformat(),
        "time": now.strftime("%H:%M"),
        "date": now.strftime("%A %d %B"),
        "theme": cfg.theme,
        "workspace": {"id": ws["id"], "name": ws["name"]},
        "offline_strict": cfg.offline_strict,
        "weather": weather,
        "events": events,
        "reminders": reminders[:5],
    }


@app.get("/api/actions/reminders")
async def api_get_reminders() -> dict[str, Any]:
    return {"ok": True, "items": list_reminders()}


@app.post("/api/actions/reminders")
async def api_create_reminder(req: ReminderCreateRequest) -> dict[str, Any]:
    try:
        item = add_reminder(req.text, delay_minutes=req.delay_minutes)
        return {"ok": True, "item": item}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/config")
async def update_config(payload: ConfigUpdateRequest) -> dict[str, Any]:
    updates = payload.model_dump(exclude_none=True)
    if sys.platform == 'darwin':
        updates['windows_control_enabled'] = False
        updates['gestures_enabled'] = False
    if "asr_device" in updates:
        updates["asr_device"] = "cuda" if sys.platform != "darwin" and updates["asr_device"] == "cuda" else "cpu"
    if "asr_model" in updates and updates["asr_model"] not in WHISPER_MODELS:
        raise HTTPException(status_code=400, detail=f"Modèle Whisper inconnu : {updates['asr_model']}")
    if "wake_word" in updates:
        clean_wake = str(updates["wake_word"]).strip().lower()[:32]
        updates["wake_word"] = clean_wake or "orvion"
    if "tts_voice" in updates and updates["tts_voice"] not in ALL_VOICES:
        raise HTTPException(status_code=400, detail=f"Voix inconnue : {updates['tts_voice']}")
    if "theme" in updates:
        updates["theme"] = "light" if updates["theme"] == "light" else "dark"
    if "llm_base_url" in updates:
        updates["llm_base_url"] = str(updates["llm_base_url"]).rstrip("/")

    for key, val in updates.items():
        setattr(cfg, key, val)

    asr_engine.reconfigure(cfg.asr_model, cfg.asr_device, cfg.asr_compute_type)
    motion_detector.threshold = cfg.motion_threshold
    save_config(cfg)
    return {"ok": True, "config": cfg.to_public_dict()}


@app.post("/api/tts")
async def api_tts(req: TtsRequest) -> Response:
    voice_id = req.voice or cfg.tts_voice
    speaker_id = req.speaker_id if req.speaker_id is not None else cfg.tts_speaker_id
    length_scale = req.length_scale if req.length_scale is not None else cfg.tts_length_scale
    try:
        wav_bytes, elapsed_ms = tts_engine.synthesize_wav(
            req.text,
            voice_id=voice_id,
            speaker_id=speaker_id,
            length_scale=length_scale,
        )
    except KeyError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={"X-Orvion-Latency-Ms": str(elapsed_ms)},
    )


@app.post("/v1/audio/speech")
async def openai_speech(req: OpenAiSpeechRequest) -> Response:
    voice_id = req.voice if (req.voice and req.voice in ALL_VOICES) else cfg.tts_voice
    length_scale = round(1.0 / max(0.5, min(2.0, req.speed)), 3)
    try:
        wav_bytes, elapsed_ms = tts_engine.synthesize_wav(
            req.input,
            voice_id=voice_id,
            speaker_id=cfg.tts_speaker_id,
            length_scale=length_scale,
        )
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={"X-Orvion-Latency-Ms": str(elapsed_ms)},
    )


async def _read_bounded(upload: UploadFile, max_bytes: int, label: str) -> bytes:
    data = await upload.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"{label} trop volumineux (max {max_bytes // (1024 * 1024)} Mo).",
        )
    return data


@app.post("/api/asr")
async def api_asr(
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
) -> dict[str, Any]:
    audio_bytes = await _read_bounded(file, MAX_AUDIO_BYTES, "Fichier audio")
    try:
        result = await asyncio.to_thread(
            asr_engine.transcribe_bytes,
            audio_bytes,
            language or cfg.asr_language,
            cfg.offline_strict,
            beam_size=cfg.asr_beam_size,
            wake_word=cfg.wake_word,
            hotwords=cfg.asr_hotwords,
            vad_threshold=cfg.asr_vad_threshold,
        )
        return {"ok": True, **result}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erreur ASR : {exc}") from exc


@app.post("/v1/audio/transcriptions")
async def openai_transcriptions(
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
) -> dict[str, Any]:
    audio_bytes = await _read_bounded(file, MAX_AUDIO_BYTES, "Fichier audio")
    try:
        result = await asyncio.to_thread(
            asr_engine.transcribe_bytes,
            audio_bytes,
            language or cfg.asr_language,
            cfg.offline_strict,
            beam_size=cfg.asr_beam_size,
            wake_word=cfg.wake_word,
            hotwords=cfg.asr_hotwords,
            vad_threshold=cfg.asr_vad_threshold,
        )
        return {"text": result["text"]}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erreur ASR : {exc}") from exc


@app.get("/api/control/actions")
async def api_control_actions() -> dict[str, Any]:
    return {
        "ok": True,
        "enabled": cfg.windows_control_enabled,
        "gestures_enabled": cfg.gestures_enabled,
        "actions": list_actions(),
    }


@app.post("/api/control/execute")
async def api_control_execute(req: ControlExecuteRequest, request: Request) -> dict[str, Any]:
    if not cfg.windows_control_enabled:
        raise HTTPException(
            status_code=403,
            detail="Le pilotage Windows est désactivé dans la configuration.",
        )
    if cfg.offline_strict and is_network_control(req.action, req.arg):
        raise HTTPException(
            status_code=403,
            detail="Mode hors-ligne strict activé : navigation Web Edge bloquée.",
        )
    if req.action in UNTARGETED:
        raise HTTPException(status_code=403, detail="Action clavier/fenêtre non liée à une cible vérifiée : effectuez-la manuellement.")
    if protected_control(req.action, req.arg):
        if not req.confirmed:
            return JSONResponse(status_code=409, content={"ok": False, "needs_confirmation": True, "message": "Confirmation native Guardian obligatoire."})
        if not verify_ticket(orvion_data_dir(), req.action, req.arg, request.headers.get("x-orvion-guardian", "")):
            raise HTTPException(status_code=403, detail="Autorisation Guardian absente, expirée ou déjà utilisée.")
    try:
        res = execute_action(
            req.action,
            arg=req.arg,
            confirmed=req.confirmed,
            dry_run=is_dry_run_env(),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if res.get("needs_confirmation"):
        return JSONResponse(status_code=409, content=res)
    return res


@app.get("/api/gestures/status")
async def api_gestures_status() -> dict[str, Any]:
    hand_engine.models_dir = Path(cfg.models_dir)
    return {
        "ok": True,
        **hand_engine.status(),
        "windows_control_enabled": cfg.windows_control_enabled,
        "dragging": minority_ctrl.dragging,
        "connections": HAND_CONNECTIONS,
        "cheatsheet": GESTURE_CHEATSHEET,
    }


@app.post("/api/gestures/download")
async def api_gestures_download() -> dict[str, Any]:
    if cfg.offline_strict:
        raise HTTPException(
            status_code=403,
            detail="Mode hors-ligne strict activé : téléchargement du modèle gestuel bloqué.",
        )
    hand_engine.models_dir = Path(cfg.models_dir)
    try:
        st = await asyncio.to_thread(hand_engine.download_model)
        return {"ok": True, **st}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Téléchargement impossible : {exc}") from exc


@app.post("/api/gestures/release")
async def api_gestures_release() -> dict[str, Any]:
    minority_ctrl.reset()
    res = execute_pointer_event("release_all", dry_run=is_dry_run_env())
    return {"ok": True, **res}


@app.post("/api/gestures/frame")
async def api_gestures_frame(
    image: UploadFile = File(...),
    mode: str = Form(default="full"),
    execute: bool = Form(default=True),
    sensitivity: float = Form(default=1.0),
) -> dict[str, Any]:
    image_bytes = await _read_bounded(image, MAX_IMAGE_BYTES, "Image")
    hand_engine.models_dir = Path(cfg.models_dir)
    try:
        hands = await asyncio.to_thread(hand_engine.detect_jpeg, image_bytes)
    except (RuntimeError, FileNotFoundError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Analyse gestuelle impossible : {exc}") from exc

    ctrl = minority_ctrl.update(hands, mode=mode, sensitivity=sensitivity)
    dry = is_dry_run_env()
    executed_actions: list[dict[str, Any]] = []
    if execute and cfg.windows_control_enabled and not guardian_paused(orvion_data_dir()):
        for ev in ctrl["events"]:
            if guardian_paused(orvion_data_dir()):
                break
            try:
                execute_pointer_event(
                    ev["type"],
                    x=ev.get("x"),
                    y=ev.get("y"),
                    dy=int(ev.get("dy", 0)),
                    dry_run=dry,
                )
            except Exception:
                pass
        for act in ctrl["actions"]:
            if guardian_paused(orvion_data_dir()) or protected_control(act["action"]):
                continue
            try:
                res = execute_action(act["action"], confirmed=False, dry_run=dry)
                if res.get("ok"):
                    executed_actions.append({**act, "result": res})
            except Exception:
                pass

    return {
        "ok": True,
        "hands": hands,
        "events": ctrl["events"],
        "actions": executed_actions or ctrl["actions"],
        "hud_label": ctrl["hud_label"],
        "dragging": ctrl["dragging"],
        "hold_progress": ctrl.get("hold_progress", 0.0),
        "hold_label": ctrl.get("hold_label", ""),
        "connections": HAND_CONNECTIONS,
    }


@app.get("/api/faces/status")
async def api_faces_status() -> dict[str, Any]:
    face_engine.models_dir = Path(cfg.models_dir)
    return {
        "ok": True,
        **face_engine.status(),
        "profiles_count": len(_face_store().list_profiles()),
    }


@app.post("/api/faces/download")
async def api_faces_download() -> dict[str, Any]:
    if cfg.offline_strict:
        raise HTTPException(
            status_code=403,
            detail="Mode hors-ligne strict activé : téléchargement du modèle facial bloqué.",
        )
    face_engine.models_dir = Path(cfg.models_dir)
    try:
        st = await asyncio.to_thread(face_engine.download_model)
        return {"ok": True, **st}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Téléchargement impossible : {exc}") from exc


@app.get("/api/faces")
async def api_faces_list() -> dict[str, Any]:
    return {"ok": True, "faces": _face_store().list_profiles()}


@app.post("/api/faces/enroll")
async def api_faces_enroll(
    image: UploadFile = File(...),
    name: str = Form(...),
    workspace_id: str = Form(default=""),
) -> dict[str, Any]:
    image_bytes = await _read_bounded(image, MAX_IMAGE_BYTES, "Image")
    face_engine.models_dir = Path(cfg.models_dir)
    try:
        emb = await asyncio.to_thread(face_engine.detect_embedding, image_bytes)
    except (RuntimeError, FileNotFoundError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if emb is None:
        raise HTTPException(status_code=422, detail="Aucun visage clairement détecté sur cette image.")
    try:
        rec = _face_store().enroll(name, emb, workspace_id=workspace_id)
        return {"ok": True, "face": rec, "faces": _face_store().list_profiles()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/faces/identify")
async def api_faces_identify(
    image: UploadFile = File(...),
    threshold: float = Form(default=0.78),
) -> dict[str, Any]:
    image_bytes = await _read_bounded(image, MAX_IMAGE_BYTES, "Image")
    face_engine.models_dir = Path(cfg.models_dir)
    try:
        emb = await asyncio.to_thread(face_engine.detect_embedding, image_bytes)
    except (RuntimeError, FileNotFoundError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if emb is None:
        return {"ok": True, "face_detected": False, "matched": False, "score": 0.0, "profile": None}
    res = _face_store().identify(emb, threshold=max(0.4, min(0.98, float(threshold))))
    return {"ok": True, "face_detected": True, **res}


@app.delete("/api/faces/{face_id}")
async def api_faces_delete(face_id: str) -> dict[str, Any]:
    deleted = _face_store().delete(face_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Profil facial introuvable.")
    return {"ok": True, "faces": _face_store().list_profiles()}


@app.post("/api/vision/screen")
async def api_vision_screen() -> dict[str, Any]:
    try:
        data_url = await asyncio.to_thread(capture_screen_data_url)
        return {"ok": True, "image_data_url": data_url}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Capture écran impossible : {exc}") from exc


@app.post("/api/vision/video/analyze")
async def api_vision_video_analyze(video: UploadFile = File(...)) -> dict[str, Any]:
    video_bytes = await _read_bounded(video, MAX_VIDEO_BYTES, "Fichier vidéo")
    filename = Path(video.filename or "video.mp4").name
    try:
        extracted = await asyncio.to_thread(extract_video_keyframes_and_audio, video_bytes, 6)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Analyse vidéo impossible : {exc}") from exc

    transcript = ""
    if extracted["audio_wav_bytes"]:
        try:
            asr_res = await asyncio.to_thread(
                asr_engine.transcribe_bytes,
                extracted["audio_wav_bytes"],
                cfg.asr_language,
                cfg.offline_strict,
                beam_size=cfg.asr_beam_size,
                wake_word=cfg.wake_word,
                hotwords=cfg.asr_hotwords,
                vad_threshold=cfg.asr_vad_threshold,
            )
            transcript = asr_res.get("text", "").strip()
        except Exception:
            transcript = ""

    kf_lines = [
        f"- [{kf['timestamp_sec']} s] Image clé #{i + 1}"
        for i, kf in enumerate(extracted["keyframes"])
    ]
    md_parts = [
        f"# Analyse vidéo : {filename}",
        "",
        f"- **Durée** : {extracted['duration_sec']} s",
        f"- **Images clés extraites** : {len(extracted['keyframes'])}",
        "",
        "## Transcription audio (Whisper local)",
        transcript or "(Aucune piste audio ou silence détecté.)",
    ]
    if kf_lines:
        md_parts.extend(["", "## Repères visuels", *kf_lines])
    return {
        "ok": True,
        "filename": filename,
        "duration_sec": extracted["duration_sec"],
        "keyframes_count": len(extracted["keyframes"]),
        "transcript": transcript,
        "markdown": "\n".join(md_parts),
    }


@app.post("/api/vision/motion")
async def api_vision_motion(image: UploadFile = File(...)) -> dict[str, Any]:
    image_bytes = await _read_bounded(image, MAX_IMAGE_BYTES, "Image")
    try:
        result = motion_detector.analyze(image_bytes)
        return {"ok": True, **result}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Image invalide : {exc}") from exc


@app.post("/api/search")
async def api_search(req: SearchRequest) -> dict[str, Any]:
    if cfg.offline_strict:
        raise HTTPException(
            status_code=403,
            detail="Mode hors-ligne strict activé : recherche web bloquée.",
        )
    if not cfg.web_search_enabled:
        raise HTTPException(
            status_code=403,
            detail="Recherche web désactivée dans la configuration.",
        )
    results = search_web(req.query, max_results=req.max_results)
    return {"ok": True, "query": req.query, "results": results}


@app.post("/api/wake/check")
async def api_wake_check(
    audio: UploadFile = File(...),
    wake_word: str | None = Form(default=None),
) -> dict[str, Any]:
    """Vérifie si un court extrait audio contient le mot d'activation (100 % local CPU)."""
    audio_bytes = await _read_bounded(audio, MAX_AUDIO_BYTES, "Fichier audio")
    if not audio_bytes:
        return {"ok": True, "triggered": False, "transcript": "", "command": ""}
    try:
        res = await asyncio.to_thread(
            asr_engine.transcribe_bytes,
            audio_bytes,
            cfg.asr_language,
            cfg.offline_strict,
            beam_size=1,
            wake_word=cfg.wake_word,
            hotwords=cfg.asr_hotwords,
            vad_threshold=cfg.asr_vad_threshold,
            fast_mode=True,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erreur détection mot d'activation : {exc}") from exc

    target_wake = (wake_word or cfg.wake_word or "orvion").strip()
    triggered, command = match_wake_word(res["text"], target_wake)
    return {
        "ok": True,
        "triggered": triggered,
        "wake_word": target_wake,
        "transcript": res["text"],
        "command": command,
        "elapsed_ms": res["elapsed_ms"],
    }


def _sse_event(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.post("/api/interact/stream")
async def api_interact_stream(
    text: str | None = Form(default=None),
    audio: UploadFile | None = File(default=None),
    image: UploadFile | None = File(default=None),
    history_json: str | None = Form(default=None),
    speak: bool = Form(default=True),
    web_search: str = Form(default="auto"),
    screen_capture: bool = Form(default=False),
    allow_control: bool = Form(default=True),
) -> StreamingResponse:
    """Pipeline en streaming SSE : ASR + Vision + Écran + Contrôle Windows + Web -> tokens LLM + TTS."""
    transcript = (text or "").strip()
    asr_ms = 0.0

    if audio is not None and not transcript:
        audio_bytes = await _read_bounded(audio, MAX_AUDIO_BYTES, "Fichier audio")
        if audio_bytes:
            asr_res = await asyncio.to_thread(
                asr_engine.transcribe_bytes,
                audio_bytes,
                cfg.asr_language,
                cfg.offline_strict,
                beam_size=cfg.asr_beam_size,
                wake_word=cfg.wake_word,
                hotwords=cfg.asr_hotwords,
                vad_threshold=cfg.asr_vad_threshold,
            )
            transcript = asr_res["text"]
            asr_ms = asr_res["elapsed_ms"]

    image_data_url: str | None = None
    motion_info: dict[str, Any] | None = None
    if image is not None:
        image_bytes = await _read_bounded(image, MAX_IMAGE_BYTES, "Image")
        if image_bytes:
            motion_info = motion_detector.analyze(image_bytes)
            image_data_url = prepare_vision_data_url(image_bytes)

    parsed_local_action = parse_reminder_command(transcript) if (transcript and allow_control and cfg.windows_control_enabled) else None
    if parsed_local_action:
        if parsed_local_action["type"] == "reminder":
            item = add_reminder(parsed_local_action["text"], delay_minutes=parsed_local_action["delay_minutes"])
            spoken = f"C'est noté : rappel « {item['text']} » programmé dans {round(parsed_local_action['delay_minutes'], 1)} minutes."
            action_info = {"action": "reminder_add", "message": spoken, "item": item}
        else:
            evts = await asyncio.to_thread(get_upcoming_events, None, cfg.offline_strict, 1)
            if evts:
                summary_lines = [f"{e['summary']}" for e in evts[:4]]
                spoken = f"Vous avez {len(evts)} rendez-vous prévus : " + ", ".join(summary_lines) + "."
            else:
                spoken = "Aucun rendez-vous trouvé pour aujourd'hui dans vos calendriers configurés."
            action_info = {"action": "calendar_today", "message": spoken, "events": evts}

        async def local_action_gen() -> AsyncIterator[str]:
            yield _sse_event("meta", {"transcript": transcript, "sources": [], "rag_sources": [], "web_search_used": False, "motion": motion_info, "asr_ms": asr_ms})
            yield _sse_event("control", action_info)
            yield _sse_event("token", {"delta": spoken})
            tts_ms = 0.0
            if speak and spoken:
                try:
                    wav_bytes, tts_ms = await asyncio.to_thread(
                        tts_engine.synthesize_wav,
                        spoken,
                        cfg.tts_voice,
                        cfg.tts_speaker_id,
                        cfg.tts_length_scale,
                    )
                    yield _sse_event("audio", {"index": 0, "text": spoken, "wav_b64": base64.b64encode(wav_bytes).decode("ascii"), "tts_ms": tts_ms})
                except (FileNotFoundError, RuntimeError):
                    pass
            yield _sse_event("done", {"reply": spoken, "model": "local-actions", "control": action_info, "web_search_used": False, "sources": [], "rag_sources": [], "latencies_ms": {"asr": asr_ms, "llm": 0.0, "tts": tts_ms}})

        return StreamingResponse(
            local_action_gen(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    parsed_cmd = parse_voice_command(transcript) if transcript else None
    if parsed_cmd and parsed_cmd["action"] == "screen_vision":
        # Capture permissions are granted by the desktop UI, not untrusted speech.
        screen_capture = False
        parsed_cmd = None
    if screen_capture and not image_data_url:
        try:
            image_data_url = await asyncio.to_thread(capture_screen_data_url)
        except Exception:
            pass

    if parsed_cmd and allow_control and (parsed_cmd["action"] in {"standby_on", "standby_off"} or cfg.windows_control_enabled):
        if guardian_paused(orvion_data_dir()) or protected_control(parsed_cmd["action"], parsed_cmd.get("arg", "")):
            ctrl_res = {"ok": False, "executed": False, "action": parsed_cmd["action"], "message": "Confirmez cette action dans Orvion Guardian.", "spoken_reply": "Cette action exige une validation dans Orvion."}
        elif cfg.offline_strict and is_network_control(parsed_cmd["action"], parsed_cmd.get("arg", "")):
            ctrl_res = {"ok": False, "executed": False, "action": parsed_cmd["action"],
                        "message": "Mode hors-ligne strict : lancement du navigateur ou navigation bloqués.",
                        "spoken_reply": "Le mode hors-ligne strict bloque cette action."}
        else:
            ctrl_res = execute_action(
                parsed_cmd["action"],
                arg=parsed_cmd.get("arg", ""),
                confirmed=False,
                dry_run=is_dry_run_env(),
            )
        spoken = str(ctrl_res.get("spoken_reply") or ctrl_res.get("message") or "Fait.")

        async def control_gen() -> AsyncIterator[str]:
            yield _sse_event(
                "meta",
                {
                    "transcript": transcript,
                    "sources": [],
                    "rag_sources": [],
                    "web_search_used": False,
                    "motion": motion_info,
                    "asr_ms": asr_ms,
                },
            )
            yield _sse_event("control", ctrl_res)
            yield _sse_event("token", {"delta": spoken})
            tts_ms = 0.0
            if speak and spoken:
                try:
                    wav_bytes, tts_ms = await asyncio.to_thread(
                        tts_engine.synthesize_wav,
                        spoken,
                        cfg.tts_voice,
                        cfg.tts_speaker_id,
                        cfg.tts_length_scale,
                    )
                    yield _sse_event(
                        "audio",
                        {
                            "index": 0,
                            "text": spoken,
                            "wav_b64": base64.b64encode(wav_bytes).decode("ascii"),
                            "tts_ms": tts_ms,
                        },
                    )
                except FileNotFoundError:
                    pass
            yield _sse_event(
                "done",
                {
                    "reply": spoken,
                    "model": "windows-control",
                    "control": ctrl_res,
                    "web_search_used": False,
                    "sources": [],
                    "rag_sources": [],
                    "latencies_ms": {"asr": asr_ms, "llm": 0.0, "tts": tts_ms},
                },
            )

        return StreamingResponse(
            control_gen(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    if not transcript and not image_data_url:
        raise HTTPException(status_code=400, detail="Fournissez du texte, de l'audio ou une image.")

    sources: list[dict[str, str]] = []
    web_search_used = False
    mode = str(web_search or "auto").strip().lower()
    want_search = (
        not cfg.offline_strict
        and cfg.web_search_enabled
        and bool(transcript)
        and (mode == "true" or (mode == "auto" and cfg.web_search_auto and should_trigger_web_search(transcript)))
    )
    llm_user_text = transcript
    rag_hits: list[dict[str, Any]] = []
    if transcript:
        rag_hits = search_rag(
            transcript,
            top_k=3,
            use_embeddings=cfg.rag_embeddings_enabled,
            ollama_port=cfg.ollama_port,
            embedding_model=cfg.rag_embedding_model,
        )
    rag_sources = list(dict.fromkeys(h["doc_name"] for h in rag_hits))
    if rag_hits:
        llm_user_text = f"{format_rag_context(rag_hits)}\n\n{llm_user_text}"

    if want_search:
        sources = await asyncio.to_thread(search_web, transcript, cfg.web_search_max_results)
        if sources:
            web_search_used = True
            llm_user_text = f"{format_search_context(transcript, sources)}\n\nQuestion utilisateur : {llm_user_text}"

    mem_ctx = load_memory_context()
    effective_cfg = cfg
    if mem_ctx:
        from dataclasses import replace as _dc_replace

        effective_cfg = _dc_replace(cfg, system_prompt=f"{cfg.system_prompt}\n\n{mem_ctx}")

    history: list[dict[str, str]] = []
    if history_json:
        try:
            parsed = json.loads(history_json)
            if isinstance(parsed, list):
                history = [x for x in parsed if isinstance(x, dict)]
        except json.JSONDecodeError:
            history = []

    async def event_gen() -> AsyncIterator[str]:
        yield _sse_event(
            "meta",
            {
                "transcript": transcript,
                "sources": sources,
                "rag_sources": rag_sources,
                "web_search_used": web_search_used,
                "motion": motion_info,
                "asr_ms": asr_ms,
            },
        )
        full_reply = ""
        sentence_buf = ""
        audio_idx = 0
        total_tts_ms = 0.0
        llm_ms = 0.0
        model_id = ""
        tts_warning: str | None = None

        async def _emit_sentence(sentence: str) -> str | None:
            nonlocal audio_idx, total_tts_ms, tts_warning
            if not speak or not sentence.strip():
                return None
            try:
                wav_bytes, tts_ms = await asyncio.to_thread(
                    tts_engine.synthesize_wav,
                    sentence.strip(),
                    cfg.tts_voice,
                    cfg.tts_speaker_id,
                    cfg.tts_length_scale,
                )
                total_tts_ms += tts_ms
                idx = audio_idx
                audio_idx += 1
                return _sse_event(
                    "audio",
                    {
                        "index": idx,
                        "text": sentence.strip(),
                        "wav_b64": base64.b64encode(wav_bytes).decode("ascii"),
                        "tts_ms": tts_ms,
                    },
                )
            except (FileNotFoundError, RuntimeError) as exc:
                tts_warning = str(exc)
                return None

        try:
            async for item in llm_client.chat_stream(
                effective_cfg,
                user_text=llm_user_text,
                image_data_url=image_data_url,
                history=history,
            ):
                if item["type"] == "token":
                    delta = item["delta"]
                    model_id = item["model"]
                    full_reply += delta
                    sentence_buf += delta
                    yield _sse_event("token", {"delta": delta})
                    ready, sentence_buf = pop_complete_sentences(sentence_buf)
                    for sentence in ready:
                        ev = await _emit_sentence(sentence)
                        if ev:
                            yield ev
                elif item["type"] == "done":
                    model_id = item["model"]
                    llm_ms = item["elapsed_ms"]

            if sentence_buf.strip():
                ev = await _emit_sentence(sentence_buf.strip())
                if ev:
                    yield ev

            yield _sse_event(
                "done",
                {
                    "reply": full_reply.strip(),
                    "model": model_id,
                    "tts_warning": tts_warning,
                    "web_search_used": web_search_used,
                    "sources": sources,
                    "rag_sources": rag_sources,
                    "latencies_ms": {
                        "asr": asr_ms,
                        "llm": llm_ms,
                        "tts": round(total_tts_ms, 1),
                    },
                },
            )
        except Exception as exc:
            yield _sse_event("error", {"detail": f"LLM local inaccessible : {exc}"})

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/interact")
async def api_interact(
    text: str | None = Form(default=None),
    audio: UploadFile | None = File(default=None),
    image: UploadFile | None = File(default=None),
    history_json: str | None = Form(default=None),
    speak: bool = Form(default=True),
    web_search: str = Form(default="auto"),
) -> dict[str, Any]:
    """Pipeline complet en un appel : Audio (ASR) + Image (Vision) + Web optionnel -> LLM -> Voix (TTS)."""
    transcript = (text or "").strip()
    asr_ms = 0.0

    if audio is not None and not transcript:
        audio_bytes = await _read_bounded(audio, MAX_AUDIO_BYTES, "Fichier audio")
        if audio_bytes:
            asr_res = asr_engine.transcribe_bytes(
                audio_bytes,
                language=cfg.asr_language,
                local_files_only=cfg.offline_strict,
            )
            transcript = asr_res["text"]
            asr_ms = asr_res["elapsed_ms"]

    image_data_url: str | None = None
    motion_info: dict[str, Any] | None = None
    if image is not None:
        image_bytes = await _read_bounded(image, MAX_IMAGE_BYTES, "Image")
        if image_bytes:
            motion_info = motion_detector.analyze(image_bytes)
            image_data_url = prepare_vision_data_url(image_bytes)

    if not transcript and not image_data_url:
        raise HTTPException(status_code=400, detail="Fournissez du texte, de l'audio ou une image.")

    sources: list[dict[str, str]] = []
    web_search_used = False
    mode = str(web_search or "auto").strip().lower()
    want_search = (
        not cfg.offline_strict
        and cfg.web_search_enabled
        and bool(transcript)
        and (mode == "true" or (mode == "auto" and cfg.web_search_auto and should_trigger_web_search(transcript)))
    )
    llm_user_text = transcript
    rag_hits_sync: list[dict[str, Any]] = []
    if transcript:
        rag_hits_sync = search_rag(transcript, top_k=3)
    rag_sources_sync = list(dict.fromkeys(h["doc_name"] for h in rag_hits_sync))
    if rag_hits_sync:
        llm_user_text = f"{format_rag_context(rag_hits_sync)}\n\n{llm_user_text}"

    if want_search:
        sources = search_web(transcript, max_results=cfg.web_search_max_results)
        if sources:
            web_search_used = True
            llm_user_text = f"{format_search_context(transcript, sources)}\n\nQuestion utilisateur : {llm_user_text}"

    mem_ctx_sync = load_memory_context()
    effective_cfg_sync = cfg
    if mem_ctx_sync:
        from dataclasses import replace as _dc_replace

        effective_cfg_sync = _dc_replace(cfg, system_prompt=f"{cfg.system_prompt}\n\n{mem_ctx_sync}")

    history: list[dict[str, str]] = []
    if history_json:
        try:
            parsed = json.loads(history_json)
            if isinstance(parsed, list):
                history = [x for x in parsed if isinstance(x, dict)]
        except json.JSONDecodeError:
            history = []

    try:
        llm_res = await llm_client.chat(
            effective_cfg_sync,
            user_text=llm_user_text,
            image_data_url=image_data_url,
            history=history,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM local inaccessible : {exc}") from exc

    reply = llm_res["reply"]
    audio_wav_b64: str | None = None
    tts_ms = 0.0
    tts_warning: str | None = None
    if speak and reply:
        try:
            wav_bytes, tts_ms = tts_engine.synthesize_wav(
                reply,
                voice_id=cfg.tts_voice,
                speaker_id=cfg.tts_speaker_id,
                length_scale=cfg.tts_length_scale,
            )
            audio_wav_b64 = base64.b64encode(wav_bytes).decode("ascii")
        except FileNotFoundError as exc:
            tts_warning = str(exc)

    return {
        "ok": True,
        "transcript": transcript,
        "reply": reply,
        "model": llm_res["model"],
        "audio_wav_b64": audio_wav_b64,
        "tts_warning": tts_warning,
        "motion": motion_info,
        "web_search_used": web_search_used,
        "sources": sources,
        "rag_sources": rag_sources_sync,
        "latencies_ms": {
            "asr": asr_ms,
            "llm": llm_res["elapsed_ms"],
            "tts": tts_ms,
        },
    }
