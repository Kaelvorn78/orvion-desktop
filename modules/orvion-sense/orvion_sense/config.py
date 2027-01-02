# SPDX-License-Identifier: GPL-3.0-only
"""Gestion de configuration locale pour Orvion Sense (TOML + variables d'environnement)."""

from __future__ import annotations

import os
import sys
import tomllib
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any


def default_data_dir() -> Path:
    if sys.platform == "darwin":
        return Path(os.environ.get("ORVION_DATA_DIR") or Path.home() / "Library" / "Application Support" / "Orvion") / "sense"
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        return Path(local_app_data) / "Orvion" / "sense"
    return Path.home() / ".local" / "share" / "orvion-sense"


def default_config_path() -> Path:
    env_cfg = os.environ.get("ORVION_SENSE_CONFIG")
    if env_cfg:
        return Path(env_cfg)
    return default_data_dir() / "config.toml"


ALLOWED_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


@dataclass
class SenseConfig:
    host: str = "127.0.0.1"
    port: int = 8790
    llm_base_url: str = "http://127.0.0.1:11434/v1" if sys.platform == "darwin" else "http://127.0.0.1:8080/v1"
    llm_model: str = ""
    llm_api_key: str = "orvion-local"
    llm_reasoning_none: bool = True
    system_prompt: str = (
        "Tu es Orvion, un assistant IA local, privé, naturel et utile. "
        "Réponds en français de façon claire et concise, adaptée à une lecture vocale "
        "(évite le Markdown lourd, les tableaux et les listes interminables)."
    )
    asr_model: str = "small"
    asr_device: str = "cpu"
    asr_compute_type: str = "int8"
    asr_language: str = "fr"
    asr_beam_size: int = 3
    asr_hotwords: str = ""
    asr_vad_threshold: float = 0.42
    wake_word: str = "orvion"
    tts_voice: str = "macos:fr-FR" if sys.platform == "darwin" else "fr_FR-siwis-medium"
    tts_speaker_id: int | None = None
    tts_length_scale: float = 1.0
    motion_threshold: float = 0.045
    web_search_enabled: bool = True
    web_search_auto: bool = True
    web_search_max_results: int = 5
    windows_control_enabled: bool = sys.platform != 'darwin'
    gestures_enabled: bool = False
    offline_strict: bool = False
    theme: str = "dark"
    weather_city: str = "Paris"
    weather_lat: float = 48.8566
    weather_lon: float = 2.3522
    ollama_port: int = 11434
    rag_embeddings_enabled: bool = False
    rag_embedding_model: str = "nomic-embed-text"
    models_dir: str = field(default_factory=lambda: str(default_data_dir() / "models"))

    def to_public_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data.pop("llm_api_key", None)
        data["llm_api_key_configured"] = bool(self.llm_api_key)
        return data


def _sanitize_host(host: str) -> str:
    clean = str(host or "127.0.0.1").strip()
    if clean not in ALLOWED_LOCAL_HOSTS:
        # Sécurité par défaut : Orvion Sense n'écoute que sur la boucle locale
        return "127.0.0.1"
    return clean


def load_config(path: Path | None = None) -> SenseConfig:
    cfg = SenseConfig()
    cfg_path = path or default_config_path()

    if cfg_path.exists():
        raw = tomllib.loads(cfg_path.read_text(encoding="utf-8"))
        for key, value in raw.items():
            if hasattr(cfg, key):
                setattr(cfg, key, value)

    # Surcharges par variables d'environnement
    env_map: dict[str, tuple[str, Any]] = {
        "ORVION_SENSE_HOST": ("host", str),
        "ORVION_SENSE_PORT": ("port", int),
        "ORVION_SENSE_LLM_URL": ("llm_base_url", str),
        "ORVION_SENSE_LLM_MODEL": ("llm_model", str),
        "ORVION_SENSE_LLM_KEY": ("llm_api_key", str),
        "ORVION_SENSE_ASR_MODEL": ("asr_model", str),
        "ORVION_SENSE_ASR_DEVICE": ("asr_device", str),
        "ORVION_SENSE_TTS_VOICE": ("tts_voice", str),
        "ORVION_SENSE_MODELS_DIR": ("models_dir", str),
    }
    for env_name, (attr, caster) in env_map.items():
        val = os.environ.get(env_name)
        if val is not None and val.strip() != "":
            try:
                setattr(cfg, attr, caster(val.strip()))
            except ValueError:
                pass

    cfg.host = _sanitize_host(cfg.host)
    if sys.platform == 'darwin':
        cfg.windows_control_enabled = False
        cfg.gestures_enabled = False
    if not (1024 <= int(cfg.port) <= 65535):
        cfg.port = 8790
    cfg.port = int(cfg.port)
    cfg.asr_device = "cuda" if sys.platform != "darwin" and cfg.asr_device == "cuda" else "cpu"
    cfg.asr_beam_size = max(1, min(5, int(cfg.asr_beam_size or 3)))
    cfg.asr_vad_threshold = max(0.15, min(0.85, float(cfg.asr_vad_threshold or 0.42)))
    cfg.llm_base_url = cfg.llm_base_url.rstrip("/")
    return cfg


def save_config(cfg: SenseConfig, path: Path | None = None) -> Path:
    cfg_path = path or default_config_path()
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    cfg.host = _sanitize_host(cfg.host)

    def _toml_val(v: Any) -> str:
        if isinstance(v, bool):
            return "true" if v else "false"
        if isinstance(v, (int, float)):
            return str(v)
        escaped = str(v).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
        return f'"{escaped}"'

    lines = ["# Configuration Orvion Sense (générée automatiquement)", ""]
    for key, val in asdict(cfg).items():
        if val is None:
            continue
        lines.append(f"{key} = {_toml_val(val)}")
    lines.append("")
    cfg_path.write_text("\n".join(lines), encoding="utf-8")
    return cfg_path
