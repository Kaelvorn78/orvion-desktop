# SPDX-License-Identifier: GPL-3.0-only
"""Pilotage Windows & Microsoft Edge sécurisé par liste blanche (Win32 ctypes pur, aucune commande shell libre).
Inclut les actions spatiales « Minority Report » (fenêtres, bureaux virtuels, zoom, pointeur/glisser)
et les raccourcis navigateur Edge avec garde anti-fermeture accidentelle et anti-SSRF.
"""

from __future__ import annotations

import ipaddress
import os
import re
import subprocess
import sys
import threading
import time
import unicodedata
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus, urlparse

# Codes de touches virtuelles Windows (VK_*)
_VK_VOLUME_MUTE = 0xAD
_VK_VOLUME_DOWN = 0xAE
_VK_VOLUME_UP = 0xAF
_VK_MEDIA_NEXT = 0xB0
_VK_MEDIA_PREV = 0xB1
_VK_MEDIA_PLAY_PAUSE = 0xB3
_VK_SHIFT = 0x10
_VK_CONTROL = 0x11
_VK_MENU = 0x12  # Alt
_VK_TAB = 0x09
_VK_PRIOR = 0x21  # PageUp
_VK_NEXT = 0x22   # PageDown
_VK_END = 0x23
_VK_HOME = 0x24
_VK_LEFT = 0x25
_VK_UP = 0x26
_VK_RIGHT = 0x27
_VK_DOWN = 0x28
_VK_0 = 0x30
_VK_D = 0x44
_VK_F = 0x46
_VK_L = 0x4C
_VK_T = 0x54
_VK_U = 0x55
_VK_W = 0x57
_VK_LWIN = 0x5B
_VK_F5 = 0x74
_VK_F11 = 0x7A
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


def _find_edge_exe() -> list[str]:
    candidates = [
        Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
    ]
    for p in candidates:
        if p.exists():
            return [str(p)]
    return ["msedge.exe"]


POPULAR_SITES: dict[str, str] = {
    "youtube": "https://www.youtube.com",
    "wikipedia": "https://fr.wikipedia.org",
    "github": "https://github.com",
    "google": "https://www.google.fr",
    "duckduckgo": "https://duckduckgo.com",
    "gmail": "https://mail.google.com",
    "outlook": "https://outlook.live.com",
    "reddit": "https://www.reddit.com",
    "amazon": "https://www.amazon.fr",
    "leboncoin": "https://www.leboncoin.fr",
    "meteofrance": "https://meteofrance.com",
    "sncf": "https://www.sncf-connect.com",
    "linkedin": "https://www.linkedin.com",
}


def _validate_public_http_url(raw_url: str) -> str | None:
    """Valide une URL publique http/https (anti-SSRF strict : bloque localhost, IP privées, file://)."""
    raw = str(raw_url or "").strip()
    if not raw:
        return None
    if not re.match(r"^https?://", raw, flags=re.IGNORECASE):
        raw = f"https://{raw}"
    try:
        parsed = urlparse(raw)
    except ValueError:
        return None
    if parsed.scheme.lower() not in {"http", "https"}:
        return None
    host = (parsed.hostname or "").strip().lower().strip("[]")
    if not host:
        return None
    if (
        host == "localhost"
        or host.endswith(".local")
        or host.endswith(".internal")
        or host.endswith(".localhost")
    ):
        return None
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            return None
    except ValueError:
        if "." not in host:
            return None
    return parsed.geturl()


