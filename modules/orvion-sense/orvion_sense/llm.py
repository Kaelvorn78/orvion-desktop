# SPDX-License-Identifier: GPL-3.0-only
"""Client HTTP asynchrone compatible OpenAI (Strata, Ollama, LM Studio) avec support Vision."""

from __future__ import annotations

import json
import re
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from .config import SenseConfig

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?…])\s+|\n+")


def pop_complete_sentences(buffer: str, min_chars: int = 24) -> tuple[list[str], str]:
    """Extrait les phrases complètes prêtes pour la synthèse TTS et retourne le reste du buffer."""
    parts = _SENTENCE_SPLIT_RE.split(buffer)
    if len(parts) <= 1:
        return [], buffer
    ready: list[str] = []
    acc = ""
    for chunk in parts[:-1]:
        piece = chunk.strip()
        if not piece:
            continue
        acc = f"{acc} {piece}".strip() if acc else piece
        if len(acc) >= min_chars:
            ready.append(acc)
            acc = ""
    tail = f"{acc} {parts[-1]}".strip() if acc else parts[-1]
    return ready, tail


class LocalLlmClient:
    """Interroge le moteur LLM local sans stocker de conversations sur disque."""

    async def resolve_model_id(self, cfg: SenseConfig, client: httpx.AsyncClient) -> str:
        if cfg.llm_model:
            return cfg.llm_model
        resp = await client.get(f"{cfg.llm_base_url}/models", timeout=5.0)
        resp.raise_for_status()
        payload = resp.json()
        items = payload.get("data") or []
        if not items:
            raise RuntimeError("Aucun modèle exposé par le serveur LLM local.")
        return str(items[0]["id"])

    async def probe(self, cfg: SenseConfig) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
        try:
            async with httpx.AsyncClient(headers=headers, timeout=4.0) as client:
                model_id = await self.resolve_model_id(cfg, client)
                return {"online": True, "endpoint": cfg.llm_base_url, "model": model_id}
        except Exception as exc:
            return {"online": False, "endpoint": cfg.llm_base_url, "error": str(exc)}

    def _build_messages(
        self,
        cfg: SenseConfig,
        user_text: str,
        image_data_url: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> list[dict[str, Any]]:
        clean = (user_text or "").strip()
        if not clean and not image_data_url:
            raise ValueError("Message vide.")

        messages: list[dict[str, Any]] = []
        if cfg.system_prompt:
            messages.append({"role": "system", "content": cfg.system_prompt})

        for item in (history or [])[-8:]:
            role = item.get("role")
            content = str(item.get("content", "")).strip()
            if role in {"user", "assistant"} and content:
                messages.append({"role": role, "content": content})

        if image_data_url:
            user_content: Any = [
                {"type": "text", "text": clean or "Décris brièvement ce que tu vois."},
                {"type": "image_url", "image_url": {"url": image_data_url}},
            ]
        else:
            user_content = clean
        messages.append({"role": "user", "content": user_content})
        return messages

    async def chat(
        self,
        cfg: SenseConfig,
        user_text: str,
        image_data_url: str | None = None,
        history: list[dict[str, str]] | None = None,
        max_tokens: int = 380,
    ) -> dict[str, Any]:
        messages = self._build_messages(cfg, user_text, image_data_url, history)
        headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
        t0 = time.perf_counter()
        async with httpx.AsyncClient(headers=headers, timeout=90.0) as client:
            model_id = await self.resolve_model_id(cfg, client)
            body: dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "max_tokens": max(32, min(1500, int(max_tokens))),
                "temperature": 0.65,
            }
            if cfg.llm_reasoning_none:
                body["reasoning_effort"] = "none"

            resp = await client.post(f"{cfg.llm_base_url}/chat/completions", json=body)
            resp.raise_for_status()
            data = resp.json()

        choices = data.get("choices") or []
        reply = ""
        if choices:
            msg = choices[0].get("message") or {}
            reply = str(msg.get("content") or "").strip()

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"reply": reply, "model": model_id, "elapsed_ms": elapsed_ms}

    async def chat_stream(
        self,
        cfg: SenseConfig,
        user_text: str,
        image_data_url: str | None = None,
        history: list[dict[str, str]] | None = None,
        max_tokens: int = 380,
    ) -> AsyncIterator[dict[str, Any]]:
        """Diffuse les tokens SSE du LLM local (OpenAI-compatible stream=True)."""
        messages = self._build_messages(cfg, user_text, image_data_url, history)
        headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
        t0 = time.perf_counter()
        async with httpx.AsyncClient(headers=headers, timeout=90.0) as client:
            model_id = await self.resolve_model_id(cfg, client)
            body: dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "max_tokens": max(32, min(1500, int(max_tokens))),
                "temperature": 0.65,
                "stream": True,
            }
            if cfg.llm_reasoning_none:
                body["reasoning_effort"] = "none"

            async with client.stream("POST", f"{cfg.llm_base_url}/chat/completions", json=body) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        break
                    try:
                        chunk = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    choices = chunk.get("choices") or []
                    if not choices:
                        continue
                    delta = (choices[0].get("delta") or {}).get("content")
                    if delta:
                        yield {"type": "token", "delta": str(delta), "model": model_id}

        yield {
            "type": "done",
            "model": model_id,
            "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
        }
