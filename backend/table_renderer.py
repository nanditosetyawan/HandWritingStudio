"""
table_renderer.py
-----------------
Renderer tabel tulisan tangan organik di atas `LineRegion` kertas asli.

Fitur utama:
  1. Alokasi lebar kolom proporsional berbasis bobot teks per kolom.
  2. Skala font adaptif untuk tabel multi-kolom agar isi panjang tetap muat rapi.
  3. Word wrapping render-aware per sel (termasuk pemecahan kata panjang aman agar
     tidak menabrak garis pemisah kolom) dengan teks tetap duduk di atas garis kertas nyata.
  4. Organic Pen-Stroke Renderer yang mengkalibrasi ketebalan goresan dari glyph font aktif
     via distance transform, mengikuti kurva gelombang kertas (`y_at(x)`), mewarisi
     `ink_color`, `ink_weight`, tekstur serat `_GRAIN_TILE`, `chaos`, dan karakter `style`.
"""

from __future__ import annotations

from dataclasses import replace
from functools import lru_cache
from typing import List, Optional, Sequence, Tuple

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from style_manager import resolve_font_path
from table_parser import TableBlock
from variation_injector import (
    CharVariation,
    VariationInjector,
    _GRAIN_TILE,
    _style_intensity,
    apply_variation_to_image,
)

VALID_TABLE_BORDERS = ("grid", "minimal", "none")


