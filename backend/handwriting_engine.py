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
from dataclasses import dataclass, replace
from functools import lru_cache
import re
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from typing import List, Tuple, Optional

from variation_injector import VariationInjector, WordPose, apply_variation_to_image, CharVariation
from style_manager import resolve_font_path
from table_parser import TableBlock, TextBlock, format_table_to_markdown, parse_document_blocks_with_spans
from table_renderer import render_table_block


@lru_cache(maxsize=48)
def _load_font_cached(font_path_str: str, font_size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(font_path_str, size=font_size)


_STROKE_REF_HI_SIZE = 104.0


def _calibrate_font_size(style: dict, line_h: int) -> Tuple[ImageFont.FreeTypeFont, int]:
    """Hitung font_size agar tinggi huruf ('h') mengisi porsi target dari line_h."""
    font_path = str(resolve_font_path(style))
    layout = style["layout"]
    target_h_px = max(line_h * layout.get("font_size_ratio", 0.72) * 1.04, 9.0)

    ref_font = _load_font_cached(font_path, 40)
    bb = ref_font.getbbox("h") or (0, 0, 20, 28)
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

    for char_idx, char in enumerate(word):
        glyph_adv = font.getlength(char) if hasattr(font, "getlength") else font_size * 0.5
        char_norm_pos = (char_idx / word_len_denom) if len(word) > 1 else 0.5
        var: CharVariation = (
            injector.next(font_size, char=char, word_pose=word_pose, char_norm_pos=char_norm_pos)
            if word_pose is not None or hasattr(injector, "begin_word")
            else injector.next(font_size)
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
            font_path_str,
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

        base_step = max(scaled_adv, ink_w * 0.88)
        kerning_gap = max(font_size * 0.025, 0.6) + char_spacing_extra * 0.6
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
            max_dy = max(font_size * 0.14, 1.5)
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

    pad_top = max(int(line_h * 1.75), 30)
    pad_bot = max(int(line_h * 1.15), 22)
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
            tilt_dy = injector.line_tilt_offset(char_x) if (injector is not None and hasattr(injector, "line_tilt_offset")) else 0.0
            y_base_canvas = y_base_global - canvas_top_y + tilt_dy
            paste_y = int(round(y_base_canvas - char_img.height / 2.0 + var.baseline_shift_px + it.get("word_dy", 0.0) + 0.5))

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
) -> Tuple[Image.Image, int]:
    """Render satu baris teks eksplisit (tanpa wrapping antar baris)."""
    font_path_str = str(resolve_font_path(style))
    line_h = max(line_region.y_end - line_region.y_start, 10)
    font, font_size = _calibrate_font_size(style, line_h)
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
) -> TextRenderSplit:
    """
    Render teks & tabel mulai dari `start_line` (1-based) sekaligus menentukan titik
    potong eksak kata/baris berikutnya bila melebihi kapasitas garis kertas.
    """
    norm_text, line_spans, block_entries = parse_document_blocks_with_spans(text)
    if not line_regions:
        return TextRenderSplit([], "", norm_text.lstrip() if norm_text.strip() else "", "\n", 0)

    start_idx = max(0, min(start_line - 1, len(line_regions) - 1))
    writable_regions = line_regions[start_idx:]
    avail_total = len(writable_regions)
    if not writable_regions:
        return TextRenderSplit([], "", norm_text.lstrip() if norm_text.strip() else "", "\n", 0)

    if not norm_text.strip():
        return TextRenderSplit([], norm_text, "", " ", avail_total)

    injector = VariationInjector(style, seed=seed, ink_weight=ink_weight, chaos=chaos)
    layout = style["layout"]
    font_path_str = str(resolve_font_path(style))
    ref_h = max(writable_regions[0].y_end - writable_regions[0].y_start, 10)
    font, font_size = _calibrate_font_size(style, ref_h)

    var_params = style.get("variation", {})
    raw_space = font.getlength(" ") if hasattr(font, "getlength") else font_size * 0.42
    space_w = max(raw_space, font_size * 0.36)
    word_extra = layout.get("word_spacing_extra", 4)
    w_var = float(var_params.get("word_spacing_variation", 0.10))

    results: List[Tuple[object, Image.Image, int]] = []
    reg_idx = 0
    split_idx: Optional[int] = None
    overflow_joiner = " "
    fitted_override: Optional[str] = None
    overflow_override: Optional[str] = None

    for block, s_li, e_li in block_entries:
        block_start_char = line_spans[s_li][0] if s_li < len(line_spans) else len(norm_text)
        if reg_idx >= avail_total:
            if norm_text[block_start_char:].strip():
                split_idx = block_start_char
                overflow_joiner = "\n"
            break

        if isinstance(block, TableBlock):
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
                    rem_tbl_md = format_table_to_markdown(block.headers, rem_data, has_header=has_hdr)
                    fitted_override = f"{prefix_raw}\n{fitted_tbl_md}" if prefix_raw else fitted_tbl_md
                    after_tail = norm_text[after_char:].lstrip() if norm_text[after_char:].strip() else ""
                    overflow_override = f"{rem_tbl_md}\n\n{after_tail}" if after_tail else rem_tbl_md
                    overflow_joiner = "\n"
                break
            continue

        if not isinstance(block, TextBlock):
            continue

        for p_offset, para in enumerate(block.lines):
            li = s_li + p_offset
            p_start = line_spans[li][0] if li < len(line_spans) else len(norm_text)
            if reg_idx >= avail_total:
                if norm_text[p_start:].strip():
                    split_idx = p_start
                    overflow_joiner = "\n"
                break

            words = _extract_word_tokens(para, p_start)
            if not words:
                reg_idx += 1
                continue

            placed_words: List[Tuple[float, List[dict]]] = []
            x_cursor = injector.line_start_offset() if hasattr(injector, "line_start_offset") else 6.0
            word_bias = injector.session.word_space_bias if hasattr(injector, "session") else 1.0

            for word, w_start, _w_end in words:
                if reg_idx >= avail_total:
                    if norm_text[w_start:].strip():
                        split_idx = w_start
                        overflow_joiner = " "
                    break

                region = writable_regions[reg_idx]
                line_w = max(region.x_end - region.x_start, 20)
                right_limit = line_w - 6.0

                items, word_w = _measure_word_glyphs(
                    word, font, font_path_str, font_size, style, ink_color, injector, supersample
                )

                if not placed_words:
                    placed_words.append((x_cursor, items))
                    x_cursor += word_w
                else:
                    chaos_scale = float(getattr(injector, "chaos", 1.0))
                    jitter = injector.rng.uniform(-w_var * 0.6, w_var * 1.1) * chaos_scale
                    sp = max(space_w * word_bias * (1.0 + jitter) + word_extra, font_size * 0.34)
                    if x_cursor + sp + word_w <= right_limit:
                        x_cursor += sp
                        placed_words.append((x_cursor, items))
                        x_cursor += word_w
                    else:
                        rendered, y_top = _compose_line_from_words(
                            placed_words, region, font_size, ink_color, injector
                        )
                        results.append((region, rendered, y_top))
                        reg_idx += 1

                        if reg_idx >= avail_total:
                            if norm_text[w_start:].strip():
                                split_idx = w_start
                                overflow_joiner = " "
                            placed_words = []
                            break

                        x_cursor = injector.line_start_offset() if hasattr(injector, "line_start_offset") else 6.0
                        placed_words = [(x_cursor, items)]
                        x_cursor += word_w

            if split_idx is not None:
                break

            if placed_words and reg_idx < avail_total:
                region = writable_regions[reg_idx]
                rendered, y_top = _compose_line_from_words(
                    placed_words, region, font_size, ink_color, injector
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
        )

    if split_idx is not None and norm_text[split_idx:].strip():
        fitted_raw = norm_text[:split_idx]
        fitted_txt = fitted_raw.rstrip(" \t") if overflow_joiner == " " else fitted_raw.rstrip("\n")
        overflow_txt = norm_text[split_idx:].lstrip()
        return TextRenderSplit(
            rendered_lines=results,
            fitted_text=fitted_txt,
            overflow_text=overflow_txt,
            overflow_joiner=overflow_joiner,
            lines_available=avail_total,
        )

    return TextRenderSplit(
        rendered_lines=results,
        fitted_text=norm_text,
        overflow_text="",
        overflow_joiner=" ",
        lines_available=avail_total,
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
    ).rendered_lines
