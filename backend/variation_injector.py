"""
variation_injector.py  (v4 — Anti-Repetition Blue-Noise + Word Coherence + 5-Layer Chaos)
----------------------------------------------------------------------------------------
Lima lapis keacakan agar huruf kembar & kata berulang tidak pernah terasa "copy-paste":

  Lapis 1 — Per-Character Best-of-K Repulsion Sampling:
    Setiap huruf menyimpan riwayat 4 kemunculan terakhirnya; kandidat variasi baru
    dipilih agar rotasi, shear, skala, ketebalan, & deformasi menjauh dari sebelumnya.

  Lapis 2 — Word-Level Pose & Envelope Anti-Echo:
    Setiap kata punya mikro-kemiringan, drift vertikal, & amplop skala tersendiri,
    dengan mekanisme anti-echo terhadap 3 kemunculan terakhir kata yang sama.

  Lapis 3 — Aperiodic Biomechanical Baseline Drift:
    Dual-sinusoid inkomensurabel + damped Ornstein-Uhlenbeck AR(1) random walk
    menggantikan sinus tunggal yang sebelumnya berulang periodik tiap ~11-31 huruf.

  Lapis 4 — Continuous Sub-Pixel Ink Weight & Nib Flow:
    Alpha gamma sub-piksel kontinu & variasi tekanan pena di dalam kata tanpa
    memecah cache glyph dasar (@lru_cache).

  Lapis 5 — Zone-Split Ascender/Descender Perturbation:
    Lengkungan & kemiringan independen untuk zona atas (ascender) dan ekor bawah
    (descender) dalam satu pass cv2.remap tanpa batas kotak terpotong.
"""

from __future__ import annotations
from collections import deque
import math
import cv2
import numpy as np
from PIL import Image
from dataclasses import dataclass
from typing import Deque, Dict, Sequence, Tuple, Optional, Union

# Smooth low-frequency fiber tile agar variasi tinta organik tanpa bintik noise 1px
_RAW_GRAIN = np.random.default_rng(0x517CC1B7).random((512, 512), dtype=np.float32)
_GRAIN_TILE = cv2.GaussianBlur(_RAW_GRAIN, (5, 5), 1.15)
_g_min, _g_max = float(_GRAIN_TILE.min()), float(_GRAIN_TILE.max())
if _g_max > _g_min:
    _GRAIN_TILE = (_GRAIN_TILE - _g_min) / (_g_max - _g_min)

_TINY_PUNCT = frozenset(".,;:'\"`~!-_·•")
_TAILED_OR_TALL = frozenset("bdhklfitgjqpqyfBDHKLFITGJQPQYF0123456789()")
_CHAR_RECENCY_WEIGHTS = (1.0, 0.65, 0.42, 0.25)
_WORD_RECENCY_WEIGHTS = (1.0, 0.55, 0.30)
_CHAR_AXIS_WEIGHTS = (1.5, 1.3, 1.0, 1.1, 0.9, 1.05, 1.15, 1.15, 0.7)

# Mode setia-font (font buatan sendiri): ketebalan tetap per ink_weight -> (stroke_hi, morph_delta, alpha_gamma)
_FAITHFUL_WEIGHT = {
    "thin": (0, -1, 1.10),
    "normal": (0, 0, 1.00),
    "bold": (2, 0, 0.90),
}
_WORD_AXIS_WEIGHTS = (1.4, 1.0, 1.3, 1.3, 1.2, 1.2, 0.8)


@dataclass
class SessionPersonality:
    slant_shear: float          # bias slant global (-0.18 .. +0.18)
    slant_rot_deg: float        # bias rotasi global (-7.5 .. +7.5)
    scale_x_bias: float         # 0.84 .. 1.16
    scale_y_bias: float         # 0.84 .. 1.16
    spacing_bias: float         # -0.08 .. +0.18
    word_space_bias: float      # 0.82 .. 1.32
    baseline_wave_amp: float    # proporsi terhadap font_size
    baseline_wave_freq: float   # frekuensi gelombang utama antar huruf/kata
    baseline_wave_phase: float  # fase awal gelombang utama
    baseline_wave_freq2: float  # harmonik inkomensurabel (~golden ratio) pemecah periodisitas
    baseline_wave_phase2: float # fase harmonik kedua
    line_tilt_rad: float        # kemiringan alami baris tulisan (-0.016 .. +0.016)
    margin_wobble_px: float     # acakan indentasi kiri per baris


@dataclass
class WordPose:
    word_tilt_rad: float        # mikro-kemiringan kata lokal
    word_y_offset_px: float     # drift vertikal mikro kata (proporsi -> px saat render)
    envelope_mode: int          # 0: flat, 1: rise, 2: taper, 3: arch
    envelope_amp: float         # amplitudo amplop skala huruf di dalam kata
    ink_flow_bias: float        # gradien kepekatan tinta awal->akhir kata
    warp_phase_quadrant: int    # 0..3 kuadran fase deformasi anti-korelasi kata kembar
    spacing_mul: float          # pengali kerapatan spasi intra-kata


@dataclass
class LineTrajectory:
    """Profil lintasan tulis unik per baris (naik-turun & miring alami, non-repetitif >=40 baris)."""
    base_y_ratio: float = 0.0       # offset vertikal awal baris terhadap garis kertas (rasio line_h)
    slope_ratio: float = 0.0        # kemiringan naik/turun sepanjang lebar baris (rasio line_h)
    arch_ratio: float = 0.0         # lengkungan halus cembung/cekung (rasio line_h)
    scurve_ratio: float = 0.0       # gelombang S halus sepanjang baris (rasio line_h)
    wiggle_amp_ratio: float = 0.0   # riak lambat aperiodik (rasio line_h)
    wiggle_freq: float = 2.13       # frekuensi inkomensurabel per baris
    wiggle_phase: float = 0.0       # fase awal acak [0..2pi]
    wave_phase1: float = 0.0        # fase harmonik karakter 1 khusus baris ini
    wave_phase2: float = 0.0        # fase harmonik karakter 2 khusus baris ini
    wave_phase3: float = 0.0        # fase harmonik karakter 3 khusus baris ini


_LINE_AXIS_WEIGHTS = (1.6, 2.0, 1.5, 1.4, 1.1, 0.9, 0.9)
_LINE_HISTORY_WINDOW = 40


@dataclass
class DashBulletSpec:
    """Spesifikasi coretan penanda daftar '-' tulisan tangan (non-repetitif >=40 baris)."""
    length_ratio: float       # panjang relatif terhadap font_size (0.62 .. 1.02)
    angle_up_deg: float       # sudut agak naik kiri->kanan (+1.4 .. +8.6 derajat, tetap horizontal)
    thickness_mul: float      # pengali ketebalan unik per coretan (0.76 .. 1.34)
    curve_ratio: float        # lengkungan busur halus (-0.11 .. +0.13 x panjang)
    taper_start: float        # ketebalan ujung kiri (pendaratan pena)
    taper_mid: float          # ketebalan badan tengah (tekanan utama)
    taper_end: float          # ketebalan ujung kanan (lecutan lepas pena)
    y_shift_ratio: float      # variasi posisi vertikal tipis terhadap tengah x-height
    end_flick_ratio: float    # sedikit ayunan ujung kanan
    ink_opacity: float        # kepekatan tekanan pena
    roughness: float          # tekstur serat bolpoin
    grad_angle: float         # arah gradien tekanan tinta
    grad_strength: float      # intensitas gradien tinta
    alpha_gamma: float        # ketebalan sub-piksel
    warp_seed: int            # seed deterministik micro-tremor & tekstur


_DASH_AXIS_WEIGHTS = (2.0, 2.2, 2.0, 1.5, 1.2, 1.2, 1.1)
_DASH_HISTORY_WINDOW = 40
_VARIANT_AXIS_WEIGHTS = (2.2, 1.8, 2.0, 1.5, 1.4, 1.3, 1.3)
_VARIANT_HISTORY_WINDOW = 40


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
    alpha_gamma: float = 1.0
    nib_pressure: float = 1.0
    zone_top_px: float = 0.0
    zone_bot_px: float = 0.0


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


_VARIATION_LEVEL_INTENSITY = {
    "low": 0.65,
    "medium": 0.85,
    "high": 1.08,
    "very_high": 1.26,
}

_VARIATION_LEVEL_OU = {
    "low": 0.016,
    "medium": 0.024,
    "high": 0.032,
    "very_high": 0.042,
}

