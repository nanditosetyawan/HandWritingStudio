"""Validasi upload foto, nama font, anomali blob, dan pemetaan label karakter."""

from __future__ import annotations

import io
import json
import re
import unicodedata
from typing import Any, Dict, List, Tuple

from PIL import Image, UnidentifiedImageError

from .config import CHARSET_MODES, DEFAULT_CHARSET_MODE, MAX_UPLOAD_BYTES

_ALLOWED_FORMATS = {"JPEG": ".jpg", "PNG": ".png"}
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")
_MULTI_SPACE_RE = re.compile(r"\s+")


def normalize_charset_mode(raw_mode: str | None) -> Tuple[str, str]:
    mode = (raw_mode or DEFAULT_CHARSET_MODE).strip().lower()
    if mode not in CHARSET_MODES:
        raise ValueError("Mode alfabet tidak dikenali. Pilih huruf kecil, huruf kapital, atau gabungan.")
    return mode, CHARSET_MODES[mode]["chars"]


def sanitize_font_name(raw_name: str | None) -> str:
    cleaned = _CONTROL_CHARS_RE.sub("", str(raw_name or "")).strip()
    cleaned = _MULTI_SPACE_RE.sub(" ", cleaned)
    # Hapus karakter berisiko untuk nama font CSS/CLI namun pertahankan huruf, angka, spasi, tanda hubung
    cleaned = re.sub(r"[^\w\s\-().&+]", "", cleaned, flags=re.UNICODE).strip()
    if not cleaned:
        cleaned = "Tulisan Tanganku"
    return cleaned[:48]


def make_safe_font_identifiers(font_uuid: str) -> Tuple[str, str]:
    """Hasilkan (style_id, css_family_name) unik yang aman bagi style_manager & CSS."""
    short = font_uuid.replace("-", "")[:12]
    return f"custom_{short}", f"CustomFont_{short}"


def validate_upload_photo(photo_bytes: bytes) -> Tuple[str, int, int, List[str]]:
    """
    Validasi isi aktual file gambar (bukan sekadar ekstensi).
    Return: (ext, width, height, advisory_warnings)
    """
    if not photo_bytes:
        raise ValueError("File foto kosong. Pilih foto tulisan tangan berformat JPG atau PNG.")
    if len(photo_bytes) > MAX_UPLOAD_BYTES:
        mb = MAX_UPLOAD_BYTES // (1024 * 1024)
        raise ValueError(f"Ukuran foto terlalu besar (maksimal {mb} MB). Pilih foto yang lebih kecil.")

    # Verifikasi magic bytes JPG / PNG
    is_jpg = photo_bytes.startswith(b"\xff\xd8\xff")
    is_png = photo_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    if not (is_jpg or is_png):
        raise ValueError("Gunakan file JPG atau PNG.")

    try:
        with Image.open(io.BytesIO(photo_bytes)) as img:
            fmt = (img.format or "").upper()
            img.verify()
        with Image.open(io.BytesIO(photo_bytes)) as img2:
            w, h = img2.size
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError("Foto tidak dapat dibaca. Coba pilih foto lain.") from exc

    if fmt not in _ALLOWED_FORMATS:
        raise ValueError("Gunakan file JPG atau PNG.")
    if w < 120 or h < 120:
        raise ValueError("Resolusi foto terlalu kecil. Gunakan foto asli kamera yang tajam.")

    warnings: List[str] = []
    if min(w, h) < 600:
        warnings.append("Resolusi foto agak kecil; hasil tracing lebih halus jika memakai resolusi asli kamera.")
    return _ALLOWED_FORMATS[fmt], int(w), int(h), warnings


