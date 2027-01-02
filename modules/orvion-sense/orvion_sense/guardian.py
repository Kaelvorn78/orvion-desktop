"""Shared Guardian pause and one-use authorization for local Sense controls.
The same-account OS user remains the security boundary, not the local file key.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import threading
import time
from pathlib import Path

PROTECTED = frozenset({
    "window_close", "close_desktop", "lock_screen", "sleep_pc", "restart_pc", "shutdown_pc",
    "copy", "paste", "cut", "undo", "redo", "save_file", "press_enter", "type_text",
    "screen_vision", "screenshot_tool", "clipboard_history", "edge_search", "edge_open_url",
    "browser_close_tab",
})
UNTARGETED = frozenset({"type_text","copy","paste","cut","undo","redo","save_file","press_enter","window_close","close_desktop"})
_lock = threading.Lock()
_used: dict[str, int] = {}


def is_paused(data_dir: Path) -> bool:
    file = data_dir / "guardian.json"
    try:
        if file.is_symlink() or file.stat().st_size > 128 * 1024:
            return True
        state = json.loads(file.read_text(encoding="utf-8"))
        return not (state.get("version") == 1 and state.get("paused") is False)
    except FileNotFoundError:
        return False
    except (OSError, ValueError, AttributeError):
        return True


def protected_control(action: str, arg: str = "") -> bool:
    return action in PROTECTED or (action == "open_app" and arg.lower() in {"terminal", "taskmgr"})


def verify_ticket(data_dir: Path, action: str, arg: str, token: str, now: int | None = None) -> bool:
    if is_paused(data_dir) or not re.fullmatch(r"[0-9]{1,14}\.[a-f0-9]{32}\.[a-f0-9]{64}", token or ""):
        return False
    timestamp, nonce, signature = token.split(".")
    current = int(time.time()) if now is None else now
    stamp = int(timestamp)
    if abs(current - stamp) > 30:
        return False
    try:
        file = data_dir / "guardian-bridge.key"
        if file.is_symlink() or file.stat().st_size != 32:
            return False
        key = file.read_bytes()
        encoded = arg.encode("utf-8")
        prefix = f"{timestamp}:{nonce}:{action}:{len(encoded)}:".encode("utf-8")
        expected = hmac.new(key, prefix + encoded, hashlib.sha256).hexdigest()
    except (OSError, UnicodeError):
        return False
    if not hmac.compare_digest(signature, expected):
        return False
    with _lock:
        for old in [n for n, expiry in _used.items() if expiry < current]:
            del _used[old]
        if nonce in _used or len(_used) >= 1024:
            return False
        _used[nonce] = current + 60
    return True
