"""Job lifecycle manager & service layer untuk Custom Handwriting Font Generator."""

from __future__ import annotations

import gc
import json
import logging
import shutil
import threading
import time
import unicodedata
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import (
    CHARSET_MODES,
    FONTS_DIR,
    JOBS_DIR,
    STORAGE_ROOT,
    ensure_runtime_dirs,
)
from .engine import (
    EngineError,
    apply_auto_merge_level,
    check_engine_health,
    merge_blobs_in_workdir,
    run_build,
    run_segment,
)
from .storage import (
    cleanup_expired_jobs,
    create_job_row,
    delete_font_row,
    ensure_under_root,
    from_rel_storage,
    get_font_row,
    get_job_glyphs,
    get_job_row,
    has_active_job,
    init_db,
    insert_font_row,
    is_valid_uuid,
    list_font_rows,
    rename_font_row,
    replace_job_glyphs,
    safe_rmtree,
    to_rel_storage,
    update_job_row,
    utc_now_iso,
)
from .validation import (
    detect_blob_anomalies,
    make_safe_font_identifiers,
    normalize_charset_mode,
    sanitize_font_name,
    validate_review_mapping,
    validate_upload_photo,
)

logger = logging.getLogger("handwriting.custom_fonts.service")

_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="custom-font")
_JOB_SUBMIT_LOCK = threading.Lock()
_CACHE_CLEAR_HOOKS: List[Any] = []


def register_font_cache_clear_hook(fn) -> None:
    if fn not in _CACHE_CLEAR_HOOKS:
        _CACHE_CLEAR_HOOKS.append(fn)


def _clear_all_font_caches() -> None:
    for fn in list(_CACHE_CLEAR_HOOKS):
        try:
            fn()
        except Exception as exc:
            logger.warning("Gagal membersihkan cache font: %s", exc)
    gc.collect()


def init_custom_fonts_module() -> None:
    """Inisialisasi direktori, tabel SQLite, recovery job lama, & cleanup ringan."""
    ensure_runtime_dirs()
    init_db()
    try:
        removed = cleanup_expired_jobs()
        if removed:
            logger.info("Membersihkan %d folder job custom font kedaluwarsa.", removed)
    except Exception as exc:
        logger.warning("Cleanup job custom font dilewati: %s", exc)


def _format_font_item(row: Dict[str, Any]) -> Dict[str, Any]:
    fid = row["id"]
    return {
        "id": fid,
        "style_id": row["style_id"],
        "name": row["name"],
        "family": row["family_name"],
        "charset_mode": row.get("charset_mode", "basic_latin"),
        "formats": ["ttf", "woff", "woff2"],
        "glyph_count": int(row.get("glyph_count", 0)),
        "missing_chars": list(row.get("missing_chars") or ""),
        "created_at": row["created_at"],
        "preview_url": f"/api/custom-fonts/{fid}/preview",
        "glyphs_url": f"/api/custom-fonts/{fid}/glyphs",
        "woff2_url": f"/api/custom-fonts/{fid}/file/woff2",
        "woff_url": f"/api/custom-fonts/{fid}/file/woff",
        "ttf_url": f"/api/custom-fonts/{fid}/file/ttf",
    }


def _build_status_message(job: Dict[str, Any], validation: Optional[Dict[str, Any]] = None) -> str:
    status = job["status"]
    if status == "uploaded":
        return "Foto diterima. Menyiapkan pemeriksaan tulisan tangan..."
    if status == "segmenting":
        return "Memisahkan setiap huruf dari foto tulisan tangan..."
    if status == "building":
        return "Sedang membuat file font (TTF, WOFF, WOFF2)..."
    if status == "completed":
        return "Font berhasil dibuat dan siap dipakai di editor."
    if status == "failed":
        return job.get("error_message") or "Proses pembuatan font gagal. Silakan coba lagi."
    if status == "review_required":
        expected = len(job.get("expected_chars") or "")
        detected = int(job.get("detected_count") or 0)
        if validation and validation.get("can_build"):
            return "Semua karakter cocok dan siap dibuat. Periksa sekali lagi lalu tekan Buat Font."
        if detected < expected:
            diff = expected - detected
            return (
                f"Terdeteksi {detected} potongan dari {expected} huruf ({diff} huruf kurang). "
                "Periksa apakah ada huruf yang saling menyentuh atau foto ulang bagian tersebut."
            )
        if detected > expected:
            diff = detected - expected
            return (
                f"Ada {diff} potongan tambahan ({detected} terdeteksi vs {expected} target). "
                "Tandai noda sebagai Abaikan, atau Gabung jika ada titik huruf i/j yang terpisah."
            )
        return "Periksa label huruf dan pastikan tidak ada karakter ganda atau kosong."
    return ""


