"""
tipex_renderer.py
-----------------
Renderer pita koreksi kertas (Tipe-X kertas) realistis di atas permukaan kertas
SEBELUM lapisan tinta tulisan tangan ditempelkan, sehingga:
  1. Garis buku di bawah pita Tipe-X tertutup rapi layaknya pita koreksi asli.
  2. Teks tulisan tangan (mis. "ayam") tetap tampil jelas DI ATAS pita Tipe-X.
  3. Seluruh komposisi (kertas + Tipe-X + tinta) ikut diproses bersama oleh tab Filter
     agar pencahayaan, warna, dan nuansa menyatu alami.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Sequence, Tuple, Union

import cv2
import numpy as np
from PIL import Image


TipexStroke = Tuple[float, float, float, float, float]  # (x0, y0, x1, y1, width_ratio)
_MAX_STROKES = 120


def normalize_tipex_strokes(raw: Any) -> Tuple[TipexStroke, ...]:
    """Validasi & normalisasi daftar coretan Tipe-X menjadi tuple hashable."""
    if raw is None or raw == "" or raw == "[]":
        return ()
    items = raw
    if isinstance(raw, (str, bytes)):
        try:
            items = json.loads(raw)
        except Exception:
            return ()
    if not isinstance(items, (list, tuple)):
        return ()

    out: list[TipexStroke] = []
    for entry in items[:_MAX_STROKES]:
        try:
            if isinstance(entry, dict):
                x0 = float(entry.get("x0", 0.0))
                y0 = float(entry.get("y0", 0.0))
                x1 = float(entry.get("x1", 0.0))
                y1 = float(entry.get("y1", 0.0))
                w = float(entry.get("w", entry.get("width_ratio", 0.022)))
            elif isinstance(entry, (list, tuple)) and len(entry) >= 4:
                x0, y0, x1, y1 = float(entry[0]), float(entry[1]), float(entry[2]), float(entry[3])
                w = float(entry[4]) if len(entry) >= 5 else 0.022
            else:
                continue
        except (TypeError, ValueError):
            continue

        if not all(math.isfinite(v) for v in (x0, y0, x1, y1, w)):
            continue
        x0 = max(0.0, min(1.0, x0))
        y0 = max(0.0, min(1.0, y0))
        x1 = max(0.0, min(1.0, x1))
        y1 = max(0.0, min(1.0, y1))
        w = max(0.008, min(0.085, w))
        if math.hypot(x1 - x0, y1 - y0) < 0.003:
            continue
        out.append((round(x0, 5), round(y0, 5), round(x1, 5), round(y1, 5), round(w, 5)))
    return tuple(out)


def _soft_highlight_rolloff(arr: np.ndarray, knee: float = 222.0, ceil: float = 247.0) -> np.ndarray:
    """Kompres highlight secara mulus ala kurva film agar pita Tipe-X tidak pernah datar/clipping 255."""
    over = np.maximum(arr - knee, 0.0)
    span = max(ceil - knee, 1.0)
    compressed = knee + span * (1.0 - np.exp(-over / span))
    return np.where(arr > knee, compressed, arr)


def _estimate_paper_lighting_2d(rgb: np.ndarray) -> np.ndarray:
    """
    Estimasi medan pencahayaan & warna kertas 2D yang halus (menutup garis buku tipis,
    tetapi mempertahankan lengkung bayangan & vignette foto asli sepanjang lebar halaman).
    """
    h, w = rgb.shape[:2]
    scale = min(420.0 / max(h, w), 1.0)
    sw = max(24, int(round(w * scale)))
    sh = max(24, int(round(h * scale)))
    small = cv2.resize(rgb, (sw, sh), interpolation=cv2.INTER_AREA).astype(np.float32)
    # Closing/dilation kecil mengangkat garis buku gelap agar warna pita tidak tertarik abu-abu garis
    k = max(int(round(min(sw, sh) * 0.014)) | 1, 5)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    closed = cv2.morphologyEx(small, cv2.MORPH_CLOSE, kernel)
    sigma = max(min(sw, sh) * 0.032, 5.5)
    smooth = cv2.GaussianBlur(closed, (0, 0), sigmaX=sigma, sigmaY=sigma)
    return cv2.resize(smooth, (w, h), interpolation=cv2.INTER_CUBIC).astype(np.float32)


def _stroke_seed(stroke: TipexStroke, idx: int) -> int:
    payload = f"{idx}:{stroke[0]:.4f}:{stroke[1]:.4f}:{stroke[2]:.4f}:{stroke[3]:.4f}:{stroke[4]:.4f}"
    return int.from_bytes(hashlib.blake2b(payload.encode("ascii"), digest_size=4).digest(), "little")


def apply_tipex_to_paper(
    paper_img: Union[Image.Image, np.ndarray],
    strokes: Sequence[TipexStroke],
) -> Union[Image.Image, np.ndarray]:
    """
    Gambar seluruh strip Tipe-X kertas lurus (anti-getar) di atas permukaan kertas
    mengikuti pencahayaan 2D foto asli agar menyatu natural baik sebelum maupun sesudah Filter.
    Selalu bekerja pada salinan baru (tidak memutasi cache kertas asli).
    """
    if not strokes:
        return paper_img

    if isinstance(paper_img, Image.Image):
        rgb = np.array(paper_img.convert("RGB"), dtype=np.float32)
    else:
        rgb = cv2.cvtColor(paper_img, cv2.COLOR_BGR2RGB).astype(np.float32)

    h, w = rgb.shape[:2]
    if h < 16 or w < 16:
        return paper_img

    # Medan pencahayaan 2D kertas asli (dihitung sekali dari kertas mentah sebelum ada Tipe-X)
    paper_bg_2d = _estimate_paper_lighting_2d(rgb)

    # Kumpulkan geometri semua stroke valid + bounding box gabungan (union ROI)
    # agar seluruh Tipe-X yang saling menimpa dirender sebagai 1 lapisan seragam:
    # warna identik 100%, nol penebalan/pencerahan ganda di area tumpang-tindih, nol garis sambungan.
    valid_strokes = []
    ux0, uy0, ux1, uy1 = w, h, 0, 0
    for idx, st in enumerate(strokes):
        x0n, y0n, x1n, y1n, w_ratio = st
        px0, py0 = x0n * w, y0n * h
        px1, py1 = x1n * w, y1n * h
        dx = px1 - px0
        dy = py1 - py0
        length = math.hypot(dx, dy)
        if length < 3.0:
            continue
        thick = float(np.clip(w_ratio * h, max(8.0, h * 0.008), h * 0.09))
        half_t = thick * 0.5
        pad = int(math.ceil(half_t + 8.0))
        bx0 = max(0, int(math.floor(min(px0, px1))) - pad)
        by0 = max(0, int(math.floor(min(py0, py1))) - pad)
        bx1 = min(w, int(math.ceil(max(px0, px1))) + pad + 1)
        by1 = min(h, int(math.ceil(max(py0, py1))) + pad + 1)
        if bx1 - bx0 <= 2 or by1 - by0 <= 2:
            continue
        valid_strokes.append((idx, st, px0, py0, dx / length, dy / length, length, thick, half_t, bx0, by0, bx1, by1))
        ux0 = min(ux0, bx0)
        uy0 = min(uy0, by0)
        ux1 = max(ux1, bx1)
        uy1 = max(uy1, by1)

    if not valid_strokes:
        return paper_img

    uw, uh = ux1 - ux0, uy1 - uy0
    union_mask = np.zeros((uh, uw), dtype=np.float32)
    union_shadow = np.zeros((uh, uw), dtype=np.float32)

    for idx, st, px0, py0, ux, uy, length, thick, half_t, bx0, by0, bx1, by1 in valid_strokes:
        nx, ny = -uy, ux  # vektor tegak lurus pita

        # Grid koordinat lokal terhadap titik awal strip
        yy, xx = np.mgrid[by0:by1, bx0:bx1].astype(np.float32)
        rx = xx - px0
        ry = yy - py0
        s = rx * ux + ry * uy
        d = rx * nx + ry * ny

        rng = np.random.default_rng(_stroke_seed(st, idx))

        # Ujung awal & akhir berbentuk potongan rata (chisel-cut) dengan micro-peel sangat halus (~0.3px)
        # sementara sisi panjang atas & bawah dijamin 100% lurus mulus (anti-getar)
        d_bins = max(8, int(round(thick)))
        peel_s0 = cv2.GaussianBlur(
            rng.uniform(-0.35, 0.35, size=(1, d_bins)).astype(np.float32), (1, 3), 0.8
        ).ravel()
        peel_s1 = cv2.GaussianBlur(
            rng.uniform(-0.35, 0.35, size=(1, d_bins)).astype(np.float32), (1, 3), 0.8
        ).ravel()
        d_idx = np.clip(((d + half_t) / max(thick, 1.0) * (d_bins - 1)).astype(np.int32), 0, d_bins - 1)
        s0_edge = peel_s0[d_idx]
        s1_edge = length + peel_s1[d_idx]

        # Signed distance anti-aliased (feather lembut ~1.2px di tepi pita)
        aa_long = np.clip((np.minimum(s - s0_edge, s1_edge - s) + 0.65) / 1.25, 0.0, 1.0)
        aa_lat = np.clip(((half_t - np.abs(d)) + 0.65) / 1.25, 0.0, 1.0)
        tape_mask = aa_long * aa_lat

        # Proyeksi bayangan elevasi tipis (hanya akan dipakai di bagian luar union_mask)
        rx_sh = (xx - 0.8) - px0
        ry_sh = (yy - 1.2) - py0
        s_sh = rx_sh * ux + ry_sh * uy
        d_sh = rx_sh * nx + ry_sh * ny
        sh_long = np.clip((np.minimum(s_sh, length - s_sh) + 1.8) / 3.4, 0.0, 1.0)
        sh_lat = np.clip(((half_t + 1.6) - np.abs(d_sh)) / 3.4, 0.0, 1.0)
        shadow_raw = np.clip(sh_long * sh_lat, 0.0, 1.0).astype(np.float32)

        ly0, ly1 = by0 - uy0, by1 - uy0
        lx0, lx1 = bx0 - ux0, bx1 - ux0
        np.maximum(union_mask[ly0:ly1, lx0:lx1], tape_mask, out=union_mask[ly0:ly1, lx0:lx1])
        np.maximum(union_shadow[ly0:ly1, lx0:lx1], shadow_raw, out=union_shadow[ly0:ly1, lx0:lx1])

    # 1. Bayangan elevasi HANYA di sisi luar siluet gabungan (nol garis bayangan di area timpa-menimpa)
    shadow_ext = np.clip(union_shadow * (1.0 - union_mask), 0.0, 1.0).astype(np.float32)
    shadow_alpha = cv2.GaussianBlur(shadow_ext, (5, 5), 1.3) * 0.042

    region = rgb[uy0:uy1, ux0:ux1]
    if float(shadow_alpha.max()) > 0.002:
        region = region * (1.0 - shadow_alpha[:, :, None])

    # 2. Satu permukaan warna pita Tipe-X seragam mengikuti pencahayaan 2D kertas asli
    local_bg = paper_bg_2d[uy0:uy1, ux0:ux1]
    local_luma = np.mean(local_bg, axis=2, keepdims=True)
    neutral_lit = 0.52 * local_luma + 0.48 * local_bg
    tape_col = _soft_highlight_rolloff(neutral_lit * 1.105 + 4.0, knee=220.0, ceil=246.0)

    # Tekstur serat kertas matte seragam + bevel super tipis hanya di batas luar gabungan
    grain_seed = int.from_bytes(hashlib.blake2b(f"tipex:{w}x{h}".encode("ascii"), digest_size=4).digest(), "little")
    rng_u = np.random.default_rng(grain_seed)
    grain = rng_u.normal(0.0, 1.35, size=(uh, uw, 1)).astype(np.float32)
    grain = cv2.GaussianBlur(grain, (3, 3), 0.7)[:, :, None]
    eroded = cv2.erode(union_mask, np.ones((3, 3), np.float32), iterations=1)
    outer_bevel = np.clip(union_mask - eroded, 0.0, 1.0)[:, :, None]
    tape_col = np.clip(tape_col + grain - outer_bevel * 1.5, 0.0, 250.0)

    # Komposisi tunggal (opacity seragam 0.96 di seluruh strip tunggal maupun area tumpang-tindih)
    alpha = (union_mask * 0.96)[:, :, None]
    rgb[uy0:uy1, ux0:ux1] = region * (1.0 - alpha) + tape_col * alpha

    return Image.fromarray(np.clip(rgb, 0.0, 255.0).astype(np.uint8), mode="RGB")

