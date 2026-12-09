"""SQLite persistence & safe local storage helpers untuk Custom Handwriting Font."""

from __future__ import annotations

import logging
import re
import shutil
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import DB_PATH, FONTS_DIR, JOBS_DIR, JOB_RETENTION_DAYS, STORAGE_ROOT, ensure_runtime_dirs

logger = logging.getLogger("handwriting.custom_fonts.storage")

_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_DB_LOCK = threading.RLock()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def is_valid_uuid(value: str) -> bool:
    return bool(value and _UUID_RE.fullmatch(str(value).strip().lower()))


def ensure_under_root(candidate: Path, root: Path = STORAGE_ROOT) -> Path:
    """Validasi path agar selalu berada di dalam root storage (anti path-traversal)."""
    resolved_root = root.resolve()
    resolved = candidate.resolve()
    try:
        resolved.relative_to(resolved_root)
    except ValueError as exc:
        raise ValueError("Path berada di luar direktori penyimpanan yang diizinkan.") from exc
    return resolved


def to_rel_storage(path: Path) -> str:
    resolved = ensure_under_root(path, STORAGE_ROOT)
    return resolved.relative_to(STORAGE_ROOT.resolve()).as_posix()


def from_rel_storage(rel_path: str) -> Path:
    if not rel_path or rel_path.startswith(("/", "\\")) or ":" in rel_path:
        raise ValueError("Path relatif penyimpanan tidak valid.")
    return ensure_under_root(STORAGE_ROOT / rel_path, STORAGE_ROOT)


