"""
variation_injector.py  (v3 — EXTREME Seed Personality + Organic Chaos)
-----------------------------------------------------------------------
Dua lapis keacakan agar perubahan Seed Variasi langsung terasa dramatis
dan tidak ada dua huruf sama:

  Lapis 1 — Macro Session Personality (di-generate dari `seed` utama):
    Setiap seed menciptakan "kepribadian penulis" berbeda:
      - session_slant      : kecenderungan miring kanan (+), tegak (0), atau kiri (-)
      - session_scale_x/y  : proporsi huruf (ramping-tinggi vs lebar-pendek)
      - session_spacing    : ritme jarak antar huruf (rapat vs renggang)
      - session_line_tilt  : kemiringan garis tulisan alami per baris
      - margin_wobble      : posisi awal kiri tiap baris sedikit maju-mundur
      - word_wave_amp/freq : gelombang naik-turun antar kata

  Lapis 2 — Extreme Per-Character Chaos:
    Setiap kemunculan huruf ('a', 'o', dst.) mengacak secara independen:
      - Rotasi ekstrem (±12°..±18°) + shear ekstrem
      - Skala X & Y independen (0.76..1.28)
      - Deformasi elastis 2D mulus (3x3 / 4x4 grid cv2.remap)
      - Tekanan pena, ketebalan stroke (0..3 di 4x), erosi/dilasi, & opacity
      - Baseline bounce vertikal & micro-jitter
"""

from __future__ import annotations
import cv2
import numpy as np
from PIL import Image
from dataclasses import dataclass
from typing import Tuple, Optional, Union

# Precomputed deterministic grain tile (hindari spawn default_rng() di setiap huruf)
_GRAIN_TILE = np.random.default_rng(0x517CC1B7).random((512, 512), dtype=np.float32)


@dataclass
class SessionPersonality:
    slant_shear: float         # bias slant global (-0.16 .. +0.16)
    slant_rot_deg: float       # bias rotasi global (-6.0 .. +6.0)
    scale_x_bias: float        # 0.88 .. 1.14
    scale_y_bias: float        # 0.88 .. 1.14
    spacing_bias: float        # -0.10 .. +0.18
    word_space_bias: float     # 0.85 .. 1.30
    baseline_wave_amp: float   # proporsi terhadap font_size
    baseline_wave_freq: float  # frekuensi gelombang antar huruf/kata
    baseline_wave_phase: float # fase awal gelombang
    line_tilt_rad: float       # kemiringan alami baris tulisan (-0.014 .. +0.014)
    margin_wobble_px: float    # acakan indentasi kiri per baris


@dataclass
class CharVariation:
    rotation_deg: float
    baseline_shift_px: float
    scale_x: float
    scale_y: float
    shear_x: float
    ink_opacity: float
    x_offset_px: float
    stroke_hi: int
    morph_delta: int
    elastic_amp: float
    roughness: float
    grad_angle: float
    grad_strength: float
    warp_seed: int


WEIGHT_PROFILES = {
    "thin": {
        "strokes": [0, 0, 1],
        "erode_prob": 0.35,
        "dilate_prob": 0.0,
    },
    "normal": {
        "strokes": [0, 0, 1, 1, 2],
        "erode_prob": 0.18,
        "dilate_prob": 0.06,
    },
    "bold": {
        "strokes": [1, 2, 2, 3],
        "erode_prob": 0.0,
        "dilate_prob": 0.18,
    },
}


