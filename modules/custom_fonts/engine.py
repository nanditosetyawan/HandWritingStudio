"""Adapter Python subprocess untuk Draw Your Font Node.js CLI + helper penggabungan crop."""

from __future__ import annotations

import json
import logging
import math
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

from .config import (
    BUILD_TIMEOUT_SEC,
    CLI_PATH,
    ENGINE_DIR,
    SEGMENT_TIMEOUT_SEC,
    resolve_node_executable,
)

logger = logging.getLogger("handwriting.custom_fonts.engine")


class EngineError(RuntimeError):
    """Error ramah pengguna dari eksekusi engine Draw Your Font."""

    def __init__(self, code: str, user_message: str, detail: str = "") -> None:
        super().__init__(user_message)
        self.code = code
        self.user_message = user_message
        self.detail = detail


def check_engine_health() -> Dict[str, Any]:
    """Periksa kesiapan Node.js, source CLI, dan node_modules tanpa error crash."""
    node_bin = resolve_node_executable()
    cli_ok = CLI_PATH.is_file()
    modules_ok = (ENGINE_DIR / "node_modules" / "sharp").exists() and (
        ENGINE_DIR / "node_modules" / "svg2ttf"
    ).exists()

    node_version = None
    if node_bin:
        try:
            res = subprocess.run(
                [node_bin, "-v"],
                capture_output=True,
                text=True,
                timeout=8,
                shell=False,
            )
            if res.returncode == 0:
                node_version = res.stdout.strip()
        except Exception:
            node_version = None

    ready = bool(node_bin and node_version and cli_ok and modules_ok)
    reason = ""
    if not node_bin or not node_version:
        reason = "Engine font belum siap. Periksa instalasi Node.js (>= 18)."
    elif not cli_ok:
        reason = "Repository Draw Your Font belum terpasang di engines/draw-your-font."
    elif not modules_ok:
        reason = "Dependency Draw Your Font belum terpasang. Jalankan npm install di engines/draw-your-font."

    return {
        "ready": ready,
        "node_version": node_version,
        "cli_exists": cli_ok,
        "dependencies_installed": modules_ok,
        "message": reason or "Engine pembuat font lokal siap digunakan.",
    }


def _append_job_log(log_path: Path, header: str, cmd: List[str], rc: int, stdout: str, stderr: str) -> None:
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        with open(log_path, "a", encoding="utf-8") as fh:
            fh.write(f"\n=== {header} (rc={rc}) ===\n")
            fh.write(f"CMD: {' '.join(cmd)}\n")
            if stdout:
                fh.write(f"STDOUT:\n{stdout}\n")
            if stderr:
                fh.write(f"STDERR:\n{stderr}\n")
    except OSError:
        pass


def _ensure_ready_node() -> str:
    health = check_engine_health()
    if not health["ready"]:
        code = "NODE_MISSING" if not health["node_version"] else "ENGINE_NOT_READY"
        raise EngineError(code, health["message"])
    node_bin = resolve_node_executable()
    assert node_bin is not None
    return node_bin


