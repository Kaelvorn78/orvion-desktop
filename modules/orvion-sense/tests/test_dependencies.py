# SPDX-License-Identifier: GPL-3.0-only
"""Vérifie les versions livrées et la lecture hors ligne d'un PDF minimal."""

import io
import tomllib
from importlib.metadata import version
from pathlib import Path

from pypdf import PdfReader, PdfWriter


ROOT = Path(__file__).resolve().parents[1]


def test_sense_dependencies_match_installer():
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    lines = (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()
    packages = [line.strip() for line in lines if line.strip() and not line.startswith("#")]
    assert sorted(packages) == sorted(project["project"]["dependencies"])
    for package in ("python-multipart", "pypdf"):
        assert f"{package}=={version(package)}" in packages


def test_pdf_reader():
    stream = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=120, height=120)
    writer.write(stream)
    stream.seek(0)
    pages = PdfReader(stream).pages
    assert len(pages) == 1
    assert pages[0].extract_text() == ""


def test_persistent_sense_upgrade():
    import runpy
    from importlib.metadata import PackageNotFoundError

    check = runpy.run_path(str(ROOT / "scripts" / "check_runtime.py"))["check"]
    requirements = "# local\npypdf==7.4.2\npython-multipart==0.0.37\nnumpy>=1.26,<3\n"
    packages = {"pypdf": "6.21.4", "python-multipart": "0.0.32", "numpy": "2.0.1"}

    def installed(name):
        if name not in packages:
            raise PackageNotFoundError(name)
        return packages[name]

    assert len(check(requirements, installed)) == 2
    packages.update({"pypdf": "7.4.2", "python-multipart": "0.0.37"})
    assert check(requirements, installed) == []
    del packages["numpy"]
    assert check(requirements, installed) == ["numpy missing"]