def get_engine_status() -> Dict[str, Any]:
    health = check_engine_health()
    health["charset_modes"] = list(CHARSET_MODES.values())
    return health


def create_upload_job(
    photo_bytes: bytes,
    charset_mode: Optional[str],
    font_name: Optional[str],
) -> Dict[str, Any]:
    """Validasi foto, simpan ke storage terisolasi, dan antrekan segmentasi di background."""
    health = check_engine_health()
    if not health["ready"]:
        raise EngineError(
            "NODE_MISSING" if not health["node_version"] else "ENGINE_NOT_READY",
            health["message"],
        )

    mode, expected_chars = normalize_charset_mode(charset_mode)
    clean_name = sanitize_font_name(font_name)
    ext, width, height, advisories = validate_upload_photo(photo_bytes)

    with _JOB_SUBMIT_LOCK:
        if has_active_job():
            raise ValueError("Masih ada proses pembuatan font yang sedang berjalan. Tunggu sebentar hingga selesai.")

        job_id = str(uuid.uuid4())
        job_dir = ensure_under_root(JOBS_DIR / job_id, STORAGE_ROOT)
        work_dir = ensure_under_root(job_dir / "work", STORAGE_ROOT)
        job_dir.mkdir(parents=True, exist_ok=True)
        work_dir.mkdir(parents=True, exist_ok=True)

        input_file = ensure_under_root(job_dir / f"input{ext}", STORAGE_ROOT)
        input_file.write_bytes(photo_bytes)

        create_job_row(
            job_id=job_id,
            charset_mode=mode,
            expected_chars=expected_chars,
            input_path=to_rel_storage(input_file),
            work_dir=to_rel_storage(work_dir),
            font_name=clean_name,
        )
        update_job_row(job_id, status="segmenting", stage="segmentation")

    _EXECUTOR.submit(_run_segment_worker, job_id)
    return {
        "job_id": job_id,
        "status": "segmenting",
        "stage": "segmentation",
        "font_name": clean_name,
        "charset_mode": mode,
        "expected_count": len(expected_chars),
        "photo_size": {"width": width, "height": height},
        "warnings": advisories,
        "message": "Memeriksa tulisan tangan...",
    }