def _median_val(values: List[float]) -> float:
    if not values:
        return 1.0
    s = sorted(values)
    return float(s[len(s) // 2])


def preprocess_photo_for_segmentation(photo_path: Path, work_dir: Path) -> Path:
    """
    Pengaman pra-proses foto tulisan tangan sebelum segmentasi:
      1. Hormati orientasi EXIF & smart upscale foto <1800px (mis. kompresi HP/WA) agar goresan
         bolpen tipis (batang k, titik i/j, lengkung G) tidak tergerus filter median(3).
      2. Normalisasi pencahayaan lokal (morphological closing + blur) untuk menghapus bayangan.
      3. Penekanan bekas print / tembusan balik kertas secara adaptif berbasis puncak tinta bolpen.
      4. Auto-deskew konservatif bila foto miring agar urutan baris (A..Z, a..z) tetap akurat.
    """
    out_path = work_dir / "preprocessed.png"
    with Image.open(photo_path) as src:
        gray = np.array(ImageOps.exif_transpose(src).convert("L"), dtype=np.float32)

    h, w = gray.shape
    max_side = max(w, h)
    if max_side < 1800:
        sf = min(2.4, 2000.0 / float(max_side))
        w = max(16, int(round(w * sf)))
        h = max(16, int(round(h * sf)))
        gray = cv2.resize(gray, (w, h), interpolation=cv2.INTER_CUBIC)
    elif max_side > 3600:
        sf = 3600.0 / float(max_side)
        w = max(16, int(round(w * sf)))
        h = max(16, int(round(h * sf)))
        gray = cv2.resize(gray, (w, h), interpolation=cv2.INTER_AREA)

    # Estimasi latar kertas lokal (morphological closing + blur pada skala kecil agar cepat & kebal goresan tinta)
    scale = max(1, int(round(max(w, h) / 480.0)))
    sw, sh = max(32, w // scale), max(32, h // scale)
    small = cv2.resize(gray, (sw, sh), interpolation=cv2.INTER_AREA)
    k_size = max(15, int(round(min(sw, sh) / 14.0)) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_size, k_size))
    bg_small = cv2.morphologyEx(small, cv2.MORPH_CLOSE, kernel)
    bg_small = cv2.GaussianBlur(bg_small, (0, 0), sigmaX=max(5.0, k_size * 0.45))
    bg = cv2.resize(bg_small, (w, h), interpolation=cv2.INTER_LINEAR)

    # Bagi dengan latar lokal -> bayangan merata jadi putih (255), tinta bolpen tetap gelap
    norm = np.clip((gray / np.maximum(bg, 12.0)) * 255.0, 0.0, 255.0)
    diff = 255.0 - norm

    # Ukur puncak kontras tinta bolpen aktual agar ambang bekas print adaptif per foto
    dark_px = diff[diff > 20.0]
    if dark_px.size > 50:
        ink_peak = float(np.percentile(dark_px, 95))
    else:
        ink_peak = float(np.percentile(diff, 99.5))

    # Bekas print balik kertas & bayangan umumnya diff < 18, tinta bolpen diff > 90
    bleed_floor = max(26.0, min(54.0, ink_peak * 0.28))
    ramp = np.clip((diff - bleed_floor) / max(ink_peak - bleed_floor, 25.0), 0.0, 1.0)
    cleaned = np.clip(255.0 - ramp * 255.0, 0.0, 255.0).astype(np.uint8)

    # Auto-deskew konservatif (abaikan 8% tepi luar agar bingkai meja tidak menipu sudut)
    ink_bin = (cleaned < 180).astype(np.uint8)
    ds_h = 360
    ds_w = max(40, int(round(w * (ds_h / float(h)))))
    ink_ds = cv2.resize(ink_bin, (ds_w, ds_h), interpolation=cv2.INTER_AREA)
    mx = max(4, int(ds_w * 0.08))
    my = max(4, int(ds_h * 0.08))
    inner = ink_ds[my : ds_h - my, mx : ds_w - mx]
    if inner.size > 0 and int(inner.sum()) > 40:
        ih, iw = inner.shape
        zero_score = float(np.var(inner.sum(axis=1).astype(np.float64)))
        best_angle = 0.0
        best_score = zero_score
        for deg in np.linspace(-8.0, 8.0, 33):
            M = cv2.getRotationMatrix2D((iw / 2.0, ih / 2.0), float(deg), 1.0)
            rot = cv2.warpAffine(inner, M, (iw, ih), flags=cv2.INTER_NEAREST, borderValue=0)
            sc = float(np.var(rot.sum(axis=1).astype(np.float64)))
            if sc > best_score:
                best_score = sc
                best_angle = float(deg)
        for deg in np.linspace(best_angle - 0.8, best_angle + 0.8, 17):
            M = cv2.getRotationMatrix2D((iw / 2.0, ih / 2.0), float(deg), 1.0)
            rot = cv2.warpAffine(inner, M, (iw, ih), flags=cv2.INTER_NEAREST, borderValue=0)
            sc = float(np.var(rot.sum(axis=1).astype(np.float64)))
            if sc > best_score:
                best_score = sc
                best_angle = float(deg)
        # Hanya putar bila foto benar-benar miring (>=0.8 deg) dan perbaikan keteraturan baris nyata (>=18%)
        if abs(best_angle) >= 0.8 and best_score >= zero_score * 1.18:
            M_full = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), best_angle, 1.0)
            cleaned = cv2.warpAffine(cleaned, M_full, (w, h), flags=cv2.INTER_CUBIC, borderValue=255)

    work_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray(cleaned, mode="L").save(out_path, format="PNG")
    return out_path


MERGE_PRESETS: Dict[str, Dict[str, Any]] = {
    "strict": {
        "r1_hovl": 0.78,
        "r1_vgap": 0.06,
        "r2_enabled": False,
        "r2_vgap": 0.0,
        "r2_hgap": 0.0,
        "r2_dx": 0.0,
        "r3_enabled": False,
        "r3_hgap_ratio": 0.0,
        "r3_hgap_min": 0.0,
        "r3_uw": 0.85,
        "r4_enabled": False,
        "r4_hgap_ratio": 0.0,
        "r4_hgap_min": 0.0,
        "r4_uw": 1.0,
        "r4_vovl": 0.40,
    },
    "normal": {
        "r1_hovl": 0.55,
        "r1_vgap": 0.35,
        "r2_enabled": True,
        "r2_vgap": 0.95,
        "r2_hgap": 0.45,
        "r2_dx": 0.55,
        "r3_enabled": True,
        "r3_hgap_ratio": 0.14,
        "r3_hgap_min": 4.0,
        "r3_uw": 1.08,
        "r4_enabled": True,
        "r4_hgap_ratio": 0.08,
        "r4_hgap_min": 3.0,
        "r4_uw": 1.12,
        "r4_vovl": 0.30,
    },
    "loose": {
        "r1_hovl": 0.42,
        "r1_vgap": 0.48,
        "r2_enabled": True,
        "r2_vgap": 1.15,
        "r2_hgap": 0.60,
        "r2_dx": 0.68,
        "r3_enabled": True,
        "r3_hgap_ratio": 0.25,
        "r3_hgap_min": 8.0,
        "r3_uw": 1.25,
        "r4_enabled": True,
        "r4_hgap_ratio": 0.20,
        "r4_hgap_min": 6.0,
        "r4_uw": 1.28,
        "r4_vovl": 0.22,
    },
}


def _snapshot_raw_segment(work_dir: Path) -> None:
    """Simpan snapshot mentah blobs_raw.json & crops_raw/ agar pengendali Ketat/Normal/Longgar bisa diubah instan tanpa scan ulang."""
    blobs_path = work_dir / "blobs.json"
    raw_blobs_path = work_dir / "blobs_raw.json"
    crops_dir = work_dir / "crops"
    raw_crops_dir = work_dir / "crops_raw"
    if blobs_path.is_file():
        shutil.copy2(blobs_path, raw_blobs_path)
    if crops_dir.is_dir():
        if raw_crops_dir.exists():
            shutil.rmtree(raw_crops_dir, ignore_errors=True)
        shutil.copytree(crops_dir, raw_crops_dir)