def detect_blob_anomalies(glyph_rows: List[Dict[str, Any]]) -> Dict[int, List[str]]:
    """
    Deteksi indikasi anomali ringan per blob (noda kecil, titik i/j terpisah, huruf menempel)
    agar pengguna langsung terbantu saat meninjau di UI Review.
    """
    if not glyph_rows:
        return {}

    areas = sorted(max(1, int(g.get("area", 0))) for g in glyph_rows)
    heights = []
    widths = []
    for g in glyph_rows:
        try:
            box = json.loads(g.get("box_json") or "{}")
            bw = max(1, int(box.get("x1", 0)) - int(box.get("x0", 0)) + 1)
            bh = max(1, int(box.get("y1", 0)) - int(box.get("y0", 0)) + 1)
        except Exception:
            bw, bh = 1, 1
        widths.append(bw)
        heights.append(bh)

    med_area = areas[len(areas) // 2]
    med_h = sorted(heights)[len(heights) // 2] or 1
    med_w = sorted(widths)[len(widths) // 2] or 1

    hints: Dict[int, List[str]] = {}
    for g, bw, bh in zip(glyph_rows, widths, heights):
        bid = int(g["blob_id"])
        area = int(g.get("area", 0))
        tags: List[str] = []
        if (bh < med_h * 0.42 and bw < med_h * 0.50) or (
            area < max(55, int(med_area * 0.14)) and bh < med_h * 0.50
        ):
            tags.append("tiny_mark")
        if bw > max(med_w * 2.15, med_h * 1.95) and bh > med_h * 0.55:
            tags.append("wide_touching")
        if tags:
            hints[bid] = tags
    return hints


def validate_review_mapping(
    expected_chars: str,
    glyph_rows: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Validasi pemetaan karakter sebelum build:
      - Setiap karakter wajib dalam expected_chars harus punya tepat 1 glyph aktif.
      - Tidak boleh ada karakter duplikat.
      - Tidak boleh ada label multi-karakter atau whitespace pada blob aktif.
    """
    expected_list = list(expected_chars)
    expected_set = set(expected_list)
    seen: Dict[str, List[int]] = {}
    invalid_blobs: List[int] = []
    active_count = 0

    for g in glyph_rows:
        bid = int(g["blob_id"])
        if g.get("is_ignored"):
            continue
        raw = unicodedata.normalize("NFC", str(g.get("final_char") or "").strip())
        if not raw:
            continue
        active_count += 1
        if len(raw) != 1 or raw.isspace():
            invalid_blobs.append(bid)
            continue
        seen.setdefault(raw, []).append(bid)

    duplicate_chars = sorted(ch for ch, bids in seen.items() if len(bids) > 1)
    missing_chars = [ch for ch in expected_list if ch not in seen]
    unlabeled_active = [
        int(g["blob_id"])
        for g in glyph_rows
        if not g.get("is_ignored") and not str(g.get("final_char") or "").strip()
    ]

    errors: List[str] = []
    if len(glyph_rows) == 0:
        errors.append("Belum ada potongan huruf yang terdeteksi pada foto.")
    if invalid_blobs:
        errors.append(
            f"Label harus tepat 1 karakter (periksa kotak #{', #'.join(str(b) for b in invalid_blobs[:5])})."
        )
    if duplicate_chars:
        shown = ", ".join(duplicate_chars[:8])
        more = f" (+{len(duplicate_chars) - 8} lainnya)" if len(duplicate_chars) > 8 else ""
        errors.append(f"Ada label huruf yang ganda: {shown}{more}. Setiap huruf hanya boleh dipakai satu kali.")
    if missing_chars:
        shown = " ".join(missing_chars[:12])
        more = f" (+{len(missing_chars) - 12} lagi)" if len(missing_chars) > 12 else ""
        errors.append(f"Masih ada {len(missing_chars)} huruf wajib yang belum terpasang: {shown}{more}.")
    if unlabeled_active:
        errors.append(
            f"Ada {len(unlabeled_active)} potongan tambahan tanpa label. Tandai sebagai 'Abaikan' jika itu noda, "
            "atau 'Gabung' jika merupakan titik/goresan huruf yang terpisah."
        )

    # Cek karakter ekstra di luar expected_set (diizinkan jika single char non-duplikat, tapi tetap laporkan info)
    extra_assigned = sorted(ch for ch in seen if ch not in expected_set)

    can_build = bool(
        len(glyph_rows) > 0
        and not invalid_blobs
        and not duplicate_chars
        and not missing_chars
        and not unlabeled_active
    )

    return {
        "can_build": can_build,
        "expected_count": len(expected_list),
        "detected_count": len(glyph_rows),
        "active_count": active_count,
        "missing_chars": missing_chars,
        "duplicate_chars": duplicate_chars,
        "unlabeled_blob_ids": unlabeled_active,
        "invalid_blob_ids": invalid_blobs,
        "extra_assigned_chars": extra_assigned,
        "validation_errors": errors,
    }


def normalize_variant_case_type(raw_case: str | None) -> str:
    val = (raw_case or "").strip().lower()
    if val not in ("lower", "upper"):
        raise ValueError("Jenis variasi harus 'lower' (huruf kecil) atau 'upper' (huruf kapital).")
    return val


def validate_variant_char_for_case(raw_label: str, case_type: str) -> Tuple[bool, str, str]:
    """
    Validasi 1 input karakter variasi sesuai jenis slot ('lower' a-z atau 'upper' A-Z).
    Return: (is_valid, error_message, suggested_fix_char)
    """
    ch = unicodedata.normalize("NFC", str(raw_label or "").strip())
    if not ch:
        return True, "", ""
    if len(ch) != 1 or ch.isspace():
        return False, "Ketik tepat 1 huruf saja (tanpa spasi).", ""
    if case_type == "lower":
        if "a" <= ch <= "z":
            return True, "", ""
        if "A" <= ch <= "Z":
            return (
                False,
                f"Ini bagian Huruf Kecil (a–z), bukan kapital '{ch}'. Ketik huruf kecil '{ch.lower()}'.",
                ch.lower(),
            )
        return False, f"Karakter '{ch}' tidak valid. Masukkan 1 huruf kecil a–z.", ""
    if "A" <= ch <= "Z":
        return True, "", ""
    if "a" <= ch <= "z":
        return (
            False,
            f"Ini bagian Huruf Kapital (A–Z), bukan huruf kecil '{ch}'. Ketik huruf kapital '{ch.upper()}'.",
            ch.upper(),
        )
    return False, f"Karakter '{ch}' tidak valid. Masukkan 1 huruf kapital A–Z.", ""


def validate_variant_mapping(
    case_type: str,
    glyph_rows: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Validasi pemetaan variasi (opsional: boleh 1 huruf saja, boleh beberapa variasi untuk huruf sama,
    namun wajib sesuai case 'lower' a-z atau 'upper' A-Z dan tidak boleh kosong bila tidak diabaikan).
    """
    ctype = normalize_variant_case_type(case_type)
    mapped_counts: Dict[str, int] = {}
    wrong_case_blobs: List[Dict[str, Any]] = []
    invalid_blobs: List[int] = []
    unlabeled_active: List[int] = []
    active_count = 0

    for g in glyph_rows:
        bid = int(g["blob_id"])
        if g.get("is_ignored"):
            continue
        raw = unicodedata.normalize("NFC", str(g.get("final_char") or "").strip())
        if not raw:
            unlabeled_active.append(bid)
            continue
        ok, err_msg, fix_ch = validate_variant_char_for_case(raw, ctype)
        if not ok:
            if fix_ch:
                wrong_case_blobs.append({"blob_id": bid, "char": raw, "fix": fix_ch, "message": err_msg})
            else:
                invalid_blobs.append(bid)
            continue
        active_count += 1
        mapped_counts[raw] = mapped_counts.get(raw, 0) + 1

    errors: List[str] = []
    if wrong_case_blobs:
        first = wrong_case_blobs[0]
        label_kind = "huruf kecil (a–z)" if ctype == "lower" else "huruf kapital (A–Z)"
        errors.append(
            f"Ada {len(wrong_case_blobs)} huruf salah kapitalisasi (misal #{first['blob_id']}: '{first['char']}' seharusnya '{first['fix']}'). "
            f"Bagian ini khusus {label_kind}."
        )
    if invalid_blobs:
        errors.append(
            f"Label harus tepat 1 huruf {'a–z' if ctype == 'lower' else 'A–Z'} (periksa kotak #{', #'.join(str(b) for b in invalid_blobs[:5])})."
        )
    if unlabeled_active:
        errors.append(
            f"Ada {len(unlabeled_active)} potongan variasi yang belum diketik hurufnya. Ketik hurufnya atau klik 'Abaikan' jika bukan huruf."
        )

    is_valid = not wrong_case_blobs and not invalid_blobs and not unlabeled_active
    return {
        "is_valid": is_valid,
        "detected_count": len(glyph_rows),
        "active_count": active_count,
        "mapped_chars": sorted(mapped_counts.keys()),
        "mapped_counts": mapped_counts,
        "wrong_case_blobs": wrong_case_blobs,
        "invalid_blob_ids": invalid_blobs,
        "unlabeled_blob_ids": unlabeled_active,
        "validation_errors": errors,
    }
