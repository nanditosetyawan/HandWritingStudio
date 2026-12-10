"""
pipeline.py  (v4 — Pre-scaled Live Preview Cache + Disk Fallback + Fast Render)
------------------------------------------------------------------------------
"""

from __future__ import annotations
import hashlib
import json
import re
import tempfile
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Callable, List, Optional, Sequence, Tuple
import cv2
from PIL import Image

from paper_detector import detect_paper, PaperDetectionResult
from paper_filter import apply_paper_filter, VALID_FILTERS, _safe_unit
from tipex_renderer import apply_tipex_to_paper, normalize_tipex_strokes
from embed_image_store import normalize_embed_images
from line_detector import detect_lines, annotate_lines, LineRegion
from style_manager import load_style
from variation_injector import pick_filtered_seed
from handwriting_engine import (
    RenderCancelledError,
    TextRenderSplit,
    _has_printable_text,
    normalize_rand_caps_letters,
    render_text_with_overflow,
)
from table_renderer import VALID_TABLE_BORDERS
from composer import (
    ExportCancelledError,
    compose,
    compose_preview,
    encode_preview_b64,
    build_zip_bundle,
    _build_composited_image,
    compose_batch,
    _cleanup_partial_paths,
    _cv2_to_pil,
    _emit_progress,
)


_MAX_CACHE = 32
_MAX_DISK_CACHE = 160
_MAX_LIVE_SPLIT_CACHE = 72
_CANONICAL_SUPERSAMPLE = 3
MAX_BATCH_PAGES = None  # Tanpa batas jumlah halaman batch
_MIN_HD_PAPER_DIM = 2400
_MIN_HD_LINE_H = 50
_MAX_HD_PAPER_DIM = 3200
_VALID_PAPER_ID_RE = re.compile(r"^[0-9a-f]{16}$")
_VALID_HEX_COLOR_RE = re.compile(r"^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")

_CACHE_LOCK = threading.RLock()
_PAPER_CACHE: OrderedDict[str, dict] = OrderedDict()
_LIVE_SPLIT_CACHE: OrderedDict[tuple, TextRenderSplit] = OrderedDict()
_LIVE_SLOT_GEN: dict[tuple[str, int], int] = {}
_LIVE_SLOT_GEN_SEQ = 0


def begin_live_render_slot(paper_id: str, page_index: int) -> tuple[tuple[str, int], int]:
    """Catat generasi render live terbaru untuk 1 halaman agar render lama langsung berhenti kooperatif."""
    global _LIVE_SLOT_GEN_SEQ
    slot = (str(paper_id or ""), max(0, int(page_index or 0)))
    with _CACHE_LOCK:
        _LIVE_SLOT_GEN_SEQ += 1
        gen = _LIVE_SLOT_GEN_SEQ
        _LIVE_SLOT_GEN[slot] = gen
        if len(_LIVE_SLOT_GEN) > 256:
            oldest_key = next(iter(_LIVE_SLOT_GEN))
            if oldest_key != slot:
                _LIVE_SLOT_GEN.pop(oldest_key, None)
        return slot, gen


def is_live_render_slot_stale(slot: tuple[str, int], gen: int) -> bool:
    return _LIVE_SLOT_GEN.get(slot) != gen
_DISK_CACHE_DIR = Path(tempfile.gettempdir()) / "hw_paper_cache_v16"
_DISK_CACHE_DIR.mkdir(parents=True, exist_ok=True)


def _purge_live_splits_for_entry(entry_obj: dict) -> None:
    """Bersihkan semua slot live split milik entry kertas yang di-evict (panggil di dalam _CACHE_LOCK)."""
    eid = id(entry_obj)
    stale_keys = [k for k in _LIVE_SPLIT_CACHE.keys() if k[0] == eid]
    for k in stale_keys:
        _LIVE_SPLIT_CACHE.pop(k, None)


def _is_valid_paper_id(paper_id: Optional[str]) -> bool:
    return bool(paper_id and _VALID_PAPER_ID_RE.fullmatch(paper_id))


def has_cached_paper(paper_id: Optional[str]) -> bool:
    return _cache_get(paper_id) is not None if paper_id else False


def _make_paper_id(image_bytes: bytes, paper_mode: str, crop_paper: bool = True) -> str:
    h = hashlib.sha256()
    h.update(image_bytes)
    h.update(paper_mode.encode("utf-8"))
    h.update(b":crop=1" if crop_paper else b":crop=0")
    return h.hexdigest()[:16]


def _scale_line_regions(line_regions: List[LineRegion], sx: float, sy: Optional[float] = None) -> List[LineRegion]:
    sy_val = sx if sy is None else sy
    scaled: List[LineRegion] = []
    for r in line_regions:
        y0 = int(round(r.y_start * sy_val))
        y1 = max(int(round(r.y_end * sy_val)), y0 + 6)
        x0 = int(round(r.x_start * sx))
        x1 = max(int(round(r.x_end * sx)), x0 + 20)
        scaled.append(
            LineRegion(
                y_start=y0,
                y_end=y1,
                x_start=x0,
                x_end=x1,
                confidence=r.confidence,
                index=r.index,
                y_baseline=int(round(r.y_baseline * sy_val)),
                curve_points=[(int(round(px * sx)), round(py * sy_val, 2)) for px, py in r.curve_points],
            )
        )
    return scaled