def _run_segment_worker(job_id: str) -> None:
    job = get_job_row(job_id)
    if not job:
        return
    try:
        input_file = from_rel_storage(job["input_path"])
        work_dir = from_rel_storage(job["work_dir"])
        log_path = work_dir.parent / "engine.log"

        manifest = run_segment(input_file, work_dir, log_path)
        blobs = manifest.get("blobs") or []
        if len(blobs) > 250:
            raise EngineError(
                "TOO_MANY_BLOBS",
                f"Terlalu banyak bintik/potongan terdeteksi ({len(blobs)} potongan). "
                "Gunakan kertas putih polos tanpa garis, pencahayaan rata, dan pastikan tidak ada bayangan/latar meja di foto.",
            )
        expected_chars = job["expected_chars"]

        # Petakan label awal secara berurutan tanpa menggeser diam-diam kelebihan blob
        glyph_rows: List[Dict[str, Any]] = []
        for idx, b in enumerate(blobs):
            bid = int(b["id"])
            crop_rel = str(b["crop"]).replace("\\", "/")
            crop_abs = ensure_under_root(work_dir / crop_rel, STORAGE_ROOT)
            if not crop_abs.is_file():
                continue
            suggested = expected_chars[idx] if idx < len(expected_chars) else ""
            glyph_rows.append(
                {
                    "blob_id": bid,
                    "row_index": int(b.get("row", 0)),
                    "crop_path": to_rel_storage(crop_abs),
                    "box_json": json.dumps(b.get("box") or {}),
                    "area": int(b.get("area", 0)),
                    "suggested_char": suggested,
                    "final_char": suggested,
                    "is_ignored": False,
                }
            )

        if not glyph_rows:
            raise EngineError(
                "NO_CROPS_CREATED",
                "Tidak ada potongan huruf yang berhasil dibaca. Pastikan foto tajam dan pena gelap.",
            )

        replace_job_glyphs(job_id, glyph_rows)
        update_job_row(
            job_id,
            status="review_required",
            stage="review",
            detected_count=len(glyph_rows),
            error_code=None,
            error_message=None,
        )
    except EngineError as exc:
        logger.warning("Segmentasi job %s gagal (%s): %s", job_id, exc.code, exc.detail or exc.user_message)
        update_job_row(
            job_id,
            status="failed",
            stage="segmentation",
            error_code=exc.code,
            error_message=exc.user_message,
        )
    except Exception as exc:
        logger.exception("Kesalahan tak terduga saat segmentasi job %s", job_id)
        update_job_row(
            job_id,
            status="failed",
            stage="segmentation",
            error_code="UNEXPECTED_ERROR",
            error_message="Terjadi kesalahan saat memproses foto. Silakan coba foto lain.",
        )


def get_job_status(job_id: str) -> Optional[Dict[str, Any]]:
    job = get_job_row(job_id)
    if not job:
        return None
    validation = None
    if job["status"] == "review_required":
        glyphs = get_job_glyphs(job_id)
        validation = validate_review_mapping(job["expected_chars"], glyphs)

    payload: Dict[str, Any] = {
        "job_id": job["id"],
        "status": job["status"],
        "stage": job["stage"],
        "charset_mode": job["charset_mode"],
        "font_name": job["font_name"],
        "expected_count": len(job["expected_chars"]),
        "detected_count": int(job.get("detected_count") or 0),
        "can_build": bool(validation["can_build"]) if validation else False,
        "font_id": job.get("font_id"),
        "error_code": job.get("error_code"),
        "message": _build_status_message(job, validation),
        "updated_at": job["updated_at"],
    }
    if job["status"] == "completed" and job.get("font_id"):
        font_row = get_font_row(job["font_id"])
        if font_row:
            payload["font"] = _format_font_item(font_row)
    return payload


def get_job_review(job_id: str) -> Optional[Dict[str, Any]]:
    job = get_job_row(job_id)
    if not job:
        return None
    glyphs = get_job_glyphs(job_id)
    validation = validate_review_mapping(job["expected_chars"], glyphs)
    anomalies = detect_blob_anomalies(glyphs)
    cache_bust = str(int(time.time() * 1000))

    blobs_out = []
    for g in glyphs:
        bid = int(g["blob_id"])
        try:
            box = json.loads(g.get("box_json") or "{}")
        except Exception:
            box = {}
        blobs_out.append(
            {
                "id": bid,
                "row": int(g.get("row_index", 0)),
                "crop_url": f"/api/custom-fonts/jobs/{job_id}/crops/{bid}?v={cache_bust}",
                "box": box,
                "area": int(g.get("area", 0)),
                "suggested_char": g.get("suggested_char") or "",
                "label": g.get("final_char") or "",
                "ignored": bool(g.get("is_ignored")),
                "hints": anomalies.get(bid, []),
            }
        )

    merge_level = "normal"
    try:
        work_dir = from_rel_storage(job["work_dir"])
        b_path = work_dir / "blobs.json"
        if b_path.is_file():
            merge_level = str(json.loads(b_path.read_text(encoding="utf-8")).get("merge_level") or "normal")
    except Exception:
        merge_level = "normal"

    return {
        "job_id": job["id"],
        "status": job["status"],
        "font_name": job["font_name"],
        "charset_mode": job["charset_mode"],
        "merge_level": merge_level,
        "expected_chars": job["expected_chars"],
        "expected_count": validation["expected_count"],
        "detected_count": validation["detected_count"],
        "active_count": validation["active_count"],
        "contact_sheet_url": f"/api/custom-fonts/jobs/{job_id}/contact?v={cache_bust}",
        "blobs": blobs_out,
        "can_build": validation["can_build"],
        "missing_chars": validation["missing_chars"],
        "duplicate_chars": validation["duplicate_chars"],
        "unlabeled_blob_ids": validation["unlabeled_blob_ids"],
        "validation_errors": validation["validation_errors"],
        "message": _build_status_message(job, validation),
    }