def apply_auto_merge_level(
    work_dir: Path,
    photo_path: Path,
    level: str = "normal",
) -> Dict[str, Any]:
    """
    Terapkan pengendali penyatuan coretan terputus ('strict' | 'normal' | 'loose')
    secara lossless dari snapshot mentah blobs_raw.json + crops_raw/.
    """
    eff_level = (level or "normal").strip().lower()
    if eff_level not in MERGE_PRESETS:
        raise ValueError("Level toleransi coretan putus harus 'strict', 'normal', atau 'loose'.")

    pre_photo = work_dir / "preprocessed.png"
    source_photo = pre_photo if pre_photo.is_file() else photo_path

    raw_blobs_path = work_dir / "blobs_raw.json"
    raw_crops_dir = work_dir / "crops_raw"
    use_raw = raw_blobs_path.is_file() and raw_crops_dir.is_dir()
    src_manifest_path = raw_blobs_path if use_raw else (work_dir / "blobs.json")
    if not src_manifest_path.is_file():
        raise FileNotFoundError("Data segmentasi blobs.json tidak ditemukan.")

    manifest = json.loads(src_manifest_path.read_text(encoding="utf-8"))
    cfg = MERGE_PRESETS[eff_level]
    return _postprocess_segment_blobs(
        work_dir=work_dir,
        source_photo=source_photo,
        manifest=manifest,
        cfg=cfg,
        merge_level=eff_level,
        crops_base_dir=raw_crops_dir if use_raw else (work_dir / "crops"),
        force_write=use_raw,
    )


