"""
embed_image_store.py
--------------------
Penyimpanan aman & renderer gambar sisipan (inline embedded image) di atas kertas.
Keamanan & optik:
  1. Validasi ketat hanya file gambar raster sah (PNG, JPEG, WEBP, GIF, BMP) — tolak PDF/SVG/HTML/biner lain.
  2. Mempertahankan saluran alpha RGBA 100% sehingga PNG transparan tetap transparan di atas garis kertas.
  3. Menghitung tinggi bounding box sesudah rotasi & membulatkan ke baris bersih penuh (tidak pernah
     memaksa teks berikutnya masuk ke sisa setengah baris).
  4. Mengembalikan koordinat normalisasi eksak (`image_placements`) agar handle 4 sudut & putar di preview
     menempel akurat 1:1 dan hasil download identik 100% dengan preview.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
import re
import tempfile
import threading
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from PIL import Image, ImageOps


ALLOWED_IMAGE_FORMATS = frozenset({"PNG", "JPEG", "WEBP", "GIF", "BMP"})
ALLOWED_IMAGE_EXTS = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"})
MAX_EMBED_BYTES = 25 * 1024 * 1024  # 25 MB
MAX_EMBED_PIXELS = 64_000_000
MAX_EMBED_SIDE = 2600
MAX_EMBED_PER_DOC = 60

_VALID_IMG_ID_RE = re.compile(r"^[0-9a-f]{16}$")
_STORE_DIR = Path(tempfile.gettempdir()) / "hw_embed_images_v1"
_STORE_DIR.mkdir(parents=True, exist_ok=True)

_STORE_LOCK = threading.RLock()
_MEM_CACHE: OrderedDict[str, Image.Image] = OrderedDict()
_MAX_MEM_CACHE = 48
_MAX_DISK_FILES = 240


class InvalidEmbedImageError(ValueError):
    """Dilemparkan bila file bukan gambar valid, rusak, atau melebihi batas aman."""


@dataclass(frozen=True)
class EmbedImageSpec:
    token: str
    image_id: str
    x_offset: float = 0.5       # 0.0 (kiri) .. 1.0 (kanan) dalam lebar tulis kertas
    width_ratio: float = 0.42   # proporsi lebar gambar terhadap lebar tulis kertas
    height_ratio: float = 0.0   # 0.0 = otomatis proporsional sesuai aspek rasio asli
    rotation: float = 0.0       # derajat searah jarum jam (-180 .. +180), sama persis dengan CSS rotate()


def _safe_float(val: Any, lo: float, hi: float, default: float) -> float:
    try:
        f = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return float(max(lo, min(hi, f)))


def _sanitize_display_filename(raw_name: Optional[str]) -> str:
    base = Path(str(raw_name or "gambar.png")).name
    # Hapus karakter kurung siku / kontrol agar token [namafile] selalu rapi & aman
    cleaned = re.sub(r"[\[\]\r\n\t<>:\"/\\|?*]+", "_", base).strip()
    if not cleaned:
        cleaned = "gambar.png"
    if len(cleaned) > 64:
        stem = Path(cleaned).stem[:50]
        ext = Path(cleaned).suffix[:10]
        cleaned = f"{stem}{ext}"
    return cleaned


def _prune_disk_store() -> None:
    try:
        files = sorted(_STORE_DIR.glob("*.png"), key=lambda p: p.stat().st_mtime)
        while len(files) > _MAX_DISK_FILES:
            victim = files.pop(0)
            try:
                victim.unlink(missing_ok=True)
            except OSError:
                pass
    except OSError:
        pass


def save_embedded_image(raw_bytes: bytes, filename: Optional[str] = None) -> dict:
    """
    Validasi keras bytes upload sebagai gambar raster sah, pertahankan transparansi RGBA,
    simpan ke cache memori + disk, dan kembalikan metadata aman.
    """
    if not raw_bytes or len(raw_bytes) < 12:
        raise InvalidEmbedImageError("File kosong atau bukan gambar yang valid.")
    if len(raw_bytes) > MAX_EMBED_BYTES:
        raise InvalidEmbedImageError("Ukuran gambar terlalu besar (maksimal 25 MB).")

    display_name = _sanitize_display_filename(filename)
    ext = Path(display_name).suffix.lower()
    if ext and ext not in ALLOWED_IMAGE_EXTS:
        raise InvalidEmbedImageError(
            "Format file tidak didukung. Hanya gambar PNG, JPG, JPEG, WEBP, GIF, atau BMP yang diizinkan."
        )

    # Tolak teks XML/SVG/HTML secara eksplisit sebelum decode
    head_snip = raw_bytes[:512].lstrip().lower()
    if head_snip.startswith((b"<svg", b"<?xml", b"<!doctype", b"<html", b"%pdf")):
        raise InvalidEmbedImageError("Hanya file gambar raster (PNG, JPG, WEBP, GIF, BMP) yang diizinkan.")

    prev_max = Image.MAX_IMAGE_PIXELS
    try:
        Image.MAX_IMAGE_PIXELS = MAX_EMBED_PIXELS
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            fmt = (probe.format or "").upper()
            if fmt not in ALLOWED_IMAGE_FORMATS:
                raise InvalidEmbedImageError(
                    "File bukan format gambar yang didukung (gunakan PNG, JPG, WEBP, GIF, atau BMP)."
                )
            probe.verify()

        with Image.open(io.BytesIO(raw_bytes)) as im_raw:
            im = ImageOps.exif_transpose(im_raw)
            w, h = im.size
            if w < 2 or h < 2:
                raise InvalidEmbedImageError("Dimensi gambar terlalu kecil.")
            if w * h > MAX_EMBED_PIXELS:
                raise InvalidEmbedImageError("Resolusi gambar terlalu besar untuk diproses.")

            rgba = im.convert("RGBA")
            if max(w, h) > MAX_EMBED_SIDE:
                scale = MAX_EMBED_SIDE / float(max(w, h))
                nw = max(2, int(round(w * scale)))
                nh = max(2, int(round(h * scale)))
                rgba = rgba.resize((nw, nh), Image.Resampling.LANCZOS)
                w, h = nw, nh

            alpha_extrema = rgba.getchannel("A").getextrema()
            has_transparency = bool(alpha_extrema and alpha_extrema[0] < 250)
    except InvalidEmbedImageError:
        raise
    except Exception as exc:
        raise InvalidEmbedImageError("File rusak atau bukan gambar yang valid.") from exc
    finally:
        Image.MAX_IMAGE_PIXELS = prev_max

    # ID deterministik dari konten + dimensi agar duplikat berbagi 1 file bersih
    digest = hashlib.blake2b(raw_bytes, digest_size=8).hexdigest()
    image_id = digest
    out_path = _STORE_DIR / f"{image_id}.png"

    with _STORE_LOCK:
        if not out_path.exists():
            tmp_path = _STORE_DIR / f"{image_id}_{os.getpid()}.tmp.png"
            rgba.save(str(tmp_path), "PNG", compress_level=4)
            os.replace(str(tmp_path), str(out_path))
            _prune_disk_store()
        _MEM_CACHE[image_id] = rgba
        _MEM_CACHE.move_to_end(image_id)
        while len(_MEM_CACHE) > _MAX_MEM_CACHE:
            _MEM_CACHE.popitem(last=False)

    # Pilih lebar default natural berdasarkan rasio aspek (target ~3.5-4.5 baris tulis)
    aspect = h / max(float(w), 1.0)
    if aspect >= 1.35:
        default_w_ratio = 0.28
    elif aspect >= 0.9:
        default_w_ratio = 0.36
    else:
        default_w_ratio = 0.48

    return {
        "image_id": image_id,
        "file_name": display_name,
        "width": w,
        "height": h,
        "has_transparency": has_transparency,
        "default_width_ratio": round(default_w_ratio, 3),
    }


def load_embedded_image(image_id: str) -> Optional[Image.Image]:
    """Muat gambar RGBA dari cache memori atau disk berdasarkan image_id tervalidasi."""
    if not image_id or not _VALID_IMG_ID_RE.fullmatch(str(image_id).strip()):
        return None
    iid = str(image_id).strip()
    with _STORE_LOCK:
        cached = _MEM_CACHE.get(iid)
        if cached is not None:
            _MEM_CACHE.move_to_end(iid)
            return cached
        disk_path = _STORE_DIR / f"{iid}.png"
        if not disk_path.exists():
            return None
        try:
            with Image.open(disk_path) as im:
                rgba = im.convert("RGBA")
            _MEM_CACHE[iid] = rgba
            _MEM_CACHE.move_to_end(iid)
            while len(_MEM_CACHE) > _MAX_MEM_CACHE:
                _MEM_CACHE.popitem(last=False)
            return rgba
        except Exception:
            return None


def normalize_embed_images(raw: Any) -> Tuple[EmbedImageSpec, ...]:
    """Normalisasi payload JSON `embed_images` menjadi tuple hashable untuk cache & render."""
    if raw is None or raw == "" or raw == "[]" or raw == "{}":
        return ()
    data = raw
    if isinstance(raw, (str, bytes)):
        try:
            data = json.loads(raw)
        except Exception:
            return ()

    items: list = []
    if isinstance(data, dict):
        for k, v in data.items():
            if isinstance(v, dict):
                merged = dict(v)
                merged.setdefault("token", k)
                items.append(merged)
    elif isinstance(data, (list, tuple)):
        items = list(data)
    else:
        return ()

    out: List[EmbedImageSpec] = []
    seen_tokens = set()
    for entry in items[:MAX_EMBED_PER_DOC]:
        if isinstance(entry, EmbedImageSpec):
            if entry.token not in seen_tokens and _VALID_IMG_ID_RE.fullmatch(entry.image_id):
                seen_tokens.add(entry.token)
                out.append(entry)
            continue
        if not isinstance(entry, dict):
            continue
        token = str(entry.get("token") or "").strip()
        image_id = str(entry.get("image_id") or entry.get("imageId") or "").strip()
        if not token or not token.startswith("[") or not token.endswith("]") or len(token) < 3:
            continue
        if not _VALID_IMG_ID_RE.fullmatch(image_id):
            continue
        if token in seen_tokens:
            continue
        seen_tokens.add(token)

        x_offset = round(_safe_float(entry.get("x_offset", entry.get("xOffset", 0.5)), 0.0, 1.0, 0.5), 4)
        width_ratio = round(_safe_float(entry.get("width_ratio", entry.get("widthRatio", 0.42)), 0.08, 0.96, 0.42), 4)
        raw_hr = entry.get("height_ratio", entry.get("heightRatio", 0.0))
        height_ratio = round(_safe_float(raw_hr, 0.0, 0.85, 0.0), 4)
        rotation = round(_safe_float(entry.get("rotation", 0.0), -180.0, 180.0, 0.0), 2)
        out.append(
            EmbedImageSpec(
                token=token,
                image_id=image_id,
                x_offset=x_offset,
                width_ratio=width_ratio,
                height_ratio=height_ratio,
                rotation=rotation,
            )
        )
    out.sort(key=lambda sp: sp.token)
    return tuple(out)


def render_embedded_image_block(
    spec: EmbedImageSpec,
    writable_regions: Sequence[Any],
    reg_idx: int,
    paper_w: int,
    paper_h: int,
) -> Tuple[Optional[Tuple[int, int, Image.Image]], Optional[dict], int, bool]:
    """
    Hitung posisi fisik & render 1 blok gambar sisipan mulai dari baris `reg_idx`.

    Mengembalikan `(layer_tuple, placement_meta, next_reg_idx, fits)`:
      - `fits = False`: gambar tidak muat di sisa baris halaman ini (caller dorong ke halaman berikut).
      - `next_reg_idx`: indeks baris BERSIH PENUH pertama setelah bagian terbawah gambar
        (baris yang terpotong setengah/sebagian otomatis dilewati seluruhnya).
    """
    avail_total = len(writable_regions)
    if reg_idx >= avail_total or paper_w < 32 or paper_h < 32:
        return None, None, reg_idx, False

    src_rgba = load_embedded_image(spec.image_id)
    if src_rgba is None:
        # Aset gambar tidak ditemukan di server: lewati 1 baris dengan aman tanpa crash
        return None, None, min(reg_idx + 1, avail_total), True

    start_reg = writable_regions[reg_idx]
    x_min = int(start_reg.x_start)
    x_max = int(start_reg.x_end)
    line_w = max(x_max - x_min, 40)

    # Hitung jarak vertikal antarbaris nyata dari hasil deteksi garis
    pitches: List[float] = []
    for i in range(max(0, len(writable_regions) - 1)):
        dp = float(writable_regions[i + 1].y_start - writable_regions[i].y_start)
        if dp > 6.0:
            pitches.append(dp)
    if pitches:
        pitches.sort()
        avg_pitch = pitches[len(pitches) // 2]
    else:
        avg_pitch = float(max(start_reg.y_end - start_reg.y_start, 24))

    src_w, src_h = src_rgba.size
    aspect = float(src_h) / max(float(src_w), 1.0)

    target_w = max(24.0, float(spec.width_ratio) * float(line_w))
    if spec.height_ratio > 0.002:
        target_h = max(24.0, float(spec.height_ratio) * float(paper_h))
    else:
        target_h = max(24.0, target_w * aspect)

    # Hitung bounding box sesudah rotasi (CSS rotate searah jarum jam == PIL rotate(-deg))
    angle_deg = float(spec.rotation)
    rad = math.radians(angle_deg)
    cos_a = abs(math.cos(rad))
    sin_a = abs(math.sin(rad))
    rot_w = target_w * cos_a + target_h * sin_a
    rot_h = target_w * sin_a + target_h * cos_a

    # Pastikan lebar hasil rotasi tidak melebar keluar area tulis kertas
    if rot_w > line_w:
        s_fit_w = float(line_w) / max(rot_w, 1.0)
        target_w *= s_fit_w
        target_h *= s_fit_w
        rot_w *= s_fit_w
        rot_h *= s_fit_w

    # Margin atas super tipis (10% tinggi baris) agar tepi atas gambar rapi di bawah garis atas
    top_pad = int(round(avg_pitch * 0.10))
    y_top = int(start_reg.y_start) + top_pad
    page_bottom_y = int(writable_regions[-1].y_end)
    max_full_page_h = max(avg_pitch * 1.5, float(page_bottom_y - y_top))

    # Bila di baris pertama halaman dan gambar lebih tinggi dari seluruh kertas, skalakan pas halaman
    if reg_idx == 0 and rot_h > max_full_page_h:
        s_fit_h = max_full_page_h / max(rot_h, 1.0)
        target_w *= s_fit_h
        target_h *= s_fit_h
        rot_w *= s_fit_h
        rot_h *= s_fit_h

    y_bottom = float(y_top) + rot_h

    # Bila bukan di baris pertama halaman dan gambar menembus batas bawah halaman -> pindah utuh ke halaman berikut
    if reg_idx > 0 and y_bottom > float(page_bottom_y) + avg_pitch * 0.12:
        return None, None, reg_idx, False

    # Cari baris BERSIH PENUH pertama di bawah `y_bottom`:
    # Jika bagian bawah gambar memakan sebagian baris ke-k (mis. setengah baris),
    # baris ke-k dilewati penuh sehingga teks berikutnya turun ke baris ke-(k+1) yang benar-benar bersih!
    clean_tol = max(2.0, avg_pitch * 0.04)
    next_reg_idx = avail_total
    for k in range(reg_idx + 1, avail_total):
        if float(writable_regions[k].y_start) >= y_bottom - clean_tol:
            next_reg_idx = k
            break

    lines_consumed = max(1, next_reg_idx - reg_idx)

    # Render piksel RGBA resolusi penuh (transparansi PNG tetap 100% utuh)
    tw_int = max(8, int(round(target_w)))
    th_int = max(8, int(round(target_h)))
    resized = src_rgba.resize((tw_int, th_int), Image.Resampling.LANCZOS)
    if abs(angle_deg) > 0.05:
        rendered = resized.rotate(-angle_deg, resample=Image.Resampling.BICUBIC, expand=True)
    else:
        rendered = resized

    rw, rh = rendered.size
    avail_x = max(0.0, float(line_w - rw))
    paste_x = int(round(float(x_min) + float(spec.x_offset) * avail_x))
    paste_x = max(0, min(paste_x, max(0, paper_w - rw)))

    cx = (float(paste_x) + float(rw) * 0.5) / float(paper_w)
    cy = (float(y_top) + float(rh) * 0.5) / float(paper_h)

    placement_meta = {
        "token": spec.token,
        "image_id": spec.image_id,
        "cx": round(cx, 5),
        "cy": round(cy, 5),
        "w": round(float(tw_int) / float(paper_w), 5),
        "h": round(float(th_int) / float(paper_h), 5),
        "rot_w": round(float(rw) / float(paper_w), 5),
        "rot_h": round(float(rh) / float(paper_h), 5),
        "rotation": round(angle_deg, 2),
        "x_offset": round(float(spec.x_offset), 4),
        "width_ratio": round(float(tw_int) / float(line_w), 4),
        "x_min": round(float(x_min) / float(paper_w), 5),
        "x_max": round(float(x_max) / float(paper_w), 5),
        "y_top": round(float(y_top) / float(paper_h), 5),
        "line_start": int(reg_idx),
        "lines_consumed": int(lines_consumed),
    }

    return (paste_x, y_top, rendered), placement_meta, next_reg_idx, True

