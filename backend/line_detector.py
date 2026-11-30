"""
line_detector.py  (v5 — Directional Ridge Map + Consensus Viterbi DP Wave Tracker)
---------------------------------------------------------------------------------
Detektor garis presisi tinggi untuk kertas buku tulis (datar, miring, melengkung,
atau bergelombang tajam).

Arsitektur 2-Pass Viterbi Dynamic Programming:
  1. Multi-Scale Vertical BlackHat + Vertical-Stroke Suppression:
     Menghilangkan bayangan pencahayaan & menekan coretan/lipatan vertikal.
  2. Steerable Oriented Line Filter Bank (-16° s/d +16°):
     Mengambil respons maksimum dari 7 sudut kemiringan sehingga tekukan/gelombang
     garis yang tajam tetap terdeteksi 100% utuh (tidak terpotong MORPH_OPEN kaku).
  3. Pitch Estimation (Autocorrelation) + Peak Detection + Internal Gap Fill.
  4. Pass-1 Viterbi DP per baris pada kolom rapat (dx ≈ 4-6 px):
     Melacak jalur optimal y(x) secara global dari anchor tengah ke kiri & kanan
     dengan penalti kelengkungan, mampu melompati area tertutup teks/noda.
  5. Consensus Page-Wave + Pass-2 Joint Refinement:
     Mengambil gelombang median halaman dari baris-baris terkuat sebagai panduan
     koridor sempit (±0.38 pitch) dengan jaminan garis tidak saling bersilangan.
"""

from __future__ import annotations
import cv2
import numpy as np
from dataclasses import dataclass, field
from typing import List, Optional, Sequence, Tuple
import base64


@dataclass
class LineRegion:
    y_start: int
    y_end: int
    x_start: int
    x_end: int
    confidence: float
    index: int
    y_baseline: int
    curve_points: List[Tuple[int, float]] = field(default_factory=list)

    def y_at(self, x: float) -> float:
        if not self.curve_points:
            return float(self.y_baseline)
        xs = [p[0] for p in self.curve_points]
        ys = [p[1] for p in self.curve_points]
        return float(np.interp(x, xs, ys))

    def slope_deg_at(self, x: float, span: float = 16.0) -> float:
        if len(self.curve_points) < 2:
            return 0.0
        y1 = self.y_at(x - span * 0.5)
        y2 = self.y_at(x + span * 0.5)
        return float(np.degrees(np.arctan2(y2 - y1, span)))


# ─── Tahap 1: Multi-Scale Directional Ridge Map ──────────────────────────────

def _build_oriented_kernels(length: int = 21, angles_deg=(-16, -10, -5, 0, 5, 10, 16)) -> List[np.ndarray]:
    """Bangun bank kernel garis tipis berorientasi untuk filter directional."""
    ksize = length | 1
    center = ksize // 2
    base = np.zeros((ksize, ksize), dtype=np.float32)
    base[center, :] = 1.0
    # Tambah bobot tipis di baris atas/bawah pusat agar tidak aliasing di sudut miring
    if center > 0 and center + 1 < ksize:
        base[center - 1, :] = 0.25
        base[center + 1, :] = 0.25

    kernels = []
    for ang in angles_deg:
        M = cv2.getRotationMatrix2D((center, center), ang, 1.0)
        rot = cv2.warpAffine(base, M, (ksize, ksize), flags=cv2.INTER_LINEAR)
        s = float(rot.sum())
        if s > 1e-6:
            rot /= s
        kernels.append(rot)
    return kernels


def _extract_ridge_map(gray: np.ndarray) -> np.ndarray:
    """
    Hasilkan peta kekuatan garis horizontal-miring (float32) bebas bayangan
    dan bebas artefak ambang biner.
    """
    h, w = gray.shape

    # 1. Multi-scale vertical BlackHat untuk garis tipis & garis sedang
    k1 = max(int(h * 0.012) | 1, 7)
    k2 = max(int(h * 0.024) | 1, 13)
    k1 = min(k1, 17)
    k2 = min(k2, 27)

    bh1 = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (1, k1))).astype(np.float32)
    bh2 = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (1, k2))).astype(np.float32)
    bh = np.maximum(bh1, bh2 * 0.85)

    # 2. Tekan fitur vertikal kuat (lipatan jilid, garis margin vertikal, tangkai huruf)
    kv = max(int(w * 0.015) | 1, 9)
    kv = min(kv, 21)
    bh_v = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (kv, 1))).astype(np.float32)
    # Kurangi komponen yang lebih dominan vertikal
    supp = np.maximum(bh - 0.65 * bh_v, 0.0)

    # 3. Directional Oriented Line Filter Bank (-16°..+16°)
    k_len = max(min(int(w * 0.025) | 1, 25), 15)
    kernels = _build_oriented_kernels(length=k_len)
    dir_max = np.zeros_like(supp)
    for kern in kernels:
        resp = cv2.filter2D(supp, cv2.CV_32F, kern)
        dir_max = np.maximum(dir_max, resp)

    # 4. Kontras lokal vertikal (ridge sharpness): kurangi baseline blur vertikal
    # agar titik/blok gelap lebar (tulisan tebal / noda) tidak menipu pelacak
    blur_v = cv2.GaussianBlur(dir_max, (1, max((k2 | 1), 11)), 0)
    ridge = np.maximum(dir_max - 0.55 * blur_v, 0.0)

    return ridge


# ─── Tahap 2: Autocorrelation Pitch & Anchor Peaks ───────────────────────────

def _estimate_pitch_autocorr(proj: np.ndarray, img_h: int) -> int:
    if np.max(proj) < 0.3:
        return max(int(img_h * 0.03), 14)

    sig = np.maximum(proj - np.percentile(proj, 55), 0.0)
    min_d = max(int(img_h * 0.012), 8)
    max_d = max(int(img_h * 0.14), min_d + 6)
    max_d = min(max_d, len(sig) - 2)
    if max_d <= min_d:
        return max(int(img_h * 0.03), 14)

    acf = np.zeros(max_d + 1, dtype=np.float64)
    for d in range(min_d, max_d + 1):
        acf[d] = float(np.mean(sig[:-d] * sig[d:]))

    best_d = int(np.argmax(acf))
    if best_d < min_d or acf[best_d] <= 0:
        return max(int(img_h * 0.03), 14)

    for div in (3, 2):
        sub_d = best_d // div
        if sub_d >= min_d and acf[sub_d] >= 0.55 * acf[best_d]:
            best_d = sub_d
            break

    return max(best_d, 8)


def _find_peaks_1d(arr: np.ndarray, min_dist: int, thresh: float) -> List[int]:
    if len(arr) < 5 or np.max(arr) < thresh:
        return []
    sm = np.convolve(arr, np.array([0.25, 0.5, 0.25]), mode="same")
    cands = []
    for y in range(1, len(sm) - 1):
        if sm[y] >= thresh and sm[y] >= sm[y - 1] and sm[y] >= sm[y + 1]:
            cands.append((y, float(sm[y])))

    cands.sort(key=lambda item: item[1], reverse=True)
    kept: List[int] = []
    for y, _ in cands:
        if all(abs(y - ky) >= min_dist for ky in kept):
            kept.append(y)
    return sorted(kept)