def _sample_raw_personality(rng: np.random.Generator, intensity: float) -> dict:
    """Ambil parameter mentah kepribadian penulis secara deterministik dari RNG."""
    return {
        "slant_shear": float(rng.uniform(-0.18, 0.18) * intensity),
        "slant_rot_deg": float(rng.uniform(-7.5, 7.5) * intensity),
        "scale_x_bias": float(rng.uniform(0.84, 1.16)),
        "scale_y_bias": float(rng.uniform(0.84, 1.16)),
        "spacing_bias": float(rng.uniform(-0.08, 0.18) * intensity),
        "word_space_bias": float(rng.uniform(0.82, 1.32)),
        "baseline_wave_amp": float(rng.uniform(0.04, 0.12) * intensity),
        "baseline_wave_freq": float(rng.uniform(0.20, 0.58)),
        "baseline_wave_phase": float(rng.uniform(0, 2 * np.pi)),
        "line_tilt_rad": float(rng.uniform(-0.016, 0.016) * intensity),
        "margin_wobble_px": float(rng.uniform(5.0, 18.0) * intensity),
    }


def _personality_wildness_score(raw: dict, intensity: float) -> float:
    """Skor seberapa ekstrem kepribadian suatu seed pada rentang 0.0 (tenang) .. 1.0 (liar)."""
    denom_i = max(intensity, 1e-6)
    shear_n = abs(raw["slant_shear"]) / (0.18 * denom_i)
    rot_n = abs(raw["slant_rot_deg"]) / (7.5 * denom_i)
    sx_n = abs(raw["scale_x_bias"] - 1.0) / 0.16
    sy_n = abs(raw["scale_y_bias"] - 1.0) / 0.16
    aspect_n = abs(raw["scale_x_bias"] - raw["scale_y_bias"]) / 0.32
    tilt_n = abs(raw["line_tilt_rad"]) / (0.016 * denom_i)
    wave_n = (raw["baseline_wave_amp"] / denom_i - 0.04) / 0.08
    margin_n = (raw["margin_wobble_px"] / denom_i - 5.0) / 13.0
    axes = [shear_n, rot_n, sx_n, sy_n, aspect_n, tilt_n, wave_n, margin_n]
    rms = float(np.sqrt(sum(a * a for a in axes) / len(axes)))
    peak = max(shear_n, rot_n, tilt_n)
    return float(np.clip(0.70 * rms + 0.30 * peak, 0.0, 1.0))


def pick_filtered_seed(
    style: dict,
    chaos: float = 1.0,
    pool_size: int = 120,
) -> Tuple[int, float]:
    """
    Pilih angka seed (0..999999) yang disaring berdasarkan batas level `chaos` (0.25..1.0).
    Saat `chaos >= 0.995` (mode Auto / 100%), pemilihan seed sepenuhnya bebas.
    """
    c = float(np.clip(chaos, 0.25, 1.0))
    entropy_rng = np.random.default_rng()
    style_name = style.get("name", "casual")
    intensity = 0.70 if style_name == "neat" else 1.30 if style_name == "messy" else 1.05

    if c >= 0.995:
        seed = int(entropy_rng.integers(0, 999999))
        raw = _sample_raw_personality(np.random.default_rng(seed), intensity)
        return seed, _personality_wildness_score(raw, intensity)

    scored = []
    for _ in range(max(24, pool_size)):
        cand = int(entropy_rng.integers(0, 999999))
        raw = _sample_raw_personality(np.random.default_rng(cand), intensity)
        scored.append((_personality_wildness_score(raw, intensity), cand))

    scored.sort(key=lambda pair: pair[0])
    # Peta chaos 0.25..1.0 -> persentil kandidat paling tenang 15%..100%
    quantile = 0.15 + ((c - 0.25) / 0.75) * 0.85
    cutoff = max(6, int(round(len(scored) * quantile)))
    allowed = scored[:cutoff]
    pick_idx = int(entropy_rng.integers(0, len(allowed)))
    wildness, chosen_seed = allowed[pick_idx]
    return chosen_seed, wildness


