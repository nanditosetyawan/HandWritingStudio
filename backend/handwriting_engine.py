"""
handwriting_engine.py  (v6 — Exact Render-Aware Word Wrapping + 4x Supersampling)
--------------------------------------------------------------------------------
Perbaikan v6:
  1. Render-aware exact word-by-word layout:
     Tidak lagi memakai estimasi lebar font kasar (yang sering membuat baris pindah
     ke bawah lebih awal padahal masih muat 1–2 kata).
     Setiap kata di-render terlebih dahulu untuk mengukur lebar tinta aktualnya;
     kata tetap masuk ke baris yang sama selama muat sampai ~98% lebar area tulis!
  2. Tetap mendukung 4x supersampling (2x pada live preview), anchor="ls",
     wave-following y_at(x) & slope_deg_at(x), serta ketebalan `ink_weight`.
"""

from __future__ import annotations
from dataclasses import dataclass, field, replace
from functools import lru_cache
import math
import re
import struct
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from typing import Callable, Dict, FrozenSet, List, Optional, Sequence, Tuple


class RenderCancelledError(RuntimeError):
    """Dilempar saat render live dibatalkan kooperatif karena ada perubahan baru untuk halaman yang sama."""

from variation_injector import (
    VariationInjector,
    WordPose,
    DashBulletSpec,
    apply_variation_to_image,
    CharVariation,
)
from style_manager import resolve_fallback_font_path, resolve_font_path
from table_parser import ImageBlock, TableBlock, TextBlock, format_table_to_markdown, parse_document_blocks_with_spans
from table_renderer import render_table_block
from embed_image_store import EmbedImageSpec, render_embedded_image_block


