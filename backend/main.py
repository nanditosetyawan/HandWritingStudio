"""
main.py
-------
FastAPI entry point.

Endpoints:
  GET  /                      → frontend minimalis hitam-putih
  GET  /api/health            → health check
  GET  /api/styles            → list style tersedia
  POST /api/detect-paper      → deteksi kertas + garis (return paper_id + preview)
  POST /api/render-live       → render instan dari paper_id saat user mengetik
  POST /api/render            → export full-res ke output/ (JPG + PNG)
  GET  /api/output/{filename} → download file output
"""

import asyncio
import importlib
import json
import logging
import os
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
_PROJECT_ROOT = Path(__file__).parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

# Jika folder Pillow di site-packages Windows tersimpan huruf kecil ('pil'),
# daftarkan alias ke 'PIL' agar reloader/worker uvicorn tetap berjalan normal.
if "PIL" not in sys.modules:
    try:
        import PIL  # noqa: F401
    except ModuleNotFoundError:
        try:
            sys.modules["PIL"] = importlib.import_module("pil")
        except ModuleNotFoundError:
            pass

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.formparsers import MultiPartException
from typing import Optional

import pipeline
from handwriting_engine import clear_font_caches
from paper_detector import NotAPaperError
from embed_image_store import InvalidEmbedImageError, save_embedded_image
from style_manager import list_styles_meta
from table_renderer import clear_table_font_caches
from modules.custom_fonts import custom_fonts_router, init_custom_fonts_module
from modules.custom_fonts.service import register_font_cache_clear_hook

logger = logging.getLogger("handwriting.api")
MAX_UPLOAD_BYTES = 20 * 1024 * 1024

OUTPUT_DIR = Path(__file__).parent.parent / "output"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
FRONTEND_DIR = Path(__file__).parent.parent / "frontend"
FONTS_DIR = Path(__file__).parent.parent / "fonts"