def _focus_edge_window() -> bool:
    """Met au premier plan une fenêtre Microsoft Edge visible existante. Renvoie False si aucune n'est ouverte."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    found_hwnds: list[int] = []

    EnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _cb(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip().lower()
        if "microsoft edge" in title or title.endswith("- edge") or title.endswith("— edge"):
            found_hwnds.append(hwnd)
            return False
        return True

    cb = EnumProc(_cb)
    user32.EnumWindows(cb, 0)
    if not found_hwnds:
        return False

    hwnd = found_hwnds[0]
    try:
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.06)
    except Exception:
        pass
    return True


def _spawn_detached(cmd: list[str]) -> None:
    subprocess.Popen(
        cmd,
        creationflags=getattr(subprocess, "DETACHED_PROCESS", 0)
        | getattr(subprocess, "CREATE_NO_WINDOW", 0),
        close_fds=True,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


# Table stricte d'applications autorisées (pas d'exécution libre)
ALLOWED_APPS: dict[str, tuple[str, list[str]]] = {
    "explorer": ("Explorateur Windows", ["explorer.exe"]),
    "notepad": ("Bloc-notes", ["notepad.exe"]),
    "calc": ("Calculatrice", ["calc.exe"]),
    "settings": ("Paramètres Windows", ["cmd.exe", "/c", "start", "", "ms-settings:"]),
    "browser": ("Navigateur par défaut", ["cmd.exe", "/c", "start", "", "https://www.duckduckgo.com"]),
    "edge": ("Microsoft Edge", _find_edge_exe()),
    "terminal": ("Terminal Windows", ["cmd.exe", "/c", "start", "", "wt.exe"]),
    "taskmgr": ("Gestionnaire des tâches", ["taskmgr.exe"]),
}

BROWSER_SHORTCUT_ACTIONS = {
    "browser_new_tab",
    "browser_close_tab",
    "browser_reopen_tab",
    "browser_next_tab",
    "browser_prev_tab",
    "browser_back",
    "browser_forward",
    "browser_refresh",
    "browser_scroll_down",
    "browser_scroll_up",
    "browser_top",
    "browser_bottom",
    "browser_zoom_reset",
    "browser_fullscreen",
    "browser_read_aloud",
    "browser_find",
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
    # Pilotage Microsoft Edge sécurisé
    "edge_open": {"label": "Ouvrir / activer Microsoft Edge", "requires_confirmation": False},
    "edge_search": {"label": "Rechercher sur Internet dans Edge", "requires_confirmation": False},
    "edge_open_url": {"label": "Ouvrir un site public dans Edge", "requires_confirmation": False},
    "browser_new_tab": {"label": "Nouvel onglet Edge (Ctrl+T)", "requires_confirmation": False},
    "browser_close_tab": {"label": "Fermer l'onglet Edge (Ctrl+W)", "requires_confirmation": False},
    "browser_reopen_tab": {"label": "Rouvrir l'onglet fermé (Ctrl+Shift+T)", "requires_confirmation": False},
    "browser_next_tab": {"label": "Onglet suivant Edge (Ctrl+Tab)", "requires_confirmation": False},
    "browser_prev_tab": {"label": "Onglet précédent Edge (Ctrl+Shift+Tab)", "requires_confirmation": False},
    "browser_back": {"label": "Page précédente Edge (Alt+←)", "requires_confirmation": False},
    "browser_forward": {"label": "Page suivante Edge (Alt+→)", "requires_confirmation": False},
    "browser_refresh": {"label": "Actualiser la page Edge (F5)", "requires_confirmation": False},
    "browser_scroll_down": {"label": "Descendre la page Edge (PageDown)", "requires_confirmation": False},
    "browser_scroll_up": {"label": "Remonter la page Edge (PageUp)", "requires_confirmation": False},
    "browser_top": {"label": "Haut de page Edge (Home)", "requires_confirmation": False},
    "browser_bottom": {"label": "Bas de page Edge (End)", "requires_confirmation": False},
    "browser_zoom_reset": {"label": "Zoom normal Edge (Ctrl+0)", "requires_confirmation": False},
    "browser_fullscreen": {"label": "Plein écran Edge (F11)", "requires_confirmation": False},
    "browser_read_aloud": {"label": "Lecture à voix haute Edge (Ctrl+Shift+U)", "requires_confirmation": False},
    "browser_find": {"label": "Rechercher dans la page Edge (Ctrl+F)", "requires_confirmation": False},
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
    """Détecte instantanément une commande Edge, Windows ou écran/veille en FR ou EN."""
    raw = (text or "").strip()
    t = _normalize(raw)
    if not t:
        return None

    # --- Commandes Microsoft Edge spécifiques (avant les commandes génériques) ---
    m_search = re.search(
        r"(?:cherche|recherche|search)\s+(?:sur|dans|avec|on|in)\s+(?:microsoft\s+)?edge\s+(.+)",
        t,
    )
    if m_search:
        q = re.sub(r"[.!?,;:]+$", "", m_search.group(1)).strip()
        if q:
            return {"action": "edge_search", "arg": q[:200]}

    m_url_raw = re.search(r"(https?://[^\s\"'<>]+)", raw, flags=re.IGNORECASE)
    if m_url_raw and re.search(r"\b(edge|va sur|ouvre|open|go to)\b", t):
        valid = _validate_public_http_url(m_url_raw.group(1).rstrip(").,;!?"))
        if valid:
            return {"action": "edge_open_url", "arg": valid}

    m_site = re.search(r"(?:va sur|ouvre|open|go to)\s+(?:le site\s+)?([a-z0-9.-]+)(?:\s+(?:dans|sur|in)\s+(?:microsoft\s+)?edge)?$", t)
    if m_site:
        site_key = m_site.group(1).replace(" ", "").replace("-", "").lower()
        if site_key in POPULAR_SITES:
            return {"action": "edge_open_url", "arg": POPULAR_SITES[site_key]}
        if re.match(r"^[a-z0-9-]+\.[a-z]{2,}$", site_key):
            valid = _validate_public_http_url(site_key)
            if valid:
                return {"action": "edge_open_url", "arg": valid}

    if re.search(r"(?:rouvre|restaure|reopen)\s+(?:le\s+|l')?(?:dernier\s+)?(?:onglet|tab)", t):
        return {"action": "browser_reopen_tab", "arg": ""}
    if re.search(r"(?:ferme|close)\s+(?:cet\s+|le\s+|l')?(?:onglet|tab)", t):
        return {"action": "browser_close_tab", "arg": ""}
    if re.search(r"(?:nouvel|nouveau|ouvre un|new)\s+(?:onglet|tab)", t):
        return {"action": "browser_new_tab", "arg": ""}
    if re.search(r"(?:onglet\s+suivant|next\s+tab)", t):
        return {"action": "browser_next_tab", "arg": ""}
    if re.search(r"(?:onglet\s+precedent|previous\s+tab|prev\s+tab)", t):
        return {"action": "browser_prev_tab", "arg": ""}
    if re.search(r"(?:page\s+precedente|reviens\s+en\s+arriere|retour\s+arriere|go\s+back|previous\s+page)", t):
        return {"action": "browser_back", "arg": ""}
    if re.search(r"(?:page\s+suivante|avance|go\s+forward|next\s+page)", t):
        return {"action": "browser_forward", "arg": ""}
    if re.search(r"(?:actualise|recharge|rafraichis|refresh|reload)(?:\s+la\s+page|\s+edge|\s+page)?", t):
        return {"action": "browser_refresh", "arg": ""}
    if re.search(r"(?:haut\s+de\s+(?:la\s+)?page|debut\s+de\s+(?:la\s+)?page|scroll\s+(?:to\s+)?top)", t):
        return {"action": "browser_top", "arg": ""}
    if re.search(r"(?:bas\s+de\s+(?:la\s+)?page|fin\s+de\s+(?:la\s+)?page|scroll\s+(?:to\s+)?bottom)", t):
        return {"action": "browser_bottom", "arg": ""}
    if re.search(r"(?:descends|defile\s+vers\s+le\s+bas|scroll\s+down)", t):
        return {"action": "browser_scroll_down", "arg": ""}
    if re.search(r"(?:remonte|monte|defile\s+vers\s+le\s+haut|scroll\s+up)", t) and not re.search(r"(son|volume)", t):
        return {"action": "browser_scroll_up", "arg": ""}
    if re.search(r"(?:zoom\s+normal|reinitialise\s+le\s+zoom|reset\s+zoom)", t):
        return {"action": "browser_zoom_reset", "arg": ""}
    if re.search(r"(?:zoom\s+avant|zoome|zoom\s+in)", t):
        return {"action": "zoom_in", "arg": ""}
    if re.search(r"(?:zoom\s+arriere|dezoome|zoom\s+out)", t):
        return {"action": "zoom_out", "arg": ""}
    if re.search(r"(?:plein\s+ecran|fullscreen)(?:\s+edge)?", t):
        return {"action": "browser_fullscreen", "arg": ""}
    if re.search(r"(?:lis|lecture\s+a?\s*voix\s+haute|read\s+aloud).*(?:page|edge|article)", t):
        return {"action": "browser_read_aloud", "arg": ""}
    if re.search(r"(?:recherche|trouve)\s+dans\s+la\s+page|find\s+in\s+page", t):
        return {"action": "browser_find", "arg": ""}
    if re.search(r"^(?:ouvre|lance|demarre|active|open|launch|focus)\s+(?:microsoft\s+)?edge$", t):
        return {"action": "edge_open", "arg": ""}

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
        ("edge", r"\bedge\b"),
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
    """Exécute une action Windows ou Microsoft Edge strictement whitelisted."""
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
            _spawn_detached(cmd)
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": app_key,
            "spoken_reply": f"J'ouvre {app_label}.",
            "message": f"{app_label} ouvert.",
        }

    if act == "edge_open":
        if not dry_run and sys.platform == "win32":
            if not _focus_edge_window():
                _spawn_detached(_find_edge_exe())
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": "",
            "spoken_reply": "Microsoft Edge est prêt.",
            "message": spec["label"],
        }

    if act == "edge_search":
        query = str(arg or "").strip()[:200]
        if not query:
            raise ValueError("Requête de recherche Edge vide.")
        url = f"https://www.bing.com/search?q={quote_plus(query)}"
        if not dry_run and sys.platform == "win32":
            _spawn_detached([*_find_edge_exe(), url])
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": query,
            "url": url,
            "spoken_reply": f"Je recherche « {query} » dans Edge.",
            "message": f"Recherche Edge : {query}",
        }

    if act == "edge_open_url":
        valid_url = _validate_public_http_url(arg)
        if not valid_url:
            raise ValueError("URL invalide ou bloquée (seules les adresses publiques http/https sont autorisées).")
        if not dry_run and sys.platform == "win32":
            _spawn_detached([*_find_edge_exe(), valid_url])
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": valid_url,
            "url": valid_url,
            "spoken_reply": "J'ouvre le site dans Edge.",
            "message": f"Ouvert dans Edge : {valid_url}",
        }

    if act in BROWSER_SHORTCUT_ACTIONS:
        if not dry_run and sys.platform == "win32":
            focused = _focus_edge_window()
            if not focused:
                if act == "browser_new_tab":
                    _spawn_detached(_find_edge_exe())
                    return {
                        "ok": True,
                        "executed": True,
                        "action": act,
                        "arg": "",
                        "spoken_reply": "J'ouvre Microsoft Edge.",
                        "message": "Microsoft Edge ouvert.",
                    }
                return {
                    "ok": False,
                    "executed": False,
                    "action": act,
                    "arg": "",
                    "spoken_reply": "Microsoft Edge n'est pas ouvert.",
                    "message": "Aucune fenêtre Microsoft Edge détectée (action annulée par sécurité).",
                }
            if act == "browser_new_tab":
                _combo_vk(_VK_CONTROL, _VK_T)
            elif act == "browser_close_tab":
                _combo_vk(_VK_CONTROL, _VK_W)
            elif act == "browser_reopen_tab":
                _combo_vk(_VK_CONTROL, _VK_SHIFT, _VK_T)
            elif act == "browser_next_tab":
                _combo_vk(_VK_CONTROL, _VK_TAB)
            elif act == "browser_prev_tab":
                _combo_vk(_VK_CONTROL, _VK_SHIFT, _VK_TAB)
            elif act == "browser_back":
                _combo_vk(_VK_MENU, _VK_LEFT)
            elif act == "browser_forward":
                _combo_vk(_VK_MENU, _VK_RIGHT)
            elif act == "browser_refresh":
                _tap_vk(_VK_F5, times=1)
            elif act == "browser_scroll_down":
                _tap_vk(_VK_NEXT, times=1)
            elif act == "browser_scroll_up":
                _tap_vk(_VK_PRIOR, times=1)
            elif act == "browser_top":
                _tap_vk(_VK_HOME, times=1)
            elif act == "browser_bottom":
                _tap_vk(_VK_END, times=1)
            elif act == "browser_zoom_reset":
                _combo_vk(_VK_CONTROL, _VK_0)
            elif act == "browser_fullscreen":
                _tap_vk(_VK_F11, times=1)
            elif act == "browser_read_aloud":
                _combo_vk(_VK_CONTROL, _VK_SHIFT, _VK_U)
            elif act == "browser_find":
                _combo_vk(_VK_CONTROL, _VK_F)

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
        "browser_new_tab": "Nouvel onglet ouvert.",
        "browser_close_tab": "Onglet fermé.",
        "browser_reopen_tab": "Onglet rouvert.",
        "browser_next_tab": "Onglet suivant.",
        "browser_prev_tab": "Onglet précédent.",
        "browser_back": "Page précédente.",
        "browser_forward": "Page suivante.",
        "browser_refresh": "Page actualisée.",
        "browser_scroll_down": "Défilement vers le bas.",
        "browser_scroll_up": "Défilement vers le haut.",
        "browser_top": "Haut de page.",
        "browser_bottom": "Bas de page.",
        "browser_zoom_reset": "Zoom normal.",
        "browser_fullscreen": "Plein écran basculé.",
        "browser_read_aloud": "Lecture vocale Edge basculée.",
        "browser_find": "Recherche dans la page.",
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
