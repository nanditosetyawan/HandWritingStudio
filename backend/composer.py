"""
composer.py  (v2 — Support Overflow Y-Offset & In-Memory Fast Preview)
-----------------------------------------------------------------------
Overlay tulisan tangan ke atas gambar kertas asli.
"""

from __future__ import annotations
import io
import os
import re
import base64
import uuid
import datetime
import zipfile
from pathlib import Path
from typing import Callable, List, Tuple, Optional, Sequence
import numpy as np
from PIL import Image, ImageFilter

from watermark import apply_watermark
from tipex_renderer import _estimate_paper_lighting_2d


class ExportCancelledError(Exception):
    """Dilemparkan saat proses ekspor/unduhan dibatalkan oleh pengguna."""


def _cleanup_partial_paths(paths: Sequence[Optional[Path]]) -> None:
    for p in paths:
        if not p:
            continue
        try:
            Path(p).unlink(missing_ok=True)
        except OSError:
            pass


def _emit_progress(
    cb: Optional[Callable[[dict], None]],
    percent: float,
    stage: str,
    message: str,
    current_page: Optional[int] = None,
    total_pages: Optional[int] = None,
) -> None:
    if cb is None:
        return
    try:
        payload = {
            "type": "progress",
            "percent": int(max(0, min(100, round(percent)))),
            "stage": stage,
            "message": message,
        }
        if current_page is not None:
            payload["current_page"] = int(current_page)
        if total_pages is not None:
            payload["total_pages"] = int(total_pages)
        cb(payload)
    except ExportCancelledError:
        raise
    except Exception:
        pass

OUTPUT_DIR = Path(__file__).parent.parent / "output"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


def _safe_output_stem(raw_name: Optional[str], prefix: str = "result") -> str:
    """Pastikan stem nama file output aman (bebas path traversal) dan non-kosong."""
    if raw_name:
        cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", Path(str(raw_name)).stem).strip("._-")[:80]
        if cleaned:
            return cleaned
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    uid = str(uuid.uuid4())[:6]
    return f"{prefix}_{ts}_{uid}"


def _cv2_to_pil(cv2_img) -> Image.Image:
    import cv2
    rgb = cv2.cvtColor(cv2_img, cv2.COLOR_BGR2RGB)
    return Image.fromarray(rgb)