class VariationInjector:
    """Generator kepribadian sesi + variasi ekstrem per-kejadian karakter."""

    def __init__(
        self,
        style: dict,
        seed: Optional[int] = None,
        ink_weight: str = "normal",
        chaos: float = 1.0,
    ):
        self.style = style
        self.var = style.get("variation", {})
        self.rng = np.random.default_rng(seed)
        self.ink_weight = ink_weight if ink_weight in WEIGHT_PROFILES else "normal"
        self.chaos = float(np.clip(chaos, 0.25, 1.0))
        self._char_step = 0

        # Lapis 1: Kepribadian penulis untuk seed ini (diskalakan proporsional oleh chaos)
        style_name = style.get("name", "casual")
        intensity = 0.70 if style_name == "neat" else 1.30 if style_name == "messy" else 1.05
        raw = _sample_raw_personality(self.rng, intensity)
        c = self.chaos

        self.session = SessionPersonality(
            slant_shear=float(raw["slant_shear"] * c),
            slant_rot_deg=float(raw["slant_rot_deg"] * c),
            scale_x_bias=float(1.0 + (raw["scale_x_bias"] - 1.0) * c),
            scale_y_bias=float(1.0 + (raw["scale_y_bias"] - 1.0) * c),
            spacing_bias=float(raw["spacing_bias"] * c),
            word_space_bias=float(1.0 + (raw["word_space_bias"] - 1.0) * c),
            baseline_wave_amp=float(raw["baseline_wave_amp"] * c),
            baseline_wave_freq=raw["baseline_wave_freq"],
            baseline_wave_phase=raw["baseline_wave_phase"],
            line_tilt_rad=float(raw["line_tilt_rad"] * c),
            margin_wobble_px=float(raw["margin_wobble_px"] * c),
        )

    def line_start_offset(self) -> float:
        """Offset horizontal acak tiap awal baris agar rata kiri terasa alami."""
        return float(self.rng.uniform(2.0, 2.0 + self.session.margin_wobble_px))

    def line_tilt_offset(self, rel_x: float) -> float:
        """Kemiringan halus baris tulisan berdasarkan kepribadian seed."""
        return float(rel_x * self.session.line_tilt_rad)

    def next(self, font_size: int) -> CharVariation:
        v = self.var
        s = self.session
        c = self.chaos
        profile = WEIGHT_PROFILES[self.ink_weight]
        self._char_step += 1

        # Rotasi = bias sesi + acak per karakter (diskalakan chaos; clip menjaga keterbacaan)
        rot_range = v.get("rotation_range", [-12, 12])
        rot = float(s.slant_rot_deg + self.rng.uniform(rot_range[0] * 1.35, rot_range[1] * 1.35) * c)
        rot = float(np.clip(rot, -22.0, 22.0))

        # Baseline bounce = gelombang tangan + acak tajam per karakter
        drift_range = v.get("baseline_drift_range", [-0.11, 0.11])
        wave_y = np.sin(self._char_step * s.baseline_wave_freq + s.baseline_wave_phase) * s.baseline_wave_amp * font_size
        char_bounce = self.rng.uniform(drift_range[0] * 1.45 * font_size, drift_range[1] * 1.45 * font_size) * c
        baseline = float(wave_y + char_bounce)

        # Skala X dan Y independen (bentuk tinggi-sempit vs pendek-lebar)
        size_v = float(v.get("size_variation", 0.14)) * 1.35 * c
        aspect_v = float(v.get("aspect_jitter", 0.12)) * 1.35 * c
        base_scale = 1.0 + self.rng.uniform(-size_v * 0.55, size_v * 0.55)
        scale_x = float(np.clip(s.scale_x_bias * (base_scale + self.rng.uniform(-aspect_v, aspect_v)), 0.74, 1.30))
        scale_y = float(np.clip(s.scale_y_bias * (base_scale + self.rng.uniform(-aspect_v, aspect_v)), 0.74, 1.30))

        # Shear = slant sesi + acak per huruf
        sh_range = v.get("shear_range", [-0.12, 0.12])
        shear = float(np.clip(s.slant_shear + self.rng.uniform(sh_range[0] * 1.3, sh_range[1] * 1.3) * c, -0.26, 0.26))

        # Opacity bervariasi terasa namun tetap terbaca (efek tekanan tinta bolpoin)
        op_lo, op_hi = v.get("ink_opacity_range", [0.76, 1.0])
        raw_op = float(self.rng.uniform(max(0.68, op_lo - 0.06), op_hi))
        opacity = float(op_hi - (op_hi - raw_op) * (0.35 + 0.65 * c))

        jx_max = min(float(v.get("char_x_jitter", 0.9)) * 1.3, max(font_size * 0.04, 0.9))
        x_jitter = float(self.rng.uniform(-jx_max, jx_max)) * c

        # Ketebalan per huruf mengikuti ink_weight (tidak dikurangi chaos agar Tipis/Normal/Bold tetap akurat)
        stroke_hi = int(self.rng.choice(profile["strokes"]))
        if font_size < 25:
            stroke_hi = min(stroke_hi, 2 if self.ink_weight == "bold" else 1)

        r_morph = float(self.rng.random())
        if r_morph < profile["erode_prob"] and font_size >= 22:
            morph_delta = -1
        elif r_morph > 1.0 - profile["dilate_prob"] and font_size >= 26:
            morph_delta = 1
        else:
            morph_delta = 0

        # Deformasi elastis mulus (4x4) dengan amplitudo diskalakan chaos
        elastic_base = float(v.get("elastic_warp", 0.048)) * 1.5
        elastic_raw = float(
            np.clip(font_size * elastic_base * self.rng.uniform(0.7, 1.55), 0.7, 2.9)
        )
        elastic_amp = float(elastic_raw * c)

        rough_raw = float(v.get("roughness", 0.26)) * float(self.rng.uniform(0.6, 1.5))
        roughness = float(rough_raw * (0.45 + 0.55 * c))
        grad_angle = float(self.rng.uniform(0, 2 * np.pi))
        grad_strength = float(self.rng.uniform(0.10, 0.34)) * (0.35 + 0.65 * c)
        warp_seed = int(self.rng.integers(0, 2**31 - 1))

        return CharVariation(
            rotation_deg=rot,
            baseline_shift_px=baseline,
            scale_x=scale_x,
            scale_y=scale_y,
            shear_x=shear,
            ink_opacity=opacity,
            x_offset_px=x_jitter,
            stroke_hi=stroke_hi,
            morph_delta=morph_delta,
            elastic_amp=elastic_amp,
            roughness=roughness,
            grad_angle=grad_angle,
            grad_strength=grad_strength,
            warp_seed=warp_seed,
        )


