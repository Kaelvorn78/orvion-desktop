# SPDX-License-Identifier: GPL-3.0-only
"""Point d'entrée CLI pour lancer Orvion Sense sur 127.0.0.1 uniquement."""

from __future__ import annotations

import os
import sys

import uvicorn

from .config import default_data_dir, load_config


def _ensure_safe_stdio() -> None:
    if sys.stdout is None or sys.stderr is None:
        log_dir = default_data_dir() / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        fh = open(log_dir / "orvion-sense.log", "a", encoding="utf-8", buffering=1)
        if sys.stdout is None:
            sys.stdout = fh
        if sys.stderr is None:
            sys.stderr = fh


def main() -> None:
    _ensure_safe_stdio()
    cfg = load_config()
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    uvicorn.run(
        "orvion_sense.server:app",
        host=cfg.host,
        port=cfg.port,
        log_level="info",
        use_colors=False,
    )


if __name__ == "__main__":
    main()
