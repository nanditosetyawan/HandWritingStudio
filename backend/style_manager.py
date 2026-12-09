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
import sys
from typing import Dict, List, Optional, Tuple
from pathlib import Path

_SAFE_STYLE_RE = re.compile(r"^[A-Za-z0-9_-]+$")

# Lokasi folder styles relatif dari file ini
STYLES_DIR = Path(__file__).parent / "styles"
ROOT_DIR = Path(__file__).parent.parent
FONTS_MORE_DIR = ROOT_DIR / "fonts" / "More"
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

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


def _build_custom_style_dict(row: dict) -> Optional[dict]:
    """Konversi baris SQLite custom_fonts menjadi dict style penuh dengan variasi + fallback."""
    try:
        from modules.custom_fonts.storage import from_rel_storage

        ttf_abs = from_rel_storage(row["ttf_path"])
        if not ttf_abs.is_file():
            return None
        fid = row["id"]

        # Muat daftar file TTF variasi opsional (case-sensitive: kecil->kecil, kapital->kapital)
        variant_map: Dict[str, List[Tuple[str, float]]] = {}
        var_chars_set = set()
        var_glyph_total = 0
        try:
            raw_variants = json.loads(row.get("variants_json") or "[]")
            if isinstance(raw_variants, list):
                for v_item in raw_variants:
                    if not isinstance(v_item, dict):
                        continue
                    v_rel = str(v_item.get("ttf_path") or "")
                    if not v_rel:
                        continue
                    v_abs = from_rel_storage(v_rel)
                    if not v_abs.is_file():
                        continue
                    v_abs_str = str(v_abs)
                    v_chars = str(v_item.get("chars") or "")
                    s_fixes = v_item.get("scale_fixes") if isinstance(v_item.get("scale_fixes"), dict) else {}
                    for ch in v_chars:
                        if not ("a" <= ch <= "z" or "A" <= ch <= "Z"):
                            continue
                        sf = float(s_fixes.get(ch, 1.0)) if ch in s_fixes else 1.0
                        sf = max(0.72, min(1.35, sf))
                        variant_map.setdefault(ch, []).append((v_abs_str, sf))
                        var_chars_set.add(ch)
                        var_glyph_total += 1
        except Exception:
            variant_map = {}
            var_chars_set = set()
            var_glyph_total = 0

        ordered_var_chars = "".join(sorted(var_chars_set, key=lambda c: (0 if c.islower() else 1, c)))
        desc_extra = f" + {var_glyph_total} variasi" if var_glyph_total > 0 else ""

        return _merge_defaults({
            "name": row["name"],
            "category": "more",
            "is_custom": True,
            "custom_font_id": fid,
            "family": row["family_name"],
            "charset_mode": row.get("charset_mode", "basic_latin"),
            "glyph_count": int(row.get("glyph_count", 0)),
            "variant_map": variant_map,
            "variant_chars": ordered_var_chars,
            "variant_count": var_glyph_total,
            "created_at": row.get("created_at", ""),
            "woff2_url": f"/api/custom-fonts/{fid}/file/woff2",
            "ttf_url": f"/api/custom-fonts/{fid}/file/ttf",
            "preview_url": f"/api/custom-fonts/{fid}/preview",
            "description": f"Font tulisan tangan pribadi ({int(row.get('glyph_count', 0))} huruf{desc_extra})",
            "variation_level": "high",
            "seed_intensity": 1.05,
            "font_file": str(ttf_abs),
            "fallback_font_file": "fonts/casual.ttf",
            "variation": {},
            "ink": {},
            "layout": {},
        })
    except Exception:
        return None


def _discover_custom_fonts() -> Dict[str, dict]:
    """Muat daftar font custom tulisan tangan dari SQLite lokal."""
    try:
        from modules.custom_fonts.storage import list_font_rows

        out: Dict[str, dict] = {}
        for row in list_font_rows():
            sid = str(row.get("style_id") or "")
            if not sid or not _SAFE_STYLE_RE.fullmatch(sid):
                continue
            style_obj = _build_custom_style_dict(row)
            if style_obj is not None:
                out[sid] = style_obj
        return out
    except Exception:
        return {}