def _fill_internal_gaps(peaks: List[int], pitch: int) -> List[int]:
    if len(peaks) < 2:
        return peaks
    filled = [peaks[0]]
    for y in peaks[1:]:
        prev = filled[-1]
        gap = y - prev
        if gap > pitch * 1.45:
            n_missing = max(round(gap / pitch) - 1, 0)
            for k in range(1, n_missing + 1):
                filled.append(prev + round(k * gap / (n_missing + 1)))
        filled.append(y)
    return sorted(set(filled))


# ─── Tahap 3: Page Margin Detection ──────────────────────────────────────────

def _estimate_paper_box(bgr: np.ndarray) -> Tuple[int, int, int, int, np.ndarray]:
    """
    Estimasi kotak bidang kertas bersih (px0, py0, px1, py1) dalam koordinat `bgr`
    berdasarkan median kecerahan & saturasi area tengah kertas.
    Jika foto sudah full-frame kertas, kembalikan (0, 0, w, h).
    """
    h, w = bgr.shape[:2]
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    ch0, ch1 = int(h * 0.25), max(int(h * 0.75), int(h * 0.25) + 1)
    cw0, cw1 = int(w * 0.25), max(int(w * 0.75), int(w * 0.25) + 1)
    med_v = float(np.median(hsv[ch0:ch1, cw0:cw1, 2]))
    med_s = float(np.median(hsv[ch0:ch1, cw0:cw1, 1]))

    v_lo = max(65.0, med_v * 0.52)
    s_hi = min(110.0, max(55.0, med_s + 45.0))
    mask = ((hsv[:, :, 2] >= v_lo) & (hsv[:, :, 1] <= s_hi)).astype(np.uint8)

    r0, r1 = int(h * 0.15), max(int(h * 0.85), int(h * 0.15) + 1)
    col_cov = mask[r0:r1, :].mean(axis=0)
    xs = np.where(col_cov >= 0.55)[0]
    if len(xs) >= max(int(w * 0.35), 20):
        px0, px1 = int(xs[0]), int(xs[-1]) + 1
    else:
        px0, px1 = 0, w

    c0 = max(px0, cw0)
    c1 = min(px1, cw1)
    if c1 <= c0:
        c0, c1 = cw0, cw1
    row_cov = mask[:, c0:c1].mean(axis=1)
    ys = np.where(row_cov >= 0.65)[0]
    if len(ys) >= max(int(h * 0.35), 20):
        py0, py1 = int(ys[0]), int(ys[-1]) + 1
    else:
        py0, py1 = 0, h

    return px0, py0, px1, py1, mask


def _smooth_bounds_seq(vals: Sequence[float]) -> np.ndarray:
    """Haluskan batas per baris (median 5-tap + Gaussian) agar mengikuti perspektif/kurva tanpa zig-zag."""
    arr = np.asarray(vals, dtype=np.float64)
    n = len(arr)
    if n < 3:
        return arr
    pad = np.pad(arr, 2, mode="edge")
    med = np.array([np.median(pad[i : i + 5]) for i in range(n)], dtype=np.float64)
    return _gaussian_smooth_1d(med, sigma=2.2)


def _find_spread_gutter(
    bh_clean: np.ndarray,
    col_clean: np.ndarray,
    col_vert: np.ndarray,
    ref_e: float,
    px0: int,
    px1: int,
    mid_x: int,
) -> Tuple[Optional[int], Optional[int]]:
    """
    Deteksi celah jilid (spine gutter) pada foto buku terbuka dua halaman,
    baik halaman dominan kanan (celah di kiri) maupun dominan kiri (celah di kanan),
    sambil menolak gradasi bayangan satu halaman.
    """
    paper_w = max(px1 - px0, 20)
    if bh_clean.shape[0] < 24 or paper_w < 60 or ref_e < 0.8:
        return None, None

    gap_thresh = ref_e * 0.38
    med_vert = float(np.median(col_vert[px0:px1]))
    vert_thresh = max(med_vert * 2.5, 2.2)
    smooth_k = np.ones(3, dtype=np.float32) / 3.0

    bands = np.array_split(np.arange(bh_clean.shape[0]), 3)
    band_profs = [
        np.convolve(np.mean(bh_clean[b, :], axis=0), smooth_k, mode="same")
        for b in bands
        if len(b) > 0
    ]
    if len(band_profs) < 2:
        return None, None

    def _scan_side(direction: int) -> Optional[int]:
        hits: List[int] = []
        gaps_outer: List[int] = []
        limit = (px0 + 3) if direction < 0 else (px1 - 4)
        for prof in band_profs:
            streak = 0
            hit_inner: Optional[int] = None
            x = mid_x
            while (x >= limit) if direction < 0 else (x <= limit):
                if prof[x] < gap_thresh:
                    streak += 1
                    if streak >= 4:
                        hit_inner = x - direction * (streak - 1)
                        break
                else:
                    streak = 0
                x += direction
            if hit_inner is not None:
                hits.append(hit_inner)
                gx = hit_inner
                while (gx >= px0 + 2) if direction < 0 else (gx <= px1 - 3):
                    if prof[gx] >= gap_thresh:
                        break
                    gx += direction
                gaps_outer.append(gx)

        if len(hits) < 2 or max(hits) - min(hits) > max(int(paper_w * 0.07), 12):
            return None

        if direction < 0:
            gutter_inner = int(round(float(np.percentile(hits, 85))))
            if gutter_inner > px0 + int(paper_w * 0.42):
                return None
            outer_end = max(min(gaps_outer) - 2, px0 + 2)
            opposite_resume = (
                (outer_end - px0) >= 8
                and float(np.percentile(col_clean[px0 + 2 : outer_end], 75)) >= ref_e * 0.42
            )
            c0 = max(px0 + 2, min(hits) - max(int(paper_w * 0.04), 12))
            c1 = min(px1 - 1, gutter_inner + max(int(paper_w * 0.015), 6))
            crease_near = c1 > c0 and float(np.max(col_vert[c0:c1])) >= vert_thresh
            return gutter_inner if (opposite_resume or crease_near) else None

        gutter_inner = int(round(float(np.percentile(hits, 15))))
        if gutter_inner < px1 - int(paper_w * 0.42):
            return None
        outer_start = min(max(gaps_outer) + 2, px1 - 2)
        opposite_resume = (
            (px1 - outer_start) >= 8
            and float(np.percentile(col_clean[outer_start : px1 - 2], 75)) >= ref_e * 0.42
        )
        c0 = max(px0 + 1, gutter_inner - max(int(paper_w * 0.015), 6))
        c1 = min(px1 - 2, max(hits) + max(int(paper_w * 0.04), 12))
        crease_near = c1 > c0 and float(np.max(col_vert[c0:c1])) >= vert_thresh
        return gutter_inner if (opposite_resume or crease_near) else None

    return _scan_side(-1), _scan_side(+1)