def _apply_elastic_warp(alpha: np.ndarray, amp_px: float, warp_seed: int) -> np.ndarray:
    """
    Deformasi 2D elastis mulus (4x4 kontrol internal -> cv2.remap):
    Melengkungkan lengkungan 'a', 'o', 'e', 'g' secara organik tanpa mematahkan stroke.
    """
    h, w = alpha.shape
    if h < 10 or w < 10 or amp_px < 0.2:
        return alpha

    rng = np.random.default_rng(warp_seed)
    grid_h, grid_w = 4, 4
    dx_coarse = np.clip(rng.normal(0.0, amp_px, (grid_h, grid_w)), -amp_px * 1.9, amp_px * 1.9).astype(np.float32)
    dy_coarse = np.clip(rng.normal(0.0, amp_px, (grid_h, grid_w)), -amp_px * 1.9, amp_px * 1.9).astype(np.float32)

    dx_coarse[0, :] = dx_coarse[-1, :] = dx_coarse[:, 0] = dx_coarse[:, -1] = 0.0
    dy_coarse[0, :] = dy_coarse[-1, :] = dy_coarse[:, 0] = dy_coarse[:, -1] = 0.0

    dx = cv2.resize(dx_coarse, (w, h), interpolation=cv2.INTER_CUBIC)
    dy = cv2.resize(dy_coarse, (w, h), interpolation=cv2.INTER_CUBIC)

    grid_x = np.arange(w, dtype=np.float32)[None, :]
    grid_y = np.arange(h, dtype=np.float32)[:, None]
    return cv2.remap(
        alpha,
        dx + grid_x,
        dy + grid_y,
        interpolation=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=0,
    )


