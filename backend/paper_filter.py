"""
paper_filter.py
---------------
Filter pencahayaan, nuansa kertas, serta penyesuaian manual (opacity, kontras,
cahaya, bayangan, saturasi) beresolusi HD tanpa mengubah atau membocorkan
state cache kertas asli.
"""

from __future__ import annotations
import math
import cv2
import numpy as np
from PIL import Image
from typing import Optional, Union

VALID_FILTERS = ("none", "scan", "bright", "warm", "cool", "contrast")


def _safe_unit(val: float, lo: float, hi: float, default: float = 0.0) -> float:
    """Pastikan angka parameter valid (finite) dan berada dalam batas aman."""
    try:
        f = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return float(max(lo, min(hi, f)))


def _smooth_illumination(img_bgr: np.ndarray) -> np.ndarray:
    """Estimasi medan pencahayaan/bayangan halus pada skala rendah agar cepat & mulus."""
    h, w = img_bgr.shape[:2]
    scale = min(360.0 / max(h, w), 1.0)
    sw = max(16, int(round(w * scale)))
    sh = max(16, int(round(h * scale)))
    small = cv2.resize(img_bgr, (sw, sh), interpolation=cv2.INTER_AREA).astype(np.float32)
    sigma = max(min(sw, sh) * 0.08, 10.0)
    bg_small = cv2.GaussianBlur(small, (0, 0), sigmaX=sigma, sigmaY=sigma)
    k = max(int(min(sw, sh) * 0.03) | 1, 5)
    bg_small = cv2.dilate(bg_small, np.ones((k, k), np.uint8))
    bg_small = cv2.GaussianBlur(bg_small, (0, 0), sigmaX=sigma * 0.65, sigmaY=sigma * 0.65)
    return cv2.resize(bg_small, (w, h), interpolation=cv2.INTER_CUBIC)


def _soft_shoulder(arr: np.ndarray, knee: float = 226.0, ceil: float = 251.0) -> np.ndarray:
    """Rolloff highlight lembut ala kurva kamera agar kertas terang & Tipe-X tidak clipping datar 255."""
    over = np.maximum(arr - knee, 0.0)
    span = max(ceil - knee, 1.0)
    compressed = knee + span * (1.0 - np.exp(-over / span))
    return np.where(arr > knee, compressed, arr)


def _ink_preserving_equalize(
    img_f: np.ndarray,
    bg_luma: np.ndarray,
    target_white: float = 236.0,
    max_gain: float = 1.48,
    ink_gain_floor: float = 0.28,
) -> np.ndarray:
    """
    Ratakan pencahayaan kertas berdasarkan medan cahaya kertas asli,
    sambil menjaga ketebalan & kepekatan tinta gelap (tidak ikut pudar/menipis saat bayangan diangkat).
    """
    raw_gain = np.clip(target_white / np.maximum(bg_luma, 42.0), 0.90, max_gain)
    pix_luma = np.mean(img_f, axis=2, keepdims=True) / 255.0
    # Berat 0.0 pada inti tinta gelap, naik mulus ke 1.0 pada kertas & pita Tipe-X
    tone_w = np.clip((pix_luma - 0.14) / 0.42, 0.0, 1.0)
    eff_gain = 1.0 + (raw_gain - 1.0) * (ink_gain_floor + (1.0 - ink_gain_floor) * tone_w)
    return img_f * eff_gain