_VARIATION_LEVEL_ZONE = {
    "low": 0.030,
    "medium": 0.042,
    "high": 0.054,
    "very_high": 0.068,
}


def _style_intensity(style_or_name: Union[str, dict]) -> float:
    """Faktor intensitas gaya penulisan untuk konsistensi sampling seed & sesi."""
    if isinstance(style_or_name, dict):
        if style_or_name.get("seed_intensity") is not None:
            return float(np.clip(float(style_or_name["seed_intensity"]), 0.40, 1.60))
        style_name = str(style_or_name.get("name", "casual")).lower()
        var_level = str(style_or_name.get("variation_level", "")).lower()
    else:
        style_name = str(style_or_name or "casual").lower()
        var_level = ""

    if style_name == "neat":
        return 0.70
    if style_name == "messy":
        return 1.30
    if style_name == "cursive":
        return 0.92
    if style_name == "casual":
        return 1.05
    if var_level in _VARIATION_LEVEL_INTENSITY:
        return _VARIATION_LEVEL_INTENSITY[var_level]
    return 1.05


def _pick_repelled_candidate(
    candidates: Sequence[Tuple[Tuple[float, ...], object]],
    history: Sequence[Tuple[float, ...]],
    axis_weights: Tuple[float, ...],
    recency_weights: Tuple[float, ...],
) -> Tuple[Tuple[float, ...], object]:
    """
    Pilih kandidat fitur dengan jarak Euclidean berbobot terbesar terhadap riwayat
    kemunculan terakhir (blue-noise repulsion dalam O(K * H), bebas infinite loop).
    """
    if not history or len(candidates) <= 1:
        return candidates[0]

    best_score = -1.0
    best_pair = candidates[0]
    for feat, payload in candidates:
        min_dist = float("inf")
        for h_idx, prev in enumerate(history):
            rec = recency_weights[min(h_idx, len(recency_weights) - 1)]
            dist_sq = 0.0
            for a, b, w in zip(feat, prev, axis_weights):
                diff = a - b
                dist_sq += w * diff * diff
            scaled = (dist_sq ** 0.5) / max(rec, 1e-6)
            if scaled < min_dist:
                min_dist = scaled
        if min_dist > best_score:
            best_score = min_dist
            best_pair = (feat, payload)
    return best_pair