def _fused_elastic_affine_hi_res(
    alpha: np.ndarray,
    var: CharVariation,
    hi_scale: int,
) -> np.ndarray:
    """
    Gabungkan scale_x/scale_y + rotasi + shear + elastic warp dalam SATU pass cv2.remap
    beresolusi tinggi (INTER_CUBIC) agar jauh lebih cepat & tajam maksimal.
    """
    h_in, w_in = alpha.shape
    theta = np.deg2rad(var.rotation_deg)
    c, s = float(np.cos(theta)), float(np.sin(theta))

    m_scale = np.array([[var.scale_x, 0.0], [0.0, var.scale_y]], dtype=np.float64)
    m_rot = np.array([[c, -s], [s, c]], dtype=np.float64)
    m_shear = np.array([[1.0, -var.shear_x], [0.0, 1.0]], dtype=np.float64)
    a_mat = m_shear @ m_rot @ m_scale
    a_inv = np.linalg.inv(a_mat)

    amp_hi = var.elastic_amp * hi_scale
    pad_warp = int(np.ceil(amp_hi * 2.0)) if amp_hi >= 0.2 else 0

    corners = np.array(
        [
            [-w_in * 0.5, -h_in * 0.5],
            [w_in * 0.5, -h_in * 0.5],
            [w_in * 0.5, h_in * 0.5],
            [-w_in * 0.5, h_in * 0.5],
        ],
        dtype=np.float64,
    ).T
    tc = a_mat @ corners
    out_w = max(2, int(np.ceil(tc[0].max() - tc[0].min())) + 4 + pad_warp * 2)
    out_h = max(2, int(np.ceil(tc[1].max() - tc[1].min())) + 4 + pad_warp * 2)
    if out_h % 2 == 1:
        out_h += 1

    cx_in, cy_in = (w_in - 1) * 0.5, (h_in - 1) * 0.5
    cx_out, cy_out = (out_w - 1) * 0.5, (out_h - 1) * 0.5

    ox = (np.arange(out_w, dtype=np.float32) - cx_out)[None, :]
    oy = (np.arange(out_h, dtype=np.float32) - cy_out)[:, None]

    # Koordinat input hasil inverse affine (broadcasting 1D -> cepat, bebas meshgrid)
    map_x = np.float32(cx_in) + np.float32(a_inv[0, 0]) * ox + np.float32(a_inv[0, 1]) * oy
    map_y = np.float32(cy_in) + np.float32(a_inv[1, 0]) * ox + np.float32(a_inv[1, 1]) * oy

    if amp_hi >= 0.2 and w_in >= 10 and h_in >= 10:
        # Ambil 2x2x2=8 deviasi interior deterministik dari warp_seed secara cepat
        s_val = np.uint64(var.warp_seed & 0x7FFFFFFF)
        grid = np.zeros((4, 4, 2), dtype=np.float32)
        for idx, (gy_i, gx_i) in enumerate(((1, 1), (1, 2), (2, 1), (2, 2))):
            # Hash ringan deterministik menjadi dua pseudo-gaussian [-1.8, +1.8] * amp_hi
            h1 = ((s_val * np.uint64(2654435761 + idx * 31337)) >> np.uint64(16)) & np.uint64(0xFFFF)
            h2 = ((s_val * np.uint64(1597334677 + idx * 97531)) >> np.uint64(16)) & np.uint64(0xFFFF)
            h3 = ((s_val * np.uint64(2246822519 + idx * 54321)) >> np.uint64(16)) & np.uint64(0xFFFF)
            h4 = ((s_val * np.uint64(3266489917 + idx * 19283)) >> np.uint64(16)) & np.uint64(0xFFFF)
            # Central limit sum dua uniform [0,1] mendekati distribusi halus tengah
            nx_val = ((float(h1) + float(h2)) / 65535.0 - 1.0) * 1.45 * amp_hi
            ny_val = ((float(h3) + float(h4)) / 65535.0 - 1.0) * 1.45 * amp_hi
            grid[gy_i, gx_i, 0] = nx_val
            grid[gy_i, gx_i, 1] = ny_val

        dx = cv2.resize(grid[:, :, 0], (out_w, out_h), interpolation=cv2.INTER_CUBIC)
        dy = cv2.resize(grid[:, :, 1], (out_w, out_h), interpolation=cv2.INTER_CUBIC)
        map_x = map_x + dx
        map_y = map_y + dy

    return cv2.remap(
        alpha,
        map_x,
        map_y,
        interpolation=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=0,
    )