def _postprocess_segment_blobs(
    work_dir: Path,
    source_photo: Path,
    manifest: Dict[str, Any],
    cfg: Dict[str, Any] | None = None,
    merge_level: str = "normal",
    crops_base_dir: Path | None = None,
    force_write: bool = False,
) -> Dict[str, Any]:
    """
    Pembersihan & penyatuan pasca-segmentasi (tanpa menyentuh kode upstream draw-your-font):
      1. Buang artefak tepi kertas/bayangan raksasa (>45% tinggi / >50% lebar foto) yang mengacaukan urutan baris.
      2. Satukan otomatis pecahan huruf nyata sesuai level toleransi ('strict' | 'normal' | 'loose'):
         - Huruf terbelah vertikal (mis. lengkung atas & bawah G, E, B)
         - Titik huruf i/j yang miring atau melayang di atas batangnya
         - Batang vertikal tipis yang terpisah celah kecil dari badannya (mis. k, K, H, R)
         - Goresan multi-coret yang saling tumpang tindih / celah tipis dalam lebar 1 huruf (mis. X, A, H, K, t)
      3. Susun ulang urutan baris kiri-ke-kanan, simpan ulang crop bersih, & perbarui contact-1.png.
    """
    raw_blobs = manifest.get("blobs") or []
    if not raw_blobs:
        return manifest

    p_cfg = cfg or MERGE_PRESETS["normal"]
    src_crops_dir = crops_base_dir or (work_dir / "crops")
    pad = int(manifest.get("pad", 8))
    prep_gray: np.ndarray | None = None
    try:
        with Image.open(source_photo) as im:
            im_rot = ImageOps.exif_transpose(im)
            img_w, img_h = im_rot.size
            prep_gray = np.array(im_rot.convert("L"), dtype=np.float32)
    except Exception:
        img_w, img_h = 0, 0
        prep_gray = None

    def _item_ink_stats(it: Dict[str, Any]) -> Tuple[float, float, float, int]:
        """Ukur kepekatan tinta aktual suatu potongan pada source_photo (preprocessed.png).

        Menggunakan piksel komponen asli dari crop part (<128) agar tidak tertipu
        sudut huruf gelap tetangga yang kebetulan masuk ke bounding box persegi.
        Return: (p_min, p10_dark, p50_dark, strong_px_lt_90).
        """
        if prep_gray is None or img_w <= 0 or img_h <= 0:
            return (0.0, 0.0, 0.0, 9999)

        samples: List[np.ndarray] = []
        for part in it.get("parts") or ():
            pb = part.get("box") or {}
            px0 = max(0, min(img_w - 1, int(pb.get("x0", it["x0"]))))
            py0 = max(0, min(img_h - 1, int(pb.get("y0", it["y0"]))))
            px1 = max(px0, min(img_w - 1, int(pb.get("x1", it["x1"]))))
            py1 = max(py0, min(img_h - 1, int(pb.get("y1", it["y1"]))))
            sub = prep_gray[py0 : py1 + 1, px0 : px1 + 1]
            if sub.size == 0:
                continue
            bh_p, bw_p = sub.shape
            used_mask = False
            crop_f = part.get("crop_file")
            if isinstance(crop_f, Path) and crop_f.is_file():
                try:
                    with Image.open(crop_f) as ci:
                        ca = np.array(ci.convert("L"), dtype=np.uint8)
                    if ca.shape[0] >= bh_p + 2 * pad and ca.shape[1] >= bw_p + 2 * pad:
                        mask = ca[pad : pad + bh_p, pad : pad + bw_p] < 128
                        if bool(mask.any()):
                            samples.append(sub[mask])
                            used_mask = True
                except Exception:
                    used_mask = False
            if not used_mask:
                dark_sub = sub[sub < 200.0]
                samples.append(dark_sub if dark_sub.size else sub.ravel())

        if not samples:
            cx0 = max(0, min(img_w - 1, int(it["x0"])))
            cy0 = max(0, min(img_h - 1, int(it["y0"])))
            cx1 = max(cx0, min(img_w - 1, int(it["x1"])))
            cy1 = max(cy0, min(img_h - 1, int(it["y1"])))
            sub = prep_gray[cy0 : cy1 + 1, cx0 : cx1 + 1]
            if sub.size == 0:
                return (255.0, 255.0, 255.0, 0)
            vals = sub[sub < 200.0]
            if vals.size == 0:
                return (float(sub.min()), 255.0, 255.0, 0)
        else:
            vals = np.concatenate(samples)
            if vals.size == 0:
                return (255.0, 255.0, 255.0, 0)

        p_min = float(vals.min())
        dark_vals = vals[vals < 200.0]
        if dark_vals.size == 0:
            return (p_min, 255.0, 255.0, 0)
        p10 = float(np.percentile(dark_vals, 10))
        p50 = float(np.percentile(dark_vals, 50))
        strong_px = int((dark_vals < 90.0).sum())
        return (p_min, p10, p50, strong_px)

    items: List[Dict[str, Any]] = []
    changed = force_write
    for b in raw_blobs:
        bx = b["box"]
        x0, y0, x1, y1 = int(bx["x0"]), int(bx["y0"]), int(bx["x1"]), int(bx["y1"])
        bw, bh = x1 - x0 + 1, y1 - y0 + 1
        # Saring artefak pinggiran meja / bayangan raksasa yang bukan huruf
        if img_w > 0 and img_h > 0:
            if bw > img_w * 0.50 or bh > img_h * 0.45 or (bw * bh) > (img_w * img_h * 0.15):
                changed = True
                continue
        crop_name = Path(str(b["crop"]).replace("\\", "/")).name
        items.append({
            "x0": x0,
            "y0": y0,
            "x1": x1,
            "y1": y1,
            "area": int(b.get("area", 0)),
            "photo": b.get("photo", str(source_photo)),
            "parts": [{"box": {"x0": x0, "y0": y0, "x1": x1, "y1": y1}, "crop_file": src_crops_dir / crop_name}],
        })

    if not items:
        return manifest

    # Pengaman pra-merge (Aturan 5A): buang noda/bayangan abu-abu pucat tanpa inti tinta gelap
    # SEBELUM merge agar noda di dekat huruf asli tidak ikut tersambung (terutama di mode Longgar)
    # dan tetap bekerja pada lembar variasi kecil (mulai dari 2 potongan).
    if prep_gray is not None and len(items) >= 2:
        pre_stats = [_item_ink_stats(it) for it in items]
        sheet_min_pre = min(st[0] for st in pre_stats)
        if sheet_min_pre <= 45.0:
            kept_pre: List[Dict[str, Any]] = []
            for it, (p_min, p10, p50, strong_px) in zip(items, pre_stats):
                is_pure_ghost = (p_min >= 85.0 and p10 >= 110.0) or (
                    p_min >= 78.0 and p10 >= 120.0 and p50 >= 155.0 and strong_px <= 5
                )
                if is_pure_ghost:
                    changed = True
                    continue
                kept_pre.append(it)
            if kept_pre:
                items = kept_pre

    while len(items) >= 2:
        hs = [float(it["y1"] - it["y0"] + 1) for it in items]
        big_hs = [v for v in hs if v >= 14.0]
        med_h = _median_val(big_hs if big_hs else hs)
        best = None  # (priority, dist, i, j)

        for i in range(len(items)):
            a = items[i]
            wa, ha = a["x1"] - a["x0"] + 1, a["y1"] - a["y0"] + 1
            for j in range(i + 1, len(items)):
                b = items[j]
                wb, hb = b["x1"] - b["x0"] + 1, b["y1"] - b["y0"] + 1

                h_ovl = min(a["x1"], b["x1"]) - max(a["x0"], b["x0"]) + 1
                v_ovl = min(a["y1"], b["y1"]) - max(a["y0"], b["y0"]) + 1
                h_gap = max(0, max(a["x0"], b["x0"]) - min(a["x1"], b["x1"]) - 1)
                v_gap = max(0, max(a["y0"], b["y0"]) - min(a["y1"], b["y1"]) - 1)
                u_w = max(a["x1"], b["x1"]) - min(a["x0"], b["x0"]) + 1
                u_h = max(a["y1"], b["y1"]) - min(a["y0"], b["y0"]) + 1

                # Aturan 1: Pecahan huruf bertumpuk vertikal (mis. G terbelah atas/bawah)
                r1 = (
                    h_ovl >= p_cfg["r1_hovl"] * min(wa, wb)
                    and v_gap <= p_cfg["r1_vgap"] * med_h
                    and u_h <= 1.58 * med_h
                    and u_w <= 1.65 * med_h
                )

                # Aturan 2: Titik kecil di atas batang huruf (titik i / j yang miring/melayang)
                r2 = False
                dist_r2 = 1e9
                if p_cfg.get("r2_enabled", True):
                    for dot, stem, dw, dh, sw, sh in ((a, b, wa, ha, wb, hb), (b, a, wb, hb, wa, ha)):
                        is_dot = dh < 0.36 * med_h and dw < 0.36 * med_h
                        is_stem = sh >= 0.42 * med_h
                        if is_dot and is_stem:
                            dot_cx = (dot["x0"] + dot["x1"]) * 0.5
                            dot_cy = (dot["y0"] + dot["y1"]) * 0.5
                            stem_cx = (stem["x0"] + stem["x1"]) * 0.5
                            stem_top = float(stem["y0"])
                            if (
                                dot["y1"] <= stem["y0"] + 0.28 * sh
                                and v_gap <= p_cfg["r2_vgap"] * med_h
                                and h_gap <= p_cfg["r2_hgap"] * med_h
                                and abs(dot_cx - stem_cx) <= max(sw * 0.95, p_cfg["r2_dx"] * med_h)
                                and u_h <= 1.90 * med_h
                            ):
                                r2 = True
                                dist_r2 = math.hypot(dot_cx - stem_cx, dot_cy - stem_top)
                                break

                # Aturan 3: Batang vertikal tipis terpisah celah kecil dari badannya (mis. k, K, H, R)
                r3 = False
                if p_cfg.get("r3_enabled", True):
                    r3 = (
                        min(wa, wb) <= 0.34 * med_h
                        and max(ha, hb) >= 0.45 * med_h
                        and min(ha, hb) >= 0.40 * med_h
                        and h_gap <= max(p_cfg["r3_hgap_min"], p_cfg["r3_hgap_ratio"] * med_h)
                        and v_ovl >= 0.30 * min(ha, hb)
                        and u_w <= p_cfg["r3_uw"] * med_h
                        and u_h <= 1.58 * med_h
                    )

                # Aturan 4: Pecahan multi-coret umum (mis. X, A, H, K, F, t, M, N) yang tumpang-tindih / celah tipis
                r4 = False
                if p_cfg["r4_enabled"]:
                    r4 = (
                        min(ha, hb) >= 0.30 * med_h
                        and max(ha, hb) >= 0.42 * med_h
                        and (h_ovl >= 1 or h_gap <= max(p_cfg["r4_hgap_min"], p_cfg["r4_hgap_ratio"] * med_h))
                        and v_ovl >= p_cfg["r4_vovl"] * min(ha, hb)
                        and u_w <= p_cfg["r4_uw"] * med_h
                        and u_h <= 1.58 * med_h
                    )

                if r1 or r2 or r3 or r4:
                    prio = 0 if r1 else (1 if (r3 or r4) else 2)
                    dist = dist_r2 if (r2 and not (r1 or r3 or r4)) else float(v_gap + h_gap)
                    cand = (prio, dist, i, j)
                    if best is None or cand < best:
                        best = cand

        if best is None:
            break
        _, _, i, j = best
        a, b = items[i], items[j]
        items[i] = {
            "x0": min(a["x0"], b["x0"]),
            "y0": min(a["y0"], b["y0"]),
            "x1": max(a["x1"], b["x1"]),
            "y1": max(a["y1"], b["y1"]),
            "area": a["area"] + b["area"],
            "photo": a["photo"],
            "parts": a["parts"] + b["parts"],
        }
        items.pop(j)
        changed = True

    # Pengaman pasca-merge: saring anomali non-huruf (tepi meja/frame, garis tipis datar, debu mikro, noda terisolasi jauh)
    if len(items) >= 4:
        norm_hs = [float(it["y1"] - it["y0"] + 1) for it in items if (it["y1"] - it["y0"] + 1) >= 14]
        med_h_post = _median_val(norm_hs if norm_hs else [float(it["y1"] - it["y0"] + 1) for it in items])
        normal_items = [
            it for it in items if (it["y1"] - it["y0"] + 1) >= 0.40 * med_h_post
        ]
        med_area_post = _median_val([float(it["area"]) for it in (normal_items or items)])
        post_stats_map = (
            {id(it): _item_ink_stats(it) for it in items} if prep_gray is not None else {}
        )
        sheet_min_post = min((st[0] for st in post_stats_map.values()), default=255.0)
        norm_stats = [post_stats_map[id(it)] for it in (normal_items or items) if id(it) in post_stats_map]
        med_p10_post = _median_val([st[1] for st in norm_stats]) if norm_stats else 0.0
        med_strong_post = _median_val([float(st[3]) for st in norm_stats]) if norm_stats else 0.0

        def _min_dist_to_normal(cand_it: Dict[str, Any]) -> float:
            if not normal_items:
                return 0.0
            cx = (cand_it["x0"] + cand_it["x1"]) * 0.5
            cy = (cand_it["y0"] + cand_it["y1"]) * 0.5
            best_d = 1e9
            for ni in normal_items:
                if ni is cand_it:
                    continue
                dx = max(0.0, max(ni["x0"] - cx, cx - ni["x1"]))
                dy = max(0.0, max(ni["y0"] - cy, cy - ni["y1"]))
                d = math.hypot(dx, dy)
                if d < best_d:
                    best_d = d
            return best_d

        kept_items: List[Dict[str, Any]] = []
        for it in items:
            bw = it["x1"] - it["x0"] + 1
            bh = it["y1"] - it["y0"] + 1
            ar_wh = bw / max(float(bh), 1.0)
            ar_hw = bh / max(float(bw), 1.0)

            # 1. Artefak menempel pinggiran frame foto (tepi meja / bayangan batas atas/bawah/kiri/kanan)
            touch_tb = img_h > 0 and (it["y0"] <= 4 or it["y1"] >= img_h - 5)
            touch_lr = img_w > 0 and (it["x0"] <= 4 or it["x1"] >= img_w - 5)
            if touch_tb and (ar_wh >= 4.0 or bh < 0.35 * med_h_post or (img_w > 0 and bw > img_w * 0.35)):
                changed = True
                continue
            if touch_lr and (ar_hw >= 4.0 or bw < 0.35 * med_h_post or (img_h > 0 and bh > img_h * 0.35)):
                changed = True
                continue

            # 2. Garis sangat gepeng / lipatan kertas / goresan margin di dalam frame (bukan huruf A-Z/a-z)
            if (ar_wh >= 6.5 and bh < 0.25 * med_h_post) or (
                ar_hw >= 10.0 and bw < 0.12 * med_h_post and bh > 1.8 * med_h_post
            ):
                changed = True
                continue

            # 3. Debu mikro / bintik kamera (hanya setelah titik i/j sudah menyatu, atau jika jauh dari batang)
            if bw < 0.22 * med_h_post and bh < 0.22 * med_h_post and it["area"] < 0.08 * med_area_post:
                if p_cfg.get("r2_enabled", True) or _min_dist_to_normal(it) > 0.95 * med_h_post:
                    changed = True
                    continue

            # 4. Bintik / noda kecil terisolasi jauh di ruang kosong kertas (outlier spasial)
            if bw < 0.34 * med_h_post and bh < 0.34 * med_h_post and _min_dist_to_normal(it) > 2.6 * med_h_post:
                changed = True
                continue

            # 5. Noda / tembusan balik kertas abu-abu pucat relatif terhadap tinta bolpen asli pada lembar yang sama
            if sheet_min_post <= 45.0 and id(it) in post_stats_map:
                p_min, p10, p50, strong_px = post_stats_map[id(it)]
                if (
                    p10 >= max(100.0, med_p10_post + 65.0)
                    and p50 >= 145.0
                    and strong_px <= max(8, int(med_strong_post * 0.02))
                ) or (
                    p_min >= 75.0
                    and p10 >= 105.0
                    and p50 >= 150.0
                    and it["area"] < 0.25 * med_area_post
                ):
                    changed = True
                    continue

            kept_items.append(it)

        if kept_items:
            items = kept_items

    if not changed:
        manifest["merge_level"] = merge_level
        (work_dir / "blobs.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        return manifest

    # Susun ulang baris & kiri-ke-kanan secara bersih
    rows: List[Dict[str, Any]] = []
    for it in sorted(items, key=lambda p: p["y0"]):
        h_it = it["y1"] - it["y0"] + 1
        best_r, best_ovl = None, 0
        for r in rows:
            ovl = min(it["y1"], r["y1"]) - max(it["y0"], r["y0"]) + 1
            if ovl > best_ovl:
                best_ovl, best_r = ovl, r
        if best_r is not None and best_ovl >= 0.5 * min(h_it, best_r["y1"] - best_r["y0"] + 1):
            best_r["items"].append(it)
            best_r["y0"] = min(best_r["y0"], it["y0"])
            best_r["y1"] = max(best_r["y1"], it["y1"])
        else:
            rows.append({"y0": it["y0"], "y1": it["y1"], "items": [it]})
    rows.sort(key=lambda r: r["y0"] + r["y1"])

    ordered: List[Dict[str, Any]] = []
    for ri, r in enumerate(rows):
        r["items"].sort(key=lambda p: p["x0"])
        for it in r["items"]:
            it["row"] = ri
            ordered.append(it)

    # Render seluruh crop gabungan ke memori dulu sebelum menimpa folder crops/ agar aman
    rendered = []
    for new_id, it in enumerate(ordered):
        nx0, ny0, nx1, ny1 = it["x0"], it["y0"], it["x1"], it["y1"]
        cw = (nx1 - nx0 + 1) + 2 * pad
        ch = (ny1 - ny0 + 1) + 2 * pad
        canvas = Image.new("L", (cw, ch), 255)
        for part in it["parts"]:
            crop_f = part["crop_file"]
            if not crop_f.is_file():
                continue
            with Image.open(crop_f) as ci:
                cg = ci.convert("L")
                dx = int(part["box"]["x0"]) - nx0
                dy = int(part["box"]["y0"]) - ny0
                mask = cg.point(lambda p: 255 if p < 128 else 0)
                canvas.paste(0, (dx, dy), mask)
        rendered.append((new_id, it, canvas, cw, ch))

    # Tulis crop ke direktori versi baru (crops_v<ns>/) agar stream HTTP in-flight tidak pernah terpotong/404
    gen_tag = f"crops_v{time.time_ns()}"
    gen_dir = work_dir / gen_tag
    gen_dir.mkdir(parents=True, exist_ok=True)

    new_blobs: List[Dict[str, Any]] = []
    for new_id, it, canvas, cw, ch in rendered:
        rel_crop = f"{gen_tag}/{new_id}.png"
        canvas.save(work_dir / rel_crop, format="PNG")
        new_blobs.append({
            "id": new_id,
            "photo": it["photo"],
            "row": it["row"],
            "box": {"x0": it["x0"], "y0": it["y0"], "x1": it["x1"], "y1": it["y1"]},
            "area": it["area"],
            "crop": rel_crop,
            "cropSize": {"width": cw, "height": ch},
        })

    # Simpan paling banyak 3 generasi folder crops_v* terakhir agar hemat ruang tanpa memutus fetch sebelumnya
    old_gens = sorted(
        (d for d in work_dir.glob("crops_v*") if d.is_dir()),
        key=lambda d: d.name,
        reverse=True,
    )
    for stale_dir in old_gens[3:]:
        shutil.rmtree(stale_dir, ignore_errors=True)

    manifest["blobs"] = new_blobs
    manifest["merge_level"] = merge_level
    tmp_manifest = work_dir / f"blobs.{time.time_ns()}.tmp.json"
    tmp_manifest.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    os.replace(tmp_manifest, work_dir / "blobs.json")
    _regenerate_contact_sheet(work_dir, new_blobs, source_photo)
    return manifest


def _exec_segment_cli(node_bin: str, target_photo: Path, work_dir: Path, log_path: Path) -> Dict[str, Any]:
    cmd = [node_bin, str(CLI_PATH), "segment", str(target_photo), "-d", str(work_dir)]
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(ENGINE_DIR),
            capture_output=True,
            text=True,
            timeout=SEGMENT_TIMEOUT_SEC,
            shell=False,
        )
    except subprocess.TimeoutExpired as exc:
        _append_job_log(log_path, "SEGMENT TIMEOUT", cmd, -1, "", str(exc))
        raise EngineError(
            "CLI_TIMEOUT",
            "Proses terlalu lama dan dihentikan. Coba foto yang lebih jelas dan sederhana.",
            str(exc),
        ) from exc
    except OSError as exc:
        _append_job_log(log_path, "SEGMENT OSERROR", cmd, -1, "", str(exc))
        raise EngineError(
            "ENGINE_EXEC_ERROR",
            "Engine font gagal dijalankan. Periksa instalasi Node.js.",
            str(exc),
        ) from exc

    _append_job_log(log_path, "SEGMENT", cmd, proc.returncode, proc.stdout, proc.stderr)
    if proc.returncode != 0:
        raise EngineError(
            "SEGMENT_FAILED",
            "Foto gagal diproses untuk pemisahan huruf. Pastikan tulisan cukup gelap di atas kertas putih polos.",
            proc.stderr or proc.stdout,
        )

    blobs_path = work_dir / "blobs.json"
    if not blobs_path.is_file():
        raise EngineError(
            "SEGMENT_OUTPUT_MISSING",
            "Hasil pemisahan huruf tidak ditemukan. Coba unggah ulang foto yang lebih jelas.",
        )

    return json.loads(blobs_path.read_text(encoding="utf-8"))