def load_style(name: str) -> dict:
    """
    Load style dari JSON file, auto-discovery fonts/More/, atau custom font SQLite.
    Raise FileNotFoundError kalau style tidak ada atau nama tidak valid.
    """
    if not name or not _SAFE_STYLE_RE.fullmatch(name):
        raise FileNotFoundError(f"Nama style '{name}' tidak valid.")
    path = (STYLES_DIR / f"{name}.json").resolve()
    if path.parent == STYLES_DIR.resolve() and path.exists():
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        return _merge_defaults(raw)

    if name.startswith("custom_"):
        try:
            from modules.custom_fonts.storage import get_font_row_by_style_id

            row = get_font_row_by_style_id(name)
            if row:
                built = _build_custom_style_dict(row)
                if built is not None:
                    return built
        except Exception:
            pass

    extras = _discover_unmapped_more_fonts()
    if name in extras:
        return extras[name]

    raise FileNotFoundError(
        f"Style '{name}' tidak ditemukan di {STYLES_DIR}. "
        f"Style tersedia: {list_style_names()}"
    )


def list_style_names() -> List[str]:
    """Return list ID style tersedia (JSON + fonts/More/ + custom SQLite fonts)."""
    names: List[str] = []
    if STYLES_DIR.exists():
        names.extend(p.stem for p in sorted(STYLES_DIR.glob("*.json")))
    seen = set(names)
    for extra_id in _discover_unmapped_more_fonts():
        if extra_id not in seen:
            names.append(extra_id)
            seen.add(extra_id)
    for custom_id in _discover_custom_fonts():
        if custom_id not in seen:
            names.append(custom_id)
            seen.add(custom_id)
    return names


def list_styles_meta() -> List[Dict]:
    """Return list metadata semua style terurut (primary dahulu lalu fonts/More + custom)."""
    primary: List[Tuple[int, str, Dict]] = []
    more: List[Tuple[int, str, Dict]] = []
    for style_id in list_style_names():
        try:
            s = load_style(style_id)
            cat = str(s.get("category") or "primary").lower()
            if cat not in ("primary", "more"):
                cat = "primary"
            is_custom = bool(s.get("is_custom"))
            item = {
                "name": s.get("name", style_id),
                "id": style_id,
                "category": cat,
                "is_custom": is_custom,
                "description": s.get("description", ""),
                "variation_level": s.get("variation_level", "medium"),
                "ink_color": s["ink"]["color"],
            }
            if is_custom:
                item.update({
                    "custom_font_id": s.get("custom_font_id"),
                    "family": s.get("family"),
                    "charset_mode": s.get("charset_mode"),
                    "glyph_count": s.get("glyph_count", 0),
                    "variant_chars": s.get("variant_chars", ""),
                    "variant_count": int(s.get("variant_count", 0)),
                    "created_at": s.get("created_at", ""),
                    "woff2_url": s.get("woff2_url"),
                    "ttf_url": s.get("ttf_url"),
                    "preview_url": s.get("preview_url"),
                })
            if cat == "more":
                more.append((0 if is_custom else 1, item["name"].lower(), item))
            else:
                primary.append((_PRIMARY_ORDER.get(style_id, 100), item["name"].lower(), item))
        except Exception:
            pass

    primary.sort(key=lambda t: (t[0], t[1]))
    more.sort(key=lambda t: (t[0], t[1]))
    return [t[2] for t in primary] + [t[2] for t in more]


def resolve_fallback_font_path(style: dict) -> Optional[Path]:
    """Temukan font fallback (untuk angka/tanda baca yg belum ada di custom TTF)."""
    ref = style.get("fallback_font_file")
    if not ref:
        return None
    for cand in (ROOT_DIR / ref, ROOT_DIR / "fonts" / Path(ref).name, ROOT_DIR / "fonts" / "casual.ttf"):
        if cand.is_file():
            return cand
    return None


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