@lru_cache(maxsize=64)
def _measure_font_stroke_px(font_path_str: str, font_size: int, ink_weight: str) -> float:
    """
    Ukur ketebalan stroke aktual font TTF aktif (dalam piksel 1x) memakai
    Euclidean distance transform pada glyph referensi ('l', 'I', 'H', '-').
    Dengan begitu, ketebalan garis tabel otomatis selaras dengan pena font yang dipakai.
    """
    ss = 3
    hi_size = max(24, font_size * ss)
    font = ImageFont.truetype(font_path_str, size=hi_size)
    stroke_hi = 0 if ink_weight == "thin" else (max(1, hi_size // 96) if ink_weight == "normal" else max(1, hi_size // 56))

    widths_hi: List[float] = []
    for ch in ("l", "I", "H", "t", "T", "L", "-"):
        bb = font.getbbox(ch, anchor="ls", stroke_width=stroke_hi)
        if not bb or (bb[3] - bb[1]) < max(8, hi_size // 6):
            continue
        l, t, r, b = bb
        w = max(r - l, 4)
        h = max(b - t, 4)
        pad = 6
        img = Image.new("L", (w + pad * 2, h + pad * 2), 0)
        draw = ImageDraw.Draw(img)
        draw.text(
            (pad - l, pad - t),
            ch,
            font=font,
            fill=255,
            anchor="ls",
            stroke_width=stroke_hi,
            stroke_fill=255,
        )
        mask = (np.array(img, dtype=np.uint8) > 120).astype(np.uint8)
        if mask.sum() < 12:
            continue
        dist = cv2.distanceTransform(mask, cv2.DIST_L2, 3)
        nz = dist[dist > 0]
        if len(nz) > 0:
            # Persentil ke-82 * 2 mendekati diameter tengah stroke huruf secara stabil
            widths_hi.append(float(np.percentile(nz, 82)) * 2.0)

    if widths_hi:
        med_px = float(np.median(widths_hi)) / float(ss)
    else:
        med_px = max(1.6, font_size * 0.075)

    weight_mul = 0.84 if ink_weight == "thin" else (1.22 if ink_weight == "bold" else 1.0)
    calibrated = med_px * weight_mul
    # Batas wajar agar garis selalu jelas terbaca namun tidak pernah tampak seperti spidol tebal
    lo = max(1.15, font_size * 0.042)
    hi = max(3.6, font_size * 0.115)
    return float(np.clip(calibrated, lo, hi))


def clear_table_font_caches() -> None:
    _measure_font_stroke_px.cache_clear()


def _compute_column_widths(
    table: TableBlock,
    table_w: int,
    font_size: int,
) -> List[int]:
    """Hitung lebar tiap kolom secara proporsional terhadap bobot isi sel."""
    n_cols = table.num_cols
    if n_cols <= 0:
        return []
    if n_cols == 1:
        return [table_w]

    all_rows = [cells for cells, _ in table.all_rows()]
    weights: List[float] = []
    for c in range(n_cols):
        lengths = [len((r[c] if c < len(r) else "").strip()) for r in all_rows]
        non_empty = [x for x in lengths if x > 0]
        if not non_empty:
            weights.append(4.0)
            continue
        mean_len = float(np.mean(non_empty))
        p80_len = float(np.percentile(non_empty, 80))
        hdr_len = float(lengths[0]) if lengths else 4.0
        # Kurva sublinear agar kolom teks panjang lebih lega tanpa mencekik kolom pendek (mis. "Aspek")
        eff_len = max(0.55 * mean_len + 0.35 * p80_len + 0.10 * hdr_len, 4.0)
        weights.append(eff_len ** 0.56)

    min_w = int(round(max(table_w * (0.10 if n_cols >= 4 else 0.14), font_size * 2.8)))
    if min_w * n_cols > table_w * 0.85:
        min_w = max(24, int(table_w * 0.85 // n_cols))

    rem_w = max(0, table_w - min_w * n_cols)
    total_weight = sum(weights) or 1.0
    col_widths = [min_w + int(round(rem_w * (w / total_weight))) for w in weights]

    # Pastikan jumlah lebar persis sama dengan table_w
    diff = table_w - sum(col_widths)
    if diff != 0:
        widest_idx = int(np.argmax(col_widths))
        col_widths[widest_idx] = max(20, col_widths[widest_idx] + diff)

    return col_widths


def _adaptive_table_font_scale(num_cols: int) -> float:
    """Perkecil skala huruf secara proporsional di tabel multi-kolom agar muat rapi."""
    if num_cols <= 2:
        return 0.94
    if num_cols == 3:
        return 0.88
    if num_cols == 4:
        return 0.82
    return 0.76


def _estimate_pitch(regions: Sequence, fallback_idx: int = 0) -> float:
    if len(regions) >= 2:
        diffs = [
            regions[i + 1].y_baseline - regions[i].y_baseline
            for i in range(len(regions) - 1)
            if regions[i + 1].y_baseline > regions[i].y_baseline
        ]
        if diffs:
            return float(np.median(diffs))
    r = regions[min(fallback_idx, len(regions) - 1)]
    return float(max(int(round((r.y_end - r.y_start) / 0.86)), 14))


def _region_y_at(region, x: float) -> float:
    if hasattr(region, "y_at"):
        return float(region.y_at(x))
    return float(getattr(region, "y_baseline", region.y_end))


def _draw_organic_pen_stroke(
    alpha_hi: np.ndarray,
    points_1x: Sequence[Tuple[float, float]],
    base_width_px: float,
    rng: np.random.Generator,
    hi_scale: int,
    wobble_amp_px: float,
    pressure_mul: float = 1.0,
    overshoot_px: float = 2.0,
) -> None:
    """
    Gambar satu tarikan garis pulpen organik pada kanvas grayscale hi-res (`alpha_hi`, uint8)
    dengan ujung meruncing (tapered touchdown/liftoff), overshoot halus, gelombang tangan
    berfrekuensi rendah, dan variasi ketebalan/tekanan mikro.
    """
    if len(points_1x) < 2:
        return

    pts = np.asarray(points_1x, dtype=np.float64)
    # Hitung panjang kumulatif polyline
    seg_vecs = np.diff(pts, axis=0)
    seg_lens = np.hypot(seg_vecs[:, 0], seg_vecs[:, 1])
    total_len = float(seg_lens.sum())
    if total_len < 2.0:
        return

    # Tambahkan overshoot mikro alami di ujung awal & akhir seperti menarik garis di penggaris
    if overshoot_px > 0.2:
        t0 = seg_vecs[0] / max(seg_lens[0], 1e-6)
        t1 = seg_vecs[-1] / max(seg_lens[-1], 1e-6)
        ov0 = float(rng.uniform(0.3, 1.0) * overshoot_px)
        ov1 = float(rng.uniform(0.3, 1.0) * overshoot_px)
        pts = pts.copy()
        pts[0] = pts[0] - t0 * ov0
        pts[-1] = pts[-1] + t1 * ov1
        seg_vecs = np.diff(pts, axis=0)
        seg_lens = np.hypot(seg_vecs[:, 0], seg_vecs[:, 1])
        total_len = float(seg_lens.sum())

    cum_len = np.concatenate(([0.0], np.cumsum(seg_lens)))
    # Sampling padat tiap ~3.5 px (1x) agar lengkungan tangan mulus tanpa patah
    n_samples = max(12, int(round(total_len / 3.5)) + 1)
    s_grid = np.linspace(0.0, total_len, n_samples)
    xs = np.interp(s_grid, cum_len, pts[:, 0])
    ys = np.interp(s_grid, cum_len, pts[:, 1])

    # Vektor normal rata-rata garis untuk menyuntikkan hand-drift tegak lurus
    dx_all = pts[-1, 0] - pts[0, 0]
    dy_all = pts[-1, 1] - pts[0, 1]
    norm_len = max(float(np.hypot(dx_all, dy_all)), 1e-6)
    nx = -dy_all / norm_len
    ny = dx_all / norm_len

    # Gelombang tangan berfrekuensi rendah (halus seperti menggaris dengan penggaris/tangan)
    u = np.linspace(0.0, 1.0, n_samples)
    ph1 = float(rng.uniform(0.0, 2.0 * np.pi))
    ph2 = float(rng.uniform(0.0, 2.0 * np.pi))
    ph3 = float(rng.uniform(0.0, 2.0 * np.pi))
    f1 = float(rng.uniform(0.7, 1.5))
    f2 = float(rng.uniform(2.0, 3.8))
    f3 = float(rng.uniform(5.0, 9.0))
    tilt_drift = float(rng.uniform(-0.55, 0.55)) * wobble_amp_px * (u - 0.5)
    hand_wave = wobble_amp_px * (
        0.58 * np.sin(u * np.pi * f1 + ph1)
        + 0.28 * np.sin(u * np.pi * f2 + ph2)
        + 0.14 * np.sin(u * np.pi * f3 + ph3)
    ) + tilt_drift

    xs = xs + nx * hand_wave
    ys = ys + ny * hand_wave

    # Modulasi tekanan pena (ujung sedikit meruncing + riak tekanan lembut di tengah)
    taper = np.minimum(np.clip(u / 0.035, 0.48, 1.0), np.clip((1.0 - u) / 0.045, 0.45, 1.0))
    p_ph = float(rng.uniform(0.0, 2.0 * np.pi))
    p_wave = 1.0 + 0.09 * np.sin(u * np.pi * float(rng.uniform(2.5, 5.5)) + p_ph)
    pressure = np.clip(taper * p_wave * pressure_mul, 0.40, 1.15)

    # Render segmen demi segmen ke kanvas hi-res dengan variasi ketebalan & intensitas
    h_hi, w_hi = alpha_hi.shape
    xs_hi = np.round(xs * hi_scale).astype(np.int32)
    ys_hi = np.round(ys * hi_scale).astype(np.int32)

    # Gunakan buffer garis sementara lalu ambil max agar titik sambungan tidak menumpuk gelap
    stroke_buf = np.zeros((h_hi, w_hi), dtype=np.uint8)
    for k in range(n_samples - 1):
        p_mid = float(0.5 * (pressure[k] + pressure[k + 1]))
        thick = max(1, int(round(base_width_px * hi_scale * (0.86 + 0.24 * p_mid))))
        val = int(np.clip(round(235.0 * min(p_mid, 1.04)), 95, 252))
        cv2.line(
            stroke_buf,
            (int(xs_hi[k]), int(ys_hi[k])),
            (int(xs_hi[k + 1]), int(ys_hi[k + 1])),
            val,
            thickness=thick,
            lineType=cv2.LINE_AA,
        )

    np.maximum(alpha_hi, stroke_buf, out=alpha_hi)


def _wrap_cell_words(
    cell_text: str,
    col_inner_w: float,
    font: ImageFont.FreeTypeFont,
    font_path_str: str,
    font_size: int,
    style: dict,
    ink_color: Tuple[int, int, int],
    injector: VariationInjector,
    supersample: int,
    measure_word_fn,
    space_w: float,
    word_extra: float,
    w_var: float,
    word_bias: float,
) -> List[List[Tuple[float, List[dict]]]]:
    """
    Wrap isi satu sel tabel menjadi beberapa baris terukur (`List[placed_words]`)
    sesuai lebar aktual glyph (`col_inner_w`), termasuk pemecahan kata yang sangat panjang.
    """
    cleaned = (cell_text or "").strip()
    if not cleaned:
        return []

    raw_words = cleaned.split()
    lines_out: List[List[Tuple[float, List[dict]]]] = []
    placed: List[Tuple[float, List[dict]]] = []
    x_cur = 0.0
    chaos_scale = float(getattr(injector, "chaos", 1.0))

    def _push_word(word_str: str) -> None:
        nonlocal placed, x_cur
        items, word_w = measure_word_fn(
            word_str, font, font_path_str, font_size, style, ink_color, injector, supersample
        )

        # Jika satu kata tunggal lebih lebar dari lebar sel, pecah di tengah agar tidak menembus kolom
        if word_w > col_inner_w and len(word_str) > 3:
            est_chars = max(2, int(len(word_str) * (col_inner_w / max(word_w, 1.0)) * 0.90))
            parts = [word_str[i : i + est_chars] for i in range(0, len(word_str), est_chars)]
            for part in parts:
                p_items, p_w = measure_word_fn(
                    part, font, font_path_str, font_size, style, ink_color, injector, supersample
                )
                if not placed:
                    placed.append((0.0, p_items))
                    x_cur = p_w
                else:
                    jitter = injector.rng.uniform(-w_var * 0.5, w_var * 0.8) * chaos_scale
                    sp = max(space_w * word_bias * (1.0 + jitter) + word_extra * 0.7, font_size * 0.28)
                    if x_cur + sp + p_w <= col_inner_w:
                        x_cur += sp
                        placed.append((x_cur, p_items))
                        x_cur += p_w
                    else:
                        lines_out.append(placed)
                        placed = [(0.0, p_items)]
                        x_cur = p_w
            return

        if not placed:
            placed.append((0.0, items))
            x_cur = word_w
        else:
            jitter = injector.rng.uniform(-w_var * 0.5, w_var * 0.9) * chaos_scale
            sp = max(space_w * word_bias * (1.0 + jitter) + word_extra * 0.75, font_size * 0.30)
            if x_cur + sp + word_w <= col_inner_w:
                x_cur += sp
                placed.append((x_cur, items))
                x_cur += word_w
            else:
                lines_out.append(placed)
                placed = [(0.0, items)]
                x_cur = word_w

    for w in raw_words:
        _push_word(w)

    if placed:
        lines_out.append(placed)
    return lines_out


def render_table_block(
    table: TableBlock,
    all_line_regions: list,
    writable_regions: list,
    reg_idx: int,
    style: dict,
    ink_color: Tuple[int, int, int],
    injector: VariationInjector,
    base_font_size: int,
    supersample: int,
    table_border: str,
    load_font_fn,
    measure_word_fn,
    split_meta: Optional[dict] = None,
) -> Tuple[List[Tuple[object, Image.Image, int]], int]:
    """
    Render satu `TableBlock` mulai dari `writable_regions[reg_idx]`.
    Mengembalikan `(rendered_items, next_reg_idx)` yang langsung kompatibel dengan `composer.py`.
    """
    n_cols = table.num_cols
    all_rows = table.all_rows()
    if split_meta is not None:
        split_meta["fitted_rows_count"] = 0
        split_meta["total_rows_count"] = len(all_rows)
    if n_cols == 0 or not all_rows or reg_idx >= len(writable_regions):
        return [], reg_idx

    border_mode = table_border if table_border in VALID_TABLE_BORDERS else "grid"
    first_reg = writable_regions[reg_idx]
    pitch = _estimate_pitch(writable_regions, reg_idx)

    # Pengaman headroom tepi atas kertas: jika tabel dimulai tepat di baris paling atas (tanpa prev_region)
    # dan garis batas atas (y_baseline - pitch) keluar dari atas kertas (<8px), geser 1 baris ke bawah
    # agar batas atas kotak tabel tertutup penuh & tinggi sel baris pertama tetap normal.
    abs_first_probe = getattr(first_reg, "index", 0)
    has_prev_probe = bool(
        all_line_regions and abs_first_probe > 0 and any(getattr(c, "index", -1) == abs_first_probe - 1 for c in all_line_regions)
    )
    if (
        not has_prev_probe
        and (_region_y_at(first_reg, float(first_reg.x_start)) - pitch) < 8.0
        and reg_idx + 1 < len(writable_regions)
    ):
        reg_idx += 1
        first_reg = writable_regions[reg_idx]
        pitch = _estimate_pitch(writable_regions, reg_idx)

    table_x0 = int(first_reg.x_start)
    table_x1 = int(first_reg.x_end)
    table_w = max(table_x1 - table_x0, 60)
    font_path_str = str(resolve_font_path(style))
    cell_scale = _adaptive_table_font_scale(n_cols)
    cell_font_size = max(10, int(round(base_font_size * cell_scale)))
    cell_font = load_font_fn(font_path_str, cell_font_size)

    layout = style["layout"]
    var_params = style.get("variation", {})
    raw_space = cell_font.getlength(" ") if hasattr(cell_font, "getlength") else cell_font_size * 0.40
    space_w = max(raw_space, cell_font_size * 0.32)
    word_extra = layout.get("word_spacing_extra", 4)
    w_var = float(var_params.get("word_spacing_variation", 0.10))
    word_bias = injector.session.word_space_bias if hasattr(injector, "session") else 1.0

    col_widths = _compute_column_widths(table, table_w, cell_font_size)
    col_xs = [0]
    for cw in col_widths:
        col_xs.append(col_xs[-1] + cw)

    cell_pad_x = max(int(round(pitch * (0.18 if n_cols >= 4 else 0.24))), 6)

    # Ukur & tempatkan baris tabel yang muat di sisa LineRegion halaman ini
    fitted_rows = []
    cur_reg = reg_idx
    avail_total = len(writable_regions)

    for row_cells, is_header in all_rows:
        if cur_reg >= avail_total:
            break

        wrapped_cols = []
        max_lines_in_row = 1
        for c in range(n_cols):
            c_text = row_cells[c] if c < len(row_cells) else ""
            inner_w = max(col_widths[c] - cell_pad_x * 2, cell_font_size * 1.8)
            cell_lines = _wrap_cell_words(
                cell_text=c_text,
                col_inner_w=inner_w,
                font=cell_font,
                font_path_str=font_path_str,
                font_size=cell_font_size,
                style=style,
                ink_color=ink_color,
                injector=injector,
                supersample=supersample,
                measure_word_fn=measure_word_fn,
                space_w=space_w,
                word_extra=word_extra,
                w_var=w_var,
                word_bias=word_bias,
            )
            wrapped_cols.append(cell_lines)
            if len(cell_lines) > max_lines_in_row:
                max_lines_in_row = len(cell_lines)

        # Jangan memotong satu baris tabel di tengah-tengah jika baris tersisa tidak cukup
        if cur_reg + max_lines_in_row > avail_total:
            if fitted_rows:
                break
            # Bila masih ada konten sebelum tabel dan hanya muat <=1 baris header kosong, geser seluruh tabel
            if is_header and cur_reg > 0 and len(all_rows) >= 2 and cur_reg + max_lines_in_row >= avail_total:
                break
            max_lines_in_row = max(1, avail_total - cur_reg)
            wrapped_cols = [cl[:max_lines_in_row] for cl in wrapped_cols]

        fitted_rows.append({
            "start_reg": cur_reg,
            "height_lines": max_lines_in_row,
            "is_header": is_header,
            "cols": wrapped_cols,
        })
        cur_reg += max_lines_in_row

    # Aturan anti-header yatim: bila tabel punya header + baris isi dan sisa halaman ini
    # HANYA muat baris header saja (0 baris isi), geser seluruh tabel ke halaman berikutnya.
    if (
        len(fitted_rows) == 1
        and fitted_rows[0].get("is_header")
        and len(all_rows) >= 2
        and reg_idx > 0
    ):
        fitted_rows = []
        cur_reg = reg_idx

    if split_meta is not None:
        split_meta["fitted_rows_count"] = len(fitted_rows)

    if not fitted_rows:
        return [], reg_idx

    last_row = fitted_rows[-1]
    end_reg_inclusive = last_row["start_reg"] + last_row["height_lines"] - 1
    used_regions = writable_regions[reg_idx : end_reg_inclusive + 1]

    # Tentukan fungsi y batas atas tabel (garis tepat di atas baris pertama tabel)
    abs_first_idx = getattr(first_reg, "index", 0)
    prev_region = None
    if all_line_regions and abs_first_idx > 0:
        for cand in all_line_regions:
            if getattr(cand, "index", -1) == abs_first_idx - 1:
                prev_region = cand
                break

    def _top_border_y(global_x: float) -> float:
        if prev_region is not None:
            return max(6.0, _region_y_at(prev_region, global_x))
        return max(6.0, _region_y_at(first_reg, global_x) - pitch)

    # Tentukan batas kanvas Y keseluruhan tabel dengan margin aman atas & bawah
    sample_xs = np.linspace(float(table_x0), float(table_x1), 16)
    top_ys = [_top_border_y(float(x)) for x in sample_xs]
    bot_reg = writable_regions[end_reg_inclusive]
    bot_ys = [_region_y_at(bot_reg, float(x)) for x in sample_xs]

    pad_top = max(int(round(pitch * 0.9)), 24)
    pad_bot = max(int(round(pitch * 0.9)), 24)
    pad_side = 14
    canvas_top_y = int(round(min(top_ys))) - pad_top
    canvas_bot_y = int(round(max(bot_ys))) + pad_bot
    canvas_h = max(canvas_bot_y - canvas_top_y, 60)
    canvas_w = table_w + pad_side * 2

    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))

    # ── 1. Gambar Garis Tabel Organik (mengikuti font & style aktif) ─────────
    if border_mode != "none":
        eff_ss = max(2, min(int(supersample), 3))
        ink_w_mode = getattr(injector, "ink_weight", "normal")
        stroke_px = _measure_font_stroke_px(font_path_str, cell_font_size, ink_w_mode)
        style_int = _style_intensity(style)
        chaos_val = float(getattr(injector, "chaos", 1.0))
        # Goyangan halus (seperti menggaris dengan penggaris + sentuhan karakter style)
        wobble_px = float(np.clip(0.32 + 0.58 * style_int * chaos_val, 0.25, 1.85))
        overshoot_px = float(np.clip(1.4 + 1.5 * style_int * chaos_val, 1.0, 4.2))

        alpha_hi = np.zeros((canvas_h * eff_ss, canvas_w * eff_ss), dtype=np.uint8)
        line_rng = np.random.default_rng(int(injector.rng.integers(0, 1 << 31)))

        def _h_curve_points(y_fn) -> List[Tuple[float, float]]:
            xs_s = np.linspace(float(table_x0), float(table_x1), 24)
            return [(float(x - table_x0 + pad_side), float(y_fn(float(x)) - canvas_top_y)) for x in xs_s]

        # Garis horizontal atas (hanya mode grid)
        if border_mode == "grid":
            _draw_organic_pen_stroke(
                alpha_hi,
                _h_curve_points(_top_border_y),
                base_width_px=stroke_px,
                rng=line_rng,
                hi_scale=eff_ss,
                wobble_amp_px=wobble_px,
                pressure_mul=0.96,
                overshoot_px=overshoot_px,
            )

        # Garis horizontal bawah tiap baris tabel
        for r_idx, row_info in enumerate(fitted_rows):
            row_bot_reg = writable_regions[row_info["start_reg"] + row_info["height_lines"] - 1]
            is_last_row = r_idx == len(fitted_rows) - 1
            is_hdr = row_info["is_header"]

            if border_mode == "minimal" and not is_hdr and not is_last_row:
                continue

            pts_h = _h_curve_points(lambda gx, reg=row_bot_reg: _region_y_at(reg, gx))
            # Header bawah dibuat sedikit lebih mantap
            w_mul = 1.14 if is_hdr else 0.96
            p_mul = 1.04 if is_hdr else 0.94
            _draw_organic_pen_stroke(
                alpha_hi,
                pts_h,
                base_width_px=stroke_px * w_mul,
                rng=line_rng,
                hi_scale=eff_ss,
                wobble_amp_px=wobble_px,
                pressure_mul=p_mul,
                overshoot_px=overshoot_px,
            )

        # Garis vertikal (batas kiri/kanan pada grid, pemisah antar kolom pada grid & minimal)
        v_indices = range(n_cols + 1) if border_mode == "grid" else range(1, n_cols)
        for c_i in v_indices:
            local_x = float(col_xs[c_i] + pad_side)
            global_x = float(table_x0 + col_xs[c_i])
            # Sampling Y di sepanjang baris-baris yang dilalui
            v_pts: List[Tuple[float, float]] = [(local_x, float(_top_border_y(global_x) - canvas_top_y))]
            for reg_u in used_regions:
                v_pts.append((local_x, float(_region_y_at(reg_u, global_x) - canvas_top_y)))

            is_outer = c_i == 0 or c_i == n_cols
            _draw_organic_pen_stroke(
                alpha_hi,
                v_pts,
                base_width_px=stroke_px * (1.02 if is_outer else 0.95),
                rng=line_rng,
                hi_scale=eff_ss,
                wobble_amp_px=wobble_px * 0.92,
                pressure_mul=0.98 if is_outer else 0.92,
                overshoot_px=overshoot_px,
            )

        # Downsample 3x -> 1x (INTER_AREA) lalu beri serat tinta `_GRAIN_TILE` + warna tinta
        alpha_1x = cv2.resize(alpha_hi, (canvas_w, canvas_h), interpolation=cv2.INTER_AREA).astype(np.float32)

        # Terapkan tekstur serat kertas yang sama dengan huruf (di-tile jika kanvas > 512)
        roughness = float(var_params.get("roughness", 0.24))
        grain_amp = float(min(0.09, roughness * 0.16))
        gh, gw = _GRAIN_TILE.shape
        ox = int(line_rng.integers(0, gw))
        oy = int(line_rng.integers(0, gh))
        ys_t = (np.arange(canvas_h) + oy) % gh
        xs_t = (np.arange(canvas_w) + ox) % gw
        grain_patch = 1.0 - _GRAIN_TILE[np.ix_(ys_t, xs_t)] * np.float32(grain_amp)

        op_lo, op_hi = var_params.get("ink_opacity_range", [0.82, 0.98])
        line_opacity = float(np.clip(0.5 * (op_lo + op_hi) * 0.94, 0.72, 0.96))

        lines_rgba = np.empty((canvas_h, canvas_w, 4), dtype=np.uint8)
        lines_rgba[:, :, 0] = ink_color[0]
        lines_rgba[:, :, 1] = ink_color[1]
        lines_rgba[:, :, 2] = ink_color[2]
        lines_rgba[:, :, 3] = np.clip(alpha_1x * grain_patch * line_opacity, 0.0, 255.0).astype(np.uint8)
        canvas.alpha_composite(Image.fromarray(lines_rgba, "RGBA"), dest=(0, 0))

    # ── 2. Tempelkan Semua Glyph Sel Mengikuti Kurva Tiap LineRegion ─────────
    slope_span = max(cell_font_size * 1.4, 16.0)
    # Angkat sedikit (~7% pitch) agar descender ('g','j','p','q','y') bersih dari garis batas bawah
    baseline_lift = max(pitch * 0.075, 1.5)

    for row_info in fitted_rows:
        row_start_reg = row_info["start_reg"]
        is_header = row_info["is_header"]

        for c_idx, cell_lines in enumerate(row_info["cols"]):
            col_left_local = col_xs[c_idx] + pad_side + cell_pad_x
            col_right_limit_local = col_xs[c_idx + 1] + pad_side - max(cell_pad_x // 2, 3)

            for sub_line_i, placed_words in enumerate(cell_lines):
                target_reg_i = row_start_reg + sub_line_i
                if target_reg_i >= len(writable_regions):
                    break
                reg = writable_regions[target_reg_i]

                for word_x, items in placed_words:
                    for it in items:
                        var: CharVariation = it["var"]
                        char_local_x = col_left_local + word_x + it["rel_x"]
                        global_x = table_x0 - pad_side + char_local_x + it["ink_w"] * 0.5 + var.x_offset_px

                        y_base_global = _region_y_at(reg, global_x)
                        local_slope = (
                            reg.slope_deg_at(global_x, span=slope_span)
                            if hasattr(reg, "slope_deg_at")
                            else 0.0
                        )

                        # Sedikit penegasan tinta alami untuk teks header tabel
                        need_rerender = abs(local_slope) > 0.8 or is_header
                        if need_rerender:
                            hdr_gamma = max(0.70, var.alpha_gamma - 0.12) if is_header else var.alpha_gamma
                            hdr_op = min(1.0, var.ink_opacity * 1.06) if is_header else var.ink_opacity
                            var_adj = replace(
                                var,
                                rotation_deg=var.rotation_deg + (local_slope if abs(local_slope) > 0.8 else 0.0),
                                alpha_gamma=hdr_gamma,
                                ink_opacity=hdr_op,
                            )
                            char_img = apply_variation_to_image(
                                it["char_img_raw"],
                                var_adj,
                                ink_color,
                                hi_scale=it.get("eff_ss", 1),
                            )
                            alpha_col = np.any(np.array(char_img, dtype=np.uint8)[:, :, 3] > 24, axis=0)
                            ink_cols = np.where(alpha_col)[0]
                            ink_left = int(ink_cols[0]) if len(ink_cols) > 0 else it["ink_left"]
                        else:
                            char_img = it["char_img"]
                            ink_left = it["ink_left"]

                        paste_x = int(round(char_local_x + var.x_offset_px - ink_left))
                        y_base_canvas = y_base_global - canvas_top_y - baseline_lift
                        cell_dy_raw = var.baseline_shift_px * 0.85 + it.get("word_dy", 0.0) * 0.75
                        cell_dy = (
                            injector.clamp_total_vertical_offset(cell_dy_raw, line_h=pitch, scale=0.78)
                            if (injector is not None and hasattr(injector, "clamp_total_vertical_offset"))
                            else cell_dy_raw
                        )
                        paste_y = int(round(
                            y_base_canvas - char_img.height / 2.0
                            + cell_dy
                        ))

                        if paste_x >= col_right_limit_local or paste_x >= canvas_w:
                            continue

                        paste_y = max(0, min(paste_y, max(0, canvas_h - char_img.height)))
                        # Crop kanan bila ujung huruf sangat sedikit menyentuh batas kolom
                        max_draw_w = min(char_img.width, int(col_right_limit_local - paste_x))
                        if max_draw_w <= 0:
                            continue
                        if paste_x < 0:
                            crop_l = -paste_x
                            if crop_l < max_draw_w:
                                canvas.alpha_composite(
                                    char_img,
                                    dest=(0, paste_y),
                                    source=(crop_l, 0, max_draw_w, char_img.height),
                                )
                        elif max_draw_w < char_img.width:
                            canvas.alpha_composite(
                                char_img,
                                dest=(paste_x, paste_y),
                                source=(0, 0, max_draw_w, char_img.height),
                            )
                        else:
                            canvas.alpha_composite(char_img, dest=(paste_x, paste_y))

    # Buat anchor region ringan dengan x_start disesuaikan pad_side agar sejajar 100% di composer
    anchor = replace(first_reg, x_start=table_x0 - pad_side, x_end=table_x1 + pad_side)
    setattr(anchor, "lines_span", max(1, cur_reg - reg_idx))
    return [(anchor, canvas, canvas_top_y)], cur_reg