def run_segment(photo_path: Path, work_dir: Path, log_path: Path) -> Dict[str, Any]:
    """Jalankan pra-proses anti-bayangan/bekas-print lalu `draw-your-font segment`."""
    node_bin = _ensure_ready_node()
    work_dir.mkdir(parents=True, exist_ok=True)

    target_photo = photo_path
    try:
        target_photo = preprocess_photo_for_segmentation(photo_path, work_dir)
    except Exception as exc:
        logger.warning("Pra-proses anti-bleedthrough dilewati (%s), memakai foto asli.", exc)
        target_photo = photo_path

    data = _exec_segment_cli(node_bin, target_photo, work_dir, log_path)
    blobs = data.get("blobs") or []

    # Fallback otomatis ke foto asli bila pra-proses terlalu agresif pada foto kontras sangat rendah
    if not blobs and target_photo != photo_path:
        target_photo = photo_path
        data = _exec_segment_cli(node_bin, photo_path, work_dir, log_path)
        blobs = data.get("blobs") or []

    if not blobs:
        raise EngineError(
            "NO_BLOBS_DETECTED",
            "Tulisan tidak terdeteksi. Pastikan pena gelap, kertas putih polos, dan pencahayaan cukup terang.",
        )

    try:
        _snapshot_raw_segment(work_dir)
        data = apply_auto_merge_level(work_dir, target_photo, level="normal")
    except Exception as exc:
        logger.warning("Pasca-proses penyatuan pecahan huruf dilewati (%s).", exc)
    return data


