# SPDX-License-Identifier: GPL-3.0-only
"""Reconnaissance vocale locale haute précision via faster-whisper (MIT)."""

from __future__ import annotations

import io
import os
import re
import threading
import time
import unicodedata
from pathlib import Path
from typing import Any

import numpy as np

WHISPER_MODELS: dict[str, dict[str, Any]] = {
    "tiny": {"id": "tiny", "label": "Whisper Tiny (ultra-rapide)", "size_mb": 75, "license": "MIT"},
    "base": {"id": "base", "label": "Whisper Base (équilibré)", "size_mb": 145, "license": "MIT"},
    "small": {"id": "small", "label": "Whisper Small (recommandé FR)", "size_mb": 465, "license": "MIT"},
    "medium": {"id": "medium", "label": "Whisper Medium (haute précision)", "size_mb": 1500, "license": "MIT"},
    "large-v3-turbo": {"id": "large-v3-turbo", "label": "Whisper Large-v3-Turbo (max)", "size_mb": 1600, "license": "MIT"},
}

_DEFAULT_WAKE_ALIASES: dict[str, tuple[str, ...]] = {
    "orvion": (
        "orvion", "orion", "orbion", "orvian", "orvillon",
        "horvion", "orvions", "aurion", "orvyon", "orviyon",
        "orvione", "orvignon", "horion", "orbiyon", "au rayon",
        "orvianne",
    ),
}

_HALLUCINATION_PATTERNS = (
    re.compile(r"sous[\s-]?titr\w*.*", re.IGNORECASE),
    re.compile(r"merci\s+d['’]avoir\s+regard\w*.*", re.IGNORECASE),
    re.compile(r"merci\s+de\s+votre\s+attention.*", re.IGNORECASE),
    re.compile(r"\bamara\.org\b.*", re.IGNORECASE),
    re.compile(r"\bst['’]?501\b.*", re.IGNORECASE),
    re.compile(r"thanks?\s+for\s+watching.*", re.IGNORECASE),
    re.compile(r"thank\s+you\s+for\s+watching.*", re.IGNORECASE),
    re.compile(r"please\s+subscribe.*", re.IGNORECASE),
    re.compile(r"transcribed\s+by.*", re.IGNORECASE),
    re.compile(r"\[?\s*musique\s*\]?", re.IGNORECASE),
    re.compile(r"\(?\s*applaudissements\s*\)?", re.IGNORECASE),
    re.compile(r"\[?\s*music\s*\]?", re.IGNORECASE),
    re.compile(r"\(?\s*applause\s*\)?", re.IGNORECASE),
)


