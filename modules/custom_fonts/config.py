"""Konfigurasi terpusat untuk modul Custom Handwriting Font localhost."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
ENGINE_DIR = Path(
    os.getenv("HW_DYF_ENGINE_DIR", str(ROOT_DIR / "engines" / "draw-your-font"))
).resolve()
CLI_PATH = ENGINE_DIR / "src" / "cli.js"

STORAGE_ROOT = Path(
    os.getenv("HW_CUSTOM_FONT_STORAGE", str(ROOT_DIR / "storage" / "custom_fonts"))
).resolve()
JOBS_DIR = STORAGE_ROOT / "jobs"
FONTS_DIR = STORAGE_ROOT / "fonts"

DATA_DIR = Path(os.getenv("HW_DATA_DIR", str(ROOT_DIR / "data"))).resolve()
DB_PATH = DATA_DIR / "app.sqlite3"

MAX_UPLOAD_BYTES = int(os.getenv("HW_CUSTOM_FONT_MAX_BYTES", str(15 * 1024 * 1024)))
SEGMENT_TIMEOUT_SEC = int(os.getenv("HW_CUSTOM_FONT_SEGMENT_TIMEOUT", "120"))
BUILD_TIMEOUT_SEC = int(os.getenv("HW_CUSTOM_FONT_BUILD_TIMEOUT", "180"))
JOB_RETENTION_DAYS = int(os.getenv("HW_CUSTOM_FONT_RETENTION_DAYS", "7"))

CHARSET_MODES = {
    "lowercase": {
        "id": "lowercase",
        "label": "Huruf Kecil (a-z)",
        "chars": "abcdefghijklmnopqrstuvwxyz",
        "count": 26,
    },
    "uppercase": {
        "id": "uppercase",
        "label": "Huruf Kapital (A-Z)",
        "chars": "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        "count": 26,
    },
    "basic_latin": {
        "id": "basic_latin",
        "label": "Kapital + Kecil (A-Z, a-z)",
        "chars": "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
        "count": 52,
    },
}

DEFAULT_CHARSET_MODE = "basic_latin"


def resolve_node_executable() -> str | None:
    """Temukan path executable Node.js dari env atau PATH."""
    configured = os.getenv("HW_NODE_BIN", "").strip()
    if configured and Path(configured).is_file():
        return str(Path(configured).resolve())
    return shutil.which("node")


def ensure_runtime_dirs() -> None:
    """Pastikan direktori storage & data lokal tersedia."""
    JOBS_DIR.mkdir(parents=True, exist_ok=True)
    FONTS_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)