def run_build(
    work_dir: Path,
    labels_path: Path,
    font_name: str,
    out_ttf_path: Path,
    log_path: Path,
    smooth: int = 1,
    weight: int = 0,
) -> Dict[str, Path]:
    """Jalankan `node src/cli.js build` dengan --labels dan validasi seluruh output file."""
    node_bin = _ensure_ready_node()
    smooth_clamped = max(0, min(2, int(smooth)))
    weight_clamped = max(-2, min(2, int(weight)))

    cmd = [
        node_bin,
        str(CLI_PATH),
        "build",
        "-d",
        str(work_dir),
        "--labels",
        str(labels_path),
        "--name",
        font_name,
        "-o",
        str(out_ttf_path),
        "--formats",
        "ttf,woff,woff2,css",
        "--smooth",
        str(smooth_clamped),
        f"--weight={weight_clamped}",
    ]

    try:
        proc = subprocess.run(
            cmd,
            cwd=str(ENGINE_DIR),
            capture_output=True,
            text=True,
            timeout=BUILD_TIMEOUT_SEC,
            shell=False,
        )
    except subprocess.TimeoutExpired as exc:
        _append_job_log(log_path, "BUILD TIMEOUT", cmd, -1, "", str(exc))
        raise EngineError(
            "CLI_TIMEOUT",
            "Pembuatan file font terlalu lama dan dihentikan. Coba ulangi dengan foto yang lebih bersih.",
            str(exc),
        ) from exc
    except OSError as exc:
        _append_job_log(log_path, "BUILD OSERROR", cmd, -1, "", str(exc))
        raise EngineError(
            "ENGINE_EXEC_ERROR",
            "Engine font gagal dijalankan. Periksa instalasi Node.js.",
            str(exc),
        ) from exc

    _append_job_log(log_path, "BUILD", cmd, proc.returncode, proc.stdout, proc.stderr)
    if proc.returncode != 0:
        raise EngineError(
            "BUILD_FAILED",
            "Font belum berhasil dibuat. Coba periksa kembali label huruf lalu ulangi.",
            proc.stderr or proc.stdout,
        )

    base = out_ttf_path.with_suffix("")
    outputs = {
        "ttf": base.with_suffix(".ttf"),
        "woff": base.with_suffix(".woff"),
        "woff2": base.with_suffix(".woff2"),
        "css": base.with_suffix(".css"),
        "manifest": work_dir / "manifest.json",
        "preview": work_dir / "preview.png",
        "glyphs": work_dir / "glyphs.png",
    }

    for key in ("ttf", "woff", "woff2", "manifest", "preview", "glyphs"):
        fp = outputs[key]
        if not fp.is_file() or fp.stat().st_size <= 0:
            raise EngineError(
                "BUILD_OUTPUT_EMPTY",
                "Font belum berhasil dibuat secara lengkap. Coba periksa potongan huruf dan ulangi.",
                f"Output kosong atau hilang: {key} ({fp})",
            )

    return outputs


