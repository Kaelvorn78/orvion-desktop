# SPDX-License-Identifier: GPL-3.0-only
"""Pilotage Windows sécurisé par liste blanche (Win32 ctypes pur, aucune commande shell arbitraire).
Inclut les actions spatiales « Minority Report » (fenêtres, bureaux virtuels, zoom, pointeur/glisser).
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import threading
import unicodedata
from typing import Any

# Codes de touches virtuelles Windows (VK_*)
_VK_VOLUME_MUTE = 0xAD
_VK_VOLUME_DOWN = 0xAE
_VK_VOLUME_UP = 0xAF
_VK_MEDIA_NEXT = 0xB0
_VK_MEDIA_PREV = 0xB1
_VK_MEDIA_PLAY_PAUSE = 0xB3
_VK_CONTROL = 0x11
_VK_MENU = 0x12  # Alt
_VK_TAB = 0x09
_VK_LWIN = 0x5B
_VK_LEFT = 0x25
_VK_UP = 0x26
_VK_RIGHT = 0x27
_VK_DOWN = 0x28
_VK_D = 0x44
_VK_OEM_PLUS = 0xBB
_VK_OEM_MINUS = 0xBD
_KEYEVENTF_KEYUP = 0x0002

# Constantes souris Win32
_MOUSEEVENTF_LEFTDOWN = 0x0002
_MOUSEEVENTF_LEFTUP = 0x0004
_MOUSEEVENTF_RIGHTDOWN = 0x0008
_MOUSEEVENTF_RIGHTUP = 0x0010
_MOUSEEVENTF_WHEEL = 0x0800

_pointer_lock = threading.Lock()
_drag_active = False

# Table stricte d'applications autorisées (pas d'exécution libre)
ALLOWED_APPS: dict[str, tuple[str, list[str]]] = {
    "explorer": ("Explorateur Windows", ["explorer.exe"]),
    "notepad": ("Bloc-notes", ["notepad.exe"]),
    "calc": ("Calculatrice", ["calc.exe"]),
    "settings": ("Paramètres Windows", ["cmd.exe", "/c", "start", "", "ms-settings:"]),
    "browser": ("Navigateur par défaut", ["cmd.exe", "/c", "start", "", "https://www.duckduckgo.com"]),
    "terminal": ("Terminal Windows", ["cmd.exe", "/c", "start", "", "wt.exe"]),
    "taskmgr": ("Gestionnaire des tâches", ["taskmgr.exe"]),
}

ACTION_SPECS: dict[str, dict[str, Any]] = {
    "volume_up": {"label": "Augmenter le volume", "requires_confirmation": False},
    "volume_down": {"label": "Baisser le volume", "requires_confirmation": False},
    "volume_mute": {"label": "Couper / réactiver le son", "requires_confirmation": False},
    "media_play_pause": {"label": "Lecture / Pause média", "requires_confirmation": False},
    "media_next": {"label": "Piste suivante", "requires_confirmation": False},
    "media_prev": {"label": "Piste précédente", "requires_confirmation": False},
    "window_switch": {"label": "Changer de fenêtre (Alt+Tab)", "requires_confirmation": False},
    "task_view": {"label": "Vue des tâches (Win+Tab)", "requires_confirmation": False},
    "snap_left": {"label": "Ancrer la fenêtre à gauche (Win+←)", "requires_confirmation": False},
    "snap_right": {"label": "Ancrer la fenêtre à droite (Win+→)", "requires_confirmation": False},
    "window_maximize": {"label": "Agrandir la fenêtre (Win+↑)", "requires_confirmation": False},
    "window_minimize": {"label": "Réduire la fenêtre (Win+↓)", "requires_confirmation": False},
    "desktop_next": {"label": "Bureau virtuel suivant (Ctrl+Win+→)", "requires_confirmation": False},
    "desktop_prev": {"label": "Bureau virtuel précédent (Ctrl+Win+←)", "requires_confirmation": False},
    "zoom_in": {"label": "Zoom avant (Ctrl++)", "requires_confirmation": False},
    "zoom_out": {"label": "Zoom arrière (Ctrl+-)", "requires_confirmation": False},
    "show_desktop": {"label": "Afficher le bureau (Win+D)", "requires_confirmation": False},
    "lock_screen": {"label": "Verrouiller l'écran Windows", "requires_confirmation": True},
    "open_app": {"label": "Ouvrir une application autorisée", "requires_confirmation": False},
    "screen_vision": {"label": "Capturer et analyser l'écran", "requires_confirmation": False},
    "standby_on": {"label": "Activer le mode veille plein écran", "requires_confirmation": False},
    "standby_off": {"label": "Quitter le mode veille", "requires_confirmation": False},
}


def _normalize(text: str) -> str:
    norm = unicodedata.normalize("NFD", text or "")
    return "".join(ch for ch in norm if unicodedata.category(ch) != "Mn").lower().strip()


def list_actions() -> list[dict[str, Any]]:
    return [
        {"id": k, "label": v["label"], "requires_confirmation": v["requires_confirmation"]}
        for k, v in ACTION_SPECS.items()
    ]


def parse_voice_command(text: str) -> dict[str, Any] | None:
    """Détecte instantanément une commande Windows ou écran/veille en FR ou EN."""
    t = _normalize(text)
    if not t:
        return None

    # Vision d'écran
    if re.search(r"(regarde|analyse|decris|lis|explique).*(mon ecran|l'ecran|ce qu'il y a a l'ecran|my screen|this screen)", t):
        return {"action": "screen_vision", "arg": ""}
    if re.search(r"^(look at|analyze|describe|read)\s+(my\s+)?screen", t):
        return {"action": "screen_vision", "arg": ""}

    # Mode veille
    if re.search(r"(quitte|sors|desactive|arrete|ferme).*(veille|standby)", t) or re.search(r"(exit|stop|close|leave)\s+standby", t):
        return {"action": "standby_off", "arg": ""}
    if re.search(r"(active|lance|passe en|mets|ouvre)\s+(le\s+|la\s+)?(mode\s+)?(veille|standby)", t) or re.search(r"^(mode veille|veille ecran|standby mode|enter standby)", t):
        return {"action": "standby_on", "arg": ""}

    # Volume
    if re.search(r"(monte|augmente|plus fort).*(son|volume)", t) or re.search(r"(volume up|turn up volume|louder)", t):
        return {"action": "volume_up", "arg": ""}
    if re.search(r"(baisse|diminue|moins fort).*(son|volume)", t) or re.search(r"(volume down|turn down volume|quieter)", t):
        return {"action": "volume_down", "arg": ""}
    if re.search(r"(coupe|mute|remets|reactive).*(son|volume|audio)", t) or re.search(r"^(mute|unmute|silence)(\s+audio|\s+volume)?$", t):
        return {"action": "volume_mute", "arg": ""}

    # Médias
    if re.search(r"(piste|musique|chanson|video|titre)\s+suivant", t) or re.search(r"^(suivant|next|next track|skip)$", t):
        return {"action": "media_next", "arg": ""}
    if re.search(r"(piste|musique|chanson|video|titre)\s+precedent", t) or re.search(r"^(precedent|previous|prev|previous track)$", t):
        return {"action": "media_prev", "arg": ""}
    if re.search(r"^(pause|lecture|play|resume|reprends|stop musique|play pause)$", t) or re.search(r"(mets en pause|reprends la musique|play pause)", t):
        return {"action": "media_play_pause", "arg": ""}

    # Fenêtres & bureaux virtuels
    if re.search(r"(vue des taches|task view|toutes les fenetres|win tab)", t):
        return {"action": "task_view", "arg": ""}
    if re.search(r"(bureau suivant|next desktop)", t):
        return {"action": "desktop_next", "arg": ""}
    if re.search(r"(bureau precedent|previous desktop|prev desktop)", t):
        return {"action": "desktop_prev", "arg": ""}
    if re.search(r"(fenetre.*gauche|snap left)", t):
        return {"action": "snap_left", "arg": ""}
    if re.search(r"(fenetre.*droite|snap right)", t):
        return {"action": "snap_right", "arg": ""}
    if re.search(r"(agrandis|maximise).*(fenetre)|^(maximize)$", t):
        return {"action": "window_maximize", "arg": ""}
    if re.search(r"(reduis|minimise).*(fenetre)|^(minimize)$", t):
        return {"action": "window_minimize", "arg": ""}
    if re.search(r"(change|bascule).*(fenetre|app|application)", t) or re.search(r"^(alt tab|switch window)$", t):
        return {"action": "window_switch", "arg": ""}
    if re.search(r"(affiche|montre|retourne au)\s*(le\s+)?bureau", t) or re.search(r"(show desktop|minimize all)", t):
        return {"action": "show_desktop", "arg": ""}

    # Verrouillage écran (confirmation obligatoire)
    if re.search(r"(verrouille|lock).*(ecran|pc|ordinateur|session|windows|screen)", t) or t in {"verrouille", "lock screen", "lock pc"}:
        return {"action": "lock_screen", "arg": ""}

    # Ouverture d'applications autorisées
    app_patterns = [
        ("explorer", r"(explorateur|fichiers|explorer|file explorer)"),
        ("notepad", r"(bloc.?notes|notepad)"),
        ("calc", r"(calculatrice|calculette|calculator|calc)"),
        ("settings", r"(parametres|reglages|settings)"),
        ("browser", r"(navigateur|browser)"),
        ("terminal", r"(terminal|powershell|console|invite de commandes)"),
        ("taskmgr", r"(gestionnaire des taches|task manager|taskmgr)"),
    ]
    if re.search(r"^(ouvre|lance|demarre|open|launch|start)\b", t):
        for app_key, pat in app_patterns:
            if re.search(pat, t):
                return {"action": "open_app", "arg": app_key}

    return None


def _tap_vk(vk: int, times: int = 1) -> None:
    import ctypes

    user32 = ctypes.windll.user32
    for _ in range(max(1, times)):
        user32.keybd_event(vk, 0, 0, 0)
        user32.keybd_event(vk, 0, _KEYEVENTF_KEYUP, 0)


def _combo_vk(*vks: int) -> None:
    import ctypes

    user32 = ctypes.windll.user32
    for vk in vks:
        user32.keybd_event(vk, 0, 0, 0)
    for vk in reversed(vks):
        user32.keybd_event(vk, 0, _KEYEVENTF_KEYUP, 0)


def execute_pointer_event(
    event_type: str,
    x: float | None = None,
    y: float | None = None,
    dy: int = 0,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Exécute un événement souris/zoom Win32 sûr (SetCursorPos, clic, glisser, molette, relâchement)."""
    global _drag_active
    et = str(event_type or "").strip()
    allowed = {"move", "left_click", "right_click", "drag_start", "drag_end", "scroll", "zoom_wheel", "release_all"}
    if et not in allowed:
        raise ValueError(f"Événement pointeur non autorisé : {et}")

    with _pointer_lock:
        if et == "release_all":
            if _drag_active and not dry_run and sys.platform == "win32":
                import ctypes

                ctypes.windll.user32.mouse_event(_MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
            _drag_active = False
            return {"ok": True, "event": et, "dragging": False}

        if et == "move":
            nx = max(0.0, min(1.0, float(0.5 if x is None else x)))
            ny = max(0.0, min(1.0, float(0.5 if y is None else y)))
            if not dry_run and sys.platform == "win32":
                import ctypes

                user32 = ctypes.windll.user32
                sw = max(1, int(user32.GetSystemMetrics(0)))
                sh = max(1, int(user32.GetSystemMetrics(1)))
                user32.SetCursorPos(int(nx * (sw - 1)), int(ny * (sh - 1)))
            return {"ok": True, "event": et, "x": round(nx, 4), "y": round(ny, 4), "dragging": _drag_active}

        if et == "left_click":
            if not dry_run and sys.platform == "win32":
                import ctypes

                user32 = ctypes.windll.user32
                user32.mouse_event(_MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                user32.mouse_event(_MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
            return {"ok": True, "event": et, "dragging": _drag_active}

        if et == "right_click":
            if not dry_run and sys.platform == "win32":
                import ctypes

                user32 = ctypes.windll.user32
                user32.mouse_event(_MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0)
                user32.mouse_event(_MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0)
            return {"ok": True, "event": et, "dragging": _drag_active}

        if et == "drag_start":
            if not _drag_active:
                if not dry_run and sys.platform == "win32":
                    import ctypes

                    ctypes.windll.user32.mouse_event(_MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
                _drag_active = True
            return {"ok": True, "event": et, "dragging": True}

        if et == "drag_end":
            if _drag_active:
                if not dry_run and sys.platform == "win32":
                    import ctypes

                    ctypes.windll.user32.mouse_event(_MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
                _drag_active = False
            return {"ok": True, "event": et, "dragging": False}

        if et == "scroll":
            delta = max(-480, min(480, int(dy)))
            if delta != 0 and not dry_run and sys.platform == "win32":
                import ctypes

                ctypes.windll.user32.mouse_event(_MOUSEEVENTF_WHEEL, 0, 0, delta, 0)
            return {"ok": True, "event": et, "dy": delta, "dragging": _drag_active}

        # zoom_wheel
        delta = max(-240, min(240, int(dy)))
        if delta != 0 and not dry_run and sys.platform == "win32":
            import ctypes

            user32 = ctypes.windll.user32
            user32.keybd_event(_VK_CONTROL, 0, 0, 0)
            user32.mouse_event(_MOUSEEVENTF_WHEEL, 0, 0, delta, 0)
            user32.keybd_event(_VK_CONTROL, 0, _KEYEVENTF_KEYUP, 0)
        return {"ok": True, "event": et, "dy": delta, "dragging": _drag_active}


def execute_action(
    action: str,
    arg: str = "",
    confirmed: bool = False,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Exécute une action Windows strictement whitelisted."""
    act = str(action or "").strip()
    if act not in ACTION_SPECS:
        raise ValueError(f"Action non autorisée : {act}")

    spec = ACTION_SPECS[act]
    if spec["requires_confirmation"] and not confirmed:
        return {
            "ok": False,
            "executed": False,
            "needs_confirmation": True,
            "action": act,
            "arg": arg,
            "spoken_reply": "Confirme que tu veux bien verrouiller l'écran Windows.",
            "message": f"Confirmation requise pour : {spec['label']}.",
        }

    if act == "open_app":
        app_key = str(arg or "").strip().lower()
        if app_key not in ALLOWED_APPS:
            raise ValueError(f"Application non autorisée : {app_key}")
        app_label, cmd = ALLOWED_APPS[app_key]
        if not dry_run and sys.platform == "win32":
            subprocess.Popen(
                cmd,
                creationflags=getattr(subprocess, "DETACHED_PROCESS", 0)
                | getattr(subprocess, "CREATE_NO_WINDOW", 0),
                close_fds=True,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": app_key,
            "spoken_reply": f"J'ouvre {app_label}.",
            "message": f"{app_label} ouvert.",
        }

    if act in {"screen_vision", "standby_on", "standby_off"}:
        replies = {
            "screen_vision": "J'analyse ton écran.",
            "standby_on": "Passage en mode veille plein écran.",
            "standby_off": "Retour au bureau.",
        }
        return {
            "ok": True,
            "executed": True,
            "virtual": True,
            "action": act,
            "arg": arg,
            "spoken_reply": replies[act],
            "message": spec["label"],
        }

    if not dry_run and sys.platform == "win32":
        if act == "volume_up":
            _tap_vk(_VK_VOLUME_UP, times=4)
        elif act == "volume_down":
            _tap_vk(_VK_VOLUME_DOWN, times=4)
        elif act == "volume_mute":
            _tap_vk(_VK_VOLUME_MUTE, times=1)
        elif act == "media_play_pause":
            _tap_vk(_VK_MEDIA_PLAY_PAUSE, times=1)
        elif act == "media_next":
            _tap_vk(_VK_MEDIA_NEXT, times=1)
        elif act == "media_prev":
            _tap_vk(_VK_MEDIA_PREV, times=1)
        elif act == "window_switch":
            _combo_vk(_VK_MENU, _VK_TAB)
        elif act == "task_view":
            _combo_vk(_VK_LWIN, _VK_TAB)
        elif act == "snap_left":
            _combo_vk(_VK_LWIN, _VK_LEFT)
        elif act == "snap_right":
            _combo_vk(_VK_LWIN, _VK_RIGHT)
        elif act == "window_maximize":
            _combo_vk(_VK_LWIN, _VK_UP)
        elif act == "window_minimize":
            _combo_vk(_VK_LWIN, _VK_DOWN)
        elif act == "desktop_next":
            _combo_vk(_VK_CONTROL, _VK_LWIN, _VK_RIGHT)
        elif act == "desktop_prev":
            _combo_vk(_VK_CONTROL, _VK_LWIN, _VK_LEFT)
        elif act == "zoom_in":
            _combo_vk(_VK_CONTROL, _VK_OEM_PLUS)
        elif act == "zoom_out":
            _combo_vk(_VK_CONTROL, _VK_OEM_MINUS)
        elif act == "show_desktop":
            _combo_vk(_VK_LWIN, _VK_D)
        elif act == "lock_screen":
            import ctypes

            ctypes.windll.user32.LockWorkStation()

    spoken_map = {
        "volume_up": "Volume augmenté.",
        "volume_down": "Volume baissé.",
        "volume_mute": "Son basculé.",
        "media_play_pause": "Lecture ou pause effectuée.",
        "media_next": "Piste suivante.",
        "media_prev": "Piste précédente.",
        "window_switch": "Changement de fenêtre.",
        "task_view": "Vue des tâches.",
        "snap_left": "Fenêtre ancrée à gauche.",
        "snap_right": "Fenêtre ancrée à droite.",
        "window_maximize": "Fenêtre agrandie.",
        "window_minimize": "Fenêtre réduite.",
        "desktop_next": "Bureau suivant.",
        "desktop_prev": "Bureau précédent.",
        "zoom_in": "Zoom avant.",
        "zoom_out": "Zoom arrière.",
        "show_desktop": "Bureau affiché.",
        "lock_screen": "Écran verrouillé.",
    }
    return {
        "ok": True,
        "executed": True,
        "action": act,
        "arg": arg,
        "spoken_reply": spoken_map.get(act, "Fait."),
        "message": spec["label"],
    }


def is_dry_run_env() -> bool:
    return os.environ.get("ORVION_CONTROL_DRY_RUN", "") == "1"
