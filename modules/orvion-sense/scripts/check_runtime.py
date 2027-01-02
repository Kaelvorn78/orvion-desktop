# SPDX-License-Identifier: GPL-3.0-only
"""Inspect package metadata offline, without importing engines or user models."""

import re
import sys
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path


def check(requirements, installed=version):
    problems = []
    for line in requirements.splitlines():
        spec = line.partition("#")[0].strip()
        if not spec:
            continue
        name = re.split(r"[<>=!~ ]", spec, maxsplit=1)[0]
        try:
            actual = installed(name)
        except PackageNotFoundError:
            problems.append(f"{name} missing")
            continue
        if "==" in spec and actual != spec.partition("==")[2].strip():
            problems.append(f"{name} {actual} (expected {spec})")
    return problems


if __name__ == "__main__":
    if not (3, 11) <= sys.version_info[:2] < (3, 14):
        sys.exit("Orvion Sense requires Python 3.11, 3.12 or 3.13.")
    manifest = Path(__file__).resolve().parents[1] / "requirements.txt"
    issues = check(manifest.read_text(encoding="utf-8"))
    if issues:
        sys.exit(", ".join(issues))