def _strip_accents(text: str) -> str:
    norm = unicodedata.normalize("NFD", text or "")
    return "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        curr = [i]
        for j, cb in enumerate(b, start=1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def preprocess_audio_16k(pcm: np.ndarray) -> tuple[np.ndarray, bool]:
    """Prétraitement audio pur NumPy : retrait DC, passe-haut doux, rejet silence, normalisation."""
    if pcm.size == 0:
        return np.zeros(0, dtype=np.float32), False

    x = np.asarray(pcm, dtype=np.float32).reshape(-1)
    # 1. Suppression de l'offset DC
    x = x - float(np.mean(x))

    # 2. Filtre passe-haut ~60–80 Hz (soustraction moyenne glissante O(N) sur 200 éch. @ 16 kHz)
    win = 200
    if x.size > win:
        pad_left = win // 2
        pad_right = win - pad_left
        padded = np.pad(x, (pad_left, pad_right), mode="edge")
        csum = np.empty(padded.size + 1, dtype=np.float64)
        csum[0] = 0.0
        np.cumsum(padded, dtype=np.float64, out=csum[1:])
        ma = ((csum[win:] - csum[:-win]) / float(win)).astype(np.float32)
        if ma.size > x.size:
            ma = ma[: x.size]
        x = x - ma

    # 3. Détection silence numérique (évite les hallucinations Whisper sur silence pur)
    peak = float(np.max(np.abs(x)))
    if peak < 0.003:
        return np.zeros(x.shape, dtype=np.float32), False

    # 4. Normalisation adaptative douce vers RMS cible 0.09 (gain borné [0.5, 8.0])
    rms = float(np.sqrt(np.mean(x * x)))
    if rms > 1e-6:
        gain = max(0.5, min(8.0, 0.09 / rms))
        x = x * gain

    x = np.clip(x, -0.95, 0.95).astype(np.float32)
    return x, True


def clean_transcript(text: str, segments: list[Any] | None = None) -> str:
    """Filtre les segments peu fiables et supprime les hallucinations classiques de Whisper."""
    if segments is not None:
        kept: list[str] = []
        for seg in segments:
            seg_text = str(getattr(seg, "text", "") or "").strip()
            if not seg_text:
                continue
            no_speech = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
            avg_logprob = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
            comp_ratio = float(getattr(seg, "compression_ratio", 0.0) or 0.0)
            if (no_speech > 0.78 and avg_logprob < -1.1) or comp_ratio > 2.4:
                continue
            kept.append(seg_text)
        raw = " ".join(kept).strip()
    else:
        raw = str(text or "").strip()

    if not raw:
        return ""

    norm = _strip_accents(raw).strip()
    for pat in _HALLUCINATION_PATTERNS:
        norm = pat.sub("", norm)
        raw = pat.sub("", raw)

    # Nettoyage des espaces et ponctuations orphelines
    cleaned = re.sub(r"\s+", " ", raw).strip(" \t\r\n")
    if not re.search(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9]", cleaned):
        return ""
    if not re.search(r"[A-Za-z0-9]", norm):
        return ""
    return cleaned


def build_initial_prompt(language: str, wake_word: str = "orvion", extra_hotwords: str = "") -> str:
    """Construit un prompt initial concis pour guider Whisper sur le vocabulaire Orvion."""
    ww = (wake_word or "orvion").strip() or "orvion"
    ww_cap = ww[:1].upper() + ww[1:]
    extras = [w.strip() for w in re.split(r"[,;\n]+", extra_hotwords or "") if w.strip()]
    extra_str = f", {', '.join(extras[:12])}" if extras else ""
    if str(language or "fr").lower().startswith("en"):
        return (
            f"{ww_cap}, Strata, Ollama, Telegram, Standby Mode, Minority Report, AirControl, RAG, "
            f"Edge, tab, previous page, refresh, scroll down, window, Windows sleep, screenshot, settings, calculator, weather, calendar, volume, pause, next track{extra_str}."
        )
    return (
        f"{ww_cap}, Strata, Ollama, Telegram, Mode Veille, Minority Report, AirControl, RAG, "
        f"Edge, onglet, page précédente, actualise, descends, fenêtre, veille Windows, capture d'écran, paramètres, calculatrice, météo, calendrier, volume, pause, piste suivante{extra_str}."
    )


def build_hotwords(wake_word: str = "orvion", extra_hotwords: str = "") -> str:
    """Construit la chaîne de mots-clés prioritaire pour le beam search faster-whisper."""
    ww = (wake_word or "orvion").strip() or "orvion"
    ww_cap = ww[:1].upper() + ww[1:]
    items = [ww_cap, "Edge", "AirControl", "Strata", "Ollama", "Telegram", "RAG", "Minority Report"]
    for w in re.split(r"[,;\n]+", extra_hotwords or ""):
        clean = w.strip()
        if clean and clean.lower() not in {x.lower() for x in items}:
            items.append(clean)
    return ", ".join(items[:24])


def match_wake_word(transcript: str, wake_word: str = "orvion") -> tuple[bool, str]:
    """Détecte le mot d'activation (alias + tolérance Levenshtein bornée) et renvoie (trouvé, commande)."""
    raw = (transcript or "").strip()
    if not raw:
        return False, ""
    target = _strip_accents(wake_word).lower().strip() or "orvion"
    variants = list(_DEFAULT_WAKE_ALIASES.get(target, (target,)))
    if target not in variants:
        variants.insert(0, target)

    norm_raw = _strip_accents(raw)
    pattern = r"\b(?:" + "|".join(re.escape(v) for v in variants) + r")\b[\s,.:;!?-]*"
    m = re.search(pattern, norm_raw, flags=re.IGNORECASE)
    if m:
        remainder = raw[m.end():].lstrip(" ,.:;!?-\t\n").strip()
        return True, remainder

    # Fallback flou Levenshtein sur les 4 premiers mots (mots >= 5 caractères uniquement)
    if len(target) >= 5:
        max_dist = 1 if len(target) == 5 else 2
        for idx, tok_match in enumerate(re.finditer(r"[A-Za-z0-9]+", norm_raw)):
            if idx >= 4:
                break
            token = tok_match.group(0).lower()
            if len(token) <= 3 or abs(len(token) - len(target)) > max_dist:
                continue
            if _levenshtein(token, target) <= max_dist:
                end_pos = tok_match.end()
                remainder = raw[end_pos:].lstrip(" ,.:;!?-\t\n").strip()
                return True, remainder

    return False, ""


def decode_audio_16k_mono(audio_bytes: bytes) -> np.ndarray:
    """Décode WAV/WebM/OGG/MP3 en mono 16 kHz float32 (compatible PyAV 12–19+)."""
    import av

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks: list[np.ndarray] = []
    with av.open(io.BytesIO(audio_bytes), mode="r") as container:
        audio_stream = next((s for s in container.streams if s.type == "audio"), None)
        if audio_stream is None:
            raise ValueError("Aucune piste audio trouvée dans le flux.")
        for frame in container.decode(audio_stream):
            for resampled in resampler.resample(frame):
                arr = resampled.to_ndarray()
                chunks.append(arr.reshape(-1))
        for resampled in resampler.resample(None):
            arr = resampled.to_ndarray()
            chunks.append(arr.reshape(-1))

    if not chunks:
        raise ValueError("Flux audio vide après décodage.")
    pcm = np.concatenate(chunks).astype(np.float32) / 32768.0
    return pcm


class AsrEngine:
    """Charge paresseusement faster-whisper sur CPU (int8 multithreadé) pour préserver la VRAM."""

    def __init__(self, model_name: str, device: str, compute_type: str, models_dir: Path) -> None:
        self.model_name = model_name
        self.device = device
        self.compute_type = compute_type
        self.models_dir = models_dir
        self._model: Any = None
        self._loaded_key: tuple[str, str, str] | None = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def reconfigure(self, model_name: str, device: str, compute_type: str) -> None:
        key = (model_name, device, compute_type)
        with self._lock:
            self.model_name = model_name
            self.device = device
            self.compute_type = compute_type
            if self._loaded_key != key:
                self._model = None
                self._loaded_key = None

    def _ensure_loaded(self, local_files_only: bool = False) -> Any:
        key = (self.model_name, self.device, self.compute_type)
        if self._model is not None and self._loaded_key == key:
            return self._model

        from faster_whisper import WhisperModel

        download_root = self.models_dir / "whisper"
        download_root.mkdir(parents=True, exist_ok=True)
        kwargs: dict[str, Any] = {
            "device": self.device,
            "compute_type": self.compute_type,
            "download_root": str(download_root),
            "local_files_only": local_files_only,
        }
        if self.device == "cpu":
            kwargs["cpu_threads"] = min(8, max(4, (os.cpu_count() or 4) // 2))
        model = WhisperModel(self.model_name, **kwargs)
        self._model = model
        self._loaded_key = key
        return model

    def preload(self, local_files_only: bool = False) -> dict[str, Any]:
        """Précharge (et télécharge si absent) le modèle Whisper configuré."""
        t0 = time.perf_counter()
        with self._lock:
            self._ensure_loaded(local_files_only=local_files_only)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"model": self.model_name, "loaded": True, "elapsed_ms": elapsed_ms}

    def transcribe_bytes(
        self,
        audio_bytes: bytes,
        language: str = "fr",
        local_files_only: bool = False,
        *,
        beam_size: int = 3,
        wake_word: str = "orvion",
        hotwords: str = "",
        vad_threshold: float = 0.42,
        fast_mode: bool = False,
    ) -> dict[str, Any]:
        if not audio_bytes:
            raise ValueError("Flux audio vide.")
        t0 = time.perf_counter()
        raw_16k = decode_audio_16k_mono(audio_bytes)
        audio_16k, has_speech = preprocess_audio_16k(raw_16k)
        duration_sec = round(float(raw_16k.size) / 16000.0, 2)
        if not has_speech:
            return {
                "text": "",
                "language": language,
                "duration_sec": duration_sec,
                "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
                "model": self.model_name,
            }

        effective_beam = 1 if fast_mode else max(1, min(5, int(beam_size)))
        init_prompt = build_initial_prompt(language, wake_word=wake_word, extra_hotwords=hotwords)
        hw = build_hotwords(wake_word=wake_word, extra_hotwords=hotwords)

        with self._lock:
            model = self._ensure_loaded(local_files_only=local_files_only)
            segments_gen, info = model.transcribe(
                audio_16k,
                language=language or None,
                beam_size=effective_beam,
                best_of=effective_beam,
                condition_on_previous_text=False,
                repetition_penalty=1.05,
                no_repeat_ngram_size=3,
                no_speech_threshold=0.6,
                log_prob_threshold=-1.0,
                compression_ratio_threshold=2.2,
                hallucination_silence_threshold=1.5,
                vad_filter=True,
                vad_parameters={
                    "min_silence_duration_ms": 350,
                    "speech_pad_ms": 240,
                    "threshold": float(max(0.15, min(0.85, vad_threshold))),
                },
                initial_prompt=init_prompt,
                hotwords=hw,
            )
            seg_list = list(segments_gen)
            text = clean_transcript("", segments=seg_list)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {
            "text": text,
            "language": getattr(info, "language", language),
            "duration_sec": round(float(getattr(info, "duration", duration_sec)), 2),
            "elapsed_ms": elapsed_ms,
            "model": self.model_name,
        }