def _ensure_hd_paper(warped_bgr, line_regions: List[LineRegion]):
    """Pastikan kanvas kertas cukup HD agar stroke tinta tulisan tidak tampak berpixel."""
    h, w = warped_bgr.shape[:2]
    long_edge = max(h, w)
    if long_edge <= 0 or long_edge >= _MAX_HD_PAPER_DIM:
        return warped_bgr, line_regions

    s_dim = _MIN_HD_PAPER_DIM / float(long_edge)
    s_line = 1.0
    if line_regions:
        heights = sorted(max(1, r.y_end - r.y_start) for r in line_regions)
        med_h = heights[len(heights) // 2]
        s_line = _MIN_HD_LINE_H / float(med_h)

    hd_scale = min(max(1.0, s_dim, s_line), _MAX_HD_PAPER_DIM / float(long_edge))
    if hd_scale <= 1.02:
        return warped_bgr, line_regions

    new_w = max(1, int(round(w * hd_scale)))
    new_h = max(1, int(round(h * hd_scale)))
    hd_bgr = cv2.resize(warped_bgr, (new_w, new_h), interpolation=cv2.INTER_LANCZOS4)
    hd_regions = _scale_line_regions(line_regions, new_w / float(w), new_h / float(h))
    return hd_bgr, hd_regions


def _build_preview_bundle(warped_bgr, line_regions: List[LineRegion], max_size: int = 2000):
    """Pre-scale gambar kertas ke resolusi HD (hingga 2000px) untuk live preview tajam."""
    paper_pil = _cv2_to_pil(warped_bgr)
    w, h = paper_pil.size
    scale = min(max_size / w, max_size / h, 1.0)
    if scale < 1.0:
        preview_pil = paper_pil.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.LANCZOS)
    else:
        preview_pil = paper_pil

    return preview_pil, _scale_line_regions(line_regions, scale)


def _serialize_regions(regions: List[LineRegion]) -> list:
    return [
        {
            "y_start": r.y_start,
            "y_end": r.y_end,
            "x_start": r.x_start,
            "x_end": r.x_end,
            "confidence": float(r.confidence),
            "index": int(r.index),
            "y_baseline": int(r.y_baseline),
            "curve_points": [[int(px), float(py)] for px, py in r.curve_points],
        }
        for r in regions
    ]


def _deserialize_regions(raw_list: list) -> List[LineRegion]:
    return [
        LineRegion(
            y_start=int(item["y_start"]),
            y_end=int(item["y_end"]),
            x_start=int(item["x_start"]),
            x_end=int(item["x_end"]),
            confidence=float(item["confidence"]),
            index=int(item["index"]),
            y_baseline=int(item["y_baseline"]),
            curve_points=[(int(p[0]), float(p[1])) for p in item.get("curve_points", [])],
        )
        for item in raw_list
    ]