def _apply_auto_shift_in_place(glyphs: List[Dict[str, Any]], expected_chars: str) -> None:
    """Isi ulang final_char untuk semua blob aktif (tidak di-ignore) mengikuti urutan baca."""
    idx = 0
    for g in glyphs:
        if g.get("is_ignored"):
            g["final_char"] = ""
        else:
            g["final_char"] = expected_chars[idx] if idx < len(expected_chars) else ""
            idx += 1


def update_job_labels(
    job_id: str,
    updates: List[Dict[str, Any]],
    auto_shift: bool = False,
    reset_order: bool = False,
    font_name: Optional[str] = None,
) -> Dict[str, Any]:
    job = get_job_row(job_id)
    if not job:
        raise FileNotFoundError("Job pembuatan font tidak ditemukan.")
    if job["status"] not in ("review_required", "failed"):
        raise ValueError("Label hanya dapat diubah saat status berada di tahap review.")

    glyphs = get_job_glyphs(job_id)
    by_id = {int(g["blob_id"]): g for g in glyphs}

    if reset_order:
        for g in glyphs:
            g["is_ignored"] = 0
        _apply_auto_shift_in_place(glyphs, job["expected_chars"])
    else:
        for item in updates:
            raw_bid = item.get("blob_id", item.get("id"))
            if raw_bid is None:
                continue
            bid = int(raw_bid)
            if bid not in by_id:
                raise ValueError(f"ID potongan #{bid} tidak berasal dari hasil segmentasi foto ini.")
            g = by_id[bid]
            ignored = bool(item.get("ignored", item.get("is_ignored", False)))
            g["is_ignored"] = 1 if ignored else 0
            if ignored:
                g["final_char"] = ""
            else:
                ch = unicodedata.normalize("NFC", str(item.get("label", item.get("final_char", "")) or "").strip())
                g["final_char"] = ch

        if auto_shift:
            _apply_auto_shift_in_place(glyphs, job["expected_chars"])

    replace_job_glyphs(job_id, glyphs)

    fields: Dict[str, Any] = {"status": "review_required", "stage": "review", "error_code": None, "error_message": None}
    if font_name is not None and str(font_name).strip():
        fields["font_name"] = sanitize_font_name(font_name)
    update_job_row(job_id, **fields)
    return get_job_review(job_id) or {}


def merge_job_blobs(
    job_id: str,
    target_blob_id: int,
    source_blob_id: int,
    auto_shift: bool = True,
) -> Dict[str, Any]:
    """Gabungkan 2 potongan huruf terpisah (mis. titik i/j) lalu sinkronkan SQLite & urutan label."""
    job = get_job_row(job_id)
    if not job:
        raise FileNotFoundError("Job pembuatan font tidak ditemukan.")
    if job["status"] != "review_required":
        raise ValueError("Penggabungan potongan hanya tersedia pada tahap review.")

    work_dir = from_rel_storage(job["work_dir"])
    input_file = from_rel_storage(job["input_path"])
    manifest = merge_blobs_in_workdir(work_dir, input_file, int(target_blob_id), int(source_blob_id))

    existing = {int(g["blob_id"]): g for g in get_job_glyphs(job_id)}
    new_glyphs: List[Dict[str, Any]] = []
    for idx, b in enumerate(manifest.get("blobs") or []):
        bid = int(b["id"])
        crop_rel = str(b["crop"]).replace("\\", "/")
        crop_abs = ensure_under_root(work_dir / crop_rel, STORAGE_ROOT)
        prev = existing.get(bid, {})
        suggested = job["expected_chars"][idx] if idx < len(job["expected_chars"]) else ""
        new_glyphs.append(
            {
                "blob_id": bid,
                "row_index": int(b.get("row", 0)),
                "crop_path": to_rel_storage(crop_abs),
                "box_json": json.dumps(b.get("box") or {}),
                "area": int(b.get("area", 0)),
                "suggested_char": suggested,
                "final_char": prev.get("final_char", suggested),
                "is_ignored": int(prev.get("is_ignored", 0)),
            }
        )

    if auto_shift:
        _apply_auto_shift_in_place(new_glyphs, job["expected_chars"])

    replace_job_glyphs(job_id, new_glyphs)
    update_job_row(job_id, detected_count=len(new_glyphs))
    return get_job_review(job_id) or {}