def _apply_preset_bgr(
    img_bgr: np.ndarray,
    filter_name: str,
    ref_bgr: Optional[np.ndarray] = None,
) -> np.ndarray:
    """Terapkan preset filter fotografis secara penuh (100%) pada salinan baru array BGR."""
    if filter_name == "none" or filter_name not in VALID_FILTERS:
        return img_bgr.copy()

    img_f = img_bgr.astype(np.float32)
    illum_src = ref_bgr if (ref_bgr is not None and ref_bgr.shape[:2] == img_bgr.shape[:2]) else img_bgr

    if filter_name == "scan":
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
        ref_gray = cv2.cvtColor(illum_src, cv2.COLOR_BGR2GRAY).astype(np.float32)
        bg = _smooth_illumination(ref_gray)
        norm = ((gray + 14.0) / np.maximum(bg + 14.0, 32.0)) * 246.0
        norm = np.clip(norm, 0.0, 255.0)

        blur_s = cv2.GaussianBlur(norm, (0, 0), 0.95)
        sharp = np.clip(norm + 0.22 * (norm - blur_s), 0.0, 255.0)

        white_pt = max(float(np.percentile(sharp, 85)) * 0.96, 188.0)
        black_pt = min(max(float(np.percentile(sharp, 1.5)), 48.0), white_pt - 55.0)
        t = np.clip((sharp - black_pt) / max(white_pt - black_pt, 1.0), 0.0, 1.0)
        mapped = np.clip((t ** 1.55) * 255.0, 0.0, 255.0).astype(np.uint8)
        return cv2.cvtColor(mapped, cv2.COLOR_GRAY2BGR)

    if filter_name == "bright":
        # Estimasi cahaya dari kertas asli (nol halo gelap di sekeliling Tipe-X/teks)
        bg = _smooth_illumination(illum_src)
        bg_luma = np.mean(bg, axis=2, keepdims=True)
        eq = _ink_preserving_equalize(img_f, bg_luma, target_white=237.0, max_gain=1.50, ink_gain_floor=0.26)
        blended = eq * 0.84 + img_f * 0.16
        # Kurva highlight fotografis: kertas jadi putih cerah bersih, Tipe-X tetap punya serat matte (tidak flat 255), tinta tetap pekat
        out = _soft_shoulder(blended, knee=226.0, ceil=250.0)
        return np.clip(out, 0.0, 255.0).astype(np.uint8)

    if filter_name == "warm":
        bg = _smooth_illumination(illum_src)
        bg_luma = np.mean(bg, axis=2, keepdims=True)
        eq = _ink_preserving_equalize(img_f, bg_luma, target_white=234.0, max_gain=1.38, ink_gain_floor=0.32)
        base = img_f * 0.52 + eq * 0.48
        # Pewarnaan multiplikatif + lift krem berbobok highlight agar tinta gelap tetap pekat (tidak berkabut merah)
        hw = np.clip(np.mean(base, axis=2, keepdims=True) / 255.0, 0.0, 1.0) ** 1.25
        out = np.empty_like(base)
        out[:, :, 0] = base[:, :, 0] * 0.78 - 4.0 * hw[:, :, 0]
        out[:, :, 1] = base[:, :, 1] * 0.99 + 6.0 * hw[:, :, 0]
        out[:, :, 2] = base[:, :, 2] * 1.07 + 13.0 * hw[:, :, 0]
        out = _soft_shoulder(out, knee=228.0, ceil=251.0)
        return np.clip(out, 0.0, 255.0).astype(np.uint8)

    if filter_name == "cool":
        bg = _smooth_illumination(illum_src)
        bg_luma = np.mean(bg, axis=2, keepdims=True)
        eq = _ink_preserving_equalize(img_f, bg_luma, target_white=236.0, max_gain=1.40, ink_gain_floor=0.32)
        base = img_f * 0.44 + eq * 0.56
        hw = np.clip(np.mean(base, axis=2, keepdims=True) / 255.0, 0.0, 1.0) ** 1.25
        out = np.empty_like(base)
        out[:, :, 0] = base[:, :, 0] * 1.07 + 12.0 * hw[:, :, 0]
        out[:, :, 1] = base[:, :, 1] * 1.01 + 4.0 * hw[:, :, 0]
        out[:, :, 2] = base[:, :, 2] * 0.89 - 5.0 * hw[:, :, 0]
        out = _soft_shoulder(out, knee=228.0, ceil=251.0)
        return np.clip(out, 0.0, 255.0).astype(np.uint8)

    if filter_name == "contrast":
        lab = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=1.5, tileGridSize=(8, 8))
        l_eq = clahe.apply(l_ch)
        l_mix = cv2.addWeighted(l_ch, 0.50, l_eq, 0.50, 0)
        merged = cv2.cvtColor(cv2.merge((l_mix, a_ch, b_ch)), cv2.COLOR_LAB2BGR).astype(np.float32)
        blur = cv2.GaussianBlur(merged, (0, 0), 1.05)
        sharp = _soft_shoulder(merged + 0.18 * (merged - blur), knee=230.0, ceil=252.0)
        return np.clip(sharp, 0.0, 255.0).astype(np.uint8)

    return img_bgr.copy()