def _prune_disk_cache() -> None:
    """Pertahankan ukuran disk cache tetap aman (maks `_MAX_DISK_CACHE` pasang file)."""
    meta_files = sorted(
        _DISK_CACHE_DIR.glob("*.json"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for stale in meta_files[_MAX_DISK_CACHE:]:
        try:
            stale.unlink(missing_ok=True)
            stale.with_suffix(".png").unlink(missing_ok=True)
        except OSError:
            pass


def _cache_put(paper_id: str, entry: dict) -> None:
    if not _is_valid_paper_id(paper_id):
        raise ValueError("paper_id tidak valid.")
    with _CACHE_LOCK:
        old_entry = _PAPER_CACHE.get(paper_id)
        if old_entry is not None and old_entry is not entry:
            _purge_live_splits_for_entry(old_entry)
        if paper_id in _PAPER_CACHE:
            _PAPER_CACHE.move_to_end(paper_id)
        _PAPER_CACHE[paper_id] = entry
        while len(_PAPER_CACHE) > _MAX_CACHE:
            _, evicted = _PAPER_CACHE.popitem(last=False)
            _purge_live_splits_for_entry(evicted)
            evicted.pop("_last_live_key", None)
            evicted.pop("_last_live_split", None)
            evicted.pop("warped_pil", None)

        # Simpan ke disk memakai format non-pickle yang aman (PNG + JSON)
        try:
            img_file = _DISK_CACHE_DIR / f"{paper_id}.png"
            meta_file = _DISK_CACHE_DIR / f"{paper_id}.json"
            if cv2.imwrite(str(img_file), entry["warped"]):
                meta = {
                    "paper_confidence": float(entry["paper_confidence"]),
                    "paper_method": str(entry["paper_method"]),
                    "paper_preview_b64": str(entry["paper_preview_b64"]),
                    "paper_mode": str(entry["paper_mode"]),
                    "line_regions": _serialize_regions(entry["line_regions"]),
                }
                meta_file.write_text(json.dumps(meta), encoding="utf-8")
                _prune_disk_cache()
        except Exception:
            pass


def _cache_get(paper_id: Optional[str]) -> Optional[dict]:
    if not _is_valid_paper_id(paper_id):
        return None
    with _CACHE_LOCK:
        entry = _PAPER_CACHE.get(paper_id)
        if entry is not None:
            _PAPER_CACHE.move_to_end(paper_id)
            return entry

        img_file = _DISK_CACHE_DIR / f"{paper_id}.png"
        meta_file = _DISK_CACHE_DIR / f"{paper_id}.json"
        if img_file.exists() and meta_file.exists():
            try:
                warped = cv2.imread(str(img_file), cv2.IMREAD_COLOR)
                if warped is None:
                    return None
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                line_regions = _deserialize_regions(meta["line_regions"])
                entry = {
                    "warped": warped,
                    "warped_pil": _cv2_to_pil(warped),
                    "paper_confidence": float(meta["paper_confidence"]),
                    "paper_method": str(meta["paper_method"]),
                    "paper_preview_b64": str(meta["paper_preview_b64"]),
                    "line_regions": line_regions,
                    "paper_mode": str(meta["paper_mode"]),
                }
                _PAPER_CACHE[paper_id] = entry
                while len(_PAPER_CACHE) > _MAX_CACHE:
                    _, evicted = _PAPER_CACHE.popitem(last=False)
                    _purge_live_splits_for_entry(evicted)
                    evicted.pop("_last_live_key", None)
                    evicted.pop("_last_live_split", None)
                    evicted.pop("warped_pil", None)
                return entry
            except Exception:
                return None
    return None


def _resolve_start_line(start_line: Optional[int], paper_mode: str, total_lines: int) -> int:
    if start_line is None:
        start_line = 1 if paper_mode == "blank" else 2
    return max(1, min(int(start_line), max(total_lines, 1)))


def detect_only(
    image_bytes: bytes,
    paper_mode: str = "auto",
    start_line: Optional[int] = None,
    crop_paper: bool = True,
) -> dict:
    """Deteksi kertas + garis, cache hasilnya (RAM + temp disk), dan return metadata + paper_id."""
    crop_flag = bool(crop_paper)
    paper_id = _make_paper_id(image_bytes, paper_mode, crop_paper=crop_flag)
    cached = _cache_get(paper_id)

    if cached is None:
        paper_result: PaperDetectionResult = detect_paper(image_bytes, crop_paper=crop_flag)
        line_regions = detect_lines(paper_result.warped, mode=paper_mode)
        hd_warped, line_regions = _ensure_hd_paper(paper_result.warped, line_regions)

        cached = {
            "warped": hd_warped,
            "warped_pil": _cv2_to_pil(hd_warped),
            "paper_confidence": paper_result.confidence,
            "paper_method": paper_result.method,
            "paper_preview_b64": paper_result.preview_b64,
            "line_regions": line_regions,
            "paper_mode": paper_mode,
        }
        _cache_put(paper_id, cached)

    line_regions = cached["line_regions"]
    eff_start = _resolve_start_line(start_line, paper_mode, len(line_regions))
    line_preview = annotate_lines(cached["warped"], line_regions, start_line=eff_start)

    return {
        "paper_id": paper_id,
        "paper_confidence": cached["paper_confidence"],
        "paper_method": cached["paper_method"],
        "paper_preview_b64": cached["paper_preview_b64"],
        "crop_paper": crop_flag,
        "line_preview_b64": line_preview,
        "start_line": eff_start,
        "lines": [
            {
                "index": r.index,
                "line_number": r.index + 1,
                "writable": (r.index + 1) >= eff_start,
                "y_start": r.y_start,
                "y_end": r.y_end,
                "y_baseline": r.y_baseline,
                "x_start": r.x_start,
                "x_end": r.x_end,
                "height": r.y_end - r.y_start,
                "width": r.x_end - r.x_start,
                "confidence": r.confidence,
            }
            for r in line_regions
        ],
        "total_lines": len(line_regions),
    }


def _count_rendered_lines(rendered_lines: list) -> int:
    return sum(int(getattr(it[0], "lines_span", 1)) for it in rendered_lines)


def _join_adjacent_page_texts(cur_text: str, next_text: str, joiner: str = " ") -> str:
    cur = (cur_text or "").replace("\r\n", "\n").replace("\r", "\n")
    nxt = (next_text or "").replace("\r\n", "\n").replace("\r", "\n").lstrip()
    if not nxt:
        return cur
    if not cur.strip():
        return nxt
    sep = "\n" if (joiner == "\n" or cur.endswith("\n") or nxt.startswith("|") or nxt.startswith("- ") or nxt.startswith("* ")) else " "
    if sep == "\n" and nxt.startswith("|") and cur.rstrip().endswith("|"):
        left = cur.rstrip()
    else:
        left = cur.rstrip(" \t") if sep == "\n" else cur.rstrip()
    # Cegah duplikasi tag [right] saat paragraf rata kanan ditarik kembali ke halaman sebelumnya
    if sep == " ":
        last_ln = left.rsplit("\n", 1)[-1]
        if re.match(r"^[ \t]*\[right\][ \t]*", last_ln, re.IGNORECASE):
            nxt = re.sub(r"^[ \t]*\[right\][ \t]*", "", nxt, count=1, flags=re.IGNORECASE)
    return f"{left}{sep}{nxt}"


def _get_or_render_canonical_split(
    cached: dict,
    text: str,
    style_name: str,
    ink_color_hex: str,
    seed: Optional[int],
    eff_start: int,
    ink_weight: str,
    clamped_chaos: float,
    table_border: str = "grid",
    cont_indent: float = 0.0,
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
    embed_images: tuple = (),
    cancel_check: Optional[Callable[[], bool]] = None,
) -> TextRenderSplit:
    """
    Render tulisan pada koordinat kanonik `cached['line_regions']` dengan parameter
    tunggal agar ketebalan, variasi seed, wrapping, dan overflow split live preview == ekspor final 100%.
    """
    safe_text = str(text or "")
    norm_seed = int(seed) if seed is not None else None
    eff_border = table_border if table_border in VALID_TABLE_BORDERS else "grid"
    eff_cont = round(max(0.0, min(float(cont_indent or 0.0), 6.0)), 4)
    eff_fatigue = bool(fatigue)
    eff_page_idx = max(0, int(page_index or 0)) if eff_fatigue else 0
    eff_caps_rate = round(_safe_unit(rand_caps_rate, 0.0, 1.0, 0.0), 4)
    eff_caps_letters = normalize_rand_caps_letters(rand_caps_letters) if eff_caps_rate > 0.0 else ""
    eff_var_prob = round(_safe_unit(variant_prob, 0.0, 1.0, 0.0), 4)
    eff_font_scale = round(_safe_unit(font_scale, 0.65, 1.35, 1.0), 4)
    eff_line_flow = round(_safe_unit(line_flow, 0.0, 1.0, 0.5), 4)
    eff_embeds = tuple(embed_images) if embed_images else ()
    line_regions = cached["line_regions"]
    avail_total = max(0, len(line_regions) - max(0, eff_start - 1))
    base_pil_ref = cached.get("warped_pil")
    if base_pil_ref is None:
        base_pil_ref = _cv2_to_pil(cached["warped"])
        cached["warped_pil"] = base_pil_ref
    paper_size = base_pil_ref.size
    render_key = (
        safe_text,
        style_name,
        ink_color_hex,
        norm_seed,
        eff_start,
        ink_weight,
        clamped_chaos,
        eff_border,
        eff_cont,
        eff_fatigue,
        eff_page_idx,
        eff_caps_rate,
        eff_caps_letters,
        eff_var_prob,
        eff_font_scale,
        eff_line_flow,
        eff_embeds,
    )
    split_cache_key = (id(cached), render_key)
    with _CACHE_LOCK:
        cached_split = _LIVE_SPLIT_CACHE.get(split_cache_key)
        if cached_split is not None:
            _LIVE_SPLIT_CACHE.move_to_end(split_cache_key)
            return cached_split

    if _has_printable_text(safe_text):
        style = load_style(style_name)
        ink_color = _hex_to_rgb(ink_color_hex)
        split_res = render_text_with_overflow(
            text=safe_text,
            line_regions=line_regions,
            style=style,
            ink_color=ink_color,
            seed=norm_seed,
            start_line=eff_start,
            ink_weight=ink_weight,
            supersample=_CANONICAL_SUPERSAMPLE,
            chaos=clamped_chaos,
            table_border=eff_border,
            cont_indent=eff_cont,
            fatigue=eff_fatigue,
            page_index=eff_page_idx,
            rand_caps_rate=eff_caps_rate,
            rand_caps_letters=eff_caps_letters,
            variant_prob=eff_var_prob,
            font_scale=eff_font_scale,
            line_flow=eff_line_flow,
            embed_images=eff_embeds,
            paper_size=paper_size,
            cancel_check=cancel_check,
        )
    else:
        split_res = TextRenderSplit([], safe_text.replace("\r\n", "\n"), "", " ", avail_total, 0.0)

    with _CACHE_LOCK:
        _LIVE_SPLIT_CACHE[split_cache_key] = split_res
        _LIVE_SPLIT_CACHE.move_to_end(split_cache_key)
        # Simpan juga alias fitted_text (overflow="") dan combined (fitted+overflow) agar render/pullback/download berikutnya instant cache hit
        if split_res.overflow_text and split_res.fitted_text and split_res.fitted_text != safe_text:
            fitted_key = (id(cached), (split_res.fitted_text,) + render_key[1:])
            _LIVE_SPLIT_CACHE[fitted_key] = TextRenderSplit(
                rendered_lines=split_res.rendered_lines,
                fitted_text=split_res.fitted_text,
                overflow_text="",
                overflow_joiner=" ",
                lines_available=split_res.lines_available,
                overflow_cont_indent=0.0,
                embedded_layers=split_res.embedded_layers,
                image_placements=split_res.image_placements,
            )
            _LIVE_SPLIT_CACHE.move_to_end(fitted_key)
            rejoined_text = _join_adjacent_page_texts(
                split_res.fitted_text, split_res.overflow_text, split_res.overflow_joiner
            )
            if rejoined_text != safe_text:
                rejoined_key = (id(cached), (rejoined_text,) + render_key[1:])
                _LIVE_SPLIT_CACHE[rejoined_key] = split_res
                _LIVE_SPLIT_CACHE.move_to_end(rejoined_key)
        while len(_LIVE_SPLIT_CACHE) > _MAX_LIVE_SPLIT_CACHE:
            _LIVE_SPLIT_CACHE.popitem(last=False)
    return split_res


def _get_or_render_canonical_lines(
    cached: dict,
    text: str,
    style_name: str,
    ink_color_hex: str,
    seed: Optional[int],
    eff_start: int,
    ink_weight: str,
    clamped_chaos: float,
    table_border: str = "grid",
    cont_indent: float = 0.0,
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
) -> list:
    return _get_or_render_canonical_split(
        cached=cached,
        text=text,
        style_name=style_name,
        ink_color_hex=ink_color_hex,
        seed=seed,
        eff_start=eff_start,
        ink_weight=ink_weight,
        clamped_chaos=clamped_chaos,
        table_border=table_border,
        cont_indent=cont_indent,
        fatigue=fatigue,
        page_index=page_index,
        rand_caps_rate=rand_caps_rate,
        rand_caps_letters=rand_caps_letters,
        variant_prob=variant_prob,
        font_scale=font_scale,
        line_flow=line_flow,
    ).rendered_lines


def _compose_page_with_tipex_and_filter(
    cached: dict,
    rendered_lines: list,
    tipex_strokes: tuple,
    filter_name: str,
    opacity: float,
    contrast: float,
    brightness: float,
    shadows: float,
    saturation: float,
    embedded_layers: Optional[list] = None,
) -> Image.Image:
    """
    Alur komposisi fisik realistis (preview == export 100%):
      1. Kertas asli (warped_pil)
      2. Tempel pita Tipe-X kertas di atas permukaan kertas (menutup garis buku di bawah kata)
      3. Tempel gambar sisipan RGBA transparan + tinta tulisan tangan DI ATAS kertas + Tipe-X
      4. Terapkan tab Filter ke KESELURUHAN komposisi (kertas + Tipe-X + gambar + tinta menyatu alami)
    """
    base_pil = cached.get("warped_pil")
    if base_pil is None:
        base_pil = _cv2_to_pil(cached["warped"])
        cached["warped_pil"] = base_pil

    paper_layer = apply_tipex_to_paper(base_pil, tipex_strokes) if tipex_strokes else base_pil
    composited_rgb = _build_composited_image(paper_layer, rendered_lines, embedded_layers=embedded_layers)
    filtered_rgb = apply_paper_filter(
        composited_rgb,
        filter_name=filter_name,
        opacity=opacity,
        contrast=contrast,
        brightness=brightness,
        shadows=shadows,
        saturation=saturation,
        ref_paper_img=base_pil,
    )
    return filtered_rgb if isinstance(filtered_rgb, Image.Image) else _cv2_to_pil(filtered_rgb)


def render_live(
    paper_id: str,
    text: str,
    style_name: str = "casual",
    ink_color_hex: str = "#141450",
    seed: Optional[int] = None,
    start_line: Optional[int] = None,
    ink_weight: str = "normal",
    chaos: float = 1.0,
    paper_filter: str = "none",
    filter_opacity: float = 1.0,
    filter_contrast: float = 0.0,
    filter_brightness: float = 0.0,
    filter_shadows: float = 0.0,
    filter_saturation: float = 0.0,
    table_border: str = "grid",
    next_text: str = "",
    next_joiner: str = " ",
    cont_indent: float = 0.0,
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
    tipex_strokes: Any = None,
    embed_images: Any = None,
    cancel_check: Optional[Callable[[], bool]] = None,
) -> dict:
    """Render live cepat menggunakan kanvas kanonik & cache baris tulisan (preview == export)."""
    if cancel_check is not None and cancel_check():
        raise RenderCancelledError("Render dibatalkan oleh permintaan terbaru.")
    cached = _cache_get(paper_id)
    if cached is None:
        raise KeyError(f"paper_id '{paper_id}' tidak ada di cache. Silakan upload/deteksi ulang.")

    line_regions = cached.get("line_regions")
    if not line_regions:
        raise ValueError("Tidak ada garis tulis terdeteksi.")

    eff_start = _resolve_start_line(
        start_line, cached.get("paper_mode", "auto"), len(line_regions)
    )
    clamped_chaos = _safe_unit(chaos, 0.0, 1.0, 1.0)
    eff_fatigue = bool(fatigue)
    eff_page_idx = max(0, int(page_index or 0))
    eff_caps_rate = _safe_unit(rand_caps_rate, 0.0, 1.0, 0.0)
    eff_caps_letters = normalize_rand_caps_letters(rand_caps_letters)
    eff_var_prob = _safe_unit(variant_prob, 0.0, 1.0, 0.0)
    eff_font_scale = _safe_unit(font_scale, 0.65, 1.35, 1.0)
    eff_line_flow = _safe_unit(line_flow, 0.0, 1.0, 0.5)
    eff_tipex = normalize_tipex_strokes(tipex_strokes)
    eff_embeds = normalize_embed_images(embed_images)
    eff_filter = paper_filter if paper_filter in VALID_FILTERS else "none"
    eff_border = table_border if table_border in VALID_TABLE_BORDERS else "grid"
    eff_opacity = _safe_unit(filter_opacity, 0.0, 1.0, 1.0)
    eff_contrast = _safe_unit(filter_contrast, -1.0, 1.0, 0.0)
    eff_brightness = _safe_unit(filter_brightness, -1.0, 1.0, 0.0)
    eff_shadows = _safe_unit(filter_shadows, -1.0, 1.0, 0.0)
    eff_saturation = _safe_unit(filter_saturation, -1.0, 1.0, 0.0)

    split_res = _get_or_render_canonical_split(
        cached=cached,
        text=text,
        style_name=style_name,
        ink_color_hex=ink_color_hex,
        seed=seed,
        eff_start=eff_start,
        ink_weight=ink_weight,
        clamped_chaos=clamped_chaos,
        table_border=eff_border,
        cont_indent=cont_indent,
        fatigue=eff_fatigue,
        page_index=eff_page_idx,
        rand_caps_rate=eff_caps_rate,
        rand_caps_letters=eff_caps_letters,
        variant_prob=eff_var_prob,
        font_scale=eff_font_scale,
        line_flow=eff_line_flow,
        embed_images=eff_embeds,
        cancel_check=cancel_check,
    )

    rendered_lines = split_res.rendered_lines
    embedded_layers = list(getattr(split_res, "embedded_layers", []) or [])
    image_placements = list(getattr(split_res, "image_placements", []) or [])
    fitted_text = split_res.fitted_text
    overflow_text = split_res.overflow_text
    overflow_joiner = split_res.overflow_joiner
    overflow_cont_indent = float(getattr(split_res, "overflow_cont_indent", 0.0) or 0.0)
    pulled_remaining_next: Optional[str] = None
    pulled_remaining_cont_indent: Optional[float] = None

    # Optimasi anti double-render: bila seluruh baris kertas sudah penuh (lines_filled >= lines_available)
    # dan teks halaman berikutnya wajib mulai di baris baru (\n, tabel, atau bullet), mustahil menarik konten -> skip!
    embed_lines_used = sum(int(p.get("lines_consumed", 0)) for p in image_placements)
    lines_filled_now = _count_rendered_lines(rendered_lines) + embed_lines_used
    next_norm_probe = (next_text or "").replace("\r\n", "\n").replace("\r", "\n").lstrip()
    starts_new_line_next = (
        next_joiner == "\n"
        or (text or "").replace("\r\n", "\n").endswith("\n")
        or next_norm_probe.startswith(("|", "- ", "* "))
    )
    can_possibly_pull = (
        not overflow_text
        and _has_printable_text(next_norm_probe)
        and not (lines_filled_now >= split_res.lines_available and starts_new_line_next)
    )

    if can_possibly_pull:
        if cancel_check is not None and cancel_check():
            raise RenderCancelledError("Render dibatalkan oleh permintaan terbaru.")
        next_norm = next_norm_probe
        cand_head = next_norm
        cand_tail = ""

        if cand_head:
            combined = _join_adjacent_page_texts(text, cand_head, next_joiner)
            pull_res = _get_or_render_canonical_split(
                cached=cached,
                text=combined,
                style_name=style_name,
                ink_color_hex=ink_color_hex,
                seed=seed,
                eff_start=eff_start,
                ink_weight=ink_weight,
                clamped_chaos=clamped_chaos,
                table_border=eff_border,
                cont_indent=cont_indent,
                fatigue=eff_fatigue,
                page_index=eff_page_idx,
                rand_caps_rate=eff_caps_rate,
                rand_caps_letters=eff_caps_letters,
                variant_prob=eff_var_prob,
                font_scale=eff_font_scale,
                line_flow=eff_line_flow,
                embed_images=eff_embeds,
                cancel_check=cancel_check,
            )
            cur_norm_r = (text or "").replace("\r\n", "\n").rstrip()
            base_len = len(cur_norm_r)
            # Hanya tarik teks jika benar-benar ada konten baru yang berpindah dari next_text (anti loop reformat tabel)
            actually_pulled = (
                (len(pull_res.fitted_text) > base_len or (not cur_norm_r.strip() and pull_res.fitted_text.strip()))
                and pull_res.overflow_text.strip() != next_norm.strip()
            )
            if actually_pulled:
                rendered_lines = pull_res.rendered_lines
                embedded_layers = list(getattr(pull_res, "embedded_layers", []) or [])
                image_placements = list(getattr(pull_res, "image_placements", []) or [])
                fitted_text = pull_res.fitted_text
                overflow_joiner = pull_res.overflow_joiner
                overflow_cont_indent = float(getattr(pull_res, "overflow_cont_indent", 0.0) or 0.0)
                if pull_res.overflow_text:
                    rem_sep = "\n" if pull_res.overflow_joiner == "\n" else " "
                    pulled_remaining_next = (
                        f"{pull_res.overflow_text}{rem_sep}{cand_tail}" if cand_tail else pull_res.overflow_text
                    )
                    pulled_remaining_cont_indent = overflow_cont_indent
                else:
                    pulled_remaining_next = cand_tail
                    pulled_remaining_cont_indent = 0.0

    final_rgb = _compose_page_with_tipex_and_filter(
        cached=cached,
        rendered_lines=rendered_lines,
        tipex_strokes=eff_tipex,
        filter_name=eff_filter,
        opacity=eff_opacity,
        contrast=eff_contrast,
        brightness=eff_brightness,
        shadows=eff_shadows,
        saturation=eff_saturation,
        embedded_layers=embedded_layers,
    )
    preview_b64 = encode_preview_b64(final_rgb, max_size=2000)
    final_embed_lines = sum(int(p.get("lines_consumed", 0)) for p in image_placements)
    return {
        "preview_b64": preview_b64,
        "lines_detected": len(line_regions),
        "lines_available": split_res.lines_available,
        "lines_filled": min(len(line_regions), _count_rendered_lines(rendered_lines) + final_embed_lines),
        "start_line": eff_start,
        "fitted_text": fitted_text,
        "overflow_text": overflow_text,
        "overflow_joiner": overflow_joiner,
        "overflow_cont_indent": overflow_cont_indent,
        "pulled_remaining_next": pulled_remaining_next,
        "pulled_remaining_cont_indent": pulled_remaining_cont_indent,
        "paper_confidence": cached["paper_confidence"],
        "paper_method": cached["paper_method"],
        "style_used": style_name,
        "ink_weight": ink_weight,
        "seed_used": seed,
        "chaos": clamped_chaos,
        "fatigue": eff_fatigue,
        "page_index": eff_page_idx,
        "rand_caps_rate": eff_caps_rate,
        "rand_caps_letters": eff_caps_letters,
        "variant_prob": eff_var_prob,
        "font_scale": eff_font_scale,
        "line_flow": eff_line_flow,
        "tipex_count": len(eff_tipex),
        "image_placements": image_placements,
        "paper_filter": eff_filter,
        "filter_opacity": eff_opacity,
        "table_border": eff_border,
    }


def _render_fullres_page_image(
    *,
    image_bytes: Optional[bytes] = None,
    text: str = "",
    style_name: str = "casual",
    ink_color_hex: str = "#141450",
    seed: Optional[int] = None,
    paper_mode: str = "auto",
    paper_id: Optional[str] = None,
    start_line: Optional[int] = None,
    ink_weight: str = "normal",
    chaos: float = 1.0,
    paper_filter: str = "none",
    filter_opacity: float = 1.0,
    filter_contrast: float = 0.0,
    filter_brightness: float = 0.0,
    filter_shadows: float = 0.0,
    filter_saturation: float = 0.0,
    crop_paper: bool = True,
    table_border: str = "grid",
    cont_indent: float = 0.0,
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
    tipex_strokes: Any = None,
    embed_images: Any = None,
) -> dict:
    """Siapkan komposisi RGB resolusi penuh beserta metadata untuk satu halaman."""
    cached = _cache_get(paper_id) if paper_id else None

    if cached is None:
        if image_bytes is None:
            if paper_id:
                raise FileNotFoundError(
                    f"paper_id '{paper_id}' tidak ada di cache. Silakan kirim ulang gambar."
                )
            raise ValueError("Harus menyertakan file gambar atau paper_id yang valid.")
        det = detect_only(
            image_bytes,
            paper_mode=paper_mode,
            start_line=start_line,
            crop_paper=bool(crop_paper),
        )
        cached = _cache_get(det["paper_id"])

    warped = cached["warped"]
    line_regions = cached["line_regions"]
    if not line_regions:
        raise ValueError("Tidak ada garis tulis yang terdeteksi. Coba mode='blank'.")

    eff_start = _resolve_start_line(
        start_line, cached.get("paper_mode", paper_mode), len(line_regions)
    )
    clamped_chaos = _safe_unit(chaos, 0.0, 1.0, 1.0)
    eff_fatigue = bool(fatigue)
    eff_page_idx = max(0, int(page_index or 0))
    eff_caps_rate = _safe_unit(rand_caps_rate, 0.0, 1.0, 0.0)
    eff_caps_letters = normalize_rand_caps_letters(rand_caps_letters)
    eff_var_prob = _safe_unit(variant_prob, 0.0, 1.0, 0.0)
    eff_font_scale = _safe_unit(font_scale, 0.65, 1.35, 1.0)
    eff_line_flow = _safe_unit(line_flow, 0.0, 1.0, 0.5)
    eff_tipex = normalize_tipex_strokes(tipex_strokes)
    eff_embeds = normalize_embed_images(embed_images)
    eff_filter = paper_filter if paper_filter in VALID_FILTERS else "none"
    eff_opacity = _safe_unit(filter_opacity, 0.0, 1.0, 1.0)
    eff_contrast = _safe_unit(filter_contrast, -1.0, 1.0, 0.0)
    eff_brightness = _safe_unit(filter_brightness, -1.0, 1.0, 0.0)
    eff_shadows = _safe_unit(filter_shadows, -1.0, 1.0, 0.0)
    eff_saturation = _safe_unit(filter_saturation, -1.0, 1.0, 0.0)

    full_split = _get_or_render_canonical_split(
        cached=cached,
        text=text,
        style_name=style_name,
        ink_color_hex=ink_color_hex,
        seed=seed,
        eff_start=eff_start,
        ink_weight=ink_weight,
        clamped_chaos=clamped_chaos,
        table_border=table_border,
        cont_indent=cont_indent,
        fatigue=eff_fatigue,
        page_index=eff_page_idx,
        rand_caps_rate=eff_caps_rate,
        rand_caps_letters=eff_caps_letters,
        variant_prob=eff_var_prob,
        font_scale=eff_font_scale,
        line_flow=eff_line_flow,
        embed_images=eff_embeds,
    )
    rendered_lines = full_split.rendered_lines
    embedded_layers = list(getattr(full_split, "embedded_layers", []) or [])

    final_rgb = _compose_page_with_tipex_and_filter(
        cached=cached,
        rendered_lines=rendered_lines,
        tipex_strokes=eff_tipex,
        filter_name=eff_filter,
        opacity=eff_opacity,
        contrast=eff_contrast,
        brightness=eff_brightness,
        shadows=eff_shadows,
        saturation=eff_saturation,
        embedded_layers=embedded_layers,
    )

    return {
        "cached": cached,
        "line_regions": line_regions,
        "rendered_lines": rendered_lines,
        "final_rgb": final_rgb,
        "eff_start": eff_start,
        "clamped_chaos": clamped_chaos,
        "eff_filter": eff_filter,
        "eff_opacity": eff_opacity,
    }


def run(
    image_bytes: Optional[bytes] = None,
    text: str = "",
    style_name: str = "casual",
    ink_color_hex: str = "#141450",
    seed: Optional[int] = None,
    paper_mode: str = "auto",
    output_filename: Optional[str] = None,
    paper_id: Optional[str] = None,
    start_line: Optional[int] = None,
    ink_weight: str = "normal",
    chaos: float = 1.0,
    zip_formats: Optional[List[str]] = None,
    paper_filter: str = "none",
    filter_opacity: float = 1.0,
    filter_contrast: float = 0.0,
    filter_brightness: float = 0.0,
    filter_shadows: float = 0.0,
    filter_saturation: float = 0.0,
    watermark: bool = False,
    crop_paper: bool = True,
    table_border: str = "grid",
    cont_indent: float = 0.0,
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
    tipex_strokes: Any = None,
    embed_images: Any = None,
    progress_cb: Optional[Callable[[dict], None]] = None,
) -> dict:
    """Export hasil full-resolution ke folder output/ (JPG + PNG + PDF, opsional ZIP)."""
    _emit_progress(progress_cb, 15, "render", "Merender tulisan tangan HD...")
    eff_caps_rate = _safe_unit(rand_caps_rate, 0.0, 1.0, 0.0)
    eff_caps_letters = normalize_rand_caps_letters(rand_caps_letters)
    eff_var_prob = _safe_unit(variant_prob, 0.0, 1.0, 0.0)
    eff_font_scale = _safe_unit(font_scale, 0.65, 1.35, 1.0)
    eff_line_flow = _safe_unit(line_flow, 0.0, 1.0, 0.5)
    eff_tipex = normalize_tipex_strokes(tipex_strokes)
    eff_embeds = normalize_embed_images(embed_images)
    page_data = _render_fullres_page_image(
        image_bytes=image_bytes,
        text=text,
        style_name=style_name,
        ink_color_hex=ink_color_hex,
        seed=seed,
        paper_mode=paper_mode,
        paper_id=paper_id,
        start_line=start_line,
        ink_weight=ink_weight,
        chaos=chaos,
        paper_filter=paper_filter,
        filter_opacity=filter_opacity,
        filter_contrast=filter_contrast,
        filter_brightness=filter_brightness,
        filter_shadows=filter_shadows,
        filter_saturation=filter_saturation,
        crop_paper=bool(crop_paper),
        table_border=table_border,
        cont_indent=cont_indent,
        fatigue=bool(fatigue),
        page_index=max(0, int(page_index or 0)),
        rand_caps_rate=eff_caps_rate,
        rand_caps_letters=eff_caps_letters,
        variant_prob=eff_var_prob,
        font_scale=eff_font_scale,
        line_flow=eff_line_flow,
        tipex_strokes=eff_tipex,
        embed_images=eff_embeds,
    )
    cached = page_data["cached"]
    line_regions = page_data["line_regions"]
    rendered_lines = page_data["rendered_lines"]
    final_rgb = page_data["final_rgb"]

    out_path = compose(
        paper_img=final_rgb,
        rendered_lines=[],
        output_filename=output_filename,
        watermark=bool(watermark),
        progress_cb=progress_cb,
        pre_composited_rgb=final_rgb,
    )
    preview_b64 = encode_preview_b64(final_rgb, max_size=2000)

    zip_path = None
    if zip_formats and len(zip_formats) >= 2:
        try:
            _emit_progress(progress_cb, 96, "zip", "Mengemas arsip ZIP...")
            zip_path = build_zip_bundle(out_path, zip_formats)
        except ExportCancelledError:
            _cleanup_partial_paths(
                [out_path, out_path.with_suffix(".png"), out_path.with_suffix(".pdf"), out_path.with_suffix(".zip")]
            )
            raise

    return {
        "output_path": str(out_path),
        "output_png_path": str(out_path.with_suffix(".png")),
        "output_pdf_path": str(out_path.with_suffix(".pdf")),
        "output_zip_path": str(zip_path) if zip_path else None,
        "preview_b64": preview_b64,
        "lines_detected": len(line_regions),
        "lines_filled": _count_rendered_lines(rendered_lines),
        "start_line": page_data["eff_start"],
        "paper_confidence": cached["paper_confidence"],
        "paper_method": cached["paper_method"],
        "style_used": style_name,
        "ink_weight": ink_weight,
        "seed_used": seed,
        "chaos": page_data["clamped_chaos"],
        "fatigue": bool(fatigue),
        "page_index": max(0, int(page_index or 0)),
        "rand_caps_rate": eff_caps_rate,
        "rand_caps_letters": eff_caps_letters,
        "variant_prob": eff_var_prob,
        "font_scale": eff_font_scale,
        "line_flow": eff_line_flow,
        "paper_filter": page_data["eff_filter"],
        "filter_opacity": page_data["eff_opacity"],
    }


def run_batch(
    pages: List[dict],
    selected_formats: Sequence[str],
    files_by_index: Optional[dict[int, bytes]] = None,
    watermark: bool = False,
    progress_cb: Optional[Callable[[dict], None]] = None,
) -> dict:
    """Render beberapa halaman kertas independen berurutan menjadi PDF multi-halaman / ZIP."""
    if not pages:
        raise ValueError("Tidak ada halaman kertas yang siap diekspor.")

    n_total = len(pages)
    files_map = files_by_index or {}
    rgb_pages: List[Image.Image] = []
    try:
        for idx, cfg in enumerate(pages):
            _emit_progress(
                progress_cb,
                6 + (idx / max(n_total, 1)) * 60,
                "render",
                f"Merender halaman {idx + 1} dari {n_total}...",
                current_page=idx + 1,
                total_pages=n_total,
            )
            raw_seed = cfg.get("seed")
            try:
                seed_val = int(raw_seed) if raw_seed not in (None, "", "null") else None
            except (TypeError, ValueError) as e:
                raise ValueError(f"Seed variasi halaman ke-{idx + 1} harus berupa bilangan bulat.") from e

            raw_start = cfg.get("start_line")
            try:
                start_val = int(raw_start) if raw_start not in (None, "", "null") else None
            except (TypeError, ValueError) as e:
                raise ValueError(f"Baris mulai halaman ke-{idx + 1} harus berupa bilangan bulat.") from e

            raw_crop = cfg.get("crop_paper", True)
            if isinstance(raw_crop, bool):
                crop_val = raw_crop
            elif isinstance(raw_crop, str):
                crop_val = raw_crop.strip().lower() not in ("false", "0", "no", "off")
            else:
                crop_val = bool(raw_crop)

            raw_fatigue = cfg.get("fatigue", False)
            if isinstance(raw_fatigue, bool):
                fatigue_val = raw_fatigue
            elif isinstance(raw_fatigue, str):
                fatigue_val = raw_fatigue.strip().lower() in ("true", "1", "yes", "on")
            else:
                fatigue_val = bool(raw_fatigue)

            raw_page_idx = cfg.get("page_index")
            try:
                page_idx_val = max(0, int(raw_page_idx)) if raw_page_idx not in (None, "", "null") else idx
            except (TypeError, ValueError):
                page_idx_val = idx

            page_data = _render_fullres_page_image(
                image_bytes=files_map.get(idx),
                text=str(cfg.get("text") or ""),
                style_name=str(cfg.get("style_name") or "casual"),
                ink_color_hex=str(cfg.get("ink_color") or "#141450"),
                seed=seed_val,
                paper_mode=str(cfg.get("paper_mode") or "auto"),
                paper_id=cfg.get("paper_id") or None,
                start_line=start_val,
                ink_weight=str(cfg.get("ink_weight") or "normal"),
                chaos=float(cfg.get("chaos", 1.0)),
                paper_filter=str(cfg.get("paper_filter") or "none"),
                filter_opacity=float(cfg.get("filter_opacity", 1.0)),
                filter_contrast=float(cfg.get("filter_contrast", 0.0)),
                filter_brightness=float(cfg.get("filter_brightness", 0.0)),
                filter_shadows=float(cfg.get("filter_shadows", 0.0)),
                filter_saturation=float(cfg.get("filter_saturation", 0.0)),
                crop_paper=crop_val,
                table_border=str(cfg.get("table_border") or "grid"),
                cont_indent=float(cfg.get("cont_indent") or 0.0),
                fatigue=fatigue_val,
                page_index=page_idx_val,
                rand_caps_rate=float(cfg.get("rand_caps_rate") or 0.0),
                rand_caps_letters=str(cfg.get("rand_caps_letters") or ""),
                variant_prob=float(cfg.get("variant_prob") or 0.0),
                font_scale=float(cfg.get("font_scale", 1.0) if cfg.get("font_scale") is not None else 1.0),
                line_flow=float(cfg.get("line_flow", 0.5) if cfg.get("line_flow") is not None else 0.5),
                tipex_strokes=cfg.get("tipex_strokes"),
                embed_images=cfg.get("embed_images"),
            )
            _emit_progress(
                progress_cb,
                6 + ((idx + 0.7) / max(n_total, 1)) * 60,
                "render",
                f"Menyiapkan halaman {idx + 1} dari {n_total}...",
                current_page=idx + 1,
                total_pages=n_total,
            )
            rgb_img = page_data["final_rgb"]
            page_data.clear()
            rgb_pages.append(rgb_img)

        return compose_batch(
            rgb_pages=rgb_pages,
            formats=selected_formats,
            watermark=bool(watermark),
            progress_cb=progress_cb,
        )
    finally:
        for im in rgb_pages:
            try:
                im.close()
            except Exception:
                pass
        rgb_pages.clear()


def _hex_to_rgb(hex_color: str) -> Tuple[int, int, int]:
    if not isinstance(hex_color, str) or not _VALID_HEX_COLOR_RE.fullmatch(hex_color.strip()):
        raise ValueError("Format hex warna tidak valid (gunakan #RGB atau #RRGGBB).")
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(c * 2 for c in cleaned)
    r = int(cleaned[0:2], 16)
    g = int(cleaned[2:4], 16)
    b = int(cleaned[4:6], 16)
    return (r, g, b)
