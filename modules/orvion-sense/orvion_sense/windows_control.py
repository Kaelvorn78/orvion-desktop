# SPDX-License-Identifier: GPL-3.0-only
"""Pilotage Windows & Microsoft Edge sécurisé par liste blanche (Win32 ctypes pur, aucune commande shell libre).
Inclut les actions spatiales « Minority Report », les raccourcis navigateur Edge (anti-SSRF + garde de focus)
et le contrôle complet du PC (système, édition clavier, alimentation avec confirmation obligatoire).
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
from datetime import datetime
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
_VK_RETURN = 0x0D
_VK_SHIFT = 0x10
_VK_CONTROL = 0x11
_VK_MENU = 0x12  # Alt
_VK_ESCAPE = 0x1B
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
_VK_A = 0x41
_VK_C = 0x43
_VK_D = 0x44
_VK_F = 0x46
_VK_L = 0x4C
_VK_N = 0x4E
_VK_S = 0x53
_VK_T = 0x54
_VK_U = 0x55
_VK_V = 0x56
_VK_W = 0x57
_VK_X = 0x58
_VK_Y = 0x59
_VK_Z = 0x5A
_VK_LWIN = 0x5B
_VK_F4 = 0x73
_VK_F5 = 0x74
_VK_F11 = 0x7A
_VK_OEM_PLUS = 0xBB
_VK_OEM_MINUS = 0xBD
_VK_OEM_PERIOD = 0xBE
_KEYEVENTF_KEYUP = 0x0002
_KEYEVENTF_UNICODE = 0x0004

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


def _user_folder(name: str) -> str:
    profile = os.environ.get("USERPROFILE") or str(Path.home())
    return str(Path(profile) / name)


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


def _get_pc_status_summary() -> dict[str, Any]:
    """Lit heure, RAM (GlobalMemoryStatusEx) et batterie (GetSystemPowerStatus) sans sous-processus."""
    now = datetime.now()
    time_str = now.strftime("%Hh%M")
    parts = [f"Il est {time_str}."]
    ram_info: dict[str, float] = {}
    battery_info: dict[str, Any] = {}

    if sys.platform == "win32":
        import ctypes

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        class SYSTEM_POWER_STATUS(ctypes.Structure):
            _fields_ = [
                ("ACLineStatus", ctypes.c_byte),
                ("BatteryFlag", ctypes.c_byte),
                ("BatteryLifePercent", ctypes.c_byte),
                ("SystemStatusFlag", ctypes.c_byte),
                ("BatteryLifeTime", ctypes.c_ulong),
                ("BatteryFullLifeTime", ctypes.c_ulong),
            ]

        try:
            ms = MEMORYSTATUSEX()
            ms.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms)):
                total_gb = round(ms.ullTotalPhys / (1024 ** 3), 1)
                free_gb = round(ms.ullAvailPhys / (1024 ** 3), 1)
                ram_info = {"total_gb": total_gb, "free_gb": free_gb, "load_pct": int(ms.dwMemoryLoad)}
                parts.append(f"Mémoire vive : {free_gb} Go libres sur {total_gb} Go.")
        except Exception:
            pass

        try:
            ps = SYSTEM_POWER_STATUS()
            if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(ps)):
                pct = int(ps.BatteryLifePercent) & 0xFF
                ac = int(ps.ACLineStatus) & 0xFF
                bflag = int(ps.BatteryFlag) & 0xFF
                if bflag == 128 or pct == 255:
                    battery_info = {"present": False, "ac": ac == 1}
                    if ac == 1:
                        parts.append("PC branché sur secteur.")
                else:
                    battery_info = {"present": True, "percent": pct, "ac": ac == 1}
                    state_txt = "en charge sur secteur" if ac == 1 else "sur batterie"
                    parts.append(f"Batterie à {pct} %, {state_txt}.")
        except Exception:
            pass

    spoken = " ".join(parts)
    return {"spoken_reply": spoken, "time": time_str, "ram": ram_info, "battery": battery_info}


def _send_unicode_text(text: str) -> None:
    """Frappe du texte Unicode via SendInput sans modifier le presse-papiers (max 1200 car., \\n -> Entrée)."""
    normalized = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    clean = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", normalized)[:1200]
    if not clean or sys.platform != "win32":
        return
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _INPUT_UNION)]

    events: list[INPUT] = []
    for ch in clean:
        if ch == "\n":
            down = INPUT(type=1, u=_INPUT_UNION(ki=KEYBDINPUT(wVk=0x0D, wScan=0, dwFlags=0, time=0, dwExtraInfo=None)))
            up = INPUT(type=1, u=_INPUT_UNION(ki=KEYBDINPUT(wVk=0x0D, wScan=0, dwFlags=_KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)))
            events.extend([down, up])
            continue
        code = ord(ch)
        if code > 0xFFFF:
            continue
        down = INPUT(type=1, u=_INPUT_UNION(ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=_KEYEVENTF_UNICODE, time=0, dwExtraInfo=None)))
        up = INPUT(type=1, u=_INPUT_UNION(ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=_KEYEVENTF_UNICODE | _KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)))
        events.extend([down, up])

    if not events:
        return
    arr = (INPUT * len(events))(*events)
    user32.SendInput(len(events), ctypes.byref(arr), ctypes.sizeof(INPUT))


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


# Fixed executable names only; never use a path or argument from an utterance.
REGISTERED_APPS: dict[str, tuple[str, str]] = {
    "outlook": ("Microsoft Outlook classique", "OUTLOOK.EXE"),
    "word": ("Microsoft Word", "WINWORD.EXE"),
    "excel": ("Microsoft Excel", "EXCEL.EXE"),
    "powerpoint": ("Microsoft PowerPoint", "POWERPNT.EXE"),
    "chrome": ("Google Chrome", "chrome.exe"),
    "firefox": ("Mozilla Firefox", "firefox.exe"),
}
REGISTERED_APP_NAMES = {
    "outlook": "outlook", "microsoft outlook": "outlook",
    "word": "word", "microsoft word": "word",
    "excel": "excel", "microsoft excel": "excel",
    "powerpoint": "powerpoint", "power point": "powerpoint", "microsoft powerpoint": "powerpoint",
    "chrome": "chrome", "google chrome": "chrome",
    "firefox": "firefox", "mozilla firefox": "firefox",
    "gestionnaire des taches": "taskmgr", "task manager": "taskmgr",
    "edge": "edge", "microsoft edge": "edge",
    "explorateur": "explorer", "explorateur de fichiers": "explorer", "mes fichiers": "explorer", "fichiers": "explorer", "file explorer":"explorer", "files":"explorer",
    "calculatrice":"calc", "calculette":"calc", "calculator":"calc",
    "bloc notes":"notepad", "bloc-notes":"notepad", "notepad":"notepad",
    "paint":"paint", "mes documents":"documents", "documents":"documents", "telechargements":"downloads", "downloads":"downloads",
    "outlook classique":"outlook", "microsoft outlook classique":"outlook",
}


def _registered_app_intent(text: str) -> dict[str, Any] | None:
    clean = re.sub(r"^\s*(?:(?:dis|hey|salut)\s+)?(?:orvion|orvi)[\s,:]+", "", _normalize(text))
    clean = re.sub(r"[.!?]+$", "", clean).strip()
    clean = re.sub(r"\s+", " ", clean)
    match = re.fullmatch(r"(?:ouvre|lance|demarre|open|launch|start)\s+(?:(?:le|la|the)\s+|l['’])?(.+?)(?:\s+s'il te plait|\s+please)?", clean)
    key = REGISTERED_APP_NAMES.get(match.group(1).strip()) if match else None
    return {"action": "edge_open", "arg": ""} if key == "edge" else ({"action": "open_app", "arg": key} if key else None)


def _find_registered_app(app_key: str) -> list[str] | None:
    # Microsoft App Paths supports per-user and machine registrations. Read only the
    # fixed executable's entry; launch the exact validated file, never a command line.
    app = REGISTERED_APPS.get(app_key)
    if not app or sys.platform != "win32":
        return None
    import winreg
    exe = app[1]
    subkey = rf"Software\Microsoft\Windows\CurrentVersion\App Paths\{exe}"
    flags = (0, getattr(winreg, "KEY_WOW64_64KEY", 0), getattr(winreg, "KEY_WOW64_32KEY", 0))
    for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        for flag in dict.fromkeys(flags):
            try:
                with winreg.OpenKey(root, subkey, 0, winreg.KEY_READ | flag) as key:
                    value, typ = winreg.QueryValueEx(key, "")
                if not isinstance(value, str) or typ not in (winreg.REG_SZ, winreg.REG_EXPAND_SZ):
                    continue
                raw_path = value.strip()
                if raw_path.startswith('"') and raw_path.endswith('"'):
                    raw_path = raw_path[1:-1]
                candidate = Path(os.path.expandvars(raw_path))
                if candidate.is_absolute() and candidate.name.casefold() == exe.casefold() and candidate.is_file():
                    return [str(candidate)]
            except (OSError, ValueError):
                continue
    # Fixed common installation locations if an app does not register App Paths.
    for root_name in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        root = os.environ.get(root_name)
        if not root:
            continue
        base = Path(root)
        if not base.is_absolute():
            continue
        rels = {
            "chrome": (Path("Google/Chrome/Application"),),
            "firefox": (Path("Mozilla Firefox"),),
            "outlook": (Path("Microsoft Office/root/Office16"), Path("Microsoft Office/Office16")),
            "word": (Path("Microsoft Office/root/Office16"), Path("Microsoft Office/Office16")),
            "excel": (Path("Microsoft Office/root/Office16"), Path("Microsoft Office/Office16")),
            "powerpoint": (Path("Microsoft Office/root/Office16"), Path("Microsoft Office/Office16")),
        }.get(app_key, ())
        for rel in rels:
            candidate = base / rel / exe
            if candidate.is_file():
                return [str(candidate)]
    return None


# Table stricte d'applications autorisées (pas d'exécution libre)
ALLOWED_APPS: dict[str, tuple[str, list[str]]] = {
    "explorer": ("Explorateur Windows", ["explorer.exe"]),
    "notepad": ("Bloc-notes", ["notepad.exe"]),
    "calc": ("Calculatrice", ["calc.exe"]),
    "paint": ("Paint", ["mspaint.exe"]),
    "snipping": ("Outil Capture d'écran", ["explorer.exe", "ms-screenclip:"]),
    "downloads": ("Dossier Téléchargements", ["explorer.exe", _user_folder("Downloads")]),
    "documents": ("Dossier Documents", ["explorer.exe", _user_folder("Documents")]),
    "desktop_dir": ("Dossier Bureau", ["explorer.exe", _user_folder("Desktop")]),
    "settings": ("Paramètres Windows", ["cmd.exe", "/c", "start", "", "ms-settings:"]),
    "sound_settings": ("Paramètres Son", ["explorer.exe", "ms-settings:sound"]),
    "display_settings": ("Paramètres Affichage", ["explorer.exe", "ms-settings:display"]),
    "bluetooth_settings": ("Paramètres Bluetooth", ["explorer.exe", "ms-settings:bluetooth"]),
    "wifi_settings": ("Paramètres Wi-Fi", ["explorer.exe", "ms-settings:network-wifi"]),
    "store": ("Microsoft Store", ["explorer.exe", "ms-windows-store:"]),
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
    "window_close": {"label": "Fermer la fenêtre active (Alt+F4)", "requires_confirmation": True},
    "desktop_next": {"label": "Bureau virtuel suivant (Ctrl+Win+→)", "requires_confirmation": False},
    "desktop_prev": {"label": "Bureau virtuel précédent (Ctrl+Win+←)", "requires_confirmation": False},
    "new_desktop": {"label": "Nouveau bureau virtuel (Ctrl+Win+D)", "requires_confirmation": False},
    "close_desktop": {"label": "Fermer le bureau virtuel actif (Ctrl+Win+F4)", "requires_confirmation": True},
    "zoom_in": {"label": "Zoom avant (Ctrl++)", "requires_confirmation": False},
    "zoom_out": {"label": "Zoom arrière (Ctrl+-)", "requires_confirmation": False},
    "show_desktop": {"label": "Afficher le bureau (Win+D)", "requires_confirmation": False},
    # Alimentation & sécurité (confirmation obligatoire)
    "lock_screen": {"label": "Verrouiller l'écran Windows", "requires_confirmation": True},
    "sleep_pc": {"label": "Mettre le PC en veille Windows", "requires_confirmation": True},
    "restart_pc": {"label": "Redémarrer l'ordinateur", "requires_confirmation": True},
    "shutdown_pc": {"label": "Éteindre l'ordinateur", "requires_confirmation": True},
    # Système & raccourcis Windows
    "pc_status": {"label": "État du PC (heure, RAM, batterie)", "requires_confirmation": False},
    "windows_search": {"label": "Recherche Windows (Win+S)", "requires_confirmation": False},
    "quick_settings": {"label": "Paramètres rapides Windows (Win+A)", "requires_confirmation": False},
    "notifications": {"label": "Centre de notifications (Win+N)", "requires_confirmation": False},
    "screenshot_tool": {"label": "Outil Capture d'écran (Win+Shift+S)", "requires_confirmation": False},
    "clipboard_history": {"label": "Historique du presse-papiers (Win+V)", "requires_confirmation": False},
    "emoji_panel": {"label": "Panneau d'émojis (Win+.)", "requires_confirmation": False},
    "minority_on": {"label": "Activer le mode gestuel Minority Report", "requires_confirmation": False},
    "minority_off": {"label": "Fermer le mode gestuel Minority Report", "requires_confirmation": False},
    # Édition & clavier actif
    "copy": {"label": "Copier (Ctrl+C)", "requires_confirmation": False},
    "paste": {"label": "Coller (Ctrl+V)", "requires_confirmation": True},
    "cut": {"label": "Couper (Ctrl+X)", "requires_confirmation": True},
    "undo": {"label": "Annuler (Ctrl+Z)", "requires_confirmation": True},
    "redo": {"label": "Rétablir (Ctrl+Y)", "requires_confirmation": True},
    "select_all": {"label": "Tout sélectionner (Ctrl+A)", "requires_confirmation": False},
    "save_file": {"label": "Enregistrer (Ctrl+S)", "requires_confirmation": True},
    "press_enter": {"label": "Appuyer sur Entrée", "requires_confirmation": True},
    "press_escape": {"label": "Appuyer sur Échap", "requires_confirmation": False},
    "type_text": {"label": "Saisir du texte au clavier", "requires_confirmation": True},
    # Applications & modes Orvion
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


def is_network_control(action: str, arg: str = "") -> bool:
    # Offline-strict must not trigger browser startup or outbound navigation.
    return action in {"edge_search", "edge_open_url", "edge_open"} or (
        action == "open_app" and arg in {"browser", "edge", "chrome", "firefox"})


def list_actions() -> list[dict[str, Any]]:
    return [
        {"id": k, "label": v["label"], "requires_confirmation": v["requires_confirmation"]}
        for k, v in ACTION_SPECS.items()
    ]


def parse_voice_command(text: str) -> dict[str, Any] | None:
    """Détecte instantanément une commande PC, Windows, Edge ou écran/veille en FR ou EN."""
    raw = (text or "").strip()
    t = _normalize(raw)
    if not t:
        return None
    registered = _registered_app_intent(raw)
    if registered:
        return registered
    if re.match(r"^(?:ne\b|n['’]|non\b|don't\b|do not\b|comment\b|pourquoi\b|explique\b|how\b|why\b|explain\b)", t):
        return None

    # --- Alimentation PC (PRIORITAIRE avant standby_on pour éviter toute confusion) ---
    if re.search(r"(mets|passe)\s+(le\s+pc|l'ordinateur|windows|mon\s+pc)\s+en\s+veille|\bveille\s+windows\b|\bsleep\s+(pc|computer|windows)\b", t):
        return {"action": "sleep_pc", "arg": ""}
    if re.search(r"\b(redemarre|reboot|restart)\s+(le\s+pc|l'ordinateur|mon\s+pc|windows|pc|computer)\b", t):
        return {"action": "restart_pc", "arg": ""}
    if re.search(r"\b(eteins|shut\s*down|arrete)\s+(le\s+pc|l'ordinateur|mon\s+pc|pc|computer)\b", t):
        return {"action": "shutdown_pc", "arg": ""}

    # --- Frappe clavier explicite (ne capture JAMAIS "écris-moi un poème") ---
    m_type = re.search(r"^(?:tape|saisis|ecris)\s+au\s+clavier\s+(.+)$", raw, flags=re.IGNORECASE)
    if not m_type:
        m_type = re.search(r"^type\s+text\s+(.+)$", raw, flags=re.IGNORECASE)
    if m_type and m_type.group(1).strip():
        return {"action": "type_text", "arg": m_type.group(1).strip()[:200]}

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

    # --- État du PC & raccourcis Windows ---
    if re.search(r"(etat\s+du\s+pc|ressources\s+du\s+pc|quelle\s+heure|heure\s+est[\s-]?il|niveau\s+de\s+batterie|batterie|pc\s+status|battery\s+level)", t):
        return {"action": "pc_status", "arg": ""}
    if re.search(r"(recherche\s+windows|windows\s+search|ouvre\s+la\s+recherche)", t):
        return {"action": "windows_search", "arg": ""}
    if re.search(r"(parametres\s+rapides|reglages\s+rapides|quick\s+settings)", t):
        return {"action": "quick_settings", "arg": ""}
    if re.search(r"(notifications\s+windows|centre\s+de\s+notifications|ouvre\s+les\s+notifications|show\s+notifications)", t):
        return {"action": "notifications", "arg": ""}
    if re.search(r"(capture\s+d'ecran|outil\s+capture|screenshot|snipping)", t):
        return {"action": "screenshot_tool", "arg": ""}
    if re.search(r"(historique\s+(?:du\s+)?presse[\s-]?papiers|clipboard\s+history)", t):
        return {"action": "clipboard_history", "arg": ""}
    if re.search(r"(panneau\s+(?:d')?emojis|emoji\s+panel|ouvre\s+les\s+emojis)", t):
        return {"action": "emoji_panel", "arg": ""}
    if re.search(r"(nouveau\s+bureau(?:\s+virtuel)?|new\s+desktop)", t):
        return {"action": "new_desktop", "arg": ""}
    if re.search(r"(ferme\s+(?:le\s+|ce\s+)?bureau(?:\s+virtuel)?|close\s+desktop)", t):
        return {"action": "close_desktop", "arg": ""}

    # --- Mode gestuel Minority Report / AirControl ---
    if re.search(r"(quitte|ferme|desactive|arrete|close|stop)\s+(?:le\s+mode\s+)?(minority\s+report|aircontrol)", t):
        return {"action": "minority_off", "arg": ""}
    if re.search(r"(active|lance|ouvre|demarre|open|start)\s+(?:le\s+mode\s+)?(minority\s+report|aircontrol)", t):
        return {"action": "minority_on", "arg": ""}

    # --- Édition & clavier actif ---
    if re.search(r"^(copie|copier|copy)(\s+ca|\s+le\s+texte)?$", t):
        return {"action": "copy", "arg": ""}
    if re.search(r"^(colle|coller|paste)(\s+ca|\s+le\s+texte)?$", t):
        return {"action": "paste", "arg": ""}
    if re.search(r"^(coupe\s+le\s+texte|couper|cut\s+text|cut)$", t):
        return {"action": "cut", "arg": ""}
    if re.search(r"^(annule\s+la\s+derniere\s+action|ctrl\s*z|undo)$", t):
        return {"action": "undo", "arg": ""}
    if re.search(r"^(retablis|retablir|ctrl\s*y|redo)$", t):
        return {"action": "redo", "arg": ""}
    if re.search(r"^(selectionne\s+tout|tout\s+selectionner|select\s+all)$", t):
        return {"action": "select_all", "arg": ""}
    if re.search(r"^(enregistre\s+le\s+fichier|enregistre|sauvegarde|save\s+file|save)$", t):
        return {"action": "save_file", "arg": ""}
    if re.search(r"^(appuie\s+sur\s+entree|press\s+enter|touche\s+entree)$", t):
        return {"action": "press_enter", "arg": ""}
    if re.search(r"^(appuie\s+sur\s+echap|press\s+escape|touche\s+echap)$", t):
        return {"action": "press_escape", "arg": ""}

    # --- Fenêtre active (après browser_close_tab) ---
    if re.search(r"(ferme|close)\s+(?:la\s+|cette\s+|l')?(?:fenetre|application|app|window)", t):
        return {"action": "window_close", "arg": ""}

    # Vision d'écran
    if re.search(r"(regarde|analyse|decris|lis|explique).*(mon ecran|l'ecran|ce qu'il y a a l'ecran|my screen|this screen)", t):
        return {"action": "screen_vision", "arg": ""}
    if re.search(r"^(look at|analyze|describe|read)\s+(my\s+)?screen", t):
        return {"action": "screen_vision", "arg": ""}

    # Mode veille plein écran Orvion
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

    # Ouverture d'applications & dossiers autorisés
    app_patterns = [
        ("edge", r"\bedge\b"),
        ("paint", r"\bpaint\b"),
        ("snipping", r"(outil\s+capture|snipping)"),
        ("downloads", r"(telechargements|downloads)"),
        ("documents", r"(mes\s+documents|dossier\s+documents|\bdocuments\b)"),
        ("desktop_dir", r"(dossier\s+bureau|desktop\s+folder)"),
        ("sound_settings", r"(parametres\s+son|reglages\s+son|sound\s+settings)"),
        ("display_settings", r"(parametres\s+affichage|reglages\s+affichage|display\s+settings)"),
        ("bluetooth_settings", r"(parametres\s+bluetooth|reglages\s+bluetooth|\bbluetooth\b)"),
        ("wifi_settings", r"(parametres\s+wi[\s-]?fi|reglages\s+wi[\s-]?fi|\bwi[\s-]?fi\b)"),
        ("store", r"(microsoft\s+store|\bstore\b)"),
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

    if sys.platform == "darwin" and not dry_run:
        return {"ok": False, "executed": False, "event": et, "message": "Contrôle gestuel macOS non porté."}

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
    """Exécute une action PC, Windows ou Microsoft Edge strictement whitelisted."""
    act = str(action or "").strip()
    if act not in ACTION_SPECS:
        raise ValueError(f"Action non autorisée : {act}")

    if sys.platform == "darwin" and not dry_run and act not in {"standby_on", "standby_off", "pc_status"}:
        return {"ok": False, "executed": False, "action": act, "message": "Commande système macOS non portée."}

    spec = ACTION_SPECS[act]
    confirm_prompts = {
        "lock_screen": "Confirme par d'accord ou ok que tu veux bien verrouiller l'écran Windows.",
        "sleep_pc": "Confirme par d'accord ou ok que tu veux bien mettre le PC en veille Windows.",
        "restart_pc": "Confirme par d'accord ou ok que tu veux bien redémarrer l'ordinateur.",
        "shutdown_pc": "Confirme par d'accord ou ok que tu veux bien éteindre l'ordinateur.",
        "window_close": "Confirme par d'accord ou ok que tu veux bien fermer la fenêtre active.",
        "close_desktop": "Confirme par d'accord ou ok que tu veux bien fermer le bureau virtuel actif.",
    }
    if spec["requires_confirmation"] and not confirmed:
        return {
            "ok": False,
            "executed": False,
            "needs_confirmation": True,
            "action": act,
            "arg": arg,
            "spoken_reply": confirm_prompts.get(act, f"Confirme {spec['label']}."),
            "message": f"Confirmation requise pour : {spec['label']}.",
        }

    if act == "pc_status":
        info = _get_pc_status_summary()
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": "",
            "status": info,
            "spoken_reply": info["spoken_reply"],
            "message": info["spoken_reply"],
        }

    if act == "type_text":
        txt = str(arg or "").strip()[:200]
        if not txt:
            raise ValueError("Texte clavier vide.")
        if not dry_run and sys.platform == "win32":
            _send_unicode_text(txt)
        return {
            "ok": True,
            "executed": True,
            "action": act,
            "arg": txt,
            "spoken_reply": "Texte saisi au clavier.",
            "message": f"Saisi au clavier : {txt[:60]}",
        }

    if act == "open_app":
        app_key = str(arg or "").strip().lower()
        if app_key in REGISTERED_APPS:
            app_label = REGISTERED_APPS[app_key][0]
            if dry_run:
                return {"ok": True, "executed": False, "dry_run": True, "action": act, "arg": app_key,
                        "spoken_reply": f"Simulation : ouverture de {app_label}.", "message": f"Simulation : {app_label}."}
            if sys.platform != "win32":
                return {"ok": False, "executed": False, "action": act, "arg": app_key,
                        "message": "Cette application nécessite Windows.", "spoken_reply": "Cette application nécessite Windows."}
            cmd = _find_registered_app(app_key)
            if not cmd:
                message = f"{app_label} n’est pas installé ou son exécutable autorisé n’a pas été trouvé."
                return {"ok": False, "executed": False, "action": act, "arg": app_key, "message": message, "spoken_reply": message}
            try:
                _spawn_detached(cmd)
            except OSError:
                message = f"Impossible de démarrer {app_label}."
                return {"ok": False, "executed": False, "action": act, "arg": app_key, "message": message, "spoken_reply": message}
            return {"ok": True, "executed": True, "action": act, "arg": app_key,
                    "spoken_reply": f"J'ai demandé l'ouverture de {app_label}.",
                    "message": f"Ouverture de {app_label} demandée."}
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

    if act in {"screen_vision", "standby_on", "standby_off", "minority_on", "minority_off"}:
        replies = {
            "screen_vision": "J'analyse ton écran.",
            "standby_on": "Passage en mode veille plein écran.",
            "standby_off": "Retour au bureau.",
            "minority_on": "Mode gestuel Minority Report activé.",
            "minority_off": "Mode gestuel Minority Report fermé.",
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
        elif act == "window_close":
            _combo_vk(_VK_MENU, _VK_F4)
        elif act == "desktop_next":
            _combo_vk(_VK_CONTROL, _VK_LWIN, _VK_RIGHT)
        elif act == "desktop_prev":
            _combo_vk(_VK_CONTROL, _VK_LWIN, _VK_LEFT)
        elif act == "new_desktop":
            _combo_vk(_VK_CONTROL, _VK_LWIN, _VK_D)
        elif act == "close_desktop":
            _combo_vk(_VK_CONTROL, _VK_LWIN, _VK_F4)
        elif act == "zoom_in":
            _combo_vk(_VK_CONTROL, _VK_OEM_PLUS)
        elif act == "zoom_out":
            _combo_vk(_VK_CONTROL, _VK_OEM_MINUS)
        elif act == "show_desktop":
            _combo_vk(_VK_LWIN, _VK_D)
        elif act == "windows_search":
            _combo_vk(_VK_LWIN, _VK_S)
        elif act == "quick_settings":
            _combo_vk(_VK_LWIN, _VK_A)
        elif act == "notifications":
            _combo_vk(_VK_LWIN, _VK_N)
        elif act == "screenshot_tool":
            _combo_vk(_VK_LWIN, _VK_SHIFT, _VK_S)
        elif act == "clipboard_history":
            _combo_vk(_VK_LWIN, _VK_V)
        elif act == "emoji_panel":
            _combo_vk(_VK_LWIN, _VK_OEM_PERIOD)
        elif act == "copy":
            _combo_vk(_VK_CONTROL, _VK_C)
        elif act == "paste":
            _combo_vk(_VK_CONTROL, _VK_V)
        elif act == "cut":
            _combo_vk(_VK_CONTROL, _VK_X)
        elif act == "undo":
            _combo_vk(_VK_CONTROL, _VK_Z)
        elif act == "redo":
            _combo_vk(_VK_CONTROL, _VK_Y)
        elif act == "select_all":
            _combo_vk(_VK_CONTROL, _VK_A)
        elif act == "save_file":
            _combo_vk(_VK_CONTROL, _VK_S)
        elif act == "press_enter":
            _tap_vk(_VK_RETURN, times=1)
        elif act == "press_escape":
            _tap_vk(_VK_ESCAPE, times=1)
        elif act == "lock_screen":
            import ctypes

            ctypes.windll.user32.LockWorkStation()
        elif act == "sleep_pc":
            import ctypes

            ctypes.windll.powrprof.SetSuspendState(0, 1, 0)
        elif act == "restart_pc":
            _spawn_detached(["shutdown.exe", "/r", "/t", "5"])
        elif act == "shutdown_pc":
            _spawn_detached(["shutdown.exe", "/s", "/t", "5"])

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
        "window_close": "Fenêtre fermée.",
        "desktop_next": "Bureau suivant.",
        "desktop_prev": "Bureau précédent.",
        "new_desktop": "Nouveau bureau virtuel créé.",
        "close_desktop": "Bureau virtuel fermé.",
        "zoom_in": "Zoom avant.",
        "zoom_out": "Zoom arrière.",
        "show_desktop": "Bureau affiché.",
        "windows_search": "Recherche Windows ouverte.",
        "quick_settings": "Paramètres rapides ouverts.",
        "notifications": "Notifications ouvertes.",
        "screenshot_tool": "Outil Capture d'écran ouvert.",
        "clipboard_history": "Historique du presse-papiers ouvert.",
        "emoji_panel": "Panneau d'émojis ouvert.",
        "copy": "Copié.",
        "paste": "Collé.",
        "cut": "Coupé.",
        "undo": "Action annulée.",
        "redo": "Action rétablie.",
        "select_all": "Tout sélectionné.",
        "save_file": "Enregistré.",
        "press_enter": "Entrée.",
        "press_escape": "Échap.",
        "lock_screen": "Écran verrouillé.",
        "sleep_pc": "Mise en veille Windows.",
        "restart_pc": "Redémarrage programmé dans 5 secondes.",
        "shutdown_pc": "Arrêt programmé dans 5 secondes.",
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