def _regenerate_contact_sheet(work_dir: Path, blobs: List[Dict[str, Any]], photo_path: Path) -> None:
    """Bangun ulang contact-1.png setelah pengguna menggabungkan dua potongan huruf."""
    try:
        pre = work_dir / "preprocessed.png"
        src_path = pre if pre.is_file() else photo_path
        with Image.open(src_path) as src:
            img = ImageOps.exif_transpose(src).convert("L")
            w, h = img.size
            max_side = 4200
            if max(w, h) > max_side:
                sf_cap = max_side / max(w, h)
                img = img.resize((round(w * sf_cap), round(h * sf_cap)), Image.Resampling.LANCZOS)
                w, h = img.size
            out_w = min(1600, w)
            sf = out_w / float(w)
            out_h = max(1, round(h * sf))
            canvas = img.resize((out_w, out_h), Image.Resampling.LANCZOS).convert("RGB")
            draw = ImageDraw.Draw(canvas)
            try:
                font = ImageFont.load_default()
            except Exception:
                font = None
            for b in blobs:
                box = b["box"]
                x0 = box["x0"] * sf
                y0 = box["y0"] * sf
                x1 = (box["x1"] + 1) * sf
                y1 = (box["y1"] + 1) * sf
                draw.rectangle([x0, y0, x1, y1], outline=(225, 25, 25), width=2)
                draw.text((x0 + 2, max(2, y0 - 13)), str(b["id"]), fill=(225, 25, 25), font=font)
            tmp_cs = work_dir / f"contact-1.{time.time_ns()}.tmp.png"
            canvas.save(tmp_cs, format="PNG")
            os.replace(tmp_cs, work_dir / "contact-1.png")
    except Exception as exc:
        logger.warning("Gagal memperbarui contact-1.png setelah merge: %s", exc)