def remerge_job_blobs(
    job_id: str,
    merge_level: str = "normal",
    auto_shift: bool = True,
) -> Dict[str, Any]:
    """Terapkan ulang tingkat toleransi penyatuan coretan terputus ('strict' | 'normal' | 'loose') secara instan."""
    job = get_job_row(job_id)
    if not job:
        raise FileNotFoundError("Job pembuatan font tidak ditemukan.")
    if job["status"] != "review_required":
        raise ValueError("Pengaturan toleransi coretan hanya tersedia pada tahap review.")

    work_dir = from_rel_storage(job["work_dir"])
    input_file = from_rel_storage(job["input_path"])
    manifest = apply_auto_merge_level(work_dir, input_file, level=merge_level)

    new_glyphs: List[Dict[str, Any]] = []
    expected = job["expected_chars"]
    for idx, b in enumerate(manifest.get("blobs") or []):
        bid = int(b["id"])
        crop_rel = str(b["crop"]).replace("\\", "/")
        crop_abs = ensure_under_root(work_dir / crop_rel, STORAGE_ROOT)
        suggested = expected[idx] if idx < len(expected) else ""
        new_glyphs.append(
            {
                "blob_id": bid,
                "row_index": int(b.get("row", 0)),
                "crop_path": to_rel_storage(crop_abs),
                "box_json": json.dumps(b.get("box") or {}),
                "area": int(b.get("area", 0)),
                "suggested_char": suggested,
                "final_char": suggested,
                "is_ignored": 0,
            }
        )

    if auto_shift:
        _apply_auto_shift_in_place(new_glyphs, expected)

    replace_job_glyphs(job_id, new_glyphs)
    update_job_row(job_id, detected_count=len(new_glyphs))
    return get_job_review(job_id) or {}


def start_build_job(
    job_id: str,
    font_name: Optional[str] = None,
    smooth: int = 1,
    weight: int = 0,
) -> Dict[str, Any]:
    """Validasi akhir label lalu jalankan build font pada background thread."""
    job = get_job_row(job_id)
    if not job:
        raise FileNotFoundError("Job pembuatan font tidak ditemukan.")
    if job["status"] != "review_required":
        raise ValueError("Job belum berada di tahap review atau sedang diproses.")

    glyphs = get_job_glyphs(job_id)
    validation = validate_review_mapping(job["expected_chars"], glyphs)
    if not validation["can_build"]:
        msg = validation["validation_errors"][0] if validation["validation_errors"] else "Label huruf belum valid."
        raise ValueError(msg)

    clean_name = sanitize_font_name(font_name) if (font_name and str(font_name).strip()) else job["font_name"]

    # Tulis labels.json (map string blob_id -> char, string kosong untuk ignored)
    labels_map: Dict[str, str] = {}
    for g in glyphs:
        bid_str = str(int(g["blob_id"]))
        if g.get("is_ignored"):
            labels_map[bid_str] = ""
        else:
            ch = unicodedata.normalize("NFC", str(g.get("final_char") or "").strip())
            labels_map[bid_str] = ch

    work_dir = from_rel_storage(job["work_dir"])
    labels_path = ensure_under_root(work_dir / "labels.json", STORAGE_ROOT)
    labels_path.write_text(json.dumps(labels_map, ensure_ascii=False, indent=2), encoding="utf-8")

    with _JOB_SUBMIT_LOCK:
        if has_active_job():
            raise ValueError("Masih ada proses font lain yang aktif. Tunggu hingga selesai.")
        update_job_row(
            job_id,
            status="building",
            stage="build",
            font_name=clean_name,
            error_code=None,
            error_message=None,
        )

    _EXECUTOR.submit(_run_build_worker, job_id, clean_name, int(smooth), int(weight))
    return {
        "job_id": job_id,
        "status": "building",
        "stage": "build",
        "font_name": clean_name,
        "message": "Sedang membuat file font...",
    }