def apply_variation_to_image(
    char_img: Union[Image.Image, np.ndarray],
    var: CharVariation,
    ink_color: Tuple[int, int, int] = (20, 20, 80),
    hi_scale: int = 1,
) -> Image.Image:
    """
    Terapkan warp elastis + scale/rotasi/shear dalam SATU pass hi-res (`cv2.remap INTER_CUBIC`),
    lalu lakukan SATU kali downsampling `INTER_AREA` ke ukuran target.
    """
    hs = max(1, int(hi_scale))
    if isinstance(char_img, np.ndarray):
        alpha_in = char_img if char_img.ndim == 2 else char_img[:, :, 3]
    else:
        if char_img.mode != "RGBA":
            char_img = char_img.convert("RGBA")
        alpha_in = np.array(char_img, dtype=np.uint8)[:, :, 3]

    alpha_hi = _fused_elastic_affine_hi_res(alpha_in, var, hs)

    out_hi_h, out_hi_w = alpha_hi.shape
    if hs > 1:
        target_w = max(2, int(round(out_hi_w / hs)))
        target_h = max(2, int(round(out_hi_h / hs / 2.0)) * 2)
        alpha = cv2.resize(alpha_hi, (target_w, target_h), interpolation=cv2.INTER_AREA).astype(np.float32)
    else:
        target_h = max(2, (out_hi_h // 2) * 2)
        target_w = out_hi_w
        if target_h != out_hi_h:
            alpha = cv2.resize(alpha_hi, (target_w, target_h), interpolation=cv2.INTER_AREA).astype(np.float32)
        else:
            alpha = alpha_hi.astype(np.float32)

    r, g, b = ink_color
    h_out, w_out = alpha.shape

    if h_out > 0 and w_out > 0:
        nx = np.linspace(-0.5, 0.5, w_out, dtype=np.float32)[None, :]
        ny = np.linspace(-0.5, 0.5, h_out, dtype=np.float32)[:, None]
        proj = nx * np.float32(np.cos(var.grad_angle)) + ny * np.float32(np.sin(var.grad_angle))
        pressure_mod = np.clip(1.0 + proj * np.float32(var.grad_strength), 0.72, 1.12)

        grain_amp = np.float32(min(0.12, var.roughness * 0.18))
        ox_g = int(var.warp_seed % max(1, 512 - w_out))
        oy_g = int((var.warp_seed >> 9) % max(1, 512 - h_out))
        if w_out <= 512 and h_out <= 512:
            grain = 1.0 - _GRAIN_TILE[oy_g:oy_g + h_out, ox_g:ox_g + w_out] * grain_amp
        else:
            grain = 1.0 - grain_amp * 0.5
        alpha = alpha * pressure_mod * grain

    tinted = np.empty((h_out, w_out, 4), dtype=np.uint8)
    tinted[:, :, 0] = r
    tinted[:, :, 1] = g
    tinted[:, :, 2] = b
    tinted[:, :, 3] = np.clip(alpha * np.float32(var.ink_opacity), 0.0, 255.0).astype(np.uint8)
    return Image.fromarray(tinted, "RGBA")