def _clamp_outer_mask_outliers(vals: np.ndarray, is_right: bool, paper_w: int) -> np.ndarray:
    """
    Cari garis perspektif lurus (RANSAC asimetris) dari tepi masker kertas agar
    motif terang di background (sprei putih menempel ke tepi kertas) tidak menarik
    batas keluar, namun garis perspektif tetap mengikuti miring trapesium/kamera.
    """
    n = len(vals)
    if n < 6:
        return vals

    t = np.linspace(-1.0, 1.0, n)
    tol_fit = max(paper_w * 0.008, 3.0)
    top_idx = np.linspace(0, max(n // 3 - 1, 0), min(12, max(n // 3, 1)), dtype=int)
    bot_idx = np.linspace(min(2 * n // 3, n - 1), n - 1, min(12, max(n - 2 * n // 3, 1)), dtype=int)

    best_score = -1e9
    best_coef: Optional[Tuple[float, float]] = None
    for i in top_idx:
        for j in bot_idx:
            if abs(t[j] - t[i]) < 0.25:
                continue
            slope = float((vals[j] - vals[i]) / (t[j] - t[i]))
            intercept = float(vals[i] - slope * t[i])
            pred = slope * t + intercept
            inliers = np.abs(vals - pred) <= tol_fit
            # Penalti jika garis masuk ke sisi luar background gelap tempat kertas tidak ada
            outside_bg = (vals < pred - tol_fit) if is_right else (vals > pred + tol_fit)
            inward_bias = float(np.median(pred)) * (1e-4 if not is_right else -1e-4)
            score = float(np.sum(inliers)) - 1.5 * float(np.sum(outside_bg)) + inward_bias
            if score > best_score:
                best_score = score
                best_coef = (slope, intercept)

    if best_coef is not None:
        pred0 = best_coef[0] * t + best_coef[1]
        inliers = np.abs(vals - pred0) <= tol_fit
        if int(np.sum(inliers)) >= max(4, n // 4):
            pred = np.polyval(np.polyfit(t[inliers], vals[inliers], 1), t)
        else:
            pred = pred0
    else:
        pred = np.polyval(np.polyfit(t, vals, 1), t)

    tol_out = max(paper_w * 0.008, 3.0)
    tol_in = max(paper_w * 0.035, 16.0)
    if is_right:
        return np.clip(vals, pred - tol_in, pred + tol_out)
    return np.clip(vals, pred - tol_out, pred + tol_in)


def _per_row_mask_bounds(
    paper_mask: Optional[np.ndarray],
    line_ys: List[int],
    w_rad: int,
    px0: int,
    px1: int,
    img_h: int,
    img_w: int,
) -> Tuple[np.ndarray, np.ndarray, bool, bool]:
    """Hitung tepi kiri & kanan bidang kertas secara terhalus untuk tiap baris."""
    n = len(line_ys)
    if paper_mask is None or n == 0:
        return (
            np.full(n, float(px0), dtype=np.float64),
            np.full(n, float(px1), dtype=np.float64),
            px0 > 3,
            px1 < img_w - 3,
        )

    mid_c = max(0, min((px0 + px1) // 2, img_w - 1))
    min_span = max(int(img_w * 0.30), 20)
    raw_l: List[float] = []
    raw_r: List[float] = []
    for yc in line_ys:
        wy0 = max(0, yc - w_rad)
        wy1 = min(img_h, yc + w_rad + 1)
        col_cov = paper_mask[wy0:wy1, :].mean(axis=0)
        # Telusuri bidang kertas kontinyu dari tengah ke kiri/kanan agar objek
        # terang terpisah di background (motif sprei/meja) tidak menarik batas kertas.
        l_edge = 0
        streak = 0
        for x in range(mid_c, -1, -1):
            if col_cov[x] < 0.42:
                streak += 1
                if streak >= 4:
                    l_edge = x + streak
                    break
            else:
                streak = 0
        r_edge = img_w
        streak = 0
        for x in range(mid_c, img_w):
            if col_cov[x] < 0.42:
                streak += 1
                if streak >= 4:
                    r_edge = x - streak + 1
                    break
            else:
                streak = 0

        if r_edge - l_edge >= min_span:
            raw_l.append(float(l_edge))
            raw_r.append(float(r_edge))
        else:
            raw_l.append(float(px0))
            raw_r.append(float(px1))

    has_bg_l = px0 > 3 and float(np.median(raw_l)) > 3.0
    has_bg_r = px1 < img_w - 3 and float(np.median(raw_r)) < float(img_w - 3)
    pw_box = max(px1 - px0, 20)
    arr_l = _clamp_outer_mask_outliers(np.asarray(raw_l, dtype=np.float64), False, pw_box) if has_bg_l else np.full(n, float(px0), dtype=np.float64)
    arr_r = _clamp_outer_mask_outliers(np.asarray(raw_r, dtype=np.float64), True, pw_box) if has_bg_r else np.full(n, float(px1), dtype=np.float64)
    sm_l = _smooth_bounds_seq(arr_l) if has_bg_l else arr_l
    sm_r = _smooth_bounds_seq(arr_r) if has_bg_r else arr_r
    return sm_l, sm_r, has_bg_l, has_bg_r


def _detect_page_bounds(
    gray: np.ndarray,
    ridge_map: np.ndarray,
    line_ys: List[int],
    pitch: int,
    paper_box: Optional[Tuple[int, int, int, int]] = None,
    paper_mask: Optional[np.ndarray] = None,
) -> List[Tuple[int, int]]:
    """
    Hitung rentang tulis [x_start, x_end] per baris secara individual mengikuti:
      1) perspektif / kemiringan & kelengkungan tepi kertas per baris,
      2) lengkung celah jilid (buku terbuka 2 halaman) atau ujung garis tercetak,
      3) garis margin vertikal (miring maupun tegak) jika ada.
    """
    img_h, img_w = gray.shape
    px0, _, px1, _ = paper_box if paper_box is not None else (0, 0, img_w, img_h)
    paper_w = max(px1 - px0, 20)
    n = len(line_ys)
    w_rad = max(int(pitch * 1.15), 10)

    row_px0, row_px1, has_bg_l, has_bg_r = _per_row_mask_bounds(
        paper_mask, line_ys, w_rad, px0, px1, img_h, img_w
    )

    x0_arr = np.empty(n, dtype=np.float64)
    x1_arr = np.empty(n, dtype=np.float64)
    for i in range(n):
        rw = max(row_px1[i] - row_px0[i], 20.0)
        pad_l = max(rw * 0.020, 8.0) if has_bg_l else max(rw * 0.032, 10.0)
        pad_r = max(rw * 0.020, 8.0) if has_bg_r else max(rw * 0.032, 10.0)
        x0_arr[i] = row_px0[i] + pad_l
        x1_arr[i] = row_px1[i] - pad_r

    if n == 0:
        return []

    pad_y = max(int(pitch * 1.15), 10)
    y_top = max(line_ys[0] - pad_y, 0)
    y_bot = min(line_ys[-1] + pad_y + 1, img_h)
    if y_bot - y_top < 10:
        return [(int(round(x0_arr[i])), int(round(x1_arr[i]))) for i in range(n)]

    # Hitung BlackHat horizontal & vertikal sekali di rentang halaman
    k_h = max(min((img_h // 80) | 1, 17), 7)
    k_v = max(min((img_w // 64) | 1, 21), 9)
    roi = gray[y_top:y_bot, :]
    bh_t = cv2.morphologyEx(
        roi, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (1, k_h))
    ).astype(np.float32)
    bh_v = cv2.morphologyEx(
        roi, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (k_v, 1))
    ).astype(np.float32)
    bh_clean = np.maximum(bh_t - 0.5 * bh_v, 0.0)
    col_clean = np.mean(bh_clean, axis=0)
    col_vert = np.mean(bh_v, axis=0)

    c_mid0 = px0 + int(paper_w * 0.25)
    c_mid1 = max(c_mid0 + 1, px0 + int(paper_w * 0.75))
    ref_e = float(np.percentile(col_clean[c_mid0:c_mid1], 65))
    col_energy = np.mean(ridge_map[y_top:y_bot, :], axis=0)
    col_smooth = np.convolve(col_energy, np.ones(15) / 15.0, mode="same")
    peak_energy = float(np.percentile(col_smooth[c_mid0:c_mid1], 75))

    mid_x = (px0 + px1) // 2
    if peak_energy >= 0.15 and ref_e >= 0.8:
        gutter_left, gutter_right = _find_spread_gutter(
            bh_clean, col_clean, col_vert, ref_e, px0, px1, mid_x
        )

        smooth_k3 = np.ones(3, dtype=np.float32) / 3.0
        band_corr = max(int(paper_w * 0.075), 32)
        med_rx0 = float(np.median(row_px0))
        med_rx1 = float(np.median(row_px1))

        # Sempurnakan celah jilid / ujung garis per baris dalam koridor aman
        if gutter_left is not None:
            gl_raw: List[float] = []
            for i, yc in enumerate(line_ys):
                ry0 = max(0, yc - w_rad - y_top)
                ry1 = min(bh_clean.shape[0], yc + w_rad + 1 - y_top)
                prof = (
                    np.convolve(np.mean(bh_clean[ry0:ry1, :], axis=0), smooth_k3, mode="same")
                    if ry1 > ry0
                    else col_clean
                )
                rw_mid0 = int(row_px0[i] + (row_px1[i] - row_px0[i]) * 0.28)
                rw_mid1 = max(rw_mid0 + 1, int(row_px0[i] + (row_px1[i] - row_px0[i]) * 0.72))
                loc_ref = float(np.percentile(prof[rw_mid0:rw_mid1], 65))
                thresh_i = max(loc_ref, ref_e * 0.65) * 0.36
                shift = int(round(row_px0[i] - med_rx0)) if has_bg_l else 0
                c_exp = gutter_left + shift
                s_lo = max(int(round(row_px0[i])) + 2, c_exp - band_corr)
                s_hi = min(int(round((row_px0[i] + row_px1[i]) * 0.5)), c_exp + band_corr)
                found: Optional[int] = None
                streak = 0
                for x in range(s_hi, s_lo - 1, -1):
                    if prof[x] < thresh_i:
                        streak += 1
                        if streak >= 4:
                            found = x + streak - 1
                            break
                    else:
                        streak = 0
                gl_raw.append(float(found if found is not None else c_exp))

            gl_sm = _smooth_bounds_seq(gl_raw)
            for i in range(n):
                rw = max(row_px1[i] - row_px0[i], 20.0)
                spine_pad = max(rw * 0.020, 9.0)
                x0_arr[i] = max(x0_arr[i], gl_sm[i] + spine_pad)

        if gutter_right is not None:
            gr_raw: List[float] = []
            for i, yc in enumerate(line_ys):
                ry0 = max(0, yc - w_rad - y_top)
                ry1 = min(bh_clean.shape[0], yc + w_rad + 1 - y_top)
                prof = (
                    np.convolve(np.mean(bh_clean[ry0:ry1, :], axis=0), smooth_k3, mode="same")
                    if ry1 > ry0
                    else col_clean
                )
                rw_mid0 = int(row_px0[i] + (row_px1[i] - row_px0[i]) * 0.28)
                rw_mid1 = max(rw_mid0 + 1, int(row_px0[i] + (row_px1[i] - row_px0[i]) * 0.72))
                loc_ref = float(np.percentile(prof[rw_mid0:rw_mid1], 65))
                thresh_i = max(loc_ref, ref_e * 0.65) * 0.36
                shift = int(round(row_px1[i] - med_rx1)) if has_bg_r else 0
                c_exp = gutter_right + shift
                s_lo = max(int(round((row_px0[i] + row_px1[i]) * 0.5)), c_exp - band_corr)
                s_hi = min(int(round(row_px1[i])) - 2, c_exp + band_corr)
                found_r: Optional[int] = None
                streak = 0
                for x in range(s_lo, s_hi + 1):
                    if prof[x] < thresh_i:
                        streak += 1
                        if streak >= 4:
                            found_r = x - streak + 1
                            break
                    else:
                        streak = 0
                gr_raw.append(float(found_r if found_r is not None else c_exp))

            gr_sm = _smooth_bounds_seq(gr_raw)
            for i in range(n):
                rw = max(row_px1[i] - row_px0[i], 20.0)
                rule_pad = max(rw * 0.012, 5.0)
                x1_arr[i] = min(x1_arr[i], gr_sm[i] - rule_pad)

    # Deteksi & lacak per baris garis margin vertikal (merah/biru) di 5–32% kiri kertas
    base_x0 = int(round(float(np.median(x0_arr))))
    m_start = max(base_x0 + 5, px0 + int(paper_w * 0.05))
    m_end = min(base_x0 + int(paper_w * 0.22), px0 + int(paper_w * 0.32))
    if m_end > m_start:
        # Gunakan kernel sempit (11,1) agar tajam untuk garis margin tipis
        bh_mv = cv2.morphologyEx(
            roi,
            cv2.MORPH_BLACKHAT,
            cv2.getStructuringElement(cv2.MORPH_RECT, (11, 1)),
        ).astype(np.float32)
        col_mv = np.mean(bh_mv, axis=0)
        seg = col_mv[m_start:m_end]
        if len(seg) > 0:
            best_idx = int(np.argmax(seg))
            med_mv = float(np.median(col_mv[px0:px1]))
            if seg[best_idx] > max(med_mv * 3.2, 6.0):
                mx_global = m_start + best_idx
                mx_raw: List[float] = []
                for yc in line_ys:
                    ry0 = max(0, yc - w_rad - y_top)
                    ry1 = min(bh_mv.shape[0], yc + w_rad + 1 - y_top)
                    lo_m = max(px0 + 2, mx_global - 16)
                    hi_m = min(px1 - 2, mx_global + 17)
                    if ry1 > ry0 and hi_m > lo_m:
                        row_mv = np.mean(bh_mv[ry0:ry1, lo_m:hi_m], axis=0)
                        mx_raw.append(float(lo_m + int(np.argmax(row_mv))))
                    else:
                        mx_raw.append(float(mx_global))
                mx_sm = _smooth_bounds_seq(mx_raw)
                for i in range(n):
                    x0_arr[i] = max(x0_arr[i], mx_sm[i] + 6.0)

    bounds: List[Tuple[int, int]] = []
    for i in range(n):
        lx0 = int(np.clip(round(x0_arr[i]), 0, img_w - 25))
        lx1 = int(np.clip(round(x1_arr[i]), lx0 + 20, img_w))
        if lx1 - lx0 < paper_w * 0.35:
            def_x0 = int(np.clip(round(row_px0[i] + max(paper_w * 0.04, 10)), 0, img_w - 25))
            def_x1 = int(np.clip(round(row_px1[i] - max(paper_w * 0.04, 10)), def_x0 + 20, img_w))
            bounds.append((def_x0, def_x1))
        else:
            bounds.append((lx0, lx1))
    return bounds


# ─── Tahap 4: Viterbi Dynamic Programming Wave Tracker ────────────────────────

def _viterbi_1d_direction(
    strip_scores: np.ndarray,   # shape (n_steps, corridor_h)
    start_idx: int,
    max_step: int,
    smooth_w: float,
    anchor_w: float,
    expected_idx: np.ndarray,   # shape (n_steps,) index lokal target
) -> np.ndarray:
    """
    Viterbi DP ke satu arah (0 -> n_steps-1).
    Memaksimalkan total kekuatan ridge dikurangi penalti perubahan Y tajam.
    """
    n_steps, ch = strip_scores.shape
    dp = np.full((n_steps, ch), -1e9, dtype=np.float64)
    back = np.zeros((n_steps, ch), dtype=np.int32)

    # Start wajib di dekat start_idx
    y0_lo = max(0, start_idx - 2)
    y0_hi = min(ch, start_idx + 3)
    for y in range(y0_lo, y0_hi):
        dp[0, y] = strip_scores[0, y] - 0.5 * smooth_w * ((y - start_idx) ** 2)

    ys = np.arange(ch, dtype=np.float64)
    for t in range(1, n_steps):
        anchor_pen = anchor_w * ((ys - expected_idx[t]) ** 2)
        prev_row = dp[t - 1]

        # Evaluasi seluruh transisi |dy| <= max_step secara tervektorisasi
        best_prev_score = np.full(ch, -1e9, dtype=np.float64)
        best_prev_idx = np.arange(ch, dtype=np.int32)

        for dy in range(-max_step, max_step + 1):
            pen = smooth_w * (dy * dy)
            if dy == 0:
                cand = prev_row - pen
                src_idx = np.arange(ch, dtype=np.int32)
                mask = cand > best_prev_score
                best_prev_score[mask] = cand[mask]
                best_prev_idx[mask] = src_idx[mask]
            elif dy > 0:
                # y_curr = y_prev + dy -> y_curr in [dy, ch)
                cand = prev_row[:-dy] - pen
                mask = cand > best_prev_score[dy:]
                best_prev_score[dy:][mask] = cand[mask]
                best_prev_idx[dy:][mask] = np.arange(ch - dy, dtype=np.int32)[mask]
            else:
                # dy < 0: y_curr = y_prev + dy -> y_curr in [0, ch + dy)
                k = -dy
                cand = prev_row[k:] - pen
                mask = cand > best_prev_score[:-k]
                best_prev_score[:-k][mask] = cand[mask]
                best_prev_idx[:-k][mask] = np.arange(k, ch, dtype=np.int32)[mask]

        dp[t] = best_prev_score + strip_scores[t] - anchor_pen
        back[t] = best_prev_idx

    # Backtrack dari posisi terbaik di ujung akhir
    path = np.zeros(n_steps, dtype=np.int32)
    path[-1] = int(np.argmax(dp[-1]))
    for t in range(n_steps - 1, 0, -1):
        path[t - 1] = back[t, path[t]]
    return path


def _track_single_line_viterbi(
    col_profile: np.ndarray,    # shape (img_h, n_cols)
    y_anchor: int,
    anchor_col: int,
    corridor_rad: int,
    max_step: int,
    smooth_w: float,
    anchor_w: float,
    expected_y_col: np.ndarray, # shape (n_cols,)
    y_min_col: Optional[np.ndarray] = None,
    y_max_col: Optional[np.ndarray] = None,
) -> np.ndarray:
    """Lacak satu garis keluar ke kiri dan ke kanan dari anchor_col dengan Viterbi DP."""
    img_h, n_cols = col_profile.shape
    y_lo = max(0, y_anchor - corridor_rad)
    y_hi = min(img_h, y_anchor + corridor_rad + 1)
    ch = y_hi - y_lo

    # Normalisasi skor strip agar parameter smooth_w bekerja konsisten di gambar terang/redup
    sub = col_profile[y_lo:y_hi, :].T.astype(np.float64)  # (n_cols, ch)
    scale_norm = max(float(np.percentile(sub, 98)), 1.0)
    sub = sub / scale_norm * 10.0

    # Batas anti-bersilangan / anti-bercabang terhadap garis tetangga yang sudah terlacak
    lo_idx_col = np.zeros(n_cols, dtype=np.int32)
    hi_idx_col = np.full(n_cols, ch - 1, dtype=np.int32)
    if y_min_col is not None or y_max_col is not None:
        for c in range(n_cols):
            c_lo = int(np.ceil(y_min_col[c])) - y_lo if y_min_col is not None else 0
            c_hi = int(np.floor(y_max_col[c])) - y_lo if y_max_col is not None else (ch - 1)
            c_lo = max(0, min(c_lo, ch - 1))
            c_hi = max(0, min(c_hi, ch - 1))
            if c_lo > c_hi:
                mid_i = (c_lo + c_hi) // 2
                c_lo = mid_i
                c_hi = mid_i
            lo_idx_col[c] = c_lo
            hi_idx_col[c] = c_hi
            if c_lo > 0:
                sub[c, :c_lo] = -1e6
            if c_hi < ch - 1:
                sub[c, c_hi + 1 :] = -1e6

    # Refine y_anchor lokal tepat di anchor_col (hanya di zona aman)
    a_lo = int(lo_idx_col[anchor_col])
    a_hi = int(hi_idx_col[anchor_col])
    start_local = int(np.clip(y_anchor - y_lo, a_lo, a_hi))
    win_lo = max(a_lo, start_local - 3)
    win_hi = min(a_hi + 1, start_local + 4)
    if win_hi > win_lo:
        start_local = win_lo + int(np.argmax(sub[anchor_col, win_lo:win_hi]))

    exp_local = np.clip(expected_y_col - y_lo, 0, ch - 1)
    path_y = np.zeros(n_cols, dtype=np.float64)
    path_y[anchor_col] = y_lo + start_local

    # Ke kanan: anchor_col .. n_cols - 1
    if anchor_col < n_cols - 1:
        r_scores = sub[anchor_col:]
        r_exp = exp_local[anchor_col:]
        r_path = _viterbi_1d_direction(r_scores, start_local, max_step, smooth_w, anchor_w, r_exp)
        path_y[anchor_col:] = y_lo + r_path

    # Ke kiri: anchor_col .. 0 (dibalik)
    if anchor_col > 0:
        l_scores = sub[anchor_col::-1]
        l_exp = exp_local[anchor_col::-1]
        l_path = _viterbi_1d_direction(l_scores, start_local, max_step, smooth_w, anchor_w, l_exp)
        path_y[anchor_col::-1] = y_lo + l_path

    # Sub-pixel parabolic/weighted centroid refinement di sekitar titik jalur DP
    refined = path_y.copy()
    for c in range(n_cols):
        c_lo_y = y_lo + int(lo_idx_col[c])
        c_hi_y = y_lo + int(hi_idx_col[c])
        yi = int(np.clip(round(path_y[c]), c_lo_y, c_hi_y))
        r0 = max(c_lo_y, yi - 1)
        r1 = min(c_hi_y + 1, yi + 2)
        if r1 > r0:
            w_seg = col_profile[r0:r1, c].astype(np.float64)
            if np.max(w_seg) > 0.5:
                refined[c] = float(np.clip(
                    r0 + float(np.average(np.arange(len(w_seg)), weights=w_seg + 1e-6)),
                    c_lo_y,
                    c_hi_y,
                ))
            else:
                refined[c] = float(yi)

    return refined


def _gaussian_smooth_1d(arr: np.ndarray, sigma: float = 1.6) -> np.ndarray:
    """Smooth kurva 1D dengan border-clamping (tanpa artefak tepi)."""
    rad = max(int(np.ceil(sigma * 2.5)), 1)
    x = np.arange(-rad, rad + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    padded = np.pad(arr, rad, mode="edge")
    return np.convolve(padded, k, mode="valid")


def _track_all_lines_dp(
    ridge_map: np.ndarray,
    line_ys: List[int],
    pitch: int,
    line_bounds: Sequence[Tuple[int, int]],
) -> List[List[Tuple[int, float]]]:
    """
    Pelacakan 2-Pass Consensus Viterbi DP dengan batas kiri-kanan [x_start, x_end]
    unik per baris (mengikuti perspektif & lengkung kertas tanpa menyentuh luar batas).
    """
    img_h, _ = ridge_map.shape
    global_x0 = min(b[0] for b in line_bounds)
    global_x1 = max(b[1] for b in line_bounds)
    span = max(global_x1 - global_x0, 20)
    dx = max(min(span // 120, 7), 4)
    n_cols = max(span // dx, 24)

    col_bounds = [
        (
            int(round(global_x0 + c * (span / n_cols))),
            global_x1 if c == n_cols - 1 else int(round(global_x0 + (c + 1) * (span / n_cols))),
        )
        for c in range(n_cols)
    ]
    col_xs = np.array([int((c0 + c1) // 2) for c0, c1 in col_bounds], dtype=np.int32)

    col_profile = np.zeros((img_h, n_cols), dtype=np.float32)
    for c, (c0, c1) in enumerate(col_bounds):
        if c1 > c0:
            col_profile[:, c] = np.mean(ridge_map[:, c0:c1], axis=1)
    col_profile = cv2.GaussianBlur(col_profile, (1, 3), 0.7)

    # Petakan rentang [xi0, xi1] tiap baris ke irisan kolom DP [c0_i .. c1_i]
    line_col_ranges: List[Tuple[int, int]] = []
    for xi0, xi1 in line_bounds:
        c0_i = int(np.searchsorted(col_xs, xi0, side="left"))
        c1_i = int(np.searchsorted(col_xs, xi1, side="right")) - 1
        c0_i = max(0, min(c0_i, n_cols - 6))
        c1_i = min(n_cols - 1, max(c1_i, c0_i + 5))
        line_col_ranges.append((c0_i, c1_i))

    # ── Pass 1: Koridor lebar per irisan baris ─────────────────────────────
    corridor1 = max(int(pitch * 0.85), 8)
    max_step = max(int(round(dx * 0.48)), 2)

    pass1_paths: List[np.ndarray] = []
    shifts = np.full((len(line_ys), n_cols), np.nan, dtype=np.float64)

    for idx, (y_ref, (c0_i, c1_i)) in enumerate(zip(line_ys, line_col_ranges)):
        n_sub = c1_i - c0_i + 1
        sub_prof = col_profile[:, c0_i : c1_i + 1]
        mid_lo = int(n_sub * 0.30)
        mid_hi = max(mid_lo + 1, int(n_sub * 0.70))
        y_r0 = max(0, y_ref - max(int(pitch * 0.35), 3))
        y_r1 = min(img_h, y_ref + max(int(pitch * 0.35), 3) + 1)
        mid_strengths = np.max(sub_prof[y_r0:y_r1, mid_lo:mid_hi], axis=0)
        best_sub_c = mid_lo + int(np.argmax(mid_strengths)) if len(mid_strengths) > 0 else n_sub // 2
        best_mid_y = y_r0 + int(np.argmax(sub_prof[y_r0:y_r1, best_sub_c]))

        expected = np.full(n_sub, float(best_mid_y), dtype=np.float64)
        p1 = _track_single_line_viterbi(
            sub_prof, best_mid_y, best_sub_c,
            corridor_rad=corridor1, max_step=max_step,
            smooth_w=0.65, anchor_w=0.015, expected_y_col=expected,
        )
        pass1_paths.append(p1)
        shifts[idx, c0_i : c1_i + 1] = p1 - float(np.median(p1))

    # ── Pass 2: Urut dari baris terkuat & cegah baris saling menyilang/bercabang ──
    n_lines = len(line_ys)
    has_shifts = len(pass1_paths) >= 3
    corridor2 = max(int(pitch * 0.34), 4)
    line_strengths = [
        float(np.median(col_profile[int(np.clip(round(y_ref), 0, img_h - 1)), c0_i : c1_i + 1]))
        for y_ref, (c0_i, c1_i) in zip(line_ys, line_col_ranges)
    ]
    order = sorted(range(n_lines), key=lambda idx: line_strengths[idx], reverse=True)
    p2_grid = np.full((n_lines, n_cols), np.nan, dtype=np.float64)
    p2_curves: List[Optional[List[Tuple[int, float]]]] = [None] * n_lines

    for idx in order:
        xi0, xi1 = line_bounds[idx]
        c0_i, c1_i = line_col_ranges[idx]
        p1 = pass1_paths[idx]
        n_sub = c1_i - c0_i + 1
        sub_prof = col_profile[:, c0_i : c1_i + 1]
        # Gunakan median separuh tengah p1 agar ujung miring Pass 1 tidak menggeser base_y
        c_mid_a = n_sub // 4
        c_mid_b = max(c_mid_a + 1, (3 * n_sub) // 4)
        base_y = float(np.median(p1[c_mid_a:c_mid_b]))
        if abs(base_y - float(line_ys[idx])) > pitch * 0.35:
            base_y = float(line_ys[idx])

        if has_shifts:
            lo_i = max(0, idx - 5)
            hi_i = min(n_lines, idx + 6)
            win_shifts = shifts[lo_i:hi_i, c0_i : c1_i + 1]
            valid_cols = np.any(~np.isnan(win_shifts), axis=0)
            if np.all(valid_cols):
                med_wave = np.nanmedian(win_shifts, axis=0)
            elif np.any(valid_cols):
                idx_all = np.arange(n_sub, dtype=np.float64)
                med_wave = np.interp(idx_all, idx_all[valid_cols], np.nanmedian(win_shifts[:, valid_cols], axis=0))
            else:
                med_wave = np.zeros(n_sub, dtype=np.float64)
            local_wave = _gaussian_smooth_1d(med_wave, sigma=1.8)
        else:
            local_wave = np.zeros(n_sub, dtype=np.float64)

        expected = base_y + local_wave

        # Batas keras dari baris tetangga atas & bawah yang sudah dilacak
        y_min_col = np.zeros(n_sub, dtype=np.float64)
        y_max_col = np.full(n_sub, float(img_h - 1), dtype=np.float64)
        if idx > 0 and p2_curves[idx - 1] is not None:
            gap_up = max(line_ys[idx] - line_ys[idx - 1], 6)
            min_sep_up = max(gap_up * 0.52, 5.0)
            above = p2_grid[idx - 1, c0_i : c1_i + 1]
            ok_u = ~np.isnan(above)
            y_min_col[ok_u] = np.maximum(y_min_col[ok_u], above[ok_u] + min_sep_up)
        if idx + 1 < n_lines and p2_curves[idx + 1] is not None:
            gap_dn = max(line_ys[idx + 1] - line_ys[idx], 6)
            min_sep_dn = max(gap_dn * 0.52, 5.0)
            below = p2_grid[idx + 1, c0_i : c1_i + 1]
            ok_d = ~np.isnan(below)
            y_max_col[ok_d] = np.minimum(y_max_col[ok_d], below[ok_d] - min_sep_dn)

        mid_lo = int(n_sub * 0.30)
        mid_hi = max(mid_lo + 1, int(n_sub * 0.70))
        best_sub_c = n_sub // 2
        best_mid_y = int(np.clip(round(expected[best_sub_c]), 0, img_h - 1))

        y_r0 = max(0, best_mid_y - 3)
        y_r1 = min(img_h, best_mid_y + 4)
        mid_s = np.max(sub_prof[y_r0:y_r1, mid_lo:mid_hi], axis=0)
        if len(mid_s) > 0 and np.max(mid_s) > 0.5:
            best_sub_c = mid_lo + int(np.argmax(mid_s))
            exp_at_c = int(np.clip(round(expected[best_sub_c]), 0, img_h - 1))
            r0 = max(0, exp_at_c - 3)
            r1 = min(img_h, exp_at_c + 4)
            best_mid_y = r0 + int(np.argmax(sub_prof[r0:r1, best_sub_c]))
        best_mid_y = int(np.clip(best_mid_y, y_min_col[best_sub_c], y_max_col[best_sub_c]))

        p2 = _track_single_line_viterbi(
            sub_prof, best_mid_y, best_sub_c,
            corridor_rad=corridor2, max_step=max_step,
            smooth_w=0.80, anchor_w=0.14, expected_y_col=expected,
            y_min_col=y_min_col, y_max_col=y_max_col,
        )
        p2_smooth = _gaussian_smooth_1d(p2, sigma=1.4)
        p2_smooth = np.clip(p2_smooth, y_min_col, y_max_col)
        p2_grid[idx, c0_i : c1_i + 1] = p2_smooth

        xs_sub = col_xs[c0_i : c1_i + 1].astype(np.float64)
        y_left = float(np.interp(xi0, xs_sub, p2_smooth))
        y_right = float(np.interp(xi1, xs_sub, p2_smooth))
        pts: List[Tuple[int, float]] = [(int(xi0), round(y_left, 2))]
        for cx, cy in zip(col_xs[c0_i : c1_i + 1], p2_smooth):
            if xi0 < cx < xi1:
                pts.append((int(cx), round(float(cy), 2)))
        pts.append((int(xi1), round(y_right, 2)))
        p2_curves[idx] = pts

    return [c if c is not None else [] for c in p2_curves]


def _build_blank_fallback_regions(
    paper_mask: Optional[np.ndarray],
    px0: int,
    py0: int,
    px1: int,
    py1: int,
    det_w: int,
    det_h: int,
    det_scale: float,
    confidence: float,
) -> List[LineRegion]:
    """Bangun baris sintetik (blank/fallback) mengikuti tepi kertas perspektif per baris."""
    bh_det = max(py1 - py0, 40)
    pitch_det = max(int(bh_det * 0.055), 14)
    line_ys_det = list(range(py0 + int(bh_det * 0.08) + pitch_det, py0 + int(bh_det * 0.94), pitch_det))
    if not line_ys_det:
        return []

    sm_l, sm_r, has_bg_l, has_bg_r = _per_row_mask_bounds(
        paper_mask, line_ys_det, max(int(pitch_det * 0.9), 8), px0, px1, det_h, det_w
    )
    inv = 1.0 / det_scale
    line_ys_hd = [int(round(y * inv)) for y in line_ys_det]
    pitch_hd = max(int(round(pitch_det * inv)), 20)
    bounds_hd: List[Tuple[int, int]] = []
    curves_hd: List[List[Tuple[int, float]]] = []
    for i, y_hd in enumerate(line_ys_hd):
        rw = max(sm_r[i] - sm_l[i], 20.0)
        pad_l = max(rw * 0.032, 10.0) if has_bg_l else max(rw * 0.055, 14.0)
        pad_r = max(rw * 0.032, 10.0) if has_bg_r else max(rw * 0.055, 14.0)
        lx0 = int(round((sm_l[i] + pad_l) * inv))
        lx1 = max(int(round((sm_r[i] - pad_r) * inv)), lx0 + 40)
        bounds_hd.append((lx0, lx1))
        curves_hd.append([(lx0, float(y_hd)), (lx1, float(y_hd))])
    return _build_regions(line_ys_hd, curves_hd, pitch_hd, bounds_hd, confidence)


# ─── Entry Point ─────────────────────────────────────────────────────────────

def detect_lines(
    warped_img: np.ndarray,
    mode: str = "auto",
) -> List[LineRegion]:
    """
    Deteksi semua baris tulis dan lacak bentuk gelombangnya dengan presisi tinggi.
    Untuk gambar kertas HD (>1400px), deteksi dijalankan pada skala kerja optimal ~1350px
    lalu koordinatnya dipetakan balik dengan presisi tinggi ke resolusi HD penuh.
    """
    img_h, img_w = warped_img.shape[:2]
    det_scale = min(1350.0 / max(img_h, img_w), 1.0)
    if det_scale < 0.99:
        det_w = max(20, int(round(img_w * det_scale)))
        det_h = max(20, int(round(img_h * det_scale)))
        work_img = cv2.resize(warped_img, (det_w, det_h), interpolation=cv2.INTER_AREA)
    else:
        det_scale = 1.0
        det_w, det_h = img_w, img_h
        work_img = warped_img

    gray = cv2.cvtColor(work_img, cv2.COLOR_BGR2GRAY)
    px0, py0, px1, py1, paper_mask = _estimate_paper_box(work_img)

    if mode == "blank":
        return _build_blank_fallback_regions(
            paper_mask, px0, py0, px1, py1, det_w, det_h, det_scale, 0.50
        )

    ridge_map = _extract_ridge_map(gray)

    # Redam artefak tepi batas background-kertas (bedsheet/meja/lantai) sebelum deteksi puncak baris
    in_y0 = py0 + (max(int(det_h * 0.012), 5) if py0 > 4 else 0)
    in_y1 = py1 - (max(int(det_h * 0.012), 5) if py1 < det_h - 4 else 0)
    in_x0 = px0 + (max(int(det_w * 0.012), 5) if px0 > 4 else 0)
    in_x1 = px1 - (max(int(det_w * 0.012), 5) if px1 < det_w - 4 else 0)
    if in_y0 > 0:
        ridge_map[:in_y0, :] = 0.0
    if in_y1 < det_h:
        ridge_map[in_y1:, :] = 0.0
    if in_x0 > 0:
        ridge_map[:, :in_x0] = 0.0
    if in_x1 < det_w:
        ridge_map[:, in_x1:] = 0.0

    # Gunakan 6 strip di area tengah bidang kertas (25%..75% lebar kertas)
    # sehingga gelombang miring tetap menghasilkan puncak tajam bebas background
    pw_det = max(in_x1 - in_x0, 24)
    rx0 = in_x0 + int(pw_det * 0.25)
    rx1 = in_x0 + int(pw_det * 0.75)
    n_mid = 6
    sw = max((rx1 - rx0) // n_mid, 8)
    strip_projs = [np.mean(ridge_map[:, rx0 + i * sw:rx0 + (i + 1) * sw], axis=1) for i in range(n_mid)]
    mid_proj = np.mean(strip_projs, axis=0)

    pitch = _estimate_pitch_autocorr(mid_proj, det_h)

    pos_vals = mid_proj[mid_proj > 0]
    min_ratio = 0.12 if mode == "ruled" else 0.16
    thresh = max(
        float(np.max(mid_proj)) * min_ratio,
        float(np.percentile(pos_vals, 20)) if len(pos_vals) > 0 else 0.8,
    )
    peaks = _find_peaks_1d(mid_proj, max(int(pitch * 0.65), 6), thresh)

    if len(peaks) >= 4:
        gaps = np.diff(peaks).astype(float)
        med = float(np.median(gaps))
        valid_gaps = gaps[gaps < med * 1.5]
        if len(valid_gaps) >= 3:
            pitch = max(int(round(np.median(valid_gaps))), 8)

    # Buang outlier terisolasi di ujung atas/bawah (mis. bayangan/tepi sisa kertas)
    while len(peaks) >= 4 and (peaks[1] - peaks[0]) > pitch * 2.0:
        peaks = peaks[1:]
    while len(peaks) >= 4 and (peaks[-1] - peaks[-2]) > pitch * 2.0:
        peaks = peaks[:-1]

    line_ys = _fill_internal_gaps(peaks, pitch)

    if len(line_ys) < 2:
        return _build_blank_fallback_regions(
            paper_mask, px0, py0, px1, py1, det_w, det_h, det_scale, 0.45
        )

    line_bounds = _detect_page_bounds(
        gray,
        ridge_map,
        line_ys,
        pitch,
        paper_box=(px0, py0, px1, py1),
        paper_mask=paper_mask,
    )
    curves = _track_all_lines_dp(ridge_map, line_ys, pitch, line_bounds)

    inv = 1.0 / det_scale
    if inv != 1.0:
        line_ys = [int(round(y * inv)) for y in line_ys]
        pitch = max(int(round(pitch * inv)), 10)
        line_bounds = [(int(round(x0 * inv)), int(round(x1 * inv))) for x0, x1 in line_bounds]
        curves = [
            [(int(round(px * inv)), round(py * inv, 2)) for px, py in curve]
            for curve in curves
        ]

    conf = 0.96 if len(peaks) >= 8 else 0.82 if len(peaks) >= 3 else 0.55
    return _build_regions(line_ys, curves, pitch, line_bounds, conf)


def _build_regions(
    line_ys: List[int],
    curves: List[List[Tuple[int, float]]],
    pitch: int,
    line_bounds: Sequence[Tuple[int, int]],
    confidence: float,
) -> List[LineRegion]:
    regions: List[LineRegion] = []
    write_height = max(int(pitch * 0.86), 8)

    for i, (y_base, curve, (lx0, lx1)) in enumerate(zip(line_ys, curves, line_bounds)):
        avg_y = int(round(np.mean([p[1] for p in curve]))) if curve else y_base
        y_top = max(avg_y - write_height, 0)
        y_bot = avg_y
        if y_bot - y_top < 5:
            continue
        regions.append(
            LineRegion(
                y_start=y_top,
                y_end=y_bot,
                x_start=int(lx0),
                x_end=int(lx1),
                confidence=confidence,
                index=i,
                y_baseline=avg_y,
                curve_points=curve,
            )
        )
    return regions


# ─── Annotasi ────────────────────────────────────────────────────────────────

def annotate_lines(
    warped_img: np.ndarray,
    regions: List[LineRegion],
    start_line: int = 2,
) -> str:
    h, w = warped_img.shape[:2]
    vis_scale = min(1550.0 / max(h, w), 1.0)
    if vis_scale < 1.0:
        vis = cv2.resize(
            warped_img,
            (max(1, int(round(w * vis_scale))), max(1, int(round(h * vis_scale)))),
            interpolation=cv2.INTER_AREA,
        )
    else:
        vis = warped_img.copy()

    for r in regions:
        is_active = (r.index + 1) >= start_line
        if is_active:
            overlay = vis.copy()
            cv2.rectangle(
                overlay,
                (int(round(r.x_start * vis_scale)), int(round(r.y_start * vis_scale))),
                (int(round(r.x_end * vis_scale)), int(round(r.y_end * vis_scale))),
                (220, 180, 60),
                -1,
            )
            cv2.addWeighted(overlay, 0.14, vis, 0.86, 0, vis)

        line_color = (0, 120, 255) if is_active else (160, 160, 160)
        label_color = (180, 0, 0) if is_active else (130, 130, 130)

        if len(r.curve_points) >= 2:
            pts = np.array(
                [(int(round(px * vis_scale)), int(round(py * vis_scale))) for px, py in r.curve_points],
                dtype=np.int32,
            ).reshape((-1, 1, 2))
            cv2.polylines(vis, [pts], False, line_color, 2 if is_active else 1)
            label_y = int(round(r.curve_points[0][1] * vis_scale))
        else:
            cv2.line(
                vis,
                (int(round(r.x_start * vis_scale)), int(round(r.y_baseline * vis_scale))),
                (int(round(r.x_end * vis_scale)), int(round(r.y_baseline * vis_scale))),
                line_color,
                2 if is_active else 1,
            )
            label_y = int(round(r.y_baseline * vis_scale))

        cv2.putText(
            vis,
            str(r.index + 1),
            (max(int(round(r.x_start * vis_scale)) - 26, 2), label_y + 4),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.42,
            label_color,
            1,
        )

    _, buf = cv2.imencode(".png", vis)
    return base64.b64encode(buf).decode()