def merge_blobs_in_workdir(
    work_dir: Path,
    photo_path: Path,
    target_blob_id: int,
    source_blob_id: int,
) -> Dict[str, Any]:
    """
    Gabungkan potongan `source_blob_id` (misalnya titik i/j atau goresan terputus) ke dalam
    `target_blob_id` tanpa menyentuh source code upstream Draw Your Font.
    """
    if target_blob_id == source_blob_id:
        raise ValueError("Pilih dua potongan berbeda untuk digabungkan.")

    blobs_path = work_dir / "blobs.json"
    if not blobs_path.is_file():
        raise FileNotFoundError("Data segmentasi blobs.json tidak ditemukan.")

    manifest = json.loads(blobs_path.read_text(encoding="utf-8"))
    pad = int(manifest.get("pad", 8))
    blobs: List[Dict[str, Any]] = manifest.get("blobs") or []

    by_id = {int(b["id"]): b for b in blobs}
    if target_blob_id not in by_id or source_blob_id not in by_id:
        raise ValueError("Potongan karakter tidak ditemukan.")

    tb = by_id[target_blob_id]
    sb = by_id[source_blob_id]

    tb_box = tb["box"]
    sb_box = sb["box"]
    nx0 = min(int(tb_box["x0"]), int(sb_box["x0"]))
    ny0 = min(int(tb_box["y0"]), int(sb_box["y0"]))
    nx1 = max(int(tb_box["x1"]), int(sb_box["x1"]))
    ny1 = max(int(tb_box["y1"]), int(sb_box["y1"]))

    new_w = nx1 - nx0 + 1
    new_h = ny1 - ny0 + 1
    cw = new_w + 2 * pad
    ch = new_h + 2 * pad

    # Gabungkan tinta (piksel gelap < 128) dari kedua crop ke kanvas putih baru
    merged_img = Image.new("L", (cw, ch), 255)
    for blob in (tb, sb):
        crop_rel = str(blob["crop"]).replace("\\", "/")
        crop_file = work_dir / crop_rel
        if not crop_file.is_file():
            continue
        with Image.open(crop_file) as c_img:
            c_gray = c_img.convert("L")
            bx0 = int(blob["box"]["x0"])
            by0 = int(blob["box"]["y0"])
            dx = bx0 - nx0
            dy = by0 - ny0
            # Ambil tinta (pixel < 128) sebagai mask agar background putih tidak menimpa tinta lainnya
            mask = c_gray.point(lambda p: 255 if p < 128 else 0)
            merged_img.paste(0, (dx, dy), mask)

    target_crop_rel = str(tb["crop"]).replace("\\", "/")
    merged_img.save(work_dir / target_crop_rel, format="PNG")

    tb["box"] = {"x0": nx0, "y0": ny0, "x1": nx1, "y1": ny1}
    tb["area"] = int(tb.get("area", 0)) + int(sb.get("area", 0))
    tb["cropSize"] = {"width": cw, "height": ch}

    # Hapus source blob dari blobs.json (file crop lama dibiarkan/dihapus aman)
    new_blobs = [b for b in blobs if int(b["id"]) != source_blob_id]
    manifest["blobs"] = new_blobs
    blobs_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    _regenerate_contact_sheet(work_dir, new_blobs, photo_path)
    return manifest