def pick_filtered_seed(
    style: dict,
    chaos: float = 1.0,
    pool_size: int = 120,
) -> Tuple[int, float]:
    """
    Pilih angka seed (0..999999) yang disaring berdasarkan batas level `chaos` (0.25..1.0).
    Untuk font buatan sendiri (custom_micro), kepribadian global netral sehingga seed acak
    langsung valid di seluruh rentang 0.0..1.0.
    Saat `chaos >= 0.995` (mode Auto / 100%), pemilihan seed sepenuhnya bebas.
    """
    entropy_rng = np.random.default_rng()
    if isinstance(style, dict) and (style.get("is_custom") or style.get("custom_micro")):
        seed = int(entropy_rng.integers(0, 999999))
        return seed, float(np.clip(chaos, 0.0, 1.0))

    c = float(np.clip(chaos, 0.25, 1.0))
    intensity = _style_intensity(style)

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
    """Generator 5 lapis: kepribadian sesi + word coherence + anti-repetition per karakter."""

    def __init__(
        self,
        style: dict,
        seed: Optional[int] = None,
        ink_weight: str = "normal",
        chaos: float = 1.0,
        fatigue: bool = False,
        page_index: int = 0,
        variant_prob: float = 0.0,
        line_flow: float = 0.5,
    ):
        self.style = style
        self.var = style.get("variation", {})
        self.rng = np.random.default_rng(seed)
        self.ink_weight = ink_weight if ink_weight in WEIGHT_PROFILES else "normal"
        # Font buatan sendiri memakai mode micro-natural (jaga identitas huruf, hilangkan efek kaku)
        self.custom_micro = bool(style.get("is_custom") or style.get("custom_micro"))
        self.chaos = float(np.clip(chaos, 0.0, 1.0)) if self.custom_micro else float(np.clip(chaos, 0.25, 1.0))
        self.fatigue_enabled = bool(fatigue)
        self.page_index = max(0, int(page_index or 0))
        self.variant_prob = float(np.clip(float(variant_prob or 0.0), 0.0, 1.0))
        self.line_flow = float(np.clip(float(0.5 if line_flow is None else line_flow), 0.0, 1.0))
        self._fatigue_t = 0.0
        self.set_line_progress(0)
        self._char_step = 0
        self._ou_state = 0.0
        self._char_history: Dict[str, Deque[Tuple[float, ...]]] = {}
        self._word_history: Dict[str, Deque[Tuple[float, ...]]] = {}
        self._line_history: Deque[Tuple[float, ...]] = deque(maxlen=_LINE_HISTORY_WINDOW)
        self._dash_history: Deque[Tuple[float, ...]] = deque(maxlen=_DASH_HISTORY_WINDOW)
        self._variant_pose_history: Deque[Tuple[float, ...]] = deque(maxlen=_VARIANT_HISTORY_WINDOW)
        self._variant_last_idx: Dict[str, int] = {}
        self._last_quadrant: Dict[str, int] = {}
        self._current_line_traj: LineTrajectory = LineTrajectory()
        traj_seed = abs(int(seed)) if seed is not None else int(self.rng.integers(0, 1 << 31))
        self._line_rng = np.random.default_rng([traj_seed, self.page_index, 0x4C494E45])
        self._dash_rng = np.random.default_rng([traj_seed, self.page_index, 0x44415348])
        self._variant_rng = np.random.default_rng([traj_seed, self.page_index, 0x56415249])
        self._variant_pose_rng = np.random.default_rng([traj_seed, self.page_index, 0x56504F53])
        self._wave_freq3_mul = float(self.rng.uniform(2.19, 2.31))  # ~sqrt(5), inkomensurabel

        # Kepribadian penulis untuk seed ini (diskalakan proporsional oleh chaos)
        self._style_name = str(style.get("name", "casual"))
        style_low = self._style_name.lower()
        var_level = str(style.get("variation_level", "high")).lower()
        self._intensity = _style_intensity(style)

        if self.var.get("ou_sigma_ratio") is not None:
            self._ou_sigma_ratio = float(self.var["ou_sigma_ratio"])
        elif style_low == "neat":
            self._ou_sigma_ratio = 0.018
        elif style_low == "messy":
            self._ou_sigma_ratio = 0.044
        elif style_low in ("casual", "cursive"):
            self._ou_sigma_ratio = 0.030
        else:
            self._ou_sigma_ratio = _VARIATION_LEVEL_OU.get(var_level, 0.030)

        if self.var.get("zone_ratio") is not None:
            self._zone_ratio = float(self.var["zone_ratio"])
        elif style_low == "neat":
            self._zone_ratio = 0.032
        elif style_low == "messy":
            self._zone_ratio = 0.072
        elif style_low in ("casual", "cursive"):
            self._zone_ratio = 0.052
        else:
            self._zone_ratio = _VARIATION_LEVEL_ZONE.get(var_level, 0.052)

        raw = _sample_raw_personality(self.rng, self._intensity)
        c = self.chaos

        # Harmonik kedua berasio irasional agar gelombang baseline tidak berulang periodik
        golden_ratio_mul = float(self.rng.uniform(1.56, 1.69))
        freq2 = float(raw["baseline_wave_freq"] * golden_ratio_mul)
        phase2 = float(self.rng.uniform(0.0, 2.0 * np.pi))

        if self.custom_micro:
            # Kepribadian global netral (identitas kemiringan & proporsi berasal dari tulisan tangan user sendiri)
            self.session = SessionPersonality(
                slant_shear=0.0,
                slant_rot_deg=0.0,
                scale_x_bias=1.0,
                scale_y_bias=1.0,
                spacing_bias=0.0,
                word_space_bias=1.0,
                baseline_wave_amp=float(0.014 * c),
                baseline_wave_freq=raw["baseline_wave_freq"],
                baseline_wave_phase=raw["baseline_wave_phase"],
                baseline_wave_freq2=freq2,
                baseline_wave_phase2=phase2,
                line_tilt_rad=float(self.rng.uniform(-0.0045, 0.0045) * c),
                margin_wobble_px=float(4.5 * c),
            )
        else:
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
                baseline_wave_freq2=freq2,
                baseline_wave_phase2=phase2,
                line_tilt_rad=float(raw["line_tilt_rad"] * c),
                margin_wobble_px=float(raw["margin_wobble_px"] * c),
            )

    def set_line_progress(self, line_idx: int, lines_per_page: float = 22.0) -> float:
        """Perbarui faktor kelelahan tangan bertahap [0.0..~0.95] mengikuti halaman & baris."""
        if not self.fatigue_enabled:
            self._fatigue_t = 0.0
            return 0.0
        u = max(0.0, float(self.page_index) + max(0.0, float(line_idx)) / max(float(lines_per_page), 12.0))
        self._fatigue_t = float(1.0 - math.exp(-0.42 * u))
        return self._fatigue_t

    def begin_line(
        self,
        line_idx: int,
        line_h: float = 48.0,
        line_w: float = 1000.0,
    ) -> LineTrajectory:
        """
        Hasilkan lintasan menulis unik per baris (naik-turun & kemiringan alami terhadap garis kertas)
        dengan memori anti-pengulangan 40 baris terakhir agar pola tidak terasa berulang.
        """
        if not self.custom_micro:
            self._current_line_traj = LineTrajectory()
            return self._current_line_traj

        f, lf = self._fatigue_t, self.line_flow
        if lf <= 1e-6:
            self._current_line_traj = LineTrajectory()
            return self._current_line_traj

        # Independen dari Intensitas Natural (tetap hidup meski Natural 0%–50%, linear terhadap lf)
        flow_eff = float(lf * (1.0 + 0.22 * f))

        # Best-of-14 blue-noise repulsion terhadap seluruh 40 baris sebelumnya
        k_cands = 14 if self._line_history else 1
        candidates = []
        for _ in range(k_cands):
            u_y = float(self._line_rng.uniform(-1.0, 1.0))
            u_slope = float(self._line_rng.uniform(-1.0, 1.0))
            u_arch = float(self._line_rng.uniform(-1.0, 1.0))
            u_scurve = float(self._line_rng.uniform(-1.0, 1.0))
            u_wig_a = float(self._line_rng.uniform(-1.0, 1.0))
            wig_freq = float(self._line_rng.uniform(1.65, 3.85))
            wig_phase = float(self._line_rng.uniform(0.0, 2.0 * np.pi))
            feat = (
                u_y,
                u_slope,
                u_arch,
                u_scurve,
                u_wig_a,
                float(math.sin(wig_phase)),
                float(math.cos(wig_phase)),
            )
            candidates.append((feat, (u_y, u_slope, u_arch, u_scurve, u_wig_a, wig_freq, wig_phase)))

        if self._line_history and len(candidates) > 1:
            hist_list = list(self._line_history)
            best_score = -1.0
            best_pair = candidates[0]
            for feat, payload in candidates:
                min_dist = float("inf")
                for h_idx, prev in enumerate(hist_list):
                    # Repulsi aktif sepanjang seluruh jendela 40 baris (bukan hanya 3 baris terakhir)
                    rec = 1.0 / (1.0 + 0.045 * h_idx)
                    dist_sq = 0.0
                    for a, b, w in zip(feat, prev, _LINE_AXIS_WEIGHTS):
                        diff = a - b
                        dist_sq += w * diff * diff
                    scaled = (dist_sq ** 0.5) / rec
                    if scaled < min_dist:
                        min_dist = scaled
                if min_dist > best_score:
                    best_score = min_dist
                    best_pair = (feat, payload)
            best_feat, best_payload = best_pair
        else:
            best_feat, best_payload = candidates[0]

        self._line_history.appendleft(best_feat)
        u_y, u_slope, u_arch, u_scurve, u_wig_a, wig_freq, wig_phase = best_payload

        # Redam sebagian state OU antarbaris agar awal baris baru mulai dari posisi organik baru
        self._ou_state *= 0.35

        # Normalisasi energi kurva agar setiap baris benar-benar punya karakter naik-turun
        # (mencegah slope/arch/scurve saling meniadakan jadi garis datar saat slider tinggi)
        raw_slope = u_slope * 0.28
        raw_arch = u_arch * 0.22
        raw_scurve = u_scurve * 0.16
        raw_wig = (0.040 + 0.045 * abs(u_wig_a)) * (1.0 if u_wig_a >= 0.0 else -1.0)
        sample_vals = [
            raw_slope * (t - 0.45)
            + raw_arch * (4.0 * t * (1.0 - t) - 0.55)
            + raw_scurve * math.sin(2.0 * math.pi * t)
            + raw_wig * math.sin(wig_freq * 2.0 * math.pi * t + wig_phase)
            for t in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0)
        ]
        raw_span = max(sample_vals) - min(sample_vals)
        target_span = (0.28 + 0.14 * abs(u_wig_a)) * flow_eff
        gain = target_span / max(raw_span, 0.08)
        gain = float(np.clip(gain, 0.45 * flow_eff, 2.4 * flow_eff))

        self._current_line_traj = LineTrajectory(
            base_y_ratio=float((-0.065 + u_y * 0.095) * flow_eff),
            slope_ratio=float(raw_slope * gain),
            arch_ratio=float(raw_arch * gain),
            scurve_ratio=float(raw_scurve * gain),
            wiggle_amp_ratio=float(raw_wig * gain),
            wiggle_freq=wig_freq,
            wiggle_phase=wig_phase,
            wave_phase1=float(self._line_rng.uniform(0.0, 2.0 * np.pi)),
            wave_phase2=float(self._line_rng.uniform(0.0, 2.0 * np.pi)),
            wave_phase3=float(self._line_rng.uniform(0.0, 2.0 * np.pi)),
        )
        return self._current_line_traj

    def next_dash_bullet(self) -> DashBulletSpec:
        """
        Hasilkan coretan penanda '-' tulisan tangan yang lebih panjang, ketebalan bervariasi,
        agak naik beberapa derajat (tetap horizontal), dan tidak terulang selama >=40 baris.
        """
        f = self._fatigue_t
        k_cands = 14 if self._dash_history else 1
        candidates = []
        for _ in range(k_cands):
            u_len = float(self._dash_rng.uniform(-1.0, 1.0))
            u_ang = float(self._dash_rng.uniform(-1.0, 1.0))
            u_thick = float(self._dash_rng.uniform(-1.0, 1.0))
            u_curve = float(self._dash_rng.uniform(-1.0, 1.0))
            u_ts = float(self._dash_rng.uniform(-1.0, 1.0))
            u_te = float(self._dash_rng.uniform(-1.0, 1.0))
            u_y = float(self._dash_rng.uniform(-1.0, 1.0))
            feat = (u_len, u_ang, u_thick, u_curve, u_ts, u_te, u_y)
            candidates.append((feat, feat))

        if self._dash_history and len(candidates) > 1:
            hist_list = list(self._dash_history)
            best_score = -1.0
            best_feat = candidates[0][0]
            for feat, _ in candidates:
                min_dist = float("inf")
                for h_idx, prev in enumerate(hist_list):
                    rec = 1.0 / (1.0 + 0.045 * h_idx)
                    dist_sq = 0.0
                    for a, b, w in zip(feat, prev, _DASH_AXIS_WEIGHTS):
                        diff = a - b
                        dist_sq += w * diff * diff
                    scaled = (dist_sq ** 0.5) / rec
                    if scaled < min_dist:
                        min_dist = scaled
                if min_dist > best_score:
                    best_score = min_dist
                    best_feat = feat
        else:
            best_feat = candidates[0][0]

        self._dash_history.appendleft(best_feat)
        u_len, u_ang, u_thick, u_curve, u_ts, u_te, u_y = best_feat

        # Panjang coretan nyata (~0.62 .. 1.02 x font_size; sedikit melebar saat tangan lelah)
        length_ratio = float(np.clip(0.81 + u_len * (0.19 + 0.05 * f) + 0.04 * f, 0.58, 1.12))
        # Sudut agak naik beberapa derajat kiri->kanan (+1.4 .. +8.6 deg, tetap horizontal natural)
        angle_up_deg = float(np.clip(4.9 + u_ang * (3.5 + 1.1 * f), 0.8, 10.4))
        # Ketebalan berbeda-beda tiap penanda (0.76 .. 1.34x ketebalan pena dasar)
        thickness_mul = float(np.clip(1.03 + u_thick * (0.28 + 0.06 * f), 0.72, 1.40))
        # Lengkungan halus busur tangan (bukan garis penggaris lurus)
        curve_ratio = float(np.clip(u_curve * (0.11 + 0.03 * f), -0.15, 0.15))
        # Profil tekanan pena sepanjang coretan (mendarat -> tekan -> lepas tipis di kanan)
        taper_start = float(np.clip(0.84 + u_ts * 0.20, 0.58, 1.08))
        taper_mid = float(np.clip(1.08 + float(self._dash_rng.uniform(-0.12, 0.14)), 0.90, 1.26))
        taper_end = float(np.clip(0.62 + u_te * 0.22, 0.36, 0.90))
        # Variasi ketinggian halus di sekitar tengah x-height
        y_shift_ratio = float(np.clip(u_y * (0.065 + 0.025 * f), -0.10, 0.10))
        end_flick_ratio = float(self._dash_rng.uniform(-0.045, 0.075))

        _, _, g_mid = _FAITHFUL_WEIGHT.get(self.ink_weight, (1, 0, 1.0))
        alpha_gamma = float(np.clip(g_mid + float(self._dash_rng.uniform(-0.08, 0.08)), 0.78, 1.22))
        ink_opacity = float(np.clip(0.95 - float(self._dash_rng.uniform(0.0, 0.11 + 0.08 * f)), 0.76, 1.0))
        roughness = float(0.14 + 0.12 * f)
        grad_angle = float(self._dash_rng.uniform(0.0, 2.0 * np.pi))
        grad_strength = float(0.10 + 0.08 * f)
        warp_seed = int(self._dash_rng.integers(1, 1 << 30))

        return DashBulletSpec(
            length_ratio=length_ratio,
            angle_up_deg=angle_up_deg,
            thickness_mul=thickness_mul,
            curve_ratio=curve_ratio,
            taper_start=taper_start,
            taper_mid=taper_mid,
            taper_end=taper_end,
            y_shift_ratio=y_shift_ratio,
            end_flick_ratio=end_flick_ratio,
            ink_opacity=ink_opacity,
            roughness=roughness,
            grad_angle=grad_angle,
            grad_strength=grad_strength,
            alpha_gamma=alpha_gamma,
            warp_seed=warp_seed,
        )

    def pick_variant_index(self, char: str, num_variants: int) -> Optional[int]:
        """
        Tentukan secara deterministik apakah huruf `char` diganti ke salah satu variasi custom-nya
        berdasarkan peluang `self.variant_prob` (monoton ketat terhadap persentase & sensitif seed).
        """
        if num_variants <= 0:
            return None
        # Selalu konsumsi tuple tetap (roll, u_pick, u_alt) agar urutan roll 100% monoton saat slider digeser
        roll = float(self._variant_rng.random())
        u_pick = float(self._variant_rng.random())
        u_alt = float(self._variant_rng.random())
        if self.variant_prob <= 1e-6 or roll >= self.variant_prob:
            return None
        if num_variants == 1:
            return 0
        prev = self._variant_last_idx.get(char)
        pick = min(num_variants - 1, int(u_pick * num_variants))
        if prev is not None and pick == prev:
            step = 1 + min(num_variants - 2, int(u_alt * (num_variants - 1)))
            pick = (pick + step) % num_variants
        self._variant_last_idx[char] = pick
        return pick

    def enhance_variant_char(self, var: CharVariation, font_size: int, char: str) -> CharVariation:
        """
        Beri detail kemiringan & lekukan halus non-repetitif sepanjang 40 baris pada setiap kemunculan
        huruf variasi agar bentuk variasi selalu terasa unik tanpa merusak anatomi hurufnya.
        """
        m_eff = max(self.chaos, 0.38)
        f = self._fatigue_t
        k_cands = 14 if self._variant_pose_history else 1
        candidates = []
        for _ in range(k_cands):
            u_rot = float(self._variant_pose_rng.uniform(-1.0, 1.0))
            u_shear = float(self._variant_pose_rng.uniform(-1.0, 1.0))
            u_curve = float(self._variant_pose_rng.uniform(-1.0, 1.0))
            u_ztop = float(self._variant_pose_rng.uniform(-1.0, 1.0))
            u_zbot = float(self._variant_pose_rng.uniform(-1.0, 1.0))
            q_ang = float(self._variant_pose_rng.uniform(0.0, 2.0 * np.pi))
            feat = (u_rot, u_shear, u_curve, u_ztop, u_zbot, math.sin(q_ang), math.cos(q_ang))
            candidates.append((feat, (u_rot, u_shear, u_curve, u_ztop, u_zbot, q_ang)))

        if self._variant_pose_history and len(candidates) > 1:
            hist_list = list(self._variant_pose_history)
            best_score = -1.0
            best_pair = candidates[0]
            for feat, payload in candidates:
                min_dist = float("inf")
                for h_idx, prev in enumerate(hist_list):
                    rec = 1.0 / (1.0 + 0.045 * h_idx)
                    dist_sq = 0.0
                    for a, b, w in zip(feat, prev, _VARIANT_AXIS_WEIGHTS):
                        diff = a - b
                        dist_sq += w * diff * diff
                    scaled = (dist_sq ** 0.5) / rec
                    if scaled < min_dist:
                        min_dist = scaled
                if min_dist > best_score:
                    best_score = min_dist
                    best_pair = (feat, payload)
            best_feat, best_payload = best_pair
        else:
            best_feat, best_payload = candidates[0]

        self._variant_pose_history.appendleft(best_feat)
        u_rot, u_shear, u_curve, u_ztop, u_zbot, q_ang = best_payload

        rot_delta = u_rot * (2.8 * m_eff + 2.4 * f)
        shear_delta = u_shear * (0.032 * m_eff + 0.035 * f)
        extra_elastic = font_size * (0.012 + 0.014 * abs(u_curve)) * (0.75 + 0.45 * m_eff + 0.45 * f)
        z_amp = float(np.clip(font_size * (0.022 * m_eff + 0.022 * f), 0.0, 1.9))
        quad_bits = int((q_ang / (2.0 * np.pi)) * 4.0) & 0x3
        new_warp_seed = ((quad_bits & 0x3) << 29) | int(self._variant_pose_rng.integers(1, 1 << 29))

        return CharVariation(
            rotation_deg=float(np.clip(var.rotation_deg + rot_delta, -12.5, 13.5)),
            baseline_shift_px=var.baseline_shift_px,
            scale_x=float(np.clip(var.scale_x * (1.0 + u_curve * 0.028 * m_eff), 0.86, 1.15)),
            scale_y=float(np.clip(var.scale_y * (1.0 - u_curve * 0.024 * m_eff), 0.86, 1.15)),
            shear_x=float(np.clip(var.shear_x + shear_delta, -0.15, 0.17)),
            ink_opacity=var.ink_opacity,
            x_offset_px=var.x_offset_px,
            stroke_hi=var.stroke_hi,
            morph_delta=var.morph_delta,
            elastic_amp=float(np.clip(max(var.elastic_amp, extra_elastic), 0.0, 1.85)),
            roughness=max(var.roughness, float(0.10 * m_eff)),
            grad_angle=q_ang,
            grad_strength=max(var.grad_strength, float(0.08 * m_eff)),
            warp_seed=new_warp_seed,
            alpha_gamma=var.alpha_gamma,
            nib_pressure=var.nib_pressure,
            zone_top_px=float(np.clip(var.zone_top_px + u_ztop * z_amp, -2.2, 2.2)),
            zone_bot_px=float(np.clip(var.zone_bot_px + u_zbot * z_amp, -2.2, 2.2)),
        )

    def line_start_offset(self) -> float:
        """Offset horizontal acak tiap awal baris agar rata kiri terasa alami."""
        if self.custom_micro:
            m, f = self.chaos, self._fatigue_t
            flow = float(m ** 1.35)
            wobble = (4.5 * m + 7.5 * flow) + (12.0 * f)
            if wobble <= 1e-6:
                return 2.0
            return float(self.rng.uniform(2.0, 2.0 + wobble))
        wobble = self.session.margin_wobble_px + (10.0 * self._fatigue_t)
        return float(self.rng.uniform(2.0, 2.0 + wobble))

    def indent_jitter_x(self) -> float:
        """Mikro-jitter horizontal halus agar indentasi tetap organik."""
        if self.custom_micro:
            m, f = self.chaos, self._fatigue_t
            amp = 1.6 * m + 1.8 * float(m ** 1.35) + 2.6 * f
            if amp <= 1e-6:
                return 0.0
            return float(self.rng.uniform(-amp, amp))
        amp = 1.0 + 2.0 * self.chaos + 2.2 * self._fatigue_t
        return float(self.rng.uniform(-amp, amp))

    def line_tilt_offset(
        self,
        rel_x: float,
        line_w: Optional[float] = None,
        line_h: Optional[float] = None,
    ) -> float:
        """
        Offset vertikal lintasan baris tulisan (naik-turun & miring organik sepanjang baris).
        Untuk font buatan sendiri, mengikuti lintasan non-repetitif 40 baris yang lembut
        (masih dalam koridor baris kertas, boleh menyentuh garis tipis secara alami).
        """
        if self.custom_micro:
            f, lf = self._fatigue_t, self.line_flow
            if lf <= 1e-6:
                return 0.0
            tr = self._current_line_traj
            eff_w = max(float(line_w or 1000.0), 160.0)
            eff_h = max(float(line_h or 48.0), 18.0)
            t = float(np.clip(float(rel_x) / eff_w, 0.0, 1.0))
            # Tanpa double-tanh di sini — pembatasan koridor tunggal diterapkan di clamp_total_vertical_offset
            raw_ratio = (
                tr.base_y_ratio
                + tr.slope_ratio * (t - 0.45)
                + tr.arch_ratio * (4.0 * t * (1.0 - t) - 0.55)
                + tr.scurve_ratio * math.sin(2.0 * math.pi * t)
                + tr.wiggle_amp_ratio * math.sin(tr.wiggle_freq * 2.0 * math.pi * t + tr.wiggle_phase)
                + (0.040 * f * lf * t)
            )
            return float(raw_ratio * eff_h)

        extra_tilt = 0.004 * self._fatigue_t
        raw_dy = float(rel_x * (self.session.line_tilt_rad + extra_tilt))
        if line_h is not None and line_h > 0:
            lim = float((0.28 + 0.05 * self._fatigue_t) * float(line_h))
            return float(lim * math.tanh(raw_dy / max(lim, 1e-6)))
        return raw_dy

    def clamp_total_vertical_offset(self, total_dy: float, line_h: float, scale: float = 1.0) -> float:
        """
        Batas koridor gabungan tunggal (soft-knee) untuk tilt_dy + word_dy + baseline_shift_px:
        linear hingga 68% batas agar perubahan 0% -> 50% -> 85% -> 100% langsung kontras terlihat,
        lalu melengkung halus mendekati batas agar huruf tidak pernah amblas separuh di bawah garis.
        """
        if not self.custom_micro:
            return float(total_dy)
        lf = self.line_flow
        if lf <= 1e-6:
            return 0.0
        eff_h = max(float(line_h or 48.0), 18.0) * max(float(scale), 0.25)
        f = self._fatigue_t
        up_cap = eff_h * (0.38 + 0.045 * f) * lf
        dn_cap = eff_h * (0.21 + 0.030 * f) * lf

        def _soft_knee(mag: float, cap: float) -> float:
            if cap <= 1e-6:
                return 0.0
            knee = 0.68 * cap
            if mag <= knee:
                return mag
            rem = cap - knee
            return knee + rem * math.tanh((mag - knee) / max(rem, 1e-6))

        if total_dy >= 0.0:
            return float(_soft_knee(total_dy, dn_cap))
        return float(-_soft_knee(-total_dy, up_cap))

    def char_spacing_jitter(self, char_spacing_v: float) -> float:
        """Variasi ritme jarak antarhuruf dalam satu kata."""
        if self.custom_micro:
            m, f = self.chaos, self._fatigue_t
            if m <= 1e-6 and f <= 1e-6:
                return 0.0
            amp = 0.11 * m + 0.15 * f
            return float(self.rng.uniform(-amp * 0.65, amp * 1.0) + 0.055 * f)
        c_eff = min(1.38, self.chaos + 0.42 * self._fatigue_t)
        return float(
            self.rng.uniform(-char_spacing_v * 0.55, char_spacing_v * 0.85) * c_eff
            + self.session.spacing_bias
            + 0.05 * self._fatigue_t
        )

    def word_spacing_factor(self, w_var: float) -> float:
        """Pengali ritme jarak antarkata (1.0 saat 0% kaku, organik saat natural/lelah)."""
        if self.custom_micro:
            m, f = self.chaos, self._fatigue_t
            if m <= 1e-6 and f <= 1e-6:
                return 1.0
            amp = 0.16 * m + 0.24 * f
            bias = 1.0 + 0.09 * f
            return float(bias * (1.0 + self.rng.uniform(-amp * 0.55, amp * 1.0)))
        c_eff = min(1.38, self.chaos + 0.42 * self._fatigue_t)
        jitter = float(self.rng.uniform(-w_var * 0.6, w_var * 1.1) * c_eff)
        return float(self.session.word_space_bias * (1.0 + 0.08 * self._fatigue_t) * (1.0 + jitter))

    def begin_word(self, word: str) -> WordPose:
        """
        Hasilkan mikro-pose unik tingkat kata (Lapis 2) dengan anti-echo terhadap
        3 kemunculan terakhir kata yang sama agar pengulangan kata tidak terasa seragam.
        """
        if self.custom_micro and self.chaos <= 1e-6 and self._fatigue_t <= 1e-6 and self.line_flow <= 1e-6:
            return WordPose(
                word_tilt_rad=0.0,
                word_y_offset_px=0.0,
                envelope_mode=0,
                envelope_amp=0.0,
                ink_flow_bias=0.0,
                warp_phase_quadrant=0,
                spacing_mul=1.0,
            )
        key = "".join(ch for ch in (word or "").lower() if ch.isalnum())
        c = min(1.38, self.chaos + 0.42 * self._fatigue_t)
        scale_i = self._intensity
        history = self._word_history.get(key) if len(key) >= 2 else None
        k_cands = 5 if history else 1

        candidates = []
        for _ in range(k_cands):
            u_tilt = float(self.rng.uniform(-1.0, 1.0))
            u_y = float(self.rng.uniform(-1.0, 1.0))
            env_mode = int(self.rng.integers(0, 4))
            quad = int(self.rng.integers(0, 4))
            u_sp = float(self.rng.uniform(-1.0, 1.0))
            angle_env = env_mode * (np.pi * 0.5)
            angle_q = quad * (np.pi * 0.5)
            feat = (
                u_tilt,
                u_y,
                float(np.sin(angle_env)),
                float(np.cos(angle_env)),
                float(np.sin(angle_q)),
                float(np.cos(angle_q)),
                u_sp,
            )
            candidates.append((feat, (u_tilt, u_y, env_mode, quad, u_sp)))

        best_feat, best_payload = _pick_repelled_candidate(
            candidates,
            list(history) if history else (),
            _WORD_AXIS_WEIGHTS,
            _WORD_RECENCY_WEIGHTS,
        )
        if len(key) >= 2:
            if key not in self._word_history:
                self._word_history[key] = deque(maxlen=3)
            self._word_history[key].appendleft(best_feat)

        u_tilt, u_y, env_mode, quad, u_sp = best_payload
        if self.custom_micro:
            m, f, lf = self.chaos, self._fatigue_t, self.line_flow
            flow = float(m ** 1.35)
            # Naik-turun & kemiringan antarkata diskalakan linear oleh line_flow (independen dari Natural)
            word_tilt = float(u_tilt * (0.022 + 0.010 * f) * lf)
            word_y = float(u_y * (0.095 + 0.030 * f) * lf)
            env_amp = float(self.rng.uniform(0.010, 0.024) * (m + 1.1 * f))
            ink_flow = float(self.rng.uniform(-0.04, 0.04) * (m + 1.1 * f))
            spacing_mul = float(1.0 + u_sp * (0.042 * m + 0.030 * flow + 0.075 * f))
        else:
            max_tilt = 0.013 * scale_i * c
            word_tilt = float(u_tilt * max_tilt)
            word_y = float(u_y * 0.055 * scale_i * c)
            env_amp = float(self.rng.uniform(0.025, 0.068) * min(scale_i, 1.2) * c)
            ink_flow = float(self.rng.uniform(-0.08, 0.08) * (0.4 + 0.6 * c))
            spacing_mul = float(1.0 + u_sp * 0.055 * scale_i * c)

        return WordPose(
            word_tilt_rad=word_tilt,
            word_y_offset_px=word_y,
            envelope_mode=env_mode,
            envelope_amp=env_amp,
            ink_flow_bias=ink_flow,
            warp_phase_quadrant=quad,
            spacing_mul=spacing_mul,
        )

    def next(
        self,
        font_size: int,
        char: Optional[str] = None,
        word_pose: Optional[WordPose] = None,
        char_norm_pos: float = 0.5,
    ) -> CharVariation:
        """
        Hasilkan variasi per kemunculan karakter dengan Lapis 1..5:
        anti-repetition Best-of-K, pose amplop kata, baseline aperiodik OU+dual-sin,
        ketebalan alpha sub-piksel kontinu, & deformasi zona ascender/descender.
        """
        v = self.var
        s = self.session
        c = min(1.38, self.chaos + 0.42 * self._fatigue_t)
        profile = WEIGHT_PROFILES[self.ink_weight]
        self._char_step += 1

        if self.custom_micro:
            m, f = self.chaos, self._fatigue_t
            is_tiny_punct = char is not None and char in _TINY_PUNCT
            stroke_f, morph_f, gamma_mid = _FAITHFUL_WEIGHT[self.ink_weight]
            if font_size < 25:
                stroke_f = min(stroke_f, 1)
            if is_tiny_punct or font_size < 22:
                morph_f = 0
            if is_tiny_punct:
                gamma_mid = min(gamma_mid, 1.0)

            # Mode 0% (Asli Kaku) & tanpa lelah -> 100% murni tanpa variasi bentuk huruf
            # (alur vertikal tetap mengikuti line_flow jika > 0 agar slider Alur benar-benar independen)
            if m <= 1e-6 and f <= 1e-6:
                lf = self.line_flow
                if lf <= 1e-6:
                    self._ou_state = 0.0
                    pure_baseline = 0.0
                else:
                    tr = self._current_line_traj
                    harm1 = math.sin(self._char_step * s.baseline_wave_freq + s.baseline_wave_phase + tr.wave_phase1)
                    harm2 = math.sin(self._char_step * s.baseline_wave_freq2 + s.baseline_wave_phase2 + tr.wave_phase2)
                    harm3 = math.sin(self._char_step * (s.baseline_wave_freq * self._wave_freq3_mul) + tr.wave_phase3)
                    wave_y = (0.50 * harm1 + 0.30 * harm2 + 0.20 * harm3) * (0.042 * lf) * font_size
                    ou_sigma = font_size * (0.024 * lf)
                    ou_cap = max(font_size * (0.080 * lf), 0.35)
                    self._ou_state = float(np.clip(0.74 * self._ou_state + self.rng.normal(0.0, ou_sigma), -ou_cap, ou_cap))
                    char_bounce = float(self.rng.uniform(-1.0, 1.0)) * font_size * (0.045 * lf)
                    pure_baseline = float(np.clip(wave_y + self._ou_state + char_bounce, -0.22 * font_size * lf, 0.15 * font_size * lf))
                return CharVariation(
                    rotation_deg=0.0,
                    baseline_shift_px=pure_baseline,
                    scale_x=1.0,
                    scale_y=1.0,
                    shear_x=0.0,
                    ink_opacity=1.0,
                    x_offset_px=0.0,
                    stroke_hi=stroke_f,
                    morph_delta=morph_f,
                    elastic_amp=0.0,
                    roughness=0.0,
                    grad_angle=0.0,
                    grad_strength=0.0,
                    warp_seed=0,
                    alpha_gamma=gamma_mid,
                    nib_pressure=1.0,
                    zone_top_px=0.0,
                    zone_bot_px=0.0,
                )

            # Lapis 1 (Micro-Natural + Progressive Fatigue): jaga identitas huruf asli,
            # hilangkan kemiripan piksel copy-paste & kaku tegak lurus
            ch_key = char if (char is not None and not is_tiny_punct and not char.isspace()) else None
            history = self._char_history.get(ch_key) if ch_key is not None else None
            k_cands = 5 if history else 1
            cands = []
            for _ in range(k_cands):
                u_rot = float(self.rng.uniform(-1.0, 1.0))
                u_shear = float(self.rng.uniform(-1.0, 1.0))
                u_scale = float(self.rng.uniform(-1.0, 1.0))
                u_aspect = float(self.rng.uniform(-1.0, 1.0))
                u_bounce = float(self.rng.uniform(-1.0, 1.0))
                u_gamma = float(self.rng.uniform(-1.0, 1.0))
                u_ztop = 0.0 if is_tiny_punct else float(self.rng.uniform(-1.0, 1.0))
                u_zbot = 0.0 if is_tiny_punct else float(self.rng.uniform(-1.0, 1.0))
                feat = (u_rot, u_shear, u_scale, u_aspect, u_bounce, u_gamma, u_ztop, u_zbot, 0.0)
                cands.append((feat, (u_rot, u_shear, u_scale, u_aspect, u_bounce, u_gamma, u_ztop, u_zbot)))
            best_feat, best_raw = _pick_repelled_candidate(
                cands,
                list(history) if history else (),
                _CHAR_AXIS_WEIGHTS,
                _CHAR_RECENCY_WEIGHTS,
            )
            if ch_key is not None:
                if ch_key not in self._char_history:
                    self._char_history[ch_key] = deque(maxlen=4)
                self._char_history[ch_key].appendleft(best_feat)
            u_rot, u_shear, u_scale, u_aspect, u_bounce, u_gamma, u_ztop, u_zbot = best_raw

            flow = float(m ** 1.35)
            tr = self._current_line_traj

            # Sudut pena organik (bentuk huruf tetap utuh, hanya kemiringan menulisnya hidup)
            rot = float(np.clip(u_rot * (2.6 * m + 2.8 * flow + 4.5 * f) + (1.4 * f), -11.5, 12.5))
            shear = float(np.clip(u_shear * (0.030 * m + 0.065 * f) + (0.036 * f), -0.14, 0.16))

            # Alur baseline aperiodik 3-harmonik + OU random walk (linear terhadap line_flow)
            lf = self.line_flow
            if lf <= 1e-6:
                self._ou_state = 0.0
                baseline = 0.0
            else:
                harm1 = math.sin(self._char_step * s.baseline_wave_freq + s.baseline_wave_phase + tr.wave_phase1)
                harm2 = math.sin(self._char_step * s.baseline_wave_freq2 + s.baseline_wave_phase2 + tr.wave_phase2)
                harm3 = math.sin(self._char_step * (s.baseline_wave_freq * self._wave_freq3_mul) + tr.wave_phase3)
                wave_amp = (0.042 + 0.018 * f) * lf
                wave_y = (0.50 * harm1 + 0.30 * harm2 + 0.20 * harm3) * wave_amp * font_size
                ou_sigma = font_size * (0.024 + 0.012 * f) * lf
                ou_cap = max(font_size * (0.080 + 0.030 * f) * lf, 0.35)
                self._ou_state = float(np.clip(0.74 * self._ou_state + self.rng.normal(0.0, ou_sigma), -ou_cap, ou_cap))
                char_bounce = u_bounce * font_size * (0.045 + 0.018 * f) * lf
                baseline = float(np.clip(wave_y + self._ou_state + char_bounce, -0.22 * font_size * lf, 0.15 * font_size * lf))

            # Mikro-skala & aspek tetap sangat ketat agar anatomi huruf asli 98% utuh
            env_delta = 0.0
            if word_pose is not None and not is_tiny_punct:
                t_pos = float(np.clip(char_norm_pos, 0.0, 1.0))
                if word_pose.envelope_mode == 1:
                    env_delta = (t_pos - 0.5) * 2.0 * word_pose.envelope_amp
                elif word_pose.envelope_mode == 2:
                    env_delta = (0.5 - t_pos) * 2.0 * word_pose.envelope_amp
                elif word_pose.envelope_mode == 3:
                    env_delta = (1.0 - ((t_pos - 0.5) * 2.0) ** 2 - 0.5) * 2.0 * word_pose.envelope_amp
            size_v = 0.038 * m + 0.060 * f
            aspect_v = 0.028 * m + 0.048 * f
            base_scale = 1.0 + (u_scale * size_v * 0.65) + env_delta
            scale_x = float(np.clip(base_scale + u_aspect * aspect_v * 0.85, 0.88, 1.13))
            scale_y = float(np.clip(base_scale - u_aspect * aspect_v * 0.85, 0.88, 1.13))

            # Mikro-elastic warp tetap sangat halus (tidak mendistorsi bentuk huruf asli)
            elastic_raw = font_size * (0.011 * m + 0.025 * f) * float(self.rng.uniform(0.72, 1.25))
            elastic_amp = float(np.clip(elastic_raw, 0.0, 1.55))

            # Zona ascender/descender hanya longgar perlahan saat tangan lelah aktif
            if is_tiny_punct or font_size < 14 or f <= 1e-6:
                zone_top_px = 0.0
                zone_bot_px = 0.0
            else:
                z_mul = 1.0 if (char is None or char in _TAILED_OR_TALL) else 0.55
                z_amp = float(np.clip(font_size * 0.036 * f * z_mul, 0.0, 2.2))
                zone_top_px = float(u_ztop * z_amp)
                zone_bot_px = float(u_zbot * z_amp)

            x_jitter = float(self.rng.uniform(-1.0, 1.0) * (0.45 * m + 0.95 * f))
            opacity = float(np.clip(1.0 - self.rng.uniform(0.0, 0.055 * m + 0.13 * f), 0.76, 1.0))
            alpha_gamma = float(np.clip(gamma_mid + u_gamma * (0.055 * m + 0.085 * f), 0.78, 1.22))
            if is_tiny_punct:
                alpha_gamma = min(alpha_gamma, 1.02)
            flow_shift = (word_pose.ink_flow_bias * (0.5 - float(np.clip(char_norm_pos, 0.0, 1.0)))) if word_pose else 0.0
            nib_pressure = float(np.clip(1.0 + flow_shift + self.rng.uniform(-0.03, 0.03) * (m + f), 0.88, 1.10))
            roughness = float(0.10 * m + 0.18 * f)
            grad_angle = float(self.rng.uniform(0, 2 * np.pi))
            grad_strength = float(0.07 * m + 0.15 * f)

            quad_bits = int(word_pose.warp_phase_quadrant) if word_pose is not None else int(self.rng.integers(0, 4))
            if ch_key is not None:
                prev_q = self._last_quadrant.get(ch_key)
                if prev_q is not None and prev_q == quad_bits:
                    quad_bits = (quad_bits + 1 + int(self.rng.integers(0, 3))) & 0x3
                self._last_quadrant[ch_key] = quad_bits
            warp_seed = ((quad_bits & 0x3) << 29) | int(self.rng.integers(0, 1 << 29))

            return CharVariation(
                rotation_deg=rot,
                baseline_shift_px=baseline,
                scale_x=scale_x,
                scale_y=scale_y,
                shear_x=shear,
                ink_opacity=opacity,
                x_offset_px=x_jitter,
                stroke_hi=stroke_f,
                morph_delta=morph_f,
                elastic_amp=elastic_amp,
                roughness=roughness,
                grad_angle=grad_angle,
                grad_strength=grad_strength,
                warp_seed=warp_seed,
                alpha_gamma=alpha_gamma,
                nib_pressure=nib_pressure,
                zone_top_px=zone_top_px,
                zone_bot_px=zone_bot_px,
            )

        is_tiny_punct = char is not None and char in _TINY_PUNCT
        ch_key = char if (char is not None and not is_tiny_punct and not char.isspace()) else None
        history = self._char_history.get(ch_key) if ch_key is not None else None
        k_cands = 5 if history else 1

        # Lapis 1: Best-of-K blue-noise candidate sampling dalam ruang ternormalisasi [-1, 1]
        candidates = []
        strokes_arr = profile["strokes"]
        max_stroke = max(max(strokes_arr), 1)
        for _ in range(k_cands):
            u_rot = float(self.rng.uniform(-1.0, 1.0))
            u_shear = float(self.rng.uniform(-1.0, 1.0))
            u_scale = float(self.rng.uniform(-1.0, 1.0))
            u_aspect = float(self.rng.uniform(-1.0, 1.0))
            u_bounce = float(self.rng.uniform(-1.0, 1.0))
            u_gamma = float(self.rng.uniform(-1.0, 1.0))
            u_ztop = 0.0 if is_tiny_punct else float(self.rng.uniform(-1.0, 1.0))
            u_zbot = 0.0 if is_tiny_punct else float(self.rng.uniform(-1.0, 1.0))
            stroke_pick = int(self.rng.choice(strokes_arr))
            feat = (
                u_rot,
                u_shear,
                u_scale,
                u_aspect,
                u_bounce,
                u_gamma,
                u_ztop,
                u_zbot,
                float(stroke_pick / max_stroke),
            )
            candidates.append((feat, (u_rot, u_shear, u_scale, u_aspect, u_bounce, u_gamma, u_ztop, u_zbot, stroke_pick)))

        best_feat, best_raw = _pick_repelled_candidate(
            candidates,
            list(history) if history else (),
            _CHAR_AXIS_WEIGHTS,
            _CHAR_RECENCY_WEIGHTS,
        )
        if ch_key is not None:
            if ch_key not in self._char_history:
                self._char_history[ch_key] = deque(maxlen=4)
            self._char_history[ch_key].appendleft(best_feat)

        u_rot, u_shear, u_scale, u_aspect, u_bounce, u_gamma, u_ztop, u_zbot, stroke_hi = best_raw

        # Rotasi = bias sesi + acak ter-repel (diskalakan chaos; clip menjaga keterbacaan)
        rot_range = v.get("rotation_range", [-12, 12])
        rot_mid = 0.5 * (rot_range[0] + rot_range[1]) * 1.35
        rot_half = 0.5 * (rot_range[1] - rot_range[0]) * 1.35
        rot = float(s.slant_rot_deg + (rot_mid + u_rot * rot_half) * c)
        rot = float(np.clip(rot, -22.0, 22.0))

        # Lapis 3: Dual-incommensurate sinusoid + Ornstein-Uhlenbeck AR(1) aperiodik
        harm1 = np.sin(self._char_step * s.baseline_wave_freq + s.baseline_wave_phase)
        harm2 = np.sin(self._char_step * s.baseline_wave_freq2 + s.baseline_wave_phase2)
        wave_y = (0.68 * harm1 + 0.32 * harm2) * s.baseline_wave_amp * font_size

        ou_sigma = font_size * self._ou_sigma_ratio * c
        ou_cap = max(font_size * 0.085 * c, 0.5)
        self._ou_state = float(np.clip(0.72 * self._ou_state + self.rng.normal(0.0, ou_sigma), -ou_cap, ou_cap))

        drift_range = v.get("baseline_drift_range", [-0.11, 0.11])
        drift_mid = 0.5 * (drift_range[0] + drift_range[1]) * 1.45 * font_size
        drift_half = 0.5 * (drift_range[1] - drift_range[0]) * 1.45 * font_size
        char_bounce = (drift_mid + u_bounce * drift_half) * c
        baseline = float(np.clip(wave_y + self._ou_state + char_bounce, -0.22 * font_size, 0.22 * font_size))

        # Lapis 2: Terapkan Word Envelope di atas Skala X dan Y independen
        size_v = float(v.get("size_variation", 0.14)) * 1.35 * c
        aspect_v = float(v.get("aspect_jitter", 0.12)) * 1.35 * c
        env_delta = 0.0
        if word_pose is not None and not is_tiny_punct:
            t = float(np.clip(char_norm_pos, 0.0, 1.0))
            if word_pose.envelope_mode == 1:
                env_delta = (t - 0.5) * 2.0 * word_pose.envelope_amp
            elif word_pose.envelope_mode == 2:
                env_delta = (0.5 - t) * 2.0 * word_pose.envelope_amp
            elif word_pose.envelope_mode == 3:
                env_delta = (1.0 - ((t - 0.5) * 2.0) ** 2 - 0.5) * 2.0 * word_pose.envelope_amp

        base_scale = 1.0 + (u_scale * size_v * 0.55) + env_delta
        scale_x = float(np.clip(s.scale_x_bias * (base_scale + u_aspect * aspect_v * 0.9), 0.74, 1.30))
        scale_y = float(np.clip(s.scale_y_bias * (base_scale - u_aspect * aspect_v * 0.9), 0.74, 1.30))

        # Shear = slant sesi + acak ter-repel per huruf
        sh_range = v.get("shear_range", [-0.12, 0.12])
        sh_mid = 0.5 * (sh_range[0] + sh_range[1]) * 1.3
        sh_half = 0.5 * (sh_range[1] - sh_range[0]) * 1.3
        shear = float(np.clip(s.slant_shear + (sh_mid + u_shear * sh_half) * c, -0.26, 0.26))

        # Opacity bervariasi terasa namun tetap terbaca (efek tekanan tinta bolpoin)
        op_lo, op_hi = v.get("ink_opacity_range", [0.76, 1.0])
        raw_op = float(self.rng.uniform(max(0.68, op_lo - 0.06), op_hi))
        opacity = float(op_hi - (op_hi - raw_op) * (0.35 + 0.65 * c))

        jx_max = min(float(v.get("char_x_jitter", 0.9)) * 1.3, max(font_size * 0.04, 0.9))
        x_jitter = float(self.rng.uniform(-jx_max, jx_max)) * c

        # Ketebalan per huruf mengikuti ink_weight (diskrit + alpha_gamma kontinu di Lapis 4)
        if font_size < 25:
            stroke_hi = min(stroke_hi, 2 if self.ink_weight == "bold" else 1)

        r_morph = float(self.rng.random())
        if not is_tiny_punct and r_morph < profile["erode_prob"] and font_size >= 22:
            morph_delta = -1
        elif not is_tiny_punct and r_morph > 1.0 - profile["dilate_prob"] and font_size >= 26:
            morph_delta = 1
        else:
            morph_delta = 0

        # Lapis 4: Variasi ketebalan sub-piksel kontinu & aliran tekanan pena dalam kata
        if self.ink_weight == "thin":
            g_mid, g_span = 1.08, 0.14
        elif self.ink_weight == "bold":
            g_mid, g_span = 0.86, 0.14
        else:
            g_mid, g_span = 1.00, 0.18
        alpha_gamma = float(np.clip(g_mid + u_gamma * g_span * (0.45 + 0.55 * c), 0.72, 1.24))
        if is_tiny_punct:
            alpha_gamma = min(alpha_gamma, 1.02)

        flow_shift = (word_pose.ink_flow_bias * (0.5 - float(np.clip(char_norm_pos, 0.0, 1.0)))) if word_pose else 0.0
        nib_pressure = float(np.clip(1.0 + flow_shift + self.rng.uniform(-0.05, 0.05) * (0.4 + 0.6 * c), 0.85, 1.12))

        # Lapis 5: Zone-split ascender/descender perturbation (pseudo-allograph)
        if is_tiny_punct or font_size < 14:
            zone_top_px = 0.0
            zone_bot_px = 0.0
        else:
            zone_ratio = self._zone_ratio
            char_zone_mul = 1.0 if (char is None or char in _TAILED_OR_TALL) else 0.55
            max_zone = max(2.8, font_size * 0.075)
            zone_amp = float(np.clip(font_size * zone_ratio * char_zone_mul, 0.0, max_zone)) * c
            zone_top_px = float(u_ztop * zone_amp)
            zone_bot_px = float(u_zbot * zone_amp)

        # Deformasi elastis mulus (4x4) dengan polaritas kuadran anti-korelasi antar huruf/kata kembar
        elastic_base = float(v.get("elastic_warp", 0.048)) * 1.5
        elastic_raw = float(
            np.clip(font_size * elastic_base * self.rng.uniform(0.7, 1.55), 0.7, 2.9)
        )
        elastic_amp = float(elastic_raw * c)

        rough_raw = float(v.get("roughness", 0.26)) * float(self.rng.uniform(0.6, 1.5))
        roughness = float(rough_raw * (0.45 + 0.55 * c))
        grad_angle = float(self.rng.uniform(0, 2 * np.pi))
        grad_strength = float(self.rng.uniform(0.10, 0.34)) * (0.35 + 0.65 * c)

        quad_bits = int(word_pose.warp_phase_quadrant) if word_pose is not None else int(self.rng.integers(0, 4))
        if ch_key is not None:
            prev_q = self._last_quadrant.get(ch_key)
            if prev_q is not None and prev_q == quad_bits:
                quad_bits = (quad_bits + 1 + int(self.rng.integers(0, 3))) & 0x3
            self._last_quadrant[ch_key] = quad_bits

        rand_29 = int(self.rng.integers(0, 1 << 29))
        warp_seed = ((quad_bits & 0x3) << 29) | rand_29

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
            alpha_gamma=alpha_gamma,
            nib_pressure=nib_pressure,
            zone_top_px=zone_top_px,
            zone_bot_px=zone_bot_px,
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
    max_zone_hi = max(abs(var.zone_top_px), abs(var.zone_bot_px)) * hi_scale
    has_elastic = amp_hi >= 0.2 and w_in >= 10 and h_in >= 10
    has_zone = max_zone_hi >= 0.05 and h_in >= 10
    pad_warp = int(np.ceil((amp_hi * 2.0 if has_elastic else 0.0) + (max_zone_hi + 1.0 if has_zone else 0.0)))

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

    if has_zone:
        # Lapis 5: Kurva halus zona ascender (oy < 0) & descender (oy > 0) tanpa memutus baseline
        ny_zone = np.clip(oy / np.float32(max(h_in * 0.42 * max(var.scale_y, 0.75), 4.0)), -1.0, 1.0)
        w_top = np.power(np.maximum(0.0, -ny_zone), 1.4).astype(np.float32)
        w_bot = np.power(np.maximum(0.0, ny_zone), 1.4).astype(np.float32)
        zone_shift_x = np.float32(var.zone_top_px * hi_scale) * w_top + np.float32(var.zone_bot_px * hi_scale) * w_bot
        map_x = map_x - zone_shift_x

    if has_elastic:
        # Ambil 2x2x2=8 deviasi interior deterministik dari warp_seed + polaritas kuadran
        s_val = np.uint64(var.warp_seed & 0x1FFFFFFF)
        sign_x = 1.0 if ((var.warp_seed >> 29) & 1) == 0 else -1.0
        sign_y = 1.0 if ((var.warp_seed >> 30) & 1) == 0 else -1.0
        grid = np.zeros((4, 4, 2), dtype=np.float32)
        for idx, (gy_i, gx_i) in enumerate(((1, 1), (1, 2), (2, 1), (2, 2))):
            h1 = ((s_val * np.uint64(2654435761 + idx * 31337)) >> np.uint64(16)) & np.uint64(0xFFFF)
            h2 = ((s_val * np.uint64(1597334677 + idx * 97531)) >> np.uint64(16)) & np.uint64(0xFFFF)
            h3 = ((s_val * np.uint64(2246822519 + idx * 54321)) >> np.uint64(16)) & np.uint64(0xFFFF)
            h4 = ((s_val * np.uint64(3266489917 + idx * 19283)) >> np.uint64(16)) & np.uint64(0xFFFF)
            nx_val = ((float(h1) + float(h2)) / 65535.0 - 1.0) * 1.45 * amp_hi * sign_x
            ny_val = ((float(h3) + float(h4)) / 65535.0 - 1.0) * 1.45 * amp_hi * sign_y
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
    Terapkan warp elastis + zona ascender/descender + scale/rotasi/shear dalam SATU pass hi-res,
    downsample INTER_AREA, lalu terapkan ketebalan alpha sub-piksel & tekanan nib.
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
        target_h = max(2, int(round(out_hi_h / hs)))
        alpha = cv2.resize(alpha_hi, (target_w, target_h), interpolation=cv2.INTER_AREA).astype(np.float32)
    else:
        target_h = max(2, out_hi_h)
        target_w = max(2, out_hi_w)
        alpha = alpha_hi.astype(np.float32)

    if abs(var.alpha_gamma - 1.0) > 0.01:
        a_norm = np.clip(alpha * np.float32(1.0 / 255.0), 0.0, 1.0)
        alpha = np.power(a_norm, np.float32(var.alpha_gamma)) * np.float32(255.0)

    r, g, b = ink_color
    h_out, w_out = alpha.shape

    if h_out > 0 and w_out > 0:
        nx = np.linspace(-0.5, 0.5, w_out, dtype=np.float32)[None, :]
        ny = np.linspace(-0.5, 0.5, h_out, dtype=np.float32)[:, None]
        proj = nx * np.float32(np.cos(var.grad_angle)) + ny * np.float32(np.sin(var.grad_angle))
        pressure_mod = np.clip(
            (1.0 + proj * np.float32(var.grad_strength)) * np.float32(var.nib_pressure),
            0.70,
            1.15,
        )

        grain_amp = np.float32(min(0.06, var.roughness * 0.10))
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