def get_connection() -> sqlite3.Connection:
    ensure_runtime_dirs()
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db() -> None:
    """Inisialisasi tabel SQLite dan pemulihan job terputus saat startup."""
    ensure_runtime_dirs()
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS custom_font_jobs (
                    id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    stage TEXT NOT NULL DEFAULT 'upload',
                    charset_mode TEXT NOT NULL,
                    expected_chars TEXT NOT NULL,
                    input_path TEXT NOT NULL,
                    work_dir TEXT NOT NULL,
                    font_name TEXT NOT NULL,
                    detected_count INTEGER NOT NULL DEFAULT 0,
                    font_id TEXT,
                    error_code TEXT,
                    error_message TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS custom_font_glyphs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    job_id TEXT NOT NULL,
                    blob_id INTEGER NOT NULL,
                    row_index INTEGER NOT NULL DEFAULT 0,
                    crop_path TEXT NOT NULL,
                    box_json TEXT NOT NULL DEFAULT '{}',
                    area INTEGER NOT NULL DEFAULT 0,
                    suggested_char TEXT NOT NULL DEFAULT '',
                    final_char TEXT NOT NULL DEFAULT '',
                    is_ignored INTEGER NOT NULL DEFAULT 0,
                    UNIQUE(job_id, blob_id),
                    FOREIGN KEY(job_id) REFERENCES custom_font_jobs(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_custom_font_glyphs_job
                    ON custom_font_glyphs(job_id, row_index, blob_id);

                CREATE TABLE IF NOT EXISTS custom_fonts (
                    id TEXT PRIMARY KEY,
                    job_id TEXT,
                    style_id TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    family_name TEXT NOT NULL UNIQUE,
                    charset_mode TEXT NOT NULL DEFAULT 'basic_latin',
                    ttf_path TEXT NOT NULL,
                    woff_path TEXT NOT NULL,
                    woff2_path TEXT NOT NULL,
                    preview_path TEXT NOT NULL,
                    glyphs_path TEXT NOT NULL,
                    manifest_path TEXT NOT NULL DEFAULT '',
                    glyph_count INTEGER NOT NULL DEFAULT 0,
                    missing_chars TEXT NOT NULL DEFAULT '',
                    variants_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS custom_font_variant_slots (
                    job_id TEXT NOT NULL,
                    case_type TEXT NOT NULL,
                    input_path TEXT NOT NULL,
                    work_dir TEXT NOT NULL,
                    detected_count INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY(job_id, case_type),
                    FOREIGN KEY(job_id) REFERENCES custom_font_jobs(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS custom_font_variant_glyphs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    job_id TEXT NOT NULL,
                    case_type TEXT NOT NULL,
                    blob_id INTEGER NOT NULL,
                    row_index INTEGER NOT NULL DEFAULT 0,
                    crop_path TEXT NOT NULL,
                    box_json TEXT NOT NULL DEFAULT '{}',
                    area INTEGER NOT NULL DEFAULT 0,
                    final_char TEXT NOT NULL DEFAULT '',
                    is_ignored INTEGER NOT NULL DEFAULT 0,
                    UNIQUE(job_id, case_type, blob_id),
                    FOREIGN KEY(job_id) REFERENCES custom_font_jobs(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_custom_font_variant_glyphs_slot
                    ON custom_font_variant_glyphs(job_id, case_type, row_index, blob_id);
                """
            )
            # Migrasi aman untuk DB lama agar font buatan user sebelumnya tetap utuh
            cols = {
                str(r["name"])
                for r in conn.execute("PRAGMA table_info(custom_fonts)").fetchall()
            }
            if "variants_json" not in cols:
                conn.execute("ALTER TABLE custom_fonts ADD COLUMN variants_json TEXT NOT NULL DEFAULT '[]'")
            now = utc_now_iso()
            conn.execute(
                """
                UPDATE custom_font_jobs
                SET status = 'failed',
                    error_code = 'INTERRUPTED',
                    error_message = 'Proses sebelumnya terhenti karena server dimulai ulang. Silakan unggah ulang foto.',
                    updated_at = ?
                WHERE status IN ('uploaded', 'segmenting', 'building')
                """,
                (now,),
            )
            conn.commit()
        finally:
            conn.close()


def create_job_row(
    job_id: str,
    charset_mode: str,
    expected_chars: str,
    input_path: str,
    work_dir: str,
    font_name: str,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(
                """
                INSERT INTO custom_font_jobs
                    (id, status, stage, charset_mode, expected_chars, input_path, work_dir,
                     font_name, detected_count, created_at, updated_at)
                VALUES (?, 'uploaded', 'upload', ?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (job_id, charset_mode, expected_chars, input_path, work_dir, font_name, now, now),
            )
            conn.commit()
        finally:
            conn.close()
    return get_job_row(job_id) or {}


def update_job_row(job_id: str, **fields: Any) -> Optional[Dict[str, Any]]:
    allowed = {
        "status",
        "stage",
        "font_name",
        "detected_count",
        "font_id",
        "error_code",
        "error_message",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return get_job_row(job_id)
    updates["updated_at"] = utc_now_iso()
    cols = ", ".join(f"{k} = ?" for k in updates)
    vals = list(updates.values()) + [job_id]
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(f"UPDATE custom_font_jobs SET {cols} WHERE id = ?", vals)
            conn.commit()
        finally:
            conn.close()
    return get_job_row(job_id)


def get_job_row(job_id: str) -> Optional[Dict[str, Any]]:
    if not is_valid_uuid(job_id):
        return None
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute("SELECT * FROM custom_font_jobs WHERE id = ?", (job_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def has_active_job() -> bool:
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT id FROM custom_font_jobs WHERE status IN ('uploaded', 'segmenting', 'building') LIMIT 1"
            ).fetchone()
            return row is not None
        finally:
            conn.close()


def replace_job_glyphs(job_id: str, glyph_rows: List[Dict[str, Any]]) -> None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute("DELETE FROM custom_font_glyphs WHERE job_id = ?", (job_id,))
            conn.executemany(
                """
                INSERT INTO custom_font_glyphs
                    (job_id, blob_id, row_index, crop_path, box_json, area,
                     suggested_char, final_char, is_ignored)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        job_id,
                        int(g["blob_id"]),
                        int(g.get("row_index", 0)),
                        str(g["crop_path"]),
                        str(g.get("box_json", "{}")),
                        int(g.get("area", 0)),
                        str(g.get("suggested_char", "")),
                        str(g.get("final_char", "")),
                        1 if g.get("is_ignored") else 0,
                    )
                    for g in glyph_rows
                ],
            )
            conn.commit()
        finally:
            conn.close()


def get_job_glyphs(job_id: str) -> List[Dict[str, Any]]:
    if not is_valid_uuid(job_id):
        return []
    with _DB_LOCK:
        conn = get_connection()
        try:
            rows = conn.execute(
                """
                SELECT * FROM custom_font_glyphs
                WHERE job_id = ?
                ORDER BY row_index ASC, blob_id ASC
                """,
                (job_id,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def insert_font_row(row: Dict[str, Any]) -> Dict[str, Any]:
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(
                """
                INSERT INTO custom_fonts
                    (id, job_id, style_id, name, family_name, charset_mode,
                     ttf_path, woff_path, woff2_path, preview_path, glyphs_path,
                     manifest_path, glyph_count, missing_chars, variants_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    row["id"],
                    row.get("job_id"),
                    row["style_id"],
                    row["name"],
                    row["family_name"],
                    row.get("charset_mode", "basic_latin"),
                    row["ttf_path"],
                    row["woff_path"],
                    row["woff2_path"],
                    row["preview_path"],
                    row["glyphs_path"],
                    row.get("manifest_path", ""),
                    int(row.get("glyph_count", 0)),
                    str(row.get("missing_chars", "")),
                    str(row.get("variants_json") or "[]"),
                    row.get("created_at") or utc_now_iso(),
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_font_row(row["id"]) or row


def upsert_variant_slot(
    job_id: str,
    case_type: str,
    input_path: str,
    work_dir: str,
    detected_count: int,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(
                """
                INSERT INTO custom_font_variant_slots
                    (job_id, case_type, input_path, work_dir, detected_count, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(job_id, case_type) DO UPDATE SET
                    input_path = excluded.input_path,
                    work_dir = excluded.work_dir,
                    detected_count = excluded.detected_count,
                    updated_at = excluded.updated_at
                """,
                (job_id, case_type, input_path, work_dir, int(detected_count), now),
            )
            conn.commit()
        finally:
            conn.close()
    return get_variant_slot(job_id, case_type) or {}


def get_variant_slot(job_id: str, case_type: str) -> Optional[Dict[str, Any]]:
    if not is_valid_uuid(job_id):
        return None
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT * FROM custom_font_variant_slots WHERE job_id = ? AND case_type = ?",
                (job_id, case_type),
            ).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def delete_variant_slot(job_id: str, case_type: str) -> None:
    if not is_valid_uuid(job_id):
        return
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(
                "DELETE FROM custom_font_variant_glyphs WHERE job_id = ? AND case_type = ?",
                (job_id, case_type),
            )
            conn.execute(
                "DELETE FROM custom_font_variant_slots WHERE job_id = ? AND case_type = ?",
                (job_id, case_type),
            )
            conn.commit()
        finally:
            conn.close()


def replace_variant_glyphs(job_id: str, case_type: str, glyphs: List[Dict[str, Any]]) -> None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(
                "DELETE FROM custom_font_variant_glyphs WHERE job_id = ? AND case_type = ?",
                (job_id, case_type),
            )
            conn.executemany(
                """
                INSERT INTO custom_font_variant_glyphs
                    (job_id, case_type, blob_id, row_index, crop_path, box_json, area, final_char, is_ignored)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        job_id,
                        case_type,
                        int(g["blob_id"]),
                        int(g.get("row_index", 0)),
                        str(g["crop_path"]),
                        str(g.get("box_json", "{}")),
                        int(g.get("area", 0)),
                        str(g.get("final_char", "")),
                        1 if g.get("is_ignored") else 0,
                    )
                    for g in glyphs
                ],
            )
            conn.commit()
        finally:
            conn.close()


def get_variant_glyphs(job_id: str, case_type: str) -> List[Dict[str, Any]]:
    if not is_valid_uuid(job_id):
        return []
    with _DB_LOCK:
        conn = get_connection()
        try:
            rows = conn.execute(
                """
                SELECT blob_id, row_index, crop_path, box_json, area, final_char, is_ignored
                FROM custom_font_variant_glyphs
                WHERE job_id = ? AND case_type = ?
                ORDER BY row_index ASC, blob_id ASC
                """,
                (job_id, case_type),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def list_font_rows() -> List[Dict[str, Any]]:
    if not DB_PATH.exists():
        return []
    with _DB_LOCK:
        conn = get_connection()
        try:
            rows = conn.execute(
                "SELECT * FROM custom_fonts ORDER BY created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]
        except sqlite3.Error:
            return []
        finally:
            conn.close()


def get_font_row(font_id: str) -> Optional[Dict[str, Any]]:
    if not is_valid_uuid(font_id) or not DB_PATH.exists():
        return None
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute("SELECT * FROM custom_fonts WHERE id = ?", (font_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def get_font_row_by_style_id(style_id: str) -> Optional[Dict[str, Any]]:
    if not style_id or not DB_PATH.exists():
        return None
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT * FROM custom_fonts WHERE style_id = ?", (style_id,)
            ).fetchone()
            return dict(row) if row else None
        except sqlite3.Error:
            return None
        finally:
            conn.close()


def rename_font_row(font_id: str, new_name: str) -> Optional[Dict[str, Any]]:
    if not is_valid_uuid(font_id):
        return None
    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute(
                "UPDATE custom_fonts SET name = ? WHERE id = ?", (new_name, font_id)
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
        finally:
            conn.close()
    return get_font_row(font_id)


def delete_font_row(font_id: str) -> Optional[Dict[str, Any]]:
    row = get_font_row(font_id)
    if not row:
        return None
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute("DELETE FROM custom_fonts WHERE id = ?", (font_id,))
            conn.commit()
        finally:
            conn.close()
    return row


def safe_rmtree(target_dir: Path, retries: int = 4) -> None:
    """Hapus direktori sementara/font secara aman termasuk file-lock sementara di Windows."""
    ensure_under_root(target_dir, STORAGE_ROOT)
    if not target_dir.exists():
        return
    for attempt in range(retries):
        try:
            shutil.rmtree(target_dir)
            return
        except PermissionError:
            if attempt == retries - 1:
                logger.warning("Gagal menghapus direktori terkunci: %s", target_dir)
            else:
                time.sleep(0.18 * (attempt + 1))
        except OSError as exc:
            logger.warning("Gagal menghapus %s: %s", target_dir, exc)
            return


def cleanup_expired_jobs(retention_days: int = JOB_RETENTION_DAYS) -> int:
    """Bersihkan folder sementara job lama tanpa menyentuh font final."""
    if retention_days < 0 or not JOBS_DIR.exists():
        return 0
    cutoff = time.time() - (retention_days * 86400)
    removed = 0
    for child in JOBS_DIR.iterdir():
        if not child.is_dir() or not is_valid_uuid(child.name):
            continue
        try:
            if child.stat().st_mtime < cutoff:
                row = get_job_row(child.name)
                if row and row.get("status") in ("uploaded", "segmenting", "building"):
                    continue
                safe_rmtree(child)
                removed += 1
        except OSError:
            continue
    return removed