def _apply_tone_adjustments(
    bgr: np.ndarray,
    contrast: float = 0.0,
    brightness: float = 0.0,
    shadows: float = 0.0,
    saturation: float = 0.0,
) -> np.ndarray:
    """
    Terapkan penyesuaian kontras, cahaya, bayangan, & saturasi di ruang float32
    secara non-destruktif agar semua kombinasi saling tercampur bersih tanpa clipping dini.
    """
    c = _safe_unit(contrast, -1.0, 1.0, 0.0)
    b = _safe_unit(brightness, -1.0, 1.0, 0.0)
    sh = _safe_unit(shadows, -1.0, 1.0, 0.0)
    sat = _safe_unit(saturation, -1.0, 1.0, 0.0)

    if abs(c) < 1e-4 and abs(b) < 1e-4 and abs(sh) < 1e-4 and abs(sat) < 1e-4:
        return bgr

    work = bgr.astype(np.float32)

    # 1. Bayangan (-1.0 .. +1.0): angkat atau gelapkan area gelap tanpa membakar highlight putih
    if abs(sh) >= 1e-4:
        luma = (0.114 * work[:, :, 0] + 0.587 * work[:, :, 1] + 0.299 * work[:, :, 2]) / 255.0
        shadow_mask = np.clip(1.0 - luma, 0.0, 1.0) ** 1.65
        if sh > 0.0:
            gain = 1.0 + sh * 1.15 * shadow_mask
        else:
            gain = np.maximum(1.0 + sh * 0.72 * shadow_mask, 0.15)
        work = np.clip(work * gain[:, :, None], 0.0, 255.0)

    # 2. Cahaya (-1.0 .. +1.0): koreksi exposure/gamma halus agar hitam tidak jadi pudar abu-abu
    if abs(b) >= 1e-4:
        norm = np.clip(work / 255.0, 0.0, 1.0)
        if b > 0.0:
            gamma = 1.0 / (1.0 + b * 0.85)
            work = 255.0 * (norm ** gamma) + (b * 18.0)
        else:
            gamma = 1.0 + (-b) * 1.15
            work = 255.0 * (norm ** gamma) * (1.0 + b * 0.18)
        work = np.clip(work, 0.0, 255.0)

    # 3. Kontras (-1.0 .. +1.0): skala simetris terhadap titik tengah luminance
    if abs(c) >= 1e-4:
        factor = (1.0 + c * 0.95) if c >= 0.0 else max(1.0 + c * 0.68, 0.30)
        work = np.clip((work - 127.5) * factor + 127.5, 0.0, 255.0)

    # 4. Saturasi (-1.0 .. +1.0): interpolasi mulus di sekitar luminansi perseptual ITU-R BT.601
    if abs(sat) >= 1e-4:
        luma_px = (0.114 * work[:, :, 0] + 0.587 * work[:, :, 1] + 0.299 * work[:, :, 2])[:, :, None]
        sat_scale = max(0.0, 1.0 + sat)
        work = np.clip(luma_px + (work - luma_px) * sat_scale, 0.0, 255.0)

    return work.astype(np.uint8)


def apply_paper_filter(
    paper_img: Union[Image.Image, np.ndarray],
    filter_name: str = "none",
    opacity: float = 1.0,
    contrast: float = 0.0,
    brightness: float = 0.0,
    shadows: float = 0.0,
    saturation: float = 0.0,
    ref_paper_img: Optional[Union[Image.Image, np.ndarray]] = None,
) -> Union[Image.Image, np.ndarray]:
    """
    Terapkan preset filter + opacity + penyesuaian kustom (kontras, cahaya, bayangan, saturasi)
    selalu pada salinan baru (tidak pernah merusak/membocorkan buffer asli).
    """
    fname = (filter_name or "none").strip().lower()
    if fname not in VALID_FILTERS:
        fname = "none"

    alpha = _safe_unit(opacity, 0.0, 1.0, 1.0)
    c = _safe_unit(contrast, -1.0, 1.0, 0.0)
    b = _safe_unit(brightness, -1.0, 1.0, 0.0)
    sh = _safe_unit(shadows, -1.0, 1.0, 0.0)
    sat = _safe_unit(saturation, -1.0, 1.0, 0.0)

    has_preset = fname != "none" and alpha > 0.005
    has_adjust = abs(c) >= 1e-4 or abs(b) >= 1e-4 or abs(sh) >= 1e-4 or abs(sat) >= 1e-4

    if not has_preset and not has_adjust:
        return paper_img

    is_pil = isinstance(paper_img, Image.Image)
    if is_pil:
        rgb = np.array(paper_img.convert("RGB"), dtype=np.uint8)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    else:
        bgr = paper_img.copy()

    ref_bgr: Optional[np.ndarray] = None
    if ref_paper_img is not None:
        if isinstance(ref_paper_img, Image.Image):
            ref_bgr = cv2.cvtColor(np.array(ref_paper_img.convert("RGB"), dtype=np.uint8), cv2.COLOR_RGB2BGR)
        else:
            ref_bgr = ref_paper_img

    if has_preset:
        filtered_bgr = _apply_preset_bgr(bgr, fname, ref_bgr=ref_bgr)
        if alpha < 0.995:
            out_bgr = cv2.addWeighted(filtered_bgr, alpha, bgr, 1.0 - alpha, 0.0)
        else:
            out_bgr = filtered_bgr
    else:
        out_bgr = bgr

    if has_adjust:
        out_bgr = _apply_tone_adjustments(
            out_bgr,
            contrast=c,
            brightness=b,
            shadows=sh,
            saturation=sat,
        )

    if is_pil:
        return Image.fromarray(cv2.cvtColor(out_bgr, cv2.COLOR_BGR2RGB))
    return out_bgr