app = FastAPI(
    title="Handwriting System API",
    description="Upload gambar kertas → deteksi garis → live ketik sebagai handwriting",
    version="2.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:8000",
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:8000",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def _read_bounded_upload(upload: UploadFile, max_bytes: int = MAX_UPLOAD_BYTES) -> bytes:
    """Baca file upload secara bertahap dengan batas ukuran agar RAM aman."""
    chunks = []
    total = 0
    while True:
        chunk = await upload.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                413,
                f"Ukuran file gambar melebihi batas maksimal ({max_bytes // (1024 * 1024)} MB).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _validate_text_length(text: str, page_num: Optional[int] = None) -> None:
    """Tidak ada batas panjang karakter; seluruh teks diterima dan dialirkan per halaman."""
    return None


def _parse_bool_flag(raw_val, default: bool = False) -> bool:
    if raw_val is None:
        return default
    if isinstance(raw_val, bool):
        return raw_val
    norm = str(raw_val).strip().lower()
    if norm in ("true", "1", "yes", "on"):
        return True
    if norm in ("false", "0", "no", "off", ""):
        return False
    raise HTTPException(400, "Parameter boolean tidak valid.")


@app.middleware("http")
async def disable_static_cache(request: Request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, must-revalidate"
    return response


app.mount("/output", StaticFiles(directory=str(OUTPUT_DIR)), name="output")
if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")
if FONTS_DIR.exists():
    app.mount("/fonts", StaticFiles(directory=str(FONTS_DIR)), name="fonts")

register_font_cache_clear_hook(clear_font_caches)
register_font_cache_clear_hook(clear_table_font_caches)
init_custom_fonts_module()
app.include_router(custom_fonts_router)


@app.get("/")
async def serve_frontend(request: Request):
    index_file = FRONTEND_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    base = str(request.base_url).rstrip("/")
    return {"status": "ok", "docs": f"{base}/docs"}


@app.get("/api/health")
async def health_check(request: Request):
    base = os.getenv("HW_DISPLAY_URL") or str(request.base_url).rstrip("/")
    return {
        "status": "ok",
        "message": "Handwriting System API berjalan.",
        "docs": f"{base}/docs",
    }


@app.get("/api/styles")
async def get_styles():
    styles = list_styles_meta()
    return {"styles": styles, "total": len(styles)}


@app.get("/api/random-seed")
async def random_seed_endpoint(
    chaos: float = 1.0,
    style_name: str = "casual",
):
    """
    Generate angka seed (0..999999).
    Jika chaos < 1.0 (mode manual slider aktif), kandidat seed disaring agar
    kepribadiannya sesuai batas persentase chaos tanpa membatasi digit seed.
    """
    clamped_chaos = max(0.0, min(1.0, float(chaos)))
    try:
        style = pipeline.load_style(style_name)
    except FileNotFoundError:
        style = pipeline.load_style("casual")
    except ValueError as e:
        raise HTTPException(422, str(e))
    if not (style.get("is_custom") or style.get("custom_micro")):
        clamped_chaos = max(0.25, clamped_chaos)
    seed, wildness = await run_in_threadpool(pipeline.pick_filtered_seed, style, chaos=clamped_chaos)
    return {
        "seed": seed,
        "wildness": round(wildness, 3),
        "chaos": clamped_chaos,
        "filtered": clamped_chaos < 0.995,
    }


@app.post("/api/detect-paper")
async def detect_paper_endpoint(
    file: UploadFile = File(..., description="Foto kertas (JPG/PNG)"),
    mode: str = Form("auto", description="Jenis kertas: auto | ruled | blank"),
    start_line: Optional[int] = Form(None, description="Baris pertama yang ditulis (1-based, default 2)"),
    crop_paper: str = Form("true", description="Auto crop/luruskan tepi kertas (false = gunakan foto asli tanpa crop/zoom)"),
):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(400, "File harus berupa gambar (JPG/PNG).")

    crop_on = _parse_bool_flag(crop_paper, True)
    image_bytes = await _read_bounded_upload(file)
    if len(image_bytes) == 0:
        raise HTTPException(400, "File gambar kosong.")

    try:
        result = await run_in_threadpool(
            pipeline.detect_only,
            image_bytes,
            paper_mode=mode,
            start_line=start_line,
            crop_paper=crop_on,
        )
        return JSONResponse(content=result)
    except NotAPaperError as e:
        return JSONResponse(
            status_code=422,
            content={"detail": str(e), "code": "NOT_A_PAPER"},
        )
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        logger.exception("Gagal mendeteksi kertas")
        raise HTTPException(500, "Gagal mendeteksi kertas.")


@app.post("/api/embed-images/upload")
async def upload_embed_image_endpoint(
    file: UploadFile = File(..., description="File gambar untuk disisipkan ke kertas (PNG/JPG/WEBP/GIF/BMP)"),
):
    """Validasi ketat hanya file gambar raster sah, pertahankan transparansi PNG, dan simpan untuk disisipkan."""
    ctype = (file.content_type or "").strip().lower()
    if ctype and not ctype.startswith("image/"):
        raise HTTPException(
            400,
            "Hanya file gambar (PNG, JPG, WEBP, GIF, BMP) yang dapat disisipkan ke kertas.",
        )
    if "svg" in ctype:
        raise HTTPException(
            400,
            "Format SVG tidak diizinkan. Gunakan gambar raster PNG, JPG, WEBP, GIF, atau BMP.",
        )
    raw_bytes = await _read_bounded_upload(file)
    try:
        meta = await run_in_threadpool(save_embedded_image, raw_bytes, file.filename)
        return JSONResponse(content=meta)
    except InvalidEmbedImageError as e:
        raise HTTPException(400, str(e))
    except Exception:
        logger.exception("Gagal mengunggah gambar sisipan")
        raise HTTPException(500, "Gagal memproses gambar sisipan.")


@app.post("/api/render-live")
async def render_live_endpoint(
    request: Request,
    paper_id: str = Form(...),
    text: str = Form(""),
    style_name: str = Form("casual"),
    ink_color: str = Form("#141450"),
    ink_weight: str = Form("normal"),
    seed: Optional[int] = Form(None),
    start_line: Optional[int] = Form(None),
    chaos: float = Form(1.0),
    paper_filter: str = Form("none"),
    filter_opacity: float = Form(1.0),
    filter_contrast: float = Form(0.0),
    filter_brightness: float = Form(0.0),
    filter_shadows: float = Form(0.0),
    filter_saturation: float = Form(0.0),
    table_border: str = Form("grid"),
    next_text: str = Form(""),
    next_joiner: str = Form(" "),
    cont_indent: float = Form(0.0),
    fatigue: str = Form("false"),
    page_index: int = Form(0),
    rand_caps_rate: float = Form(0.0),
    rand_caps_letters: str = Form(""),
    variant_prob: float = Form(0.0),
    font_scale: float = Form(1.0),
    line_flow: float = Form(0.5),
    tipex_strokes: str = Form("[]"),
    embed_images: str = Form("[]"),
):
    """Render live cepat saat user mengetik (tanpa re-upload / tulis disk)."""
    if ink_weight not in ("thin", "normal", "bold"):
        raise HTTPException(400, "ink_weight harus 'thin', 'normal', atau 'bold'.")
    if paper_filter not in pipeline.VALID_FILTERS:
        raise HTTPException(400, "Preset filter tidak valid.")
    if table_border not in pipeline.VALID_TABLE_BORDERS:
        raise HTTPException(400, "table_border harus 'grid', 'minimal', atau 'none'.")
    _validate_text_length(text)
    eff_joiner = "\n" if next_joiner == "\n" else " "
    eff_cont_indent = pipeline._safe_unit(cont_indent, 0.0, 6.0, 0.0)
    fatigue_on = _parse_bool_flag(fatigue, False)
    eff_page_idx = max(0, int(page_index or 0))
    eff_caps_rate = pipeline._safe_unit(rand_caps_rate, 0.0, 1.0, 0.0)
    eff_caps_letters = pipeline.normalize_rand_caps_letters(rand_caps_letters)
    eff_var_prob = pipeline._safe_unit(variant_prob, 0.0, 1.0, 0.0)
    eff_font_scale = pipeline._safe_unit(font_scale, 0.65, 1.35, 1.0)
    eff_line_flow = pipeline._safe_unit(line_flow, 0.0, 1.0, 0.5)
    try:
        pipeline._hex_to_rgb(ink_color)
    except Exception:
        raise HTTPException(400, "Format warna tinta tidak valid.")

    clamped_chaos = pipeline._safe_unit(chaos, 0.0, 1.0, 1.0)
    clamped_opacity = pipeline._safe_unit(filter_opacity, 0.0, 1.0, 1.0)
    clamped_contrast = pipeline._safe_unit(filter_contrast, -1.0, 1.0, 0.0)
    clamped_brightness = pipeline._safe_unit(filter_brightness, -1.0, 1.0, 0.0)
    clamped_shadows = pipeline._safe_unit(filter_shadows, -1.0, 1.0, 0.0)
    clamped_saturation = pipeline._safe_unit(filter_saturation, -1.0, 1.0, 0.0)

    if await request.is_disconnected():
        return JSONResponse(status_code=499, content={"detail": "Permintaan dibatalkan klien."})

    live_slot, live_gen = pipeline.begin_live_render_slot(paper_id, eff_page_idx)
    cancel_fn = lambda: pipeline.is_live_render_slot_stale(live_slot, live_gen)

    try:
        result = await run_in_threadpool(
            pipeline.render_live,
            paper_id=paper_id,
            text=text,
            style_name=style_name,
            ink_color_hex=ink_color,
            seed=seed,
            start_line=start_line,
            ink_weight=ink_weight,
            chaos=clamped_chaos,
            paper_filter=paper_filter,
            filter_opacity=clamped_opacity,
            filter_contrast=clamped_contrast,
            filter_brightness=clamped_brightness,
            filter_shadows=clamped_shadows,
            filter_saturation=clamped_saturation,
            table_border=table_border,
            next_text=next_text,
            next_joiner=eff_joiner,
            cont_indent=eff_cont_indent,
            fatigue=fatigue_on,
            page_index=eff_page_idx,
            rand_caps_rate=eff_caps_rate,
            rand_caps_letters=eff_caps_letters,
            variant_prob=eff_var_prob,
            font_scale=eff_font_scale,
            line_flow=eff_line_flow,
            tipex_strokes=tipex_strokes,
            embed_images=embed_images,
            cancel_check=cancel_fn,
        )
        return JSONResponse(content=result)
    except pipeline.RenderCancelledError:
        return JSONResponse(status_code=499, content={"detail": "Permintaan lama dibatalkan oleh perubahan terbaru."})
    except NotAPaperError as e:
        return JSONResponse(
            status_code=422,
            content={"detail": str(e), "code": "NOT_A_PAPER"},
        )
    except (KeyError, FileNotFoundError) as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        logger.exception("Terjadi kesalahan saat merender pratinjau live")
        raise HTTPException(500, "Terjadi kesalahan saat merender pratinjau.")


def _format_single_result(result: dict) -> dict:
    fname_jpg = Path(result["output_path"]).name
    fname_png = Path(result["output_png_path"]).name
    fname_pdf = Path(result["output_pdf_path"]).name
    result["download_jpg"] = f"/api/output/{fname_jpg}"
    result["download_png"] = f"/api/output/{fname_png}"
    result["download_pdf"] = f"/api/output/{fname_pdf}"
    if result.get("output_zip_path"):
        fname_zip = Path(result["output_zip_path"]).name
        result["download_zip"] = f"/api/output/{fname_zip}"
    return result


def _format_batch_result(batch_res: dict) -> dict:
    fname = batch_res["filename"]
    return {
        "download_url": f"/api/output/{fname}",
        "filename": fname,
        "is_zip": batch_res["is_zip"],
        "ext": batch_res["ext"],
        "total_pages": batch_res["total_pages"],
        "formats": batch_res["formats"],
    }


async def _prepare_single_kwargs(
    *,
    file: Optional[UploadFile],
    paper_id: Optional[str],
    text: str,
    style_name: str,
    ink_color: str,
    ink_weight: str,
    seed: Optional[int],
    paper_mode: str,
    start_line: Optional[int],
    output_filename: Optional[str],
    chaos: float,
    formats: Optional[str],
    paper_filter: str,
    filter_opacity: float,
    filter_contrast: float,
    filter_brightness: float,
    filter_shadows: float,
    filter_saturation: float,
    watermark: str,
    crop_paper: str = "true",
    table_border: str = "grid",
    cont_indent: float = 0.0,
    fatigue: str = "false",
    page_index: int = 0,
    rand_caps_rate: float = 0.0,
    rand_caps_letters: str = "",
    variant_prob: float = 0.0,
    font_scale: float = 1.0,
    line_flow: float = 0.5,
    tipex_strokes: str = "[]",
    embed_images: str = "[]",
) -> dict:
    watermark_on = _parse_bool_flag(watermark, False)
    crop_on = _parse_bool_flag(crop_paper, True)
    fatigue_on = _parse_bool_flag(fatigue, False)
    eff_page_idx = max(0, int(page_index or 0))
    eff_caps_rate = pipeline._safe_unit(rand_caps_rate, 0.0, 1.0, 0.0)
    eff_caps_letters = pipeline.normalize_rand_caps_letters(rand_caps_letters)
    eff_var_prob = pipeline._safe_unit(variant_prob, 0.0, 1.0, 0.0)
    eff_font_scale = pipeline._safe_unit(font_scale, 0.65, 1.35, 1.0)
    eff_line_flow = pipeline._safe_unit(line_flow, 0.0, 1.0, 0.5)
    if ink_weight not in ("thin", "normal", "bold"):
        raise HTTPException(400, "ink_weight harus 'thin', 'normal', atau 'bold'.")
    if paper_filter not in pipeline.VALID_FILTERS:
        raise HTTPException(400, "Preset filter tidak valid.")
    if table_border not in pipeline.VALID_TABLE_BORDERS:
        raise HTTPException(400, "table_border harus 'grid', 'minimal', atau 'none'.")
    _validate_text_length(text)

    image_bytes = None
    if file is not None:
        if not file.content_type or not file.content_type.startswith("image/"):
            raise HTTPException(400, "File harus berupa gambar (JPG/PNG).")
        image_bytes = await _read_bounded_upload(file)
        if len(image_bytes) == 0:
            image_bytes = None

    if image_bytes is None and not paper_id:
        raise HTTPException(400, "File gambar atau paper_id wajib diisi.")

    try:
        pipeline._hex_to_rgb(ink_color)
    except Exception:
        raise HTTPException(400, "Format warna tinta tidak valid.")

    selected_formats = []
    if formats:
        seen = set()
        for raw_fmt in formats.split(","):
            fmt = raw_fmt.strip().lower()
            if fmt in ("png", "jpg", "pdf") and fmt not in seen:
                seen.add(fmt)
                selected_formats.append(fmt)

    return {
        "image_bytes": image_bytes,
        "text": text,
        "style_name": style_name,
        "ink_color_hex": ink_color,
        "seed": seed,
        "paper_mode": paper_mode,
        "output_filename": output_filename,
        "paper_id": paper_id,
        "start_line": start_line,
        "ink_weight": ink_weight,
        "chaos": pipeline._safe_unit(chaos, 0.0, 1.0, 1.0),
        "zip_formats": selected_formats if len(selected_formats) >= 2 else None,
        "paper_filter": paper_filter,
        "filter_opacity": pipeline._safe_unit(filter_opacity, 0.0, 1.0, 1.0),
        "filter_contrast": pipeline._safe_unit(filter_contrast, -1.0, 1.0, 0.0),
        "filter_brightness": pipeline._safe_unit(filter_brightness, -1.0, 1.0, 0.0),
        "filter_shadows": pipeline._safe_unit(filter_shadows, -1.0, 1.0, 0.0),
        "filter_saturation": pipeline._safe_unit(filter_saturation, -1.0, 1.0, 0.0),
        "watermark": watermark_on,
        "crop_paper": crop_on,
        "table_border": table_border,
        "cont_indent": pipeline._safe_unit(cont_indent, 0.0, 6.0, 0.0),
        "fatigue": fatigue_on,
        "page_index": eff_page_idx,
        "rand_caps_rate": eff_caps_rate,
        "rand_caps_letters": eff_caps_letters,
        "variant_prob": eff_var_prob,
        "font_scale": eff_font_scale,
        "line_flow": eff_line_flow,
        "tipex_strokes": tipex_strokes,
        "embed_images": embed_images,
    }


async def _prepare_batch_kwargs(request: Request) -> dict:
    try:
        form = await request.form(
            max_files=10000,
            max_fields=10000,
            max_part_size=MAX_UPLOAD_BYTES,
        )
    except MultiPartException as e:
        raise HTTPException(400, f"Data upload batch melebihi batas atau tidak valid: {e}")

    raw_pages = form.get("pages_json")
    raw_formats = form.get("formats") or "pdf"

    if not raw_pages:
        raise HTTPException(400, "Data halaman (pages_json) wajib diisi.")

    try:
        pages_cfg = json.loads(str(raw_pages))
    except Exception:
        raise HTTPException(400, "Format pages_json tidak valid.")

    if not isinstance(pages_cfg, list) or len(pages_cfg) == 0:
        raise HTTPException(400, "Minimal harus ada 1 halaman kertas untuk diekspor.")

    selected_formats = []
    seen = set()
    for raw_fmt in str(raw_formats).split(","):
        fmt = raw_fmt.strip().lower()
        if fmt in ("png", "jpg", "pdf") and fmt not in seen:
            seen.add(fmt)
            selected_formats.append(fmt)
    if not selected_formats:
        raise HTTPException(400, "Minimal pilih 1 format unduhan (png, jpg, atau pdf).")

    files_by_index: dict[int, bytes] = {}
    for idx, cfg in enumerate(pages_cfg):
        if not isinstance(cfg, dict):
            raise HTTPException(400, f"Konfigurasi halaman ke-{idx + 1} tidak valid.")
        _validate_text_length(str(cfg.get("text") or ""), idx + 1)
        ink_w = str(cfg.get("ink_weight") or "normal")
        if ink_w not in ("thin", "normal", "bold"):
            raise HTTPException(400, f"Ketebalan tinta halaman ke-{idx + 1} tidak valid.")
        p_filter = str(cfg.get("paper_filter") or "none")
        if p_filter not in pipeline.VALID_FILTERS:
            raise HTTPException(400, f"Filter halaman ke-{idx + 1} tidak valid.")
        t_border = str(cfg.get("table_border") or "grid")
        if t_border not in pipeline.VALID_TABLE_BORDERS:
            raise HTTPException(400, f"Gaya garis tabel halaman ke-{idx + 1} tidak valid.")
        try:
            pipeline._hex_to_rgb(str(cfg.get("ink_color") or "#141450"))
        except Exception:
            raise HTTPException(400, f"Warna tinta halaman ke-{idx + 1} tidak valid.")

        if pipeline.has_cached_paper(cfg.get("paper_id")):
            continue

        upload_field = form.get(f"file_{idx}")
        if upload_field is not None and hasattr(upload_field, "read"):
            ctype = getattr(upload_field, "content_type", None)
            if ctype and not ctype.startswith("image/"):
                raise HTTPException(400, f"File halaman ke-{idx + 1} harus berupa gambar (JPG/PNG).")
            raw_bytes = await _read_bounded_upload(upload_field)
            if raw_bytes:
                files_by_index[idx] = raw_bytes

    watermark_on = _parse_bool_flag(form.get("watermark"), False)
    return {
        "pages": pages_cfg,
        "selected_formats": selected_formats,
        "files_by_index": files_by_index,
        "watermark": watermark_on,
    }


def _cleanup_cancelled_result(result: object) -> None:
    if not isinstance(result, dict):
        return
    candidates = []
    for key in ("output_path", "output_png_path", "output_pdf_path", "output_zip_path"):
        val = result.get(key)
        if val:
            candidates.append(Path(val))
    fname = result.get("filename")
    if fname:
        candidates.append(OUTPUT_DIR / str(fname))
    pipeline._cleanup_partial_paths(candidates)


def _stream_ndjson_export(worker_fn, request: Optional[Request] = None) -> StreamingResponse:
    """Jalankan ekspor di thread pool sambil memancarkan event progres NDJSON realtime."""
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    cancel_event = threading.Event()

    def _push(payload: dict) -> None:
        if cancel_event.is_set():
            raise pipeline.ExportCancelledError("Ekspor dibatalkan oleh pengguna.")
        loop.call_soon_threadsafe(queue.put_nowait, json.dumps(payload) + "\n")

    def _run_job() -> None:
        try:
            result = worker_fn(_push)
            if cancel_event.is_set():
                _cleanup_cancelled_result(result)
                raise pipeline.ExportCancelledError("Ekspor dibatalkan oleh pengguna.")
            _push({"type": "done", "percent": 100, "result": result})
        except pipeline.ExportCancelledError:
            logger.info("Ekspor streaming dibatalkan oleh klien.")
        except NotAPaperError as e:
            _push({"type": "error", "status": 422, "code": "NOT_A_PAPER", "detail": str(e)})
        except (KeyError, FileNotFoundError) as e:
            _push({"type": "error", "status": 404, "detail": str(e)})
        except ValueError as e:
            _push({"type": "error", "status": 422, "detail": str(e)})
        except Exception:
            logger.exception("Terjadi kesalahan saat mengekspor hasil streaming")
            _push({"type": "error", "status": 500, "detail": "Terjadi kesalahan saat mengekspor hasil."})
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, None)

    async def _watch_disconnect() -> None:
        if request is None:
            return
        try:
            while not cancel_event.is_set():
                if await request.is_disconnected():
                    cancel_event.set()
                    break
                await asyncio.sleep(0.15)
        except asyncio.CancelledError:
            pass

    async def _event_gen():
        task = asyncio.create_task(run_in_threadpool(_run_job))
        watcher = asyncio.create_task(_watch_disconnect())
        try:
            while True:
                if request is not None and await request.is_disconnected():
                    cancel_event.set()
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=0.2)
                except asyncio.TimeoutError:
                    continue
                if item is None:
                    break
                yield item
        except (asyncio.CancelledError, GeneratorExit):
            cancel_event.set()
            raise
        finally:
            cancel_event.set()
            watcher.cancel()
            try:
                await watcher
            except asyncio.CancelledError:
                pass
            await task

    return StreamingResponse(
        _event_gen(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.post("/api/render")
async def render_handwriting(
    file: Optional[UploadFile] = File(None, description="Foto kertas (opsional jika paper_id diisi)"),
    paper_id: Optional[str] = Form(None, description="ID kertas dari /api/detect-paper"),
    text: str = Form("", description="Teks yang akan ditulis"),
    style_name: str = Form("casual"),
    ink_color: str = Form("#141450"),
    ink_weight: str = Form("normal"),
    seed: Optional[int] = Form(None),
    paper_mode: str = Form("auto"),
    start_line: Optional[int] = Form(None),
    output_filename: Optional[str] = Form(None),
    chaos: float = Form(1.0),
    formats: Optional[str] = Form(None),
    paper_filter: str = Form("none"),
    filter_opacity: float = Form(1.0),
    filter_contrast: float = Form(0.0),
    filter_brightness: float = Form(0.0),
    filter_shadows: float = Form(0.0),
    filter_saturation: float = Form(0.0),
    watermark: str = Form("false"),
    crop_paper: str = Form("true"),
    table_border: str = Form("grid"),
    cont_indent: float = Form(0.0),
    fatigue: str = Form("false"),
    page_index: int = Form(0),
    rand_caps_rate: float = Form(0.0),
    rand_caps_letters: str = Form(""),
    variant_prob: float = Form(0.0),
    font_scale: float = Form(1.0),
    line_flow: float = Form(0.5),
    tipex_strokes: str = Form("[]"),
    embed_images: str = Form("[]"),
):
    """Export full-resolution ke folder output/ (JPG + PNG + PDF, opsional ZIP)."""
    kwargs = await _prepare_single_kwargs(
        file=file,
        paper_id=paper_id,
        text=text,
        style_name=style_name,
        ink_color=ink_color,
        ink_weight=ink_weight,
        seed=seed,
        paper_mode=paper_mode,
        start_line=start_line,
        output_filename=output_filename,
        chaos=chaos,
        formats=formats,
        paper_filter=paper_filter,
        filter_opacity=filter_opacity,
        filter_contrast=filter_contrast,
        filter_brightness=filter_brightness,
        filter_shadows=filter_shadows,
        filter_saturation=filter_saturation,
        watermark=watermark,
        crop_paper=crop_paper,
        table_border=table_border,
        cont_indent=cont_indent,
        fatigue=fatigue,
        page_index=page_index,
        rand_caps_rate=rand_caps_rate,
        rand_caps_letters=rand_caps_letters,
        variant_prob=variant_prob,
        font_scale=font_scale,
        line_flow=line_flow,
        tipex_strokes=tipex_strokes,
        embed_images=embed_images,
    )

    try:
        result = await run_in_threadpool(pipeline.run, **kwargs)
        return JSONResponse(content=_format_single_result(result))
    except NotAPaperError as e:
        return JSONResponse(
            status_code=422,
            content={"detail": str(e), "code": "NOT_A_PAPER"},
        )
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        logger.exception("Terjadi kesalahan saat mengekspor hasil tunggal")
        raise HTTPException(500, "Terjadi kesalahan saat mengekspor hasil.")


@app.post("/api/render-stream")
async def render_handwriting_stream(
    request: Request,
    file: Optional[UploadFile] = File(None),
    paper_id: Optional[str] = Form(None),
    text: str = Form(""),
    style_name: str = Form("casual"),
    ink_color: str = Form("#141450"),
    ink_weight: str = Form("normal"),
    seed: Optional[int] = Form(None),
    paper_mode: str = Form("auto"),
    start_line: Optional[int] = Form(None),
    output_filename: Optional[str] = Form(None),
    chaos: float = Form(1.0),
    formats: Optional[str] = Form(None),
    paper_filter: str = Form("none"),
    filter_opacity: float = Form(1.0),
    filter_contrast: float = Form(0.0),
    filter_brightness: float = Form(0.0),
    filter_shadows: float = Form(0.0),
    filter_saturation: float = Form(0.0),
    watermark: str = Form("false"),
    crop_paper: str = Form("true"),
    table_border: str = Form("grid"),
    cont_indent: float = Form(0.0),
    fatigue: str = Form("false"),
    page_index: int = Form(0),
    rand_caps_rate: float = Form(0.0),
    rand_caps_letters: str = Form(""),
    variant_prob: float = Form(0.0),
    font_scale: float = Form(1.0),
    line_flow: float = Form(0.5),
    tipex_strokes: str = Form("[]"),
    embed_images: str = Form("[]"),
):
    """Export tunggal dengan stream progres NDJSON realtime."""
    kwargs = await _prepare_single_kwargs(
        file=file,
        paper_id=paper_id,
        text=text,
        style_name=style_name,
        ink_color=ink_color,
        ink_weight=ink_weight,
        seed=seed,
        paper_mode=paper_mode,
        start_line=start_line,
        output_filename=output_filename,
        chaos=chaos,
        formats=formats,
        paper_filter=paper_filter,
        filter_opacity=filter_opacity,
        filter_contrast=filter_contrast,
        filter_brightness=filter_brightness,
        filter_shadows=filter_shadows,
        filter_saturation=filter_saturation,
        watermark=watermark,
        crop_paper=crop_paper,
        table_border=table_border,
        cont_indent=cont_indent,
        fatigue=fatigue,
        page_index=page_index,
        rand_caps_rate=rand_caps_rate,
        rand_caps_letters=rand_caps_letters,
        variant_prob=variant_prob,
        font_scale=font_scale,
        line_flow=line_flow,
        tipex_strokes=tipex_strokes,
        embed_images=embed_images,
    )
    return _stream_ndjson_export(
        lambda cb: _format_single_result(pipeline.run(progress_cb=cb, **kwargs)),
        request=request,
    )


@app.post("/api/render-batch")
async def render_batch_endpoint(request: Request):
    """Export banyak halaman kertas berurutan (1 kotak = 1 halaman PDF, atau ZIP)."""
    kwargs = await _prepare_batch_kwargs(request)
    try:
        batch_res = await run_in_threadpool(pipeline.run_batch, **kwargs)
        return JSONResponse(content=_format_batch_result(batch_res))
    except NotAPaperError as e:
        return JSONResponse(status_code=422, content={"detail": str(e), "code": "NOT_A_PAPER"})
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        logger.exception("Terjadi kesalahan saat mengekspor kumpulan halaman")
        raise HTTPException(500, "Terjadi kesalahan saat mengekspor kumpulan halaman.")


@app.post("/api/render-batch-stream")
async def render_batch_stream_endpoint(request: Request):
    """Export batch banyak halaman dengan stream progres NDJSON realtime."""
    kwargs = await _prepare_batch_kwargs(request)
    return _stream_ndjson_export(
        lambda cb: _format_batch_result(pipeline.run_batch(progress_cb=cb, **kwargs)),
        request=request,
    )


@app.get("/api/output/{filename}")
async def download_output(filename: str):
    if not filename or "\x00" in filename:
        raise HTTPException(404, "File tidak ditemukan.")
    try:
        file_path = (OUTPUT_DIR / filename).resolve()
    except (ValueError, OSError):
        raise HTTPException(404, "Nama file tidak valid.")
    if file_path.parent != OUTPUT_DIR.resolve() or not file_path.is_file():
        raise HTTPException(404, f"File '{filename}' tidak ditemukan di output/.")
    ext = file_path.suffix.lower()
    if ext == ".png":
        media_type = "image/png"
    elif ext == ".pdf":
        media_type = "application/pdf"
    elif ext == ".zip":
        media_type = "application/zip"
    else:
        media_type = "image/jpeg"
    return FileResponse(str(file_path), media_type=media_type, filename=filename)


@app.get("/api/output")
async def list_outputs():
    files = []
    for f in sorted(OUTPUT_DIR.iterdir(), reverse=True):
        if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".pdf", ".zip") and not f.name.startswith("."):
            files.append({
                "filename": f.name,
                "url": f"/output/{f.name}",
                "size_kb": round(f.stat().st_size / 1024, 1),
            })
    return {"files": files, "total": len(files)}