def _build_composited_image(
    paper_img,
    rendered_lines: List[Tuple],
    embedded_layers: Optional[List[Tuple[int, int, Image.Image]]] = None,
) -> Image.Image:
    """Bangun gambar RGB final dengan gambar sisipan RGBA transparan + overlay tulisan di atas kertas."""
    if not isinstance(paper_img, Image.Image):
        paper_pil = _cv2_to_pil(paper_img)
    else:
        paper_pil = paper_img.convert("RGB")

    has_embeds = bool(embedded_layers)
    if not rendered_lines and not has_embeds:
        return paper_pil

    paper_w, paper_h = paper_pil.size
    paper_arr = np.asarray(paper_pil, dtype=np.float32)

    # 1. Tempel gambar sisipan (PNG transparan tetap 100% transparan; ikuti cahaya 2D ruangan kertas asli)
    if has_embeds:
        # Medan cahaya 2D kertas halus (bebas garis buku) agar foto/grafik JPG/PNG menyatu natural di cahaya redup maupun terang
        lighting_2d = _estimate_paper_lighting_2d(paper_arr)
        for paste_x, paste_y, emb_rgba in embedded_layers:
            if emb_rgba is None:
                continue
            rw, rh = emb_rgba.size
            crop_l = max(0, -paste_x)
            crop_t = max(0, -paste_y)
            crop_r = min(rw, paper_w - paste_x)
            crop_b = min(rh, paper_h - paste_y)
            if crop_r <= crop_l or crop_b <= crop_t:
                continue
            patch = emb_rgba.crop((crop_l, crop_t, crop_r, crop_b))
            if patch.mode != "RGBA":
                patch = patch.convert("RGBA")
            dst_x = max(0, paste_x)
            dst_y = max(0, paste_y)
            pw, ph = patch.size
            p_arr = np.asarray(patch, dtype=np.float32)
            p_alpha = p_arr[:, :, 3:4] / 255.0
            p_rgb = p_arr[:, :, :3]
            roi = paper_arr[dst_y : dst_y + ph, dst_x : dst_x + pw]
            lit_bg = lighting_2d[dst_y : dst_y + ph, dst_x : dst_x + pw]
            lit_luma = np.mean(lit_bg, axis=2, keepdims=True)
            # Gabungkan 60% intensitas cahaya + 40% rona warna ruangan (adaptasi 56% agar putih JPG tidak menyala neon di kertas redup)
            ambient_ratio = np.clip((0.60 * lit_luma + 0.40 * lit_bg) / 238.0, 0.56, 1.04)
            lit_rgb = np.clip(p_rgb * (0.44 + 0.56 * ambient_ratio), 0.0, 255.0)
            paper_arr[dst_y : dst_y + ph, dst_x : dst_x + pw] = roi * (1.0 - p_alpha) + lit_rgb * p_alpha

    if not rendered_lines:
        return Image.fromarray(np.clip(paper_arr, 0.0, 255.0).astype(np.uint8), mode="RGB")

    overlay = Image.new("RGBA", (paper_w, paper_h), (0, 0, 0, 0))
    has_ink = False

    for item in rendered_lines:
        if len(item) == 3:
            region, rendered_rgba, y_top = item
        else:
            region, rendered_rgba = item
            y_top = region.y_start

        if rendered_rgba is None:
            continue

        paste_x = region.x_start
        paste_y = y_top
        rw, rh = rendered_rgba.size

        # Crop aman kalau melewati batas kertas
        crop_l = max(0, -paste_x)
        crop_t = max(0, -paste_y)
        crop_r = min(rw, paper_w - paste_x)
        crop_b = min(rh, paper_h - paste_y)

        if crop_r <= crop_l or crop_b <= crop_t:
            continue

        patch = rendered_rgba.crop((crop_l, crop_t, crop_r, crop_b))
        dst_x = max(0, paste_x)
        dst_y = max(0, paste_y)
        overlay.alpha_composite(patch, dest=(dst_x, dst_y))
        has_ink = True

    if not has_ink:
        return Image.fromarray(np.clip(paper_arr, 0.0, 255.0).astype(np.uint8), mode="RGB")

    # Komposisi fisika serapan tinta (soft-multiply + adaptasi cahaya kertas lokal):
    # tinta menyatu dengan serat & bayangan kertas maupun pita Tipe-X, tidak terasa seperti tempelan datar
    ov_arr = np.asarray(overlay, dtype=np.float32)
    alpha = ov_arr[:, :, 3:4] / 255.0
    ink_rgb = ov_arr[:, :, :3]
    paper_illum = np.clip(np.mean(paper_arr, axis=2, keepdims=True) / 236.0, 0.42, 1.06)
    mult_ink = (paper_arr * ink_rgb) / 255.0
    lit_ink = ink_rgb * (0.30 + 0.70 * paper_illum)
    physical_ink = 0.68 * mult_ink + 0.32 * lit_ink
    out_arr = paper_arr * (1.0 - alpha) + physical_ink * alpha
    return Image.fromarray(np.clip(out_arr, 0.0, 255.0).astype(np.uint8), mode="RGB")


def compose(
    paper_img,
    rendered_lines: List[Tuple],
    paper_detection_result=None,
    output_filename: Optional[str] = None,
    jpeg_quality: int = 97,
    watermark: bool = False,
    progress_cb: Optional[Callable[[dict], None]] = None,
    pre_composited_rgb: Optional[Image.Image] = None,
) -> Path:
    """Composite dan simpan hasil HD ke folder output/ (JPG + PNG + PDF)."""
    _emit_progress(progress_cb, 62, "composite", "Menggabungkan tulisan dengan kertas...")
    result_rgb = pre_composited_rgb.convert("RGB") if pre_composited_rgb is not None else _build_composited_image(paper_img, rendered_lines)
    if watermark:
        _emit_progress(progress_cb, 72, "watermark", "Menambahkan lapisan watermark...")
        result_rgb = apply_watermark(result_rgb)

    output_filename = _safe_output_stem(output_filename, prefix="result")
    out_path = OUTPUT_DIR / f"{output_filename}.jpg"
    png_path = OUTPUT_DIR / f"{output_filename}.png"
    pdf_path = OUTPUT_DIR / f"{output_filename}.pdf"
    created: List[Path] = []
    try:
        _emit_progress(progress_cb, 80, "encode", "Menyimpan gambar JPG HD...")
        created.append(out_path)
        result_rgb.save(str(out_path), "JPEG", quality=jpeg_quality, subsampling=0, optimize=True)

        _emit_progress(progress_cb, 86, "encode", "Menyimpan gambar PNG lossless...")
        created.append(png_path)
        result_rgb.save(str(png_path), "PNG", compress_level=6)

        _emit_progress(progress_cb, 92, "encode", "Menyusun dokumen PDF...")
        created.append(pdf_path)
        result_rgb.save(str(pdf_path), "PDF", resolution=200.0, quality=jpeg_quality, subsampling=0)
    except ExportCancelledError:
        _cleanup_partial_paths(created)
        raise

    return out_path