def _run_build_worker(job_id: str, font_name: str, smooth: int, weight: int) -> None:
    job = get_job_row(job_id)
    if not job:
        return
    try:
        work_dir = from_rel_storage(job["work_dir"])
        labels_path = ensure_under_root(work_dir / "labels.json", STORAGE_ROOT)
        log_path = work_dir.parent / "engine.log"
        out_ttf_work = ensure_under_root(work_dir / "font.ttf", STORAGE_ROOT)

        outputs = run_build(
            work_dir=work_dir,
            labels_path=labels_path,
            font_name=font_name,
            out_ttf_path=out_ttf_work,
            log_path=log_path,
            smooth=smooth,
            weight=weight,
        )

        manifest_data = json.loads(outputs["manifest"].read_text(encoding="utf-8"))
        built_glyphs = manifest_data.get("glyphs") or {}
        if not built_glyphs:
            raise EngineError(
                "BUILD_NO_GLYPHS",
                "Font belum berhasil menghasilkan karakter yang valid. Coba ulangi proses.",
            )

        expected_chars = job["expected_chars"]
        missing_in_manifest = [c for c in expected_chars if c not in built_glyphs]
        if missing_in_manifest:
            raise EngineError(
                "BUILD_MISSING_GLYPHS",
                f"Beberapa huruf gagal dibentuk ({', '.join(missing_in_manifest[:6])}). Periksa crop huruf lalu coba lagi.",
            )

        font_id = str(uuid.uuid4())
        style_id, family_name = make_safe_font_identifiers(font_id)
        font_dir = ensure_under_root(FONTS_DIR / font_id, STORAGE_ROOT)
        font_dir.mkdir(parents=True, exist_ok=True)

        dst_ttf = ensure_under_root(font_dir / "font.ttf", STORAGE_ROOT)
        dst_woff = ensure_under_root(font_dir / "font.woff", STORAGE_ROOT)
        dst_woff2 = ensure_under_root(font_dir / "font.woff2", STORAGE_ROOT)
        dst_preview = ensure_under_root(font_dir / "preview.png", STORAGE_ROOT)
        dst_glyphs = ensure_under_root(font_dir / "glyphs.png", STORAGE_ROOT)
        dst_manifest = ensure_under_root(font_dir / "manifest.json", STORAGE_ROOT)

        shutil.copy2(outputs["ttf"], dst_ttf)
        shutil.copy2(outputs["woff"], dst_woff)
        shutil.copy2(outputs["woff2"], dst_woff2)
        shutil.copy2(outputs["preview"], dst_preview)
        shutil.copy2(outputs["glyphs"], dst_glyphs)
        shutil.copy2(outputs["manifest"], dst_manifest)

        all_latin = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
        missing_latin = "".join(c for c in all_latin if c not in built_glyphs)

        insert_font_row(
            {
                "id": font_id,
                "job_id": job_id,
                "style_id": style_id,
                "name": font_name,
                "family_name": family_name,
                "charset_mode": job["charset_mode"],
                "ttf_path": to_rel_storage(dst_ttf),
                "woff_path": to_rel_storage(dst_woff),
                "woff2_path": to_rel_storage(dst_woff2),
                "preview_path": to_rel_storage(dst_preview),
                "glyphs_path": to_rel_storage(dst_glyphs),
                "manifest_path": to_rel_storage(dst_manifest),
                "glyph_count": len(built_glyphs),
                "missing_chars": missing_latin,
                "created_at": utc_now_iso(),
            }
        )

        update_job_row(
            job_id,
            status="completed",
            stage="completed",
            font_id=font_id,
            error_code=None,
            error_message=None,
        )
    except EngineError as exc:
        logger.warning("Build job %s gagal (%s): %s", job_id, exc.code, exc.detail or exc.user_message)
        update_job_row(
            job_id,
            status="failed",
            stage="build",
            error_code=exc.code,
            error_message=exc.user_message,
        )
    except Exception:
        logger.exception("Kesalahan tak terduga saat build job %s", job_id)
        update_job_row(
            job_id,
            status="failed",
            stage="build",
            error_code="UNEXPECTED_BUILD_ERROR",
            error_message="Font belum berhasil dibuat. Coba periksa karakter dan ulangi.",
        )


