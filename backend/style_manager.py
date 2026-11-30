"""
style_manager.py
----------------
Load, list, dan validasi style JSON dari folder backend/styles/.

Setiap style JSON harus punya:
  - name         : str
  - font_file    : path ke file .ttf (relatif dari root project)
  - variation    : dict (parameter noise/variasi)
  - ink          : dict (warna, opacity)
  - layout       : dict (ukuran, spasi)
"""

import json
import os
import re
from typing import Dict, List, Optional
from pathlib import Path

_SAFE_STYLE_RE = re.compile(r"^[A-Za-z0-9_-]+$")

# Lokasi folder styles relatif dari file ini
STYLES_DIR = Path(__file__).parent / "styles"


REQUIRED_KEYS = {"name", "font_file", "variation", "ink", "layout"}

DEFAULT_VARIATION = {
    "rotation_range": [-8.0, 8.0],
    "baseline_drift_range": [-0.08, 0.08],
    "size_variation": 0.12,
    "aspect_jitter": 0.10,
    "shear_range": [-0.09, 0.09],
    "ink_opacity_range": [0.85, 1.0],
    "char_x_jitter": 0.9,
    "elastic_warp": 0.08,
    "roughness": 0.25,
    "char_spacing_variation": 0.09,
    "word_spacing_variation": 0.10,
}

DEFAULT_INK = {
    "color": [20, 20, 80],
    "opacity": 0.95,
}

DEFAULT_LAYOUT = {
    "font_size_ratio": 0.72,   # proporsi tinggi karakter vs tinggi baris
    "line_padding_top": 0.05,  # padding atas dalam baris (proporsi)
    "char_spacing_extra": 1,   # piksel tambahan antar karakter
    "word_spacing_extra": 4,   # piksel tambahan antar kata
}


def _merge_defaults(style: dict) -> dict:
    """Isi field yang hilang dengan default."""
    out = dict(style)
    out["variation"] = {**DEFAULT_VARIATION, **style.get("variation", {})}
    out["ink"] = {**DEFAULT_INK, **style.get("ink", {})}
    out["layout"] = {**DEFAULT_LAYOUT, **style.get("layout", {})}
    return out


def load_style(name: str) -> dict:
    """
    Load style dari JSON file.
    Raise FileNotFoundError kalau style tidak ada atau nama tidak valid.
    """
    if not name or not _SAFE_STYLE_RE.fullmatch(name):
        raise FileNotFoundError(f"Nama style '{name}' tidak valid.")
    path = (STYLES_DIR / f"{name}.json").resolve()
    if path.parent != STYLES_DIR.resolve() or not path.exists():
        raise FileNotFoundError(
            f"Style '{name}' tidak ditemukan di {STYLES_DIR}. "
            f"Style tersedia: {list_style_names()}"
        )
    with open(path, "r", encoding="utf-8") as f:
        raw = json.load(f)
    return _merge_defaults(raw)


def list_style_names() -> List[str]:
    """Return list nama style (tanpa ekstensi .json)."""
    if not STYLES_DIR.exists():
        return []
    return [p.stem for p in sorted(STYLES_DIR.glob("*.json"))]


def list_styles_meta() -> List[Dict]:
    """Return list metadata semua style (untuk API /styles)."""
    result = []
    for name in list_style_names():
        try:
            s = load_style(name)
            result.append({
                "name": s.get("name", name),
                "id": name,
                "description": s.get("description", ""),
                "variation_level": s.get("variation_level", "medium"),
                "ink_color": s["ink"]["color"],
            })
        except Exception:
            pass
    return result


def resolve_font_path(style: dict) -> Path:
    """
    Cari font file. Urutan pencarian:
      1. Path absolut (kalau font_file pakai absolut path)
      2. Relatif dari root project (parent of backend/)
      3. Relatif dari folder fonts/ di root project
      4. Fallback ke font sistem jika ada
    """
    root = Path(__file__).parent.parent
    font_ref = style["font_file"]

    candidates = [
        Path(font_ref),                      # absolut
        root / font_ref,                     # relatif root
        root / "fonts" / Path(font_ref).name # di folder fonts/
    ]

    for c in candidates:
        if c.exists():
            return c

    # Fallback: cari sembarang TTF di folder fonts/
    fonts_dir = root / "fonts"
    if fonts_dir.exists():
        ttfs = list(fonts_dir.glob("*.ttf"))
        if ttfs:
            return ttfs[0]

    raise FileNotFoundError(
        f"Font '{font_ref}' tidak ditemukan. "
        "Taruh file .ttf di folder fonts/ di root project. "
        "Download gratis di: https://fonts.google.com (cari 'handwriting')"
    )