def build_zip_bundle(stem_path: Path, formats: Sequence[str]) -> Path:
    """Kemas format terpilih (png/jpg/pdf) dari `stem_path` menjadi satu arsip .zip."""
    valid = []
    seen = set()
    for fmt in formats:
        f = fmt.strip().lower()
        if f in ("png", "jpg", "pdf") and f not in seen:
            seen.add(f)
            valid.append(f)

    if len(valid) < 2:
        raise ValueError("Minimal pilih 2 format untuk membuat arsip ZIP.")

    zip_path = stem_path.with_suffix(".zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for f in valid:
            target = stem_path.with_suffix(f".{f}")
            if target.exists():
                zf.write(target, arcname=target.name)

    return zip_path


def compose_batch(
    rgb_pages: Sequence[Image.Image],
    formats: Sequence[str],
    output_stem: Optional[str] = None,
    jpeg_quality: int = 97,
    watermark: bool = False,
    progress_cb: Optional[Callable[[dict], None]] = None,
) -> dict:
    """
    Export kumpulan halaman terurut (`1..N`) ke PDF multi-halaman dan/atau PNG/JPG.
    Aturan pengemasan:
    - 1 halaman, 1 format               -> file langsung (.pdf / .png / .jpg)
    - 1 halaman, >1 format              -> 1 ZIP datar berisi seluruh format terpilih
    - Multi halaman (>1), PDF saja      -> 1 PDF multi-halaman berurutan
    - Multi halaman (>1), 1 format gbr  -> 1 ZIP berisi 01.ext, 02.ext, ...
    - Multi halaman (>1), >1 format     -> tiap format gbr di-zip dulu (`png.zip` / `jpg.zip`
                                           berisi 01.ext, 02.ext, ...) lalu digabung bersama
                                           PDF ke dalam 1 arsip .zip utama
    """
    if not rgb_pages:
        raise ValueError("Minimal harus ada 1 halaman kertas untuk diekspor.")

    valid = []
    seen = set()
    for fmt in formats:
        f = fmt.strip().lower()
        if f in ("png", "jpg", "pdf") and f not in seen:
            seen.add(f)
            valid.append(f)
    if not valid:
        raise ValueError("Minimal pilih 1 format export (png, jpg, atau pdf).")

    output_stem = _safe_output_stem(output_stem, prefix="handwriting")

    n_pages = len(rgb_pages)
    owned_watermarked: List[Image.Image] = []
    if watermark:
        export_pages: List[Image.Image] = []
        for w_idx, im in enumerate(rgb_pages, start=1):
            pct = 68 + (w_idx / max(n_pages, 1)) * 10
            _emit_progress(
                progress_cb,
                pct,
                "watermark",
                f"Menambahkan watermark ({w_idx}/{n_pages})...",
                current_page=w_idx,
                total_pages=n_pages,
            )
            wm_im = apply_watermark(im)
            owned_watermarked.append(wm_im)
            export_pages.append(wm_im)
    else:
        export_pages = list(rgb_pages)

    is_single_page = n_pages == 1
    multi_formats = len(valid) >= 2
    idx_pad = max(2, len(str(n_pages)))

    top_items: List[Tuple[Path, str]] = []
    temp_files: List[Path] = []
    zip_path: Optional[Path] = None

    try:
        if "pdf" in valid:
            _emit_progress(
                progress_cb,
                80,
                "encode",
                f"Menyusun dokumen PDF ({n_pages} halaman)..." if n_pages > 1 else "Menyusun dokumen PDF...",
            )
            pdf_path = OUTPUT_DIR / f"{output_stem}.pdf"
            temp_files.append(pdf_path)
            # Hindari duplikasi salinan gambar full-res bila sudah berformat RGB
            rgb_list = [im if im.mode == "RGB" else im.convert("RGB") for im in export_pages]
            if n_pages == 1:
                rgb_list[0].save(str(pdf_path), "PDF", resolution=200.0, quality=jpeg_quality, subsampling=0)
            else:
                rgb_list[0].save(
                    str(pdf_path),
                    "PDF",
                    save_all=True,
                    append_images=rgb_list[1:],
                    resolution=200.0,
                    quality=jpeg_quality,
                    subsampling=0,
                )
            pdf_arc = f"{output_stem}.pdf" if is_single_page else "handwriting.pdf"
            top_items.append((pdf_path, pdf_arc))

        img_fmts = [f for f in ("png", "jpg") if f in valid]
        for fmt_pos, img_fmt in enumerate(img_fmts):
            fmt_upper = img_fmt.upper()
            if is_single_page:
                _emit_progress(progress_cb, 86 + fmt_pos * 4, "encode", f"Menyimpan gambar {fmt_upper}...")
                rgb = export_pages[0] if export_pages[0].mode == "RGB" else export_pages[0].convert("RGB")
                fname = f"{output_stem}.{img_fmt}"
                fpath = OUTPUT_DIR / fname
                temp_files.append(fpath)
                if img_fmt == "png":
                    rgb.save(str(fpath), "PNG", compress_level=6)
                else:
                    rgb.save(str(fpath), "JPEG", quality=jpeg_quality, subsampling=0, optimize=True)
                top_items.append((fpath, fname))
                continue

            fmt_disk_files: List[Tuple[Path, str]] = []
            base_pct = 82 if "pdf" in valid else 76
            fmt_span = (92 - base_pct) / max(len(img_fmts), 1)
            fmt_start = base_pct + fmt_pos * fmt_span
            for idx, page_im in enumerate(export_pages, start=1):
                _emit_progress(
                    progress_cb,
                    fmt_start + (idx / max(n_pages, 1)) * fmt_span,
                    "encode",
                    f"Mengekspor {fmt_upper} halaman {idx}/{n_pages}...",
                    current_page=idx,
                    total_pages=n_pages,
                )
                rgb = page_im if page_im.mode == "RGB" else page_im.convert("RGB")
                seq_name = f"{idx:0{idx_pad}d}.{img_fmt}"
                disk_path = OUTPUT_DIR / f"{output_stem}_{seq_name}"
                temp_files.append(disk_path)
                if img_fmt == "png":
                    rgb.save(str(disk_path), "PNG", compress_level=6)
                else:
                    rgb.save(str(disk_path), "JPEG", quality=jpeg_quality, subsampling=0, optimize=True)
                fmt_disk_files.append((disk_path, seq_name))

            if multi_formats:
                _emit_progress(progress_cb, 93, "zip", f"Mengemas arsip {img_fmt}.zip...")
                # Lebih dari 1 format -> zip dulu semua gambar format ini menjadi png.zip / jpg.zip
                fmt_zip_path = OUTPUT_DIR / f"{output_stem}_{img_fmt}.zip"
                temp_files.append(fmt_zip_path)
                with zipfile.ZipFile(fmt_zip_path, "w", compression=zipfile.ZIP_DEFLATED) as inner_zf:
                    for fpath, seq_name in fmt_disk_files:
                        inner_zf.write(fpath, arcname=seq_name)
                _cleanup_partial_paths([fpath for fpath, _ in fmt_disk_files])
                top_items.append((fmt_zip_path, f"{img_fmt}.zip"))
            else:
                # Hanya 1 format gambar (banyak halaman) -> masukkan 01.ext, 02.ext langsung ke ZIP akhir
                top_items.extend(fmt_disk_files)

        needs_zip = multi_formats or (not is_single_page and any(f in ("png", "jpg") for f in valid))
        if not needs_zip:
            target_path, _ = top_items[0]
            return {
                "output_path": str(target_path),
                "filename": target_path.name,
                "is_zip": False,
                "ext": valid[0],
                "total_pages": n_pages,
                "formats": valid,
            }

        _emit_progress(progress_cb, 95, "zip", "Mengemas arsip ZIP akhir...")
        zip_path = OUTPUT_DIR / f"{output_stem}.zip"
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for fpath, arcname in top_items:
                if fpath.exists():
                    ctype = zipfile.ZIP_STORED if arcname.endswith(".zip") else zipfile.ZIP_DEFLATED
                    zf.write(fpath, arcname=arcname, compress_type=ctype)
        # Bersihkan file intermediate agar folder output/ hanya menyimpan arsip final
        _cleanup_partial_paths(temp_files)

        return {
            "output_path": str(zip_path),
            "filename": zip_path.name,
            "is_zip": True,
            "ext": "zip",
            "total_pages": n_pages,
            "formats": valid,
        }
    except ExportCancelledError:
        _cleanup_partial_paths([*temp_files, zip_path])
        raise
    finally:
        for wm_im in owned_watermarked:
            try:
                wm_im.close()
            except Exception:
                pass
        owned_watermarked.clear()


def encode_preview_b64(
    rgb_img: Image.Image,
    max_size: int = 2000,
) -> str:
    """Encode gambar RGB komposisi final menjadi base64 JPEG 4:4:4 tajam tanpa menulis ke disk."""
    result_rgb = rgb_img.convert("RGB")
    w, h = result_rgb.size
    scale = min(max_size / w, max_size / h, 1.0)
    if scale < 1.0:
        result_rgb = result_rgb.resize(
            (int(w * scale), int(h * scale)), Image.LANCZOS
        )

    buf = io.BytesIO()
    result_rgb.save(buf, "JPEG", quality=95, subsampling=0, optimize=True)
    return base64.b64encode(buf.getvalue()).decode()


def compose_preview(
    paper_img,
    rendered_lines: List[Tuple],
    max_size: int = 2000,
) -> str:
    """Buat preview HD cepat (base64 JPEG 4:4:4 tanpa chroma blur) tanpa menulis ke disk."""
    result_rgb = _build_composited_image(paper_img, rendered_lines)
    return encode_preview_b64(result_rgb, max_size=max_size)
