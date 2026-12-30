# SPDX-License-Identifier: GPL-3.0-only
"""Widgets locaux (météo, agenda .ics RFC 5545, rappels/minuteurs) pour le miroir Orvion Sense."""

from __future__ import annotations

import json
import os
import sys
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

from .knowledge import orvion_data_dir


def _hermes_env_path() -> Path:
    if os.environ.get("ORVION_HERMES_ENV"):
        return Path(os.environ["ORVION_HERMES_ENV"])
    if sys.platform == "darwin":
        return Path.home() / ".hermes" / ".env"
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        return Path(local_app_data) / "hermes" / ".env"
    return Path.home() / ".local" / "share" / "hermes" / ".env"


def _read_env_vars(env_path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not env_path.exists():
        return out
    try:
        for raw in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    except Exception:
        return {}
    return out


def reminders_file(data_dir: Path | None = None) -> Path:
    return (data_dir or orvion_data_dir()) / "reminders.json"


def list_reminders(data_dir: Path | None = None) -> list[dict[str, Any]]:
    path = reminders_file(data_dir)
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            return raw
        if isinstance(raw, dict) and isinstance(raw.get("items"), list):
            return raw["items"]
    except Exception:
        return []
    return []


def add_reminder(
    text: str,
    delay_minutes: float = 10.0,
    data_dir: Path | None = None,
) -> dict[str, Any]:
    clean = (text or "").strip()[:200]
    if not clean:
        raise ValueError("Le texte du rappel est vide.")
    due = datetime.now(timezone.utc) + timedelta(minutes=max(0.1, float(delay_minutes)))
    item = {
        "id": str(uuid.uuid4()),
        "text": clean,
        "dueAt": due.isoformat().replace("+00:00", "Z"),
        "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "done": False,
    }
    items = list_reminders(data_dir)
    items.append(item)
    items.sort(key=lambda x: str(x.get("dueAt", "")))
    path = reminders_file(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"items": items[:100]}, indent=2, ensure_ascii=False), encoding="utf-8")
    return item


def parse_reminder_command(text: str) -> dict[str, Any] | None:
    raw = (text or "").strip()
    if not raw:
        return None
    m_fr = re.search(
        r"(?:rappelle[-\s]?moi|rappel|minuteur|timer)\s+(?:dans|de|pour)?\s*(\d+)\s*(s|sec|secondes?|min|minutes?|h|heures?)(?:\s+(?:de|d'|pour)\s+(.+))?",
        raw,
        flags=re.IGNORECASE,
    )
    if m_fr:
        amount = float(m_fr.group(1))
        unit = m_fr.group(2).lower()
        delay = amount / 60.0 if unit.startswith("s") else (amount * 60.0 if unit.startswith("h") else amount)
        label = (m_fr.group(3) or f"Minuteur {int(amount)} {unit}").strip().rstrip(".!?")
        return {"type": "reminder", "text": label, "delay_minutes": delay}
    if re.search(r"\b(mon agenda|mes rendez-vous|my calendar|my schedule|agenda du jour)\b", raw, flags=re.IGNORECASE):
        return {"type": "calendar"}
    return None


def _parse_ics_dt(raw: str) -> tuple[datetime | None, bool]:
    clean = (raw or "").strip()
    if re.fullmatch(r"\d{8}", clean):
        return datetime(int(clean[0:4]), int(clean[4:6]), int(clean[6:8]), tzinfo=timezone.utc), True
    m = re.fullmatch(r"(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?", clean)
    if m:
        y, mo, d, h, mi, s, z = m.groups()
        tz = timezone.utc if z == "Z" else datetime.now().astimezone().tzinfo
        return datetime(int(y), int(mo), int(d), int(h), int(mi), int(s), tzinfo=tz), False
    return None, False


def _unescape_ics(val: str) -> str:
    return (
        (val or "")
        .replace("\\n", " ")
        .replace("\\N", " ")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
        .strip()
    )


def parse_ics_events(
    ics_text: str,
    calendar_name: str = "Calendrier",
    start_dt: datetime | None = None,
    end_dt: datetime | None = None,
) -> list[dict[str, Any]]:
    unfolded = re.sub(r"\r?\n[ \t]", "", ics_text or "")
    events: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None
    for line in unfolded.splitlines():
        if line == "BEGIN:VEVENT":
            cur = {"summary": "", "start": None, "all_day": False, "location": ""}
            continue
        if line == "END:VEVENT":
            if cur and cur["start"] and cur["summary"]:
                dt: datetime = cur["start"]
                if (start_dt is None or dt >= start_dt) and (end_dt is None or dt <= end_dt):
                    events.append({
                        "calendar": calendar_name,
                        "summary": cur["summary"],
                        "start": dt.isoformat(),
                        "all_day": cur["all_day"],
                        "location": cur["location"],
                    })
            cur = None
            continue
        if cur is None or ":" not in line:
            continue
        key, val = line.split(":", 1)
        prop = key.split(";", 1)[0].upper()
        if prop == "SUMMARY":
            cur["summary"] = _unescape_ics(val)
        elif prop == "LOCATION":
            cur["location"] = _unescape_ics(val)
        elif prop == "DTSTART":
            dt, all_day = _parse_ics_dt(val)
            cur["start"] = dt
            cur["all_day"] = all_day
    events.sort(key=lambda e: e["start"])
    return events


def get_upcoming_events(
    env_path: Path | None = None,
    offline_strict: bool = False,
    days_ahead: int = 2,
) -> list[dict[str, Any]]:
    env = _read_env_vars(env_path or _hermes_env_path())
    sources = [
        ("CALENDAR_ICS_GOOGLE", "Google"),
        ("CALENDAR_ICS_ICLOUD", "iCloud"),
        ("CALENDAR_ICS_OUTLOOK", "Outlook"),
        ("CALENDAR_ICS_AUTRE", "Autre"),
    ]
    now_local = datetime.now().astimezone()
    start_dt = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    end_dt = start_dt + timedelta(days=max(1, days_ahead))
    out: list[dict[str, Any]] = []
    for key, label in sources:
        val = env.get(key, "").strip()
        if not val:
            continue
        try:
            content = ""
            if re.match(r"^(https?|webcal)://", val, flags=re.IGNORECASE):
                if offline_strict:
                    continue
                url = re.sub(r"^webcal://", "https://", val, flags=re.IGNORECASE)
                with httpx.Client(timeout=4.0) as client:
                    resp = client.get(url)
                    if resp.status_code == 200:
                        content = resp.text
            else:
                p = Path(val)
                if p.exists():
                    content = p.read_text(encoding="utf-8", errors="ignore")
            if content:
                out.extend(parse_ics_events(content, calendar_name=label, start_dt=start_dt, end_dt=end_dt))
        except Exception:
            continue
    out.sort(key=lambda e: e["start"])
    return out[:6]


def get_local_weather(city: str, lat: float, lon: float, offline_strict: bool = False) -> dict[str, Any] | None:
    if offline_strict:
        return None
    try:
        url = f"https://api.open-meteo.com/v1/forecast?latitude={float(lat)}&longitude={float(lon)}&current=temperature_2m,weather_code&timezone=auto"
        with httpx.Client(timeout=3.5) as client:
            r = client.get(url)
            if r.status_code != 200:
                return None
            cur = (r.json() or {}).get("current") or {}
            if "temperature_2m" not in cur:
                return None
            return {"city": city or "Paris", "temp_c": round(float(cur["temperature_2m"]))}
    except Exception:
        return None
