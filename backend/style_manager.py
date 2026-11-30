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
from typing import Dict, List, Optional, Tuple
from pathlib import Path

_SAFE_STYLE_RE = re.compile(r"^[A-Za-z0-9_-]+$")

# Lokasi folder styles relatif dari file ini
STYLES_DIR = Path(__file__).parent / "styles"
ROOT_DIR = Path(__file__).parent.parent
FONTS_MORE_DIR = ROOT_DIR / "fonts" / "More"

_PRIMARY_ORDER = {
    "casual": 0,
    "cursive": 1,
    "messy": 2,
    "neat": 3,
    "unprofessional": 4,
}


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


def _slugify_more_font(font_path: Path) -> str:
    stem = re.sub(r"-(Regular|Medium|Bold|Italic)$", "", font_path.stem, flags=re.IGNORECASE)
    slug = re.sub(r"[^A-Za-z0-9]+", "_", stem).strip("_").lower()
    return f"more_{slug or 'custom'}"


def _discover_unmapped_more_fonts() -> Dict[str, dict]:
    """Temukan font .ttf baru di fonts/More/ yang belum punya file JSON di styles/."""
    if not FONTS_MORE_DIR.exists():
        return {}

    mapped_files = set()
    if STYLES_DIR.exists():
        for jp in STYLES_DIR.glob("*.json"):
            try:
                raw = json.loads(jp.read_text(encoding="utf-8"))
                ref = raw.get("font_file")
                if ref:
                    mapped_files.add((ROOT_DIR / ref).resolve())
            except Exception:
                pass

    extras: Dict[str, dict] = {}
    for fp in sorted(FONTS_MORE_DIR.glob("*.ttf")):
        resolved = fp.resolve()
        if resolved.parent != FONTS_MORE_DIR.resolve() or resolved in mapped_files:
            continue
        style_id = _slugify_more_font(fp)
        if not _SAFE_STYLE_RE.fullmatch(style_id):
            continue
        display_stem = re.sub(r"-(Regular|Medium|Bold|Italic)$", "", fp.stem, flags=re.IGNORECASE)
        display_name = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", display_stem).replace("_", " ").replace("-", " ").strip()
        extras[style_id] = _merge_defaults({
            "name": display_name or fp.stem,
            "category": "more",
            "description": f"Gaya tulisan tangan dari font {fp.name}",
            "variation_level": "high",
            "seed_intensity": 1.05,
            "font_file": f"fonts/More/{fp.name}",
            "variation": {},
            "ink": {},
            "layout": {},
        })
    return extras


def load_style(name: str) -> dict:
    """
    Load style dari JSON file atau auto-discovery fonts/More/.
    Raise FileNotFoundError kalau style tidak ada atau nama tidak valid.
    """
    if not name or not _SAFE_STYLE_RE.fullmatch(name):
        raise FileNotFoundError(f"Nama style '{name}' tidak valid.")
    path = (STYLES_DIR / f"{name}.json").resolve()
    if path.parent == STYLES_DIR.resolve() and path.exists():
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        return _merge_defaults(raw)

    extras = _discover_unmapped_more_fonts()
    if name in extras:
        return extras[name]

    raise FileNotFoundError(
        f"Style '{name}' tidak ditemukan di {STYLES_DIR}. "
        f"Style tersedia: {list_style_names()}"
    )


def list_style_names() -> List[str]:
    """Return list ID style tersedia (JSON + font baru di fonts/More/)."""
    names: List[str] = []
    if STYLES_DIR.exists():
        names.extend(p.stem for p in sorted(STYLES_DIR.glob("*.json")))
    seen = set(names)
    for extra_id in _discover_unmapped_more_fonts():
        if extra_id not in seen:
            names.append(extra_id)
    return names


def list_styles_meta() -> List[Dict]:
    """Return list metadata semua style terurut (primary dahulu lalu fonts/More)."""
    primary: List[Tuple[int, str, Dict]] = []
    more: List[Tuple[str, Dict]] = []
    for style_id in list_style_names():
        try:
            s = load_style(style_id)
            cat = str(s.get("category") or "primary").lower()
            if cat not in ("primary", "more"):
                cat = "primary"
            item = {
                "name": s.get("name", style_id),
                "id": style_id,
                "category": cat,
                "description": s.get("description", ""),
                "variation_level": s.get("variation_level", "medium"),
                "ink_color": s["ink"]["color"],
            }
            if cat == "more":
                more.append((item["name"].lower(), item))
            else:
                primary.append((_PRIMARY_ORDER.get(style_id, 100), item["name"].lower(), item))
        except Exception:
            pass

    primary.sort(key=lambda t: (t[0], t[1]))
    more.sort(key=lambda t: t[0])
    return [t[2] for t in primary] + [t[1] for t in more]


def resolve_font_path(style: dict) -> Path:
    """
    Cari font file. Urutan pencarian:
      1. Path absolut (kalau font_file pakai absolut path)
      2. Relatif dari root project (parent of backend/)
      3. Relatif dari folder fonts/ di root project
      4. Relatif dari folder fonts/More/ di root project
      5. Fallback ke font sistem jika ada
    """
    root = ROOT_DIR
    font_ref = style["font_file"]

    candidates = [
        Path(font_ref),                            # absolut
        root / font_ref,                           # relatif root
        root / "fonts" / Path(font_ref).name,      # di folder fonts/
        FONTS_MORE_DIR / Path(font_ref).name,      # di folder fonts/More/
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