@lru_cache(maxsize=48)
def _load_font_cached(font_path_str: str, font_size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(font_path_str, size=font_size)


@lru_cache(maxsize=32)
def _get_ttf_codepoints(font_path_str: str) -> FrozenSet[int]:
    """Baca tabel `cmap` TTF secara langsung (tanpa dependency eksternal) untuk cek glyph tersedia."""
    try:
        with open(font_path_str, "rb") as fh:
            data = fh.read()
        if len(data) < 12:
            return frozenset()
        num_tables = struct.unpack_from(">H", data, 4)[0]
        cmap_off = None
        for i in range(num_tables):
            off = 12 + i * 16
            if off + 16 > len(data):
                break
            if data[off : off + 4] == b"cmap":
                cmap_off = struct.unpack_from(">I", data, off + 8)[0]
                break
        if cmap_off is None or cmap_off + 4 > len(data):
            return frozenset()
        num_sub = struct.unpack_from(">H", data, cmap_off + 2)[0]
        cps = set()
        for i in range(num_sub):
            rec = cmap_off + 4 + i * 8
            if rec + 8 > len(data):
                break
            sub_off = cmap_off + struct.unpack_from(">I", data, rec + 4)[0]
            if sub_off + 2 > len(data):
                continue
            fmt = struct.unpack_from(">H", data, sub_off)[0]
            if fmt == 4 and sub_off + 14 <= len(data):
                seg_count = struct.unpack_from(">H", data, sub_off + 6)[0] // 2
                end_off = sub_off + 14
                start_off = end_off + seg_count * 2 + 2
                delta_off = start_off + seg_count * 2
                range_off = delta_off + seg_count * 2
                if range_off + seg_count * 2 > len(data):
                    continue
                for s in range(seg_count):
                    end_c = struct.unpack_from(">H", data, end_off + s * 2)[0]
                    start_c = struct.unpack_from(">H", data, start_off + s * 2)[0]
                    if start_c == 0xFFFF and end_c == 0xFFFF:
                        continue
                    delta = struct.unpack_from(">h", data, delta_off + s * 2)[0]
                    ro = struct.unpack_from(">H", data, range_off + s * 2)[0]
                    for c in range(start_c, end_c + 1):
                        if ro == 0:
                            gid = (c + delta) & 0xFFFF
                        else:
                            addr = (range_off + s * 2) + ro + (c - start_c) * 2
                            if addr + 2 > len(data):
                                continue
                            gid = struct.unpack_from(">H", data, addr)[0]
                            if gid != 0:
                                gid = (gid + delta) & 0xFFFF
                        if gid != 0:
                            cps.add(c)
            elif fmt == 12 and sub_off + 16 <= len(data):
                n_groups = struct.unpack_from(">I", data, sub_off + 12)[0]
                for g in range(n_groups):
                    go = sub_off + 16 + g * 12
                    if go + 12 > len(data):
                        break
                    sc, ec, gid = struct.unpack_from(">III", data, go)
                    if ec >= sc and (ec - sc) < 65536:
                        for c in range(sc, ec + 1):
                            if gid + (c - sc) != 0:
                                cps.add(c)
        return frozenset(cps)
    except Exception:
        return frozenset()


def _resolve_char_font_path(
    char: str,
    primary_font_path: str,
    fallback_font_path: Optional[str],
) -> str:
    """Kembalikan font fallback bila karakter (mis. angka/tanda baca) tidak ada di custom TTF."""
    if not fallback_font_path or not char or char.isspace():
        return primary_font_path
    cps = _get_ttf_codepoints(primary_font_path)
    if not cps or ord(char) in cps:
        return primary_font_path
    return fallback_font_path


def clear_font_caches() -> None:
    """Kosongkan cache FreeType & glyph (dipanggil saat custom font dihapus/diperbarui)."""
    _load_font_cached.cache_clear()
    _render_char_hi_alpha.cache_clear()
    _get_ttf_codepoints.cache_clear()


_STROKE_REF_HI_SIZE = 104.0


def _calibrate_font_size(style: dict, line_h: int, font_scale: float = 1.0) -> Tuple[ImageFont.FreeTypeFont, int]:
    """Hitung font_size agar tinggi huruf ('h' atau fallback 'H'/glyph valid) mengisi target line_h * font_scale."""
    font_path = str(resolve_font_path(style))
    layout = style["layout"]
    eff_scale = float(np.clip(float(1.0 if font_scale is None else font_scale), 0.65, 1.35))
    target_h_px = max(line_h * layout.get("font_size_ratio", 0.72) * 1.04 * eff_scale, 8.0)

    ref_font = _load_font_cached(font_path, 40)
    cps = _get_ttf_codepoints(font_path)
    probe_char = "h"
    if cps and ord("h") not in cps:
        for cand in ("H", "A", "b", "d", "a", "x"):
            if ord(cand) in cps:
                probe_char = cand
                break
        else:
            non_space = sorted(c for c in cps if c > 32)
            if non_space:
                probe_char = chr(non_space[0])

    bb = ref_font.getbbox(probe_char) or (0, 0, 20, 28)
    h_ratio = max((bb[3] - bb[1]) / 40.0, 0.35)

    font_size = max(11, int(round(target_h_px / h_ratio)))
    return _load_font_cached(font_path, font_size), font_size


@lru_cache(maxsize=512)
def _render_char_hi_alpha(
    char: str,
    font_path_str: str,
    font_size: int,
    stroke_width_hi: int = 1,
    morph_delta: int = 0,
    scale: int = 4,
) -> np.ndarray:
    """
    Cache raw glyph alpha (uint8) pada resolusi tinggi (`font_size * scale`) dengan
    padding ringkas agar warp & affine cepat namun tidak terpotong, serta baseline
    selalu tepat di `half_h = canvas_h / 2`.
    """
    hi_size = font_size * scale
    hi_font = _load_font_cached(font_path_str, hi_size)
    ascent, descent = hi_font.getmetrics()

    bbox = hi_font.getbbox(char, anchor="ls", stroke_width=stroke_width_hi)
    if bbox is None:
        bbox = (0, -ascent, hi_size // 2, descent)
    l, t, r, b = bbox
    w = max(r - l, 2)

    above = max(-t, 6 * scale)
    below = max(b, 4 * scale)
    pad_x = max(w // 6, 4 * scale)
    pad_y = 4 * scale

    half_h = ((max(above, below) + pad_y + scale - 1) // scale) * scale
    canvas_w = ((w + pad_x * 2 + scale - 1) // scale) * scale
    canvas_h = half_h * 2

    # Grayscale mode "L" 4x lebih hemat memori daripada RGBA!
    img = Image.new("L", (canvas_w, canvas_h), 0)
    draw = ImageDraw.Draw(img)
    draw.text(
        (pad_x - l, half_h),
        char,
        font=hi_font,
        fill=255,
        anchor="ls",
        stroke_width=stroke_width_hi,
        stroke_fill=255,
    )

    alpha = np.array(img, dtype=np.uint8)
    if morph_delta != 0 and hi_size >= 96:
        # Gunakan kernel elips halus hanya pada hi_size sangat besar agar kurva bebas tangga piksel
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        if morph_delta < 0:
            alpha = cv2.erode(alpha, k, iterations=1)
        else:
            alpha = cv2.dilate(alpha, k, iterations=1)
    alpha.setflags(write=False)
    return alpha


def _render_char_raw(
    char: str,
    font_path_str: str,
    font_size: int,
    stroke_width_hi: int = 1,
    morph_delta: int = 0,
    scale: int = 4,
    keep_hires: bool = True,
):
    """Wrapper kompatibel yang mengembalikan ndarray hi-res (atau PIL 1x bila keep_hires=False)."""
    alpha = _render_char_hi_alpha(
        char, font_path_str, font_size, stroke_width_hi, morph_delta, scale
    )
    if keep_hires:
        return alpha

    h_in, w_in = alpha.shape
    out_w = max(2, w_in // scale)
    out_h = max(2, (h_in // scale) // 2 * 2)
    alpha_1x = cv2.resize(alpha, (out_w, out_h), interpolation=cv2.INTER_AREA)
    rgba = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    rgba[:, :, 3] = alpha_1x
    return Image.fromarray(rgba, "RGBA")


_HAND_DASH_MARKERS = frozenset(("-", "–", "—"))
_DASH_WEIGHT_BASE_RATIO = {
    "thin": 0.056,
    "normal": 0.078,
    "bold": 0.108,
}


@lru_cache(maxsize=64)
def _estimate_font_x_mid_ratio(font_path_str: str, font_size: int, scale: int) -> Tuple[float, float]:
    """
    Hitung posisi vertikal tengah x-height relatif terhadap baseline (`-0.28..-0.42`)
    dan ketebalan goresan alami font agar coretan `-` serasi dengan pena huruf di sebelahnya.
    """
    hi_size = max(font_size * scale, 24)
    hi_font = _load_font_cached(font_path_str, hi_size)
    mid_ratio = -0.32
    for ref_ch in ("x", "a", "o", "n"):
        try:
            bbox = hi_font.getbbox(ref_ch, anchor="ls")
            if bbox is not None and (bbox[3] - bbox[1]) > 2:
                mid_ratio = float(np.clip((bbox[1] + bbox[3]) * 0.5 / hi_size, -0.46, -0.18))
                break
        except Exception:
            continue

    # Estimasi ketebalan goresan alami font dari batang vertikal huruf 'l'
    stroke_scale = 1.0
    try:
        lb = hi_font.getbbox("l", anchor="ls")
        if lb is not None:
            lw = max(lb[2] - lb[0], 1)
            lh = max(lb[3] - lb[1], 4)
            im = Image.new("L", (lw + 8, lh + 8), 0)
            ImageDraw.Draw(im).text((4 - lb[0], 4 - lb[1]), "l", font=hi_font, fill=255, anchor="ls")
            arr = np.asarray(im, dtype=np.uint8) > 128
            row_counts = arr[lh // 4 : (3 * lh) // 4].sum(axis=1)
            nonzero = row_counts[row_counts > 0]
            if len(nonzero) > 0:
                est_w = float(np.median(nonzero))
                stroke_scale = float(np.clip(est_w / max(0.078 * hi_size, 1.0), 0.72, 1.28))
    except Exception:
        stroke_scale = 1.0

    return mid_ratio, stroke_scale


def _render_handwritten_dash_marker(
    font_path_str: str,
    font_size: int,
    style: dict,
    ink_color: Tuple[int, int, int],
    injector: VariationInjector,
    supersample: int,
) -> Tuple[List[dict], float]:
    """
    Render penanda daftar `-` berupa coretan tangan HD (resolusi tinggi 3x-4x) yang lebih panjang,
    agak naik beberapa derajat secara horizontal, ketebalan & tekanan organik bervariasi,
    dan tidak berulang selama >=40 baris.
    """
    eff_ss = max(3, int(supersample))
    hi_size = max(font_size * eff_ss, 24)
    spec: DashBulletSpec = (
        injector.next_dash_bullet()
        if hasattr(injector, "next_dash_bullet")
        else DashBulletSpec(0.80, 4.5, 1.0, 0.04, 0.85, 1.08, 0.60, 0.0, 0.02, 0.94, 0.14, 0.5, 0.10, 1.0, 1)
    )

    x_mid_ratio, font_stroke_scale = _estimate_font_x_mid_ratio(font_path_str, font_size, eff_ss)
    weight_key = getattr(injector, "ink_weight", "normal")
    base_thick_ratio = _DASH_WEIGHT_BASE_RATIO.get(weight_key, 0.078)
    if style.get("is_custom"):
        font_stroke_scale = float(np.clip(font_stroke_scale * 0.96, 0.68, 1.18))
    else:
        # Font bawaan mendapat stroke_hi saat render huruf sehingga coretan '-' diseimbangkan +18%
        font_stroke_scale = float(np.clip(font_stroke_scale * 1.18, 0.88, 1.42))

    dash_len_hi = max(float(hi_size * spec.length_ratio), float(12 * eff_ss))
    base_diam_hi = max(float(hi_size * base_thick_ratio * font_stroke_scale * spec.thickness_mul), float(1.45 * eff_ss))
    angle_rad = math.radians(spec.angle_up_deg)
    dx_hi = dash_len_hi * math.cos(angle_rad)
    # Naik kiri -> kanan pada koordinat gambar (y ke bawah) => dy negatif
    dy_hi = -dash_len_hi * math.sin(angle_rad)
    bow_hi = dash_len_hi * spec.curve_ratio
    flick_hi = dash_len_hi * spec.end_flick_ratio

    # Titik tengah vertikal coretan berada di tengah x-height huruf + sedikit acakan organik
    y_center_offset_hi = hi_size * (x_mid_ratio + spec.y_shift_ratio)
    max_vert_hi = abs(y_center_offset_hi) + abs(dy_hi) * 0.65 + abs(bow_hi) + base_diam_hi * 1.6 + 8 * eff_ss
    half_h = ((int(math.ceil(max_vert_hi)) + eff_ss - 1) // eff_ss) * eff_ss
    half_h = max(half_h, ((int(hi_size * 0.65) + eff_ss - 1) // eff_ss) * eff_ss)
    pad_x = max(int(math.ceil(base_diam_hi * 1.6)) + 4 * eff_ss, 6 * eff_ss)
    canvas_w = ((int(math.ceil(dx_hi + pad_x * 2)) + eff_ss - 1) // eff_ss) * eff_ss
    canvas_h = half_h * 2

    # Titik kontrol kurva Cubic Bezier (coretan horizontal agak naik + lengkungan organik)
    p0x = float(pad_x)
    p0y = float(half_h + y_center_offset_hi - dy_hi * 0.45)
    p3x = p0x + dx_hi
    p3y = p0y + dy_hi
    p1x = p0x + dx_hi * 0.34
    p1y = p0y + dy_hi * 0.34 + bow_hi
    p2x = p0x + dx_hi * 0.72
    p2y = p0y + dy_hi * 0.72 + bow_hi * 0.62 - flick_hi

    alpha = np.zeros((canvas_h, canvas_w), dtype=np.uint8)
    tremor_rng = np.random.default_rng(spec.warp_seed)
    ph_t1 = float(tremor_rng.uniform(0.0, 2.0 * np.pi))
    ph_t2 = float(tremor_rng.uniform(0.0, 2.0 * np.pi))
    tremor_y_amp = min(base_diam_hi * 0.16, 0.9 * eff_ss)

    n_steps = max(48, int(round(dash_len_hi / max(eff_ss * 0.6, 1.0))))
    pts: List[Tuple[int, int, float]] = []
    for k in range(n_steps + 1):
        t = k / float(n_steps)
        mt = 1.0 - t
        bx = (mt**3) * p0x + 3.0 * (mt**2) * t * p1x + 3.0 * mt * (t**2) * p2x + (t**3) * p3x
        by = (mt**3) * p0y + 3.0 * (mt**2) * t * p1y + 3.0 * mt * (t**2) * p2y + (t**3) * p3y
        by += math.sin(t * 9.3 + ph_t1) * tremor_y_amp * 0.65 + math.sin(t * 17.1 + ph_t2) * tremor_y_amp * 0.35

        # Profil ketebalan kontinu: mendarat -> badan penuh -> lecutan ujung kanan lebih tirus
        if t < 0.42:
            u = t / 0.42
            smooth_u = u * u * (3.0 - 2.0 * u)
            prof = spec.taper_start + (spec.taper_mid - spec.taper_start) * smooth_u
        else:
            u = (t - 0.42) / 0.58
            smooth_u = u * u * (3.0 - 2.0 * u)
            prof = spec.taper_mid + (spec.taper_end - spec.taper_mid) * smooth_u
        prof *= 1.0 + 0.065 * math.sin(t * 11.7 + ph_t2)
        rad = max(0.5 * base_diam_hi * prof, 0.95)
        pts.append((int(round(bx)), int(round(by)), rad))

    for k in range(len(pts)):
        x1, y1, r1 = pts[k]
        cv2.circle(alpha, (x1, y1), max(1, int(round(r1))), 255, thickness=-1, lineType=cv2.LINE_AA)
        if k > 0:
            x0, y0, r0 = pts[k - 1]
            thick = max(1, int(round(r0 + r1)))
            cv2.line(alpha, (x0, y0), (x1, y1), 255, thickness=thick, lineType=cv2.LINE_AA)

    alpha = cv2.GaussianBlur(alpha, (3, 3), sigmaX=0.55)
    alpha.setflags(write=False)

    dash_var = CharVariation(
        rotation_deg=0.0,
        baseline_shift_px=0.0,
        scale_x=1.0,
        scale_y=1.0,
        shear_x=0.0,
        ink_opacity=spec.ink_opacity,
        x_offset_px=0.0,
        stroke_hi=0,
        morph_delta=0,
        elastic_amp=0.0,
        roughness=spec.roughness,
        grad_angle=spec.grad_angle,
        grad_strength=spec.grad_strength,
        warp_seed=spec.warp_seed,
        alpha_gamma=spec.alpha_gamma,
        nib_pressure=1.0,
        zone_top_px=0.0,
        zone_bot_px=0.0,
    )
    char_img = apply_variation_to_image(alpha, dash_var, ink_color, hi_scale=eff_ss)
    alpha_col = np.any(np.array(char_img, dtype=np.uint8)[:, :, 3] > 24, axis=0)
    ink_cols = np.where(alpha_col)[0]
    if len(ink_cols) > 0:
        ink_left = int(ink_cols[0])
        ink_right = int(ink_cols[-1])
        ink_w = ink_right - ink_left + 1
    else:
        ink_left = 0
        ink_w = max(int(round(dash_len_hi / eff_ss)), 6)

    item = {
        "char_img_raw": alpha,
        "char_img": char_img,
        "eff_ss": eff_ss,
        "var": dash_var,
        "rel_x": 0.0,
        "ink_left": ink_left,
        "ink_w": ink_w,
        "step": float(ink_w),
        "word_dy": 0.0,
    }
    return [item], float(ink_w)


def _measure_word_glyphs(
    word: str,
    font: ImageFont.FreeTypeFont,
    font_path_str: str,
    font_size: int,
    style: dict,
    ink_color: Tuple[int, int, int],
    injector: VariationInjector,
    supersample: int,
) -> Tuple[List[dict], float]:
    """
    Siapkan glyph tiap huruf dalam satu kata dengan pemrosesan hi-res (`eff_ss >= 3`)
    hingga tahap transformasi agar hasil tajam tanpa piksel bergerigi.
    """
    layout = style["layout"]
    var_params = style.get("variation", {})
    char_spacing_v = min(float(var_params.get("char_spacing_variation", 0.08)), 0.12)
    char_spacing_extra = layout.get("char_spacing_extra", 0)

    items = []
    rel_x = 0.0
    word_pose: Optional[WordPose] = injector.begin_word(word) if hasattr(injector, "begin_word") else None
    sp_mul = word_pose.spacing_mul if word_pose is not None else 1.0
    word_len_denom = max(len(word) - 1, 1)
    fallback_path_obj = resolve_fallback_font_path(style) if (style.get("is_custom") or style.get("fallback_font_file")) else None
    fallback_font_path_str = str(fallback_path_obj) if fallback_path_obj else None
    variant_map = style.get("variant_map") if isinstance(style.get("variant_map"), dict) else {}

    for char_idx, char in enumerate(word):
        eff_font_path = _resolve_char_font_path(char, font_path_str, fallback_font_path_str)
        variant_scale_fix = 1.0
        used_variant = False
        var_pool = variant_map.get(char) if variant_map else None
        if var_pool and hasattr(injector, "pick_variant_index"):
            v_idx = injector.pick_variant_index(char, len(var_pool))
            if v_idx is not None:
                v_ttf, v_sf = var_pool[v_idx]
                eff_font_path = v_ttf
                variant_scale_fix = float(v_sf)
                used_variant = True

        eff_font = font if eff_font_path == font_path_str else _load_font_cached(eff_font_path, font_size)
        glyph_adv = eff_font.getlength(char) if hasattr(eff_font, "getlength") else font_size * 0.5
        char_norm_pos = (char_idx / word_len_denom) if len(word) > 1 else 0.5
        var: CharVariation = (
            injector.next(font_size, char=char, word_pose=word_pose, char_norm_pos=char_norm_pos)
            if word_pose is not None or hasattr(injector, "begin_word")
            else injector.next(font_size)
        )
        if used_variant:
            if hasattr(injector, "enhance_variant_char"):
                var = injector.enhance_variant_char(var, font_size, char)
            if abs(variant_scale_fix - 1.0) > 0.005:
                var = replace(
                    var,
                    scale_x=float(np.clip(var.scale_x * variant_scale_fix, 0.42, 1.55)),
                    scale_y=float(np.clip(var.scale_y * variant_scale_fix, 0.42, 1.55)),
                )
        eff_ss = max(3, int(supersample))
        hi_size = font_size * eff_ss
        if var.stroke_hi > 0:
            stroke_hi = max(1, int(round(var.stroke_hi * (hi_size / _STROKE_REF_HI_SIZE))))
        else:
            stroke_hi = 0
        if getattr(injector, "ink_weight", "normal") == "bold":
            stroke_hi = max(stroke_hi, max(1, int(round(hi_size / _STROKE_REF_HI_SIZE))))

        char_img_raw = _render_char_raw(
            char,
            eff_font_path,
            font_size,
            stroke_width_hi=stroke_hi,
            morph_delta=var.morph_delta,
            scale=eff_ss,
            keep_hires=True,
        )

        # Render penuh pada resolusi tinggi lalu downsample satu kali
        char_img = apply_variation_to_image(char_img_raw, var, ink_color, hi_scale=eff_ss)
        alpha_col = np.any(np.array(char_img, dtype=np.uint8)[:, :, 3] > 24, axis=0)
        ink_cols = np.where(alpha_col)[0]

        scaled_adv = glyph_adv * var.scale_x
        if len(ink_cols) > 0:
            ink_left = int(ink_cols[0])
            ink_right = int(ink_cols[-1])
            ink_w = ink_right - ink_left + 1
        else:
            ink_left = 0
            ink_w = max(int(round(scaled_adv)), 4)

        if used_variant and len(ink_cols) > 0:
            basic_adv = font.getlength(char) if hasattr(font, "getlength") else font_size * 0.5
            tight_var_adv = min(scaled_adv, max(ink_w * 1.06, basic_adv * 1.02))
            base_step = max(tight_var_adv, ink_w * 0.90)
        else:
            base_step = max(scaled_adv, ink_w * 0.88)
        kerning_gap = max(font_size * 0.025, 0.6) + char_spacing_extra * 0.6
        if hasattr(injector, "char_spacing_jitter"):
            spacing_jitter = injector.char_spacing_jitter(char_spacing_v)
        else:
            session_sp = injector.session.spacing_bias if hasattr(injector, "session") else 0.0
            chaos_scale = float(getattr(injector, "chaos", 1.0))
            spacing_jitter = injector.rng.uniform(-char_spacing_v * 0.55, char_spacing_v * 0.85) * chaos_scale + session_sp
        is_cursive_flow = style.get("name", "").lower() == "cursive" or bool(layout.get("cursive_flow"))
        min_step = (ink_w * 0.72) if is_cursive_flow else (ink_w * 0.85)
        step = max((base_step + kerning_gap + (base_step * spacing_jitter)) * sp_mul, min_step, 3.0)

        items.append({
            "char_img_raw": char_img_raw,
            "char_img": char_img,
            "eff_ss": eff_ss,
            "var": var,
            "rel_x": rel_x,
            "ink_left": ink_left,
            "ink_w": ink_w,
            "step": step,
            "word_dy": 0.0,
        })
        rel_x += step

    # Lebar visual aktual kata = ujung kanan huruf terakhir
    if items:
        last = items[-1]
        word_width = last["rel_x"] + last["ink_w"]
        if word_pose is not None:
            word_mid = word_width * 0.5
            max_dy = max(font_size * 0.24, 2.5)
            base_word_y = word_pose.word_y_offset_px * font_size
            for it in items:
                char_mid = it["rel_x"] + it["ink_w"] * 0.5
                dy = base_word_y + (char_mid - word_mid) * word_pose.word_tilt_rad
                it["word_dy"] = float(np.clip(dy, -max_dy, max_dy))
    else:
        word_width = 0.0

    return items, float(word_width)


def _compose_line_from_words(
    placed_words: List[Tuple[float, List[dict]]],
    line_region,
    font_size: int,
    ink_color: Tuple[int, int, int],
    injector: Optional[VariationInjector] = None,
    tilt_ref_x: float = 0.0,
) -> Tuple[Image.Image, int]:
    """Tempelkan daftar kata (x_start_word, items) ke satu LineRegion mengikuti kurva garis."""
    line_w = max(line_region.x_end - line_region.x_start, 20)
    line_h = max(line_region.y_end - line_region.y_start, 10)

    curve_pts = getattr(line_region, "curve_points", None)
    if curve_pts:
        min_cy = min(p[1] for p in curve_pts)
        max_cy = max(p[1] for p in curve_pts)
    else:
        base_y = float(getattr(line_region, "y_baseline", line_region.y_end))
        min_cy = max_cy = base_y

    pad_top = max(int(line_h * 1.75), int(font_size * 1.85), 30)
    pad_bot = max(int(line_h * 1.15), int(font_size * 1.25), 22)
    canvas_top_y = int(round(min_cy)) - pad_top
    canvas_bot_y = int(round(max_cy)) + pad_bot
    canvas_h = max(canvas_bot_y - canvas_top_y, line_h + 36)
    canvas = Image.new("RGBA", (line_w, canvas_h), (0, 0, 0, 0))

    slope_span = max(font_size * 1.4, 16.0)

    for word_x, items in placed_words:
        for it in items:
            var: CharVariation = it["var"]
            char_x = word_x + it["rel_x"]
            char_center_x = char_x + it["ink_w"] / 2.0 + var.x_offset_px
            global_x = line_region.x_start + char_center_x

            if hasattr(line_region, "y_at"):
                y_base_global = line_region.y_at(global_x)
            else:
                y_base_global = float(getattr(line_region, "y_baseline", line_region.y_end))

            local_slope = (
                line_region.slope_deg_at(global_x, span=slope_span)
                if hasattr(line_region, "slope_deg_at")
                else 0.0
            )

            # Jika kemiringan lokal garis signifikan (>0.8°), render ulang dengan rotasi mengikuti kurva
            if abs(local_slope) > 0.8:
                var_sloped = replace(var, rotation_deg=var.rotation_deg + local_slope)
                char_img = apply_variation_to_image(
                    it["char_img_raw"],
                    var_sloped,
                    ink_color,
                    hi_scale=it.get("eff_ss", 1),
                )
                alpha_col = np.any(np.array(char_img, dtype=np.uint8)[:, :, 3] > 24, axis=0)
                ink_cols = np.where(alpha_col)[0]
                ink_left = int(ink_cols[0]) if len(ink_cols) > 0 else it["ink_left"]
            else:
                char_img = it["char_img"]
                ink_left = it["ink_left"]

            paste_x = int(round(char_x + var.x_offset_px - ink_left))
            tilt_dy = (
                injector.line_tilt_offset(max(0.0, char_x - tilt_ref_x), line_w=line_w, line_h=line_h)
                if (injector is not None and hasattr(injector, "line_tilt_offset"))
                else 0.0
            )
            raw_total_dy = tilt_dy + var.baseline_shift_px + it.get("word_dy", 0.0)
            eff_total_dy = (
                injector.clamp_total_vertical_offset(raw_total_dy, line_h=line_h)
                if (injector is not None and hasattr(injector, "clamp_total_vertical_offset"))
                else raw_total_dy
            )
            y_base_canvas = y_base_global - canvas_top_y
            paste_y = int(round(y_base_canvas - char_img.height / 2.0 + eff_total_dy + 0.5))

            if paste_x >= line_w:
                continue

            paste_y = max(0, min(paste_y, max(0, canvas_h - char_img.height)))
            if paste_x + char_img.width > 0:
                if paste_x < 0:
                    crop_x = -paste_x
                    if crop_x < char_img.width:
                        canvas.alpha_composite(char_img, dest=(0, paste_y), source=(crop_x, 0))
                else:
                    canvas.alpha_composite(char_img, dest=(paste_x, paste_y))

    return canvas, canvas_top_y


def render_line(
    text: str,
    line_region,
    style: dict,
    ink_color: Tuple[int, int, int] = (20, 20, 80),
    injector: Optional[VariationInjector] = None,
    supersample: int = 4,
    font_scale: float = 1.0,
) -> Tuple[Image.Image, int]:
    """Render satu baris teks eksplisit (tanpa wrapping antar baris)."""
    font_path_str = str(resolve_font_path(style))
    line_h = max(line_region.y_end - line_region.y_start, 10)
    font, font_size = _calibrate_font_size(style, line_h, font_scale=font_scale)
    if injector is None:
        injector = VariationInjector(style)

    layout = style["layout"]
    var_params = style.get("variation", {})
    raw_space = font.getlength(" ") if hasattr(font, "getlength") else font_size * 0.42
    space_w = max(raw_space, font_size * 0.36)
    word_extra = layout.get("word_spacing_extra", 4)
    w_var = float(var_params.get("word_spacing_variation", 0.10))

    placed_words = []
    x_cursor = 6.0
    chaos_scale = float(getattr(injector, "chaos", 1.0))
    for idx, word in enumerate(text.split()):
        if idx > 0:
            jitter = injector.rng.uniform(-w_var * 0.6, w_var) * chaos_scale
            x_cursor += max(space_w * (1.0 + jitter) + word_extra, font_size * 0.35)
        items, word_w = _measure_word_glyphs(
            word, font, font_path_str, font_size, style, ink_color, injector, supersample
        )
        placed_words.append((x_cursor, items))
        x_cursor += word_w

    return _compose_line_from_words(placed_words, line_region, font_size, ink_color)


@dataclass
class TextRenderSplit:
    rendered_lines: List[Tuple[object, Image.Image, int]]
    fitted_text: str
    overflow_text: str
    overflow_joiner: str
    lines_available: int
    overflow_cont_indent: float = 0.0
    embedded_layers: List[Tuple[int, int, Image.Image]] = field(default_factory=list)
    image_placements: List[dict] = field(default_factory=list)


SPACES_PER_LEVEL = 2
_MAX_HARD_INDENT_LEVEL = 6
_INDENT_TAG_RE = re.compile(r"^[ \t]*\[indent[ \t]+(?P<lvl>\d+)\][ \t]*", re.IGNORECASE)
_ALIGN_RIGHT_TAG_RE = re.compile(r"^[ \t]*\[right\][ \t]*", re.IGNORECASE)
_ANY_LAYOUT_TAG_RE = re.compile(r"^[ \t]*(?:\[(?:indent[ \t]+\d+|right)\][ \t]*)+", re.IGNORECASE)
_INDENT_STAGE_A_RE = re.compile(r"^(?P<indent>[ \t]*)(?P<rest>.*)$")
_MARKER_STAGE_B_RE = re.compile(
    r"^(?P<marker>(?:\d{1,2}(?:\.\d{1,2})+[.)]|\d{1,3}[.)]|\((?:\d{1,3}|(?=[ivxIVX])(?:x{0,3}(?:ix|iv|v?i{0,3})|X{0,3}(?:IX|IV|V?I{0,3}))|[a-zA-Z])\)|(?=[ivx])(?:x{0,3}(?:ix|iv|v?i{0,3}))[.)]|(?=[IVX])(?:X{0,3}(?:IX|IV|V?I{0,3}))[.)]|[a-zA-Z][.)]|(?:->|=>|[-–—•◦▪▫*+→➤])))(?P<gap>[ ]+)(?P<body>\S.*)$"
)


def _has_printable_text(text: str) -> bool:
    """True bila teks mengandung minimal 1 karakter cetak non-spasi di luar tag `[indent N]` / `[right]`."""
    if not text:
        return False
    for ln in str(text).replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if not ln.strip():
            continue
        if _ANY_LAYOUT_TAG_RE.sub("", ln).strip():
            return True
    return False


def _parse_indented_line(para: str) -> Tuple[int, Optional[str], str, int, str]:
    """
    Parse tata letak baris (indentasi & perataan):
      Tahap A0: deteksi tag `[right]` (rata kanan, tidak pernah dicetak ke kertas).
      Tahap A1: ekstrak tag `[indent N]` dari editor ATAU spasi/tab awal (1 tab -> 2 spasi),
                sehingga tag editor tidak pernah tercetak di atas kertas.
      Tahap B : deteksi penanda daftar (1., A., (iv), -, ->, dll.) untuk baris rata kiri.
    Return: (n_raw, marker_or_none, body_str, body_offset_in_para, align)  # align in ("left", "right")
    """
    src = para or ""
    m_right = _ALIGN_RIGHT_TAG_RE.match(src)
    if m_right:
        rest_offset = m_right.end()
        rest = src[rest_offset:]
        # Bersihkan tag [indent N] nyasar bila ada sesudah [right]
        m_sub_ind = _INDENT_TAG_RE.match(rest)
        if m_sub_ind:
            rest_offset += m_sub_ind.end()
            rest = src[rest_offset:]
        return 0, None, rest, rest_offset, "right"

    m_tag = _INDENT_TAG_RE.match(src)
    if m_tag:
        n_raw = max(0, int(m_tag.group("lvl")))
        rest_offset = m_tag.end()
        rest = src[rest_offset:]
    else:
        m_indent = _INDENT_STAGE_A_RE.match(src)
        if not m_indent:
            return 0, None, src, 0, "left"
        indent_raw = m_indent.group("indent")
        rest = m_indent.group("rest")
        rest_offset = m_indent.start("rest")
        indent_norm = indent_raw.replace("\t", "  ")
        n_raw = len(indent_norm) // SPACES_PER_LEVEL

    if rest:
        m_mark = _MARKER_STAGE_B_RE.match(rest)
        if m_mark:
            marker = m_mark.group("marker")
            body = m_mark.group("body")
            body_offset = rest_offset + m_mark.start("body")
            return n_raw, marker, body, body_offset, "left"

    return n_raw, None, rest, rest_offset, "left"


def _compute_tab_stop_metrics(line_w: float, font, font_size: int, space_w: float) -> dict:
    """Hitung lebar tab-stop proporsional & batas level maksimum aman pada kanvas."""
    w_usable = max(float(line_w), 20.0)
    s_f = max(float(font_size), 1.0)
    x_left = 6.0
    x_right = max(w_usable - 6.0, x_left + 16.0)
    w_gap = max(0.35 * s_f, float(space_w))

    try:
        w_00 = float(font.getlength("00.")) if hasattr(font, "getlength") else None
    except Exception:
        w_00 = None
    if w_00 is not None and w_00 > 0:
        w_raw = w_00 + w_gap
        w_tab = min(max(1.8 * s_f, min(w_raw, 2.6 * s_f)), 0.12 * w_usable)
    else:
        w_tab = min(2.2 * s_f, 0.12 * w_usable)
    w_tab = max(w_tab, 4.0)

    try:
        w_ch = float(font.getlength("n")) if hasattr(font, "getlength") else 0.55 * s_f
    except Exception:
        w_ch = 0.55 * s_f
    w_ch = max(w_ch, 0.35 * s_f)
    w_min = min(14.0 * w_ch, max((x_right - x_left) * 0.45, 16.0))

    n_ratio = math.floor((0.50 * w_usable) / w_tab)
    n_char = math.floor((w_usable - w_min) / w_tab)
    n_text_max = max(1, min(_MAX_HARD_INDENT_LEVEL, n_ratio, n_char))
    n_marker_max = max(0, n_text_max - 1)

    return {
        "x_left": x_left,
        "x_right": x_right,
        "w_gap": w_gap,
        "w_tab": w_tab,
        "w_min": w_min,
        "n_text_max": n_text_max,
        "n_marker_max": n_marker_max,
    }


def _extract_word_tokens(para: str, para_start: int) -> List[Tuple[str, int, int]]:
    tokens: List[Tuple[str, int, int]] = []
    for match in re.finditer(r"\S+", para):
        raw = match.group(0)
        w_base = para_start + match.start()
        if len(raw) <= 120:
            tokens.append((raw, w_base, w_base + len(raw)))
        else:
            for offset in range(0, len(raw), 120):
                chunk = raw[offset : offset + 120]
                tokens.append((chunk, w_base + offset, w_base + offset + len(chunk)))
    return tokens


_OPENING_WORD_PUNCT = frozenset("([\"'“‘{<")
_CLOSING_SENTENCE_PUNCT = "\"'”’)]}>"


def normalize_rand_caps_letters(raw: Optional[str]) -> str:
    """Normalisasi daftar huruf pilihan user menjadi huruf kapital ASCII unik terurut A..Z."""
    if not raw:
        return ""
    return "".join(sorted({ch.upper() for ch in str(raw) if "a" <= ch.lower() <= "z"}))


def _maybe_randomize_word_cap(
    word: str,
    is_sentence_start: bool,
    caps_rng: Optional[np.random.Generator],
    rate: float,
    allowed_set: frozenset,
) -> Tuple[str, bool]:
    """
    Ubah huruf awal kata di tengah kalimat menjadi kapital secara acak berdasarkan
    persentase `rate` dan checklist huruf `allowed_set`.
    Mengembalikan `(render_word, next_is_sentence_start)`.
    """
    stripped_end = word.rstrip(_CLOSING_SENTENCE_PUNCT)
    next_sent_start = bool(stripped_end) and stripped_end[-1] in ".!?"

    if caps_rng is None or rate <= 0.0 or is_sentence_start or not word:
        return word, next_sent_start

    idx = 0
    w_len = len(word)
    while idx < w_len and word[idx] in _OPENING_WORD_PUNCT:
        idx += 1
    if idx >= w_len:
        return word, next_sent_start

    ch = word[idx]
    if "a" <= ch <= "z":
        # Konsumsi 1 angka acak per kata eligibel agar geser persen & centang huruf tetap monoton stabil
        roll = float(caps_rng.random())
        if allowed_set and ch.upper() in allowed_set and roll < rate:
            return word[:idx] + ch.upper() + word[idx + 1:], next_sent_start

    return word, next_sent_start


def render_text_with_overflow(
    text: str,
    line_regions: list,
    style: dict,
    ink_color: Tuple[int, int, int] = (20, 20, 80),
    seed: Optional[int] = None,
    start_line: int = 2,
    ink_weight: str = "normal",
    supersample: int = 4,
    chaos: float = 1.0,
    table_border: str = "grid",
    cont_indent: float = 0.0,
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
    embed_images: Sequence[EmbedImageSpec] = (),
    paper_size: Optional[Tuple[int, int]] = None,
    cancel_check: Optional[Callable[[], bool]] = None,
) -> TextRenderSplit:
    """
    Render teks, tabel, & gambar sisipan mulai dari `start_line` (1-based) sekaligus menentukan
    titik potong eksak kata/baris berikutnya bila melebihi kapasitas garis kertas.
    """
    embed_map: Dict[str, EmbedImageSpec] = {sp.token: sp for sp in (embed_images or ())}
    known_img_tokens = frozenset(embed_map.keys()) if embed_map else None
    norm_text, line_spans, block_entries = parse_document_blocks_with_spans(
        text, known_image_tokens=known_img_tokens
    )
    if not line_regions:
        return TextRenderSplit([], "", norm_text.lstrip() if _has_printable_text(norm_text) else "", "\n", 0)

    start_idx = max(0, min(start_line - 1, len(line_regions) - 1))
    writable_regions = line_regions[start_idx:]
    avail_total = len(writable_regions)
    if not writable_regions:
        return TextRenderSplit([], "", norm_text.lstrip() if _has_printable_text(norm_text) else "", "\n", 0)

    if not _has_printable_text(norm_text):
        return TextRenderSplit([], norm_text, "", " ", avail_total)

    if paper_size is not None and paper_size[0] >= 32 and paper_size[1] >= 32:
        eff_paper_w, eff_paper_h = int(paper_size[0]), int(paper_size[1])
    else:
        eff_paper_w = max((int(r.x_end) for r in line_regions), default=1200) + 80
        eff_paper_h = max((int(r.y_end) for r in line_regions), default=1600) + 120

    injector = VariationInjector(
        style,
        seed=seed,
        ink_weight=ink_weight,
        chaos=chaos,
        fatigue=fatigue,
        page_index=page_index,
        variant_prob=variant_prob,
        line_flow=line_flow,
    )
    eff_caps_rate = float(np.clip(float(rand_caps_rate or 0.0), 0.0, 1.0))
    allowed_caps_set = frozenset(normalize_rand_caps_letters(rand_caps_letters))
    caps_rng: Optional[np.random.Generator] = None
    if eff_caps_rate > 0.0 and allowed_caps_set:
        if seed is not None:
            caps_seed_int = abs(int(seed))
        else:
            caps_seed_int = int(injector.rng.integers(0, 1 << 31))
        caps_rng = np.random.default_rng([caps_seed_int, 0x52414E44])
    layout = style["layout"]
    font_path_str = str(resolve_font_path(style))
    ref_h = max(writable_regions[0].y_end - writable_regions[0].y_start, 10)
    font, font_size = _calibrate_font_size(style, ref_h, font_scale=font_scale)

    var_params = style.get("variation", {})
    raw_space = font.getlength(" ") if hasattr(font, "getlength") else font_size * 0.42
    space_w = max(raw_space, font_size * 0.36)
    word_extra = layout.get("word_spacing_extra", 4)
    w_var = float(var_params.get("word_spacing_variation", 0.10))

    results: List[Tuple[object, Image.Image, int]] = []
    embedded_layers: List[Tuple[int, int, Image.Image]] = []
    image_placements: List[dict] = []
    reg_idx = 0
    split_idx: Optional[int] = None
    overflow_joiner = " "
    overflow_cont_indent = 0.0
    overflow_align_right = False
    fitted_override: Optional[str] = None
    overflow_override: Optional[str] = None
    safe_cont_indent = max(0.0, float(cont_indent or 0.0))

    for block, s_li, e_li in block_entries:
        if cancel_check is not None and cancel_check():
            raise RenderCancelledError("Render dibatalkan oleh permintaan terbaru.")
        block_start_char = line_spans[s_li][0] if s_li < len(line_spans) else len(norm_text)
        if reg_idx >= avail_total:
            if _has_printable_text(norm_text[block_start_char:]):
                split_idx = block_start_char
                overflow_joiner = "\n"
            break

        if isinstance(block, ImageBlock):
            spec = embed_map.get(block.token)
            if spec is None:
                reg_idx += 1
                continue
            layer_item, place_meta, next_idx, fits = render_embedded_image_block(
                spec=spec,
                writable_regions=writable_regions,
                reg_idx=reg_idx,
                paper_w=eff_paper_w,
                paper_h=eff_paper_h,
            )
            if not fits:
                split_idx = block_start_char
                overflow_joiner = "\n"
                break
            if layer_item is not None:
                embedded_layers.append(layer_item)
            if place_meta is not None:
                image_placements.append(place_meta)
            reg_idx = next_idx
            continue

        if isinstance(block, TableBlock):
            if hasattr(injector, "set_line_progress"):
                injector.set_line_progress(reg_idx, lines_per_page=max(avail_total, 16))
            t_meta: dict = {}
            table_items, reg_idx = render_table_block(
                table=block,
                all_line_regions=line_regions,
                writable_regions=writable_regions,
                reg_idx=reg_idx,
                style=style,
                ink_color=ink_color,
                injector=injector,
                base_font_size=font_size,
                supersample=supersample,
                table_border=table_border,
                load_font_fn=_load_font_cached,
                measure_word_fn=_measure_word_glyphs,
                split_meta=t_meta,
            )
            results.extend(table_items)
            all_r = block.all_rows()
            fitted_r = int(t_meta.get("fitted_rows_count", len(all_r)))
            total_r = int(t_meta.get("total_rows_count", len(all_r)))
            if fitted_r < total_r:
                if fitted_r == 0:
                    split_idx = block_start_char
                    overflow_joiner = "\n"
                else:
                    after_char = line_spans[e_li][0] if e_li < len(line_spans) else len(norm_text)
                    prefix_raw = norm_text[:block_start_char].rstrip("\n")
                    has_hdr = bool(block.has_header and block.headers)
                    fitted_data = [r for r, _ in all_r[:fitted_r]][1:] if has_hdr else [r for r, _ in all_r[:fitted_r]]
                    rem_data = [r for r, _ in all_r[fitted_r:]]
                    fitted_tbl_md = format_table_to_markdown(block.headers, fitted_data, has_header=has_hdr)
                    # Lanjutan tabel di halaman berikutnya langsung meneruskan baris isi tanpa mengulang header
                    rem_tbl_md = format_table_to_markdown(block.headers, rem_data, has_header=False)
                    fitted_override = f"{prefix_raw}\n{fitted_tbl_md}" if prefix_raw else fitted_tbl_md
                    after_tail = norm_text[after_char:].lstrip() if norm_text[after_char:].strip() else ""
                    overflow_override = f"{rem_tbl_md}\n\n{after_tail}" if after_tail else rem_tbl_md
                    overflow_joiner = "\n"
                break
            continue

        if not isinstance(block, TextBlock):
            continue

        for p_offset, para in enumerate(block.lines):
            if cancel_check is not None and cancel_check():
                raise RenderCancelledError("Render dibatalkan oleh permintaan terbaru.")
            li = s_li + p_offset
            p_start = line_spans[li][0] if li < len(line_spans) else len(norm_text)
            if reg_idx >= avail_total:
                if _has_printable_text(norm_text[p_start:]):
                    split_idx = p_start
                    overflow_joiner = "\n"
                    overflow_cont_indent = 0.0
                break

            n_raw, marker, body_str, body_offset, line_align = _parse_indented_line(para)
            is_right_align = line_align == "right"
            words = _extract_word_tokens(body_str, p_start + body_offset)

            if not words and marker is None:
                reg_idx += 1
                continue

            word_bias = injector.session.word_space_bias if hasattr(injector, "session") else 1.0

            def _align_placed_for_compose(
                p_words: List[Tuple[float, List[dict]]],
                end_x: float,
                region_obj,
                base_tilt_ref: float,
            ) -> Tuple[List[Tuple[float, List[dict]]], float]:
                if not is_right_align or not p_words:
                    return p_words, base_tilt_ref
                lw = max(region_obj.x_end - region_obj.x_start, 20)
                first_x = p_words[0][0]
                # Sedikit variasi alami margin kanan (±2-3px) agar tampak ditulis tangan, bukan kaku mesin
                jitter_r = (injector.indent_jitter_x() * 0.5) if hasattr(injector, "indent_jitter_x") else 0.0
                target_right = max(24.0, (lw - 8.0) - abs(jitter_r) * 0.65 - max(0.0, jitter_r * 0.35))
                shift_x = max(6.0 - first_x, target_right - end_x)
                shifted = [(wx + shift_x, w_items) for wx, w_items in p_words]
                return shifted, max(0.0, first_x + shift_x)

            def _compute_anchors_for_region(region_obj) -> Tuple[float, Optional[float], float, dict, list, float]:
                lw = max(region_obj.x_end - region_obj.x_start, 20)
                metrics = _compute_tab_stop_metrics(lw, font, font_size, space_w)
                x_left = metrics["x_left"]
                x_right = metrics["x_right"]
                w_tab = metrics["w_tab"]
                w_gap = metrics["w_gap"]
                w_min = metrics["w_min"]

                if marker is not None:
                    n_eff = min(n_raw, metrics["n_marker_max"])
                    x_mk_base = x_left + (n_eff * w_tab)
                    if marker in _HAND_DASH_MARKERS:
                        mk_items, mk_render_w = _render_handwritten_dash_marker(
                            font_path_str, font_size, style, ink_color, injector, supersample
                        )
                    else:
                        mk_items, mk_render_w = _measure_word_glyphs(
                            marker, font, font_path_str, font_size, style, ink_color, injector, supersample
                        )
                    try:
                        mk_font_w = float(font.getlength(marker)) if hasattr(font, "getlength") else 0.0
                    except Exception:
                        mk_font_w = 0.0
                    eff_mk_w = max(mk_render_w, mk_font_w)
                    x_txt_base = min(
                        max(x_left + ((n_eff + 1) * w_tab), x_mk_base + eff_mk_w + w_gap),
                        max(x_left + 16.0, x_right - w_min),
                    )
                    cont_units = max(0.0, (x_txt_base - x_left) / w_tab)
                    return x_txt_base, x_mk_base, cont_units, metrics, mk_items, eff_mk_w

                use_cont = li == 0 and safe_cont_indent > 0.0 and n_raw == 0
                if use_cont:
                    n_eff_cont = min(safe_cont_indent, float(metrics["n_text_max"]))
                    x_txt_base = x_left + (n_eff_cont * w_tab)
                    cont_units = n_eff_cont
                else:
                    n_eff = min(n_raw, metrics["n_text_max"])
                    x_txt_base = x_left + (n_eff * w_tab)
                    cont_units = float(n_eff)
                return x_txt_base, None, cont_units, metrics, [], 0.0

            if hasattr(injector, "set_line_progress"):
                injector.set_line_progress(reg_idx, lines_per_page=max(avail_total, 16))
            first_reg = writable_regions[reg_idx]
            if hasattr(injector, "begin_line"):
                injector.begin_line(
                    reg_idx,
                    line_h=max(first_reg.y_end - first_reg.y_start, 10),
                    line_w=max(first_reg.x_end - first_reg.x_start, 20),
                )
            x_text_base, x_marker_base, line_cont_units, metrics, mk_items, eff_mk_w = _compute_anchors_for_region(first_reg)

            def _line_start_x(is_marker_line: bool) -> Tuple[float, Optional[float]]:
                if is_marker_line and x_marker_base is not None:
                    jitter_x = injector.indent_jitter_x() if hasattr(injector, "indent_jitter_x") else 0.0
                    x_txt = max(x_marker_base + eff_mk_w + 2.0, min(x_text_base + jitter_x, metrics["x_right"] - 20.0))
                    x_mk = max(2.0, x_marker_base + (jitter_x * 0.6))
                    return x_txt, x_mk
                if line_cont_units > 0.0 or x_marker_base is not None:
                    jitter_x = injector.indent_jitter_x() if hasattr(injector, "indent_jitter_x") else 0.0
                    return max(metrics["x_left"], min(x_text_base + jitter_x, metrics["x_right"] - 20.0)), None
                base_off = injector.line_start_offset() if hasattr(injector, "line_start_offset") else 6.0
                return base_off, None

            x_body_start, x_marker_start = _line_start_x(marker is not None)
            placed_words: List[Tuple[float, List[dict]]] = []
            if marker is not None and x_marker_start is not None:
                placed_words.append((x_marker_start, mk_items))
            x_cursor = x_body_start
            body_placed_on_line = False
            tilt_ref = x_marker_start if x_marker_start is not None else (x_body_start if line_cont_units > 0.0 else 0.0)
            is_sentence_start = not (li == 0 and safe_cont_indent > 0.0 and n_raw == 0 and marker is None)

            for word, w_start, _w_end in words:
                if reg_idx >= avail_total:
                    if _has_printable_text(norm_text[w_start:]):
                        split_idx = w_start
                        overflow_joiner = " "
                        overflow_cont_indent = line_cont_units
                        overflow_align_right = is_right_align
                    break

                region = writable_regions[reg_idx]
                line_w = max(region.x_end - region.x_start, 20)
                right_limit = line_w - 6.0

                render_word, is_sentence_start = _maybe_randomize_word_cap(
                    word, is_sentence_start, caps_rng, eff_caps_rate, allowed_caps_set
                )
                items, word_w = _measure_word_glyphs(
                    render_word, font, font_path_str, font_size, style, ink_color, injector, supersample
                )

                if not body_placed_on_line:
                    placed_words.append((x_cursor, items))
                    x_cursor += word_w
                    body_placed_on_line = True
                else:
                    if hasattr(injector, "word_spacing_factor"):
                        w_fac = injector.word_spacing_factor(w_var)
                    else:
                        chaos_scale = float(getattr(injector, "chaos", 1.0))
                        jitter = injector.rng.uniform(-w_var * 0.6, w_var * 1.1) * chaos_scale
                        w_fac = word_bias * (1.0 + jitter)
                    sp = max(space_w * w_fac + word_extra, font_size * 0.34)
                    if x_cursor + sp + word_w <= right_limit:
                        x_cursor += sp
                        placed_words.append((x_cursor, items))
                        x_cursor += word_w
                    else:
                        comp_words, comp_tilt = _align_placed_for_compose(placed_words, x_cursor, region, tilt_ref)
                        rendered, y_top = _compose_line_from_words(
                            comp_words, region, font_size, ink_color, injector, tilt_ref_x=comp_tilt
                        )
                        results.append((region, rendered, y_top))
                        reg_idx += 1

                        if reg_idx >= avail_total:
                            if _has_printable_text(norm_text[w_start:]):
                                split_idx = w_start
                                overflow_joiner = " "
                                overflow_cont_indent = line_cont_units
                                overflow_align_right = is_right_align
                            placed_words = []
                            break

                        if hasattr(injector, "set_line_progress"):
                            injector.set_line_progress(reg_idx, lines_per_page=max(avail_total, 16))
                        next_reg = writable_regions[reg_idx]
                        if hasattr(injector, "begin_line"):
                            injector.begin_line(
                                reg_idx,
                                line_h=max(next_reg.y_end - next_reg.y_start, 10),
                                line_w=max(next_reg.x_end - next_reg.x_start, 20),
                            )
                        x_text_base, x_marker_base, line_cont_units, metrics, _, eff_mk_w = _compute_anchors_for_region(next_reg)
                        x_body_start, _ = _line_start_x(False)
                        tilt_ref = x_body_start if (line_cont_units > 0.0 or x_marker_base is not None) else 0.0
                        placed_words = [(x_body_start, items)]
                        x_cursor = x_body_start + word_w
                        body_placed_on_line = True

            if split_idx is not None:
                break

            if placed_words and reg_idx < avail_total:
                region = writable_regions[reg_idx]
                comp_words, comp_tilt = _align_placed_for_compose(placed_words, x_cursor, region, tilt_ref)
                rendered, y_top = _compose_line_from_words(
                    comp_words, region, font_size, ink_color, injector, tilt_ref_x=comp_tilt
                )
                results.append((region, rendered, y_top))
                reg_idx += 1

        if split_idx is not None or overflow_override is not None:
            break

    if overflow_override is not None and fitted_override is not None:
        return TextRenderSplit(
            rendered_lines=results,
            fitted_text=fitted_override,
            overflow_text=overflow_override,
            overflow_joiner=overflow_joiner,
            lines_available=avail_total,
            overflow_cont_indent=0.0,
            embedded_layers=embedded_layers,
            image_placements=image_placements,
        )

    if split_idx is not None and _has_printable_text(norm_text[split_idx:]):
        fitted_raw = norm_text[:split_idx]
        fitted_txt = fitted_raw.rstrip(" \t") if overflow_joiner == " " else fitted_raw.rstrip("\n")
        overflow_txt = norm_text[split_idx:].lstrip()
        if overflow_joiner == " " and overflow_align_right and not _ALIGN_RIGHT_TAG_RE.match(overflow_txt):
            overflow_txt = f"[right] {overflow_txt}"
        return TextRenderSplit(
            rendered_lines=results,
            fitted_text=fitted_txt,
            overflow_text=overflow_txt,
            overflow_joiner=overflow_joiner,
            lines_available=avail_total,
            overflow_cont_indent=overflow_cont_indent if overflow_joiner == " " else 0.0,
            embedded_layers=embedded_layers,
            image_placements=image_placements,
        )

    return TextRenderSplit(
        rendered_lines=results,
        fitted_text=norm_text,
        overflow_text="",
        overflow_joiner=" ",
        lines_available=avail_total,
        overflow_cont_indent=0.0,
        embedded_layers=embedded_layers,
        image_placements=image_placements,
    )


def render_text_to_lines(
    text: str,
    line_regions: list,
    style: dict,
    ink_color: Tuple[int, int, int] = (20, 20, 80),
    seed: Optional[int] = None,
    start_line: int = 2,
    ink_weight: str = "normal",
    supersample: int = 4,
    chaos: float = 1.0,
    table_border: str = "grid",
    fatigue: bool = False,
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
) -> List[Tuple[object, Image.Image, int]]:
    """
    Render teks (termasuk blok tabel Markdown/TSV jika ada) mulai dari baris ke-`start_line`
    (1-based) dengan wrapping presisi berdasarkan lebar kata ter-render aktual hingga tepi kanan kertas.
    """
    return render_text_with_overflow(
        text=text,
        line_regions=line_regions,
        style=style,
        ink_color=ink_color,
        seed=seed,
        start_line=start_line,
        ink_weight=ink_weight,
        supersample=supersample,
        chaos=chaos,
        table_border=table_border,
        fatigue=fatigue,
        page_index=page_index,
        rand_caps_rate=rand_caps_rate,
        rand_caps_letters=rand_caps_letters,
        variant_prob=variant_prob,
        font_scale=font_scale,
        line_flow=line_flow,
    ).rendered_lines