def resolve_job_contact_path(job_id: str) -> Path:
    job = get_job_row(job_id)
    if not job:
        raise FileNotFoundError("Job tidak ditemukan.")
    work_dir = from_rel_storage(job["work_dir"])
    contact = ensure_under_root(work_dir / "contact-1.png", STORAGE_ROOT)
    if not contact.is_file():
        raise FileNotFoundError("Contact sheet belum tersedia.")
    return contact


def resolve_job_crop_path(job_id: str, blob_id: int) -> Path:
    if not is_valid_uuid(job_id):
        raise FileNotFoundError("Job tidak ditemukan.")
    glyphs = get_job_glyphs(job_id)
    for g in glyphs:
        if int(g["blob_id"]) == int(blob_id):
            crop = from_rel_storage(g["crop_path"])
            if crop.is_file():
                return crop
            break
    raise FileNotFoundError("Potongan gambar karakter tidak ditemukan.")


def list_saved_fonts() -> List[Dict[str, Any]]:
    rows = list_font_rows()
    out: List[Dict[str, Any]] = []
    for r in rows:
        try:
            ttf = from_rel_storage(r["ttf_path"])
            woff2 = from_rel_storage(r["woff2_path"])
            if ttf.is_file() and woff2.is_file():
                out.append(_format_font_item(r))
        except Exception:
            continue
    return out


def get_saved_font(font_id: str) -> Optional[Dict[str, Any]]:
    row = get_font_row(font_id)
    return _format_font_item(row) if row else None


def resolve_font_asset(font_id: str, kind: str) -> tuple[Path, str, str]:
    """Kembalikan (path_file, media_type, download_filename) secara aman."""
    row = get_font_row(font_id)
    if not row:
        raise FileNotFoundError("Font tidak ditemukan.")

    safe_slug = sanitize_font_name(row["name"]).replace(" ", "_") or "custom_font"
    mapping = {
        "ttf": ("ttf_path", "font/ttf", f"{safe_slug}.ttf"),
        "woff": ("woff_path", "font/woff", f"{safe_slug}.woff"),
        "woff2": ("woff2_path", "font/woff2", f"{safe_slug}.woff2"),
        "preview": ("preview_path", "image/png", f"{safe_slug}_preview.png"),
        "glyphs": ("glyphs_path", "image/png", f"{safe_slug}_glyphs.png"),
    }
    if kind not in mapping:
        raise ValueError("Format file font tidak didukung.")
    col, media_type, dl_name = mapping[kind]
    file_path = from_rel_storage(row[col])
    if not file_path.is_file():
        raise FileNotFoundError("File font tidak ditemukan di penyimpanan lokal.")
    return file_path, media_type, dl_name


def rename_saved_font(font_id: str, new_name: str) -> Optional[Dict[str, Any]]:
    clean = sanitize_font_name(new_name)
    updated = rename_font_row(font_id, clean)
    return _format_font_item(updated) if updated else None


def delete_saved_font(font_id: str) -> Optional[Dict[str, Any]]:
    deleted = delete_font_row(font_id)
    if not deleted:
        return None
    _clear_all_font_caches()
    try:
        font_dir = ensure_under_root(FONTS_DIR / font_id, STORAGE_ROOT)
        safe_rmtree(font_dir)
    except Exception as exc:
        logger.warning("Gagal membersihkan folder font %s: %s", font_id, exc)
    return _format_font_item(deleted)

