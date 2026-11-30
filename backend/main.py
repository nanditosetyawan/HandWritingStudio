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

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from typing import Optional

import pipeline
from paper_detector import NotAPaperError
from style_manager import list_styles_meta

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
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
    clamped_chaos = max(0.25, min(1.0, float(chaos)))
    try:
        style = pipeline.load_style(style_name)
    except FileNotFoundError:
        style = pipeline.load_style("casual")
    seed, wildness = pipeline.pick_filtered_seed(style, chaos=clamped_chaos)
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
):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(400, "File harus berupa gambar (JPG/PNG).")

    image_bytes = await file.read()
    if len(image_bytes) == 0:
        raise HTTPException(400, "File gambar kosong.")

    try:
        result = pipeline.detect_only(image_bytes, paper_mode=mode, start_line=start_line)
        return JSONResponse(content=result)
    except NotAPaperError as e:
        return JSONResponse(
            status_code=422,
            content={"detail": str(e), "code": "NOT_A_PAPER"},
        )
    except Exception as e:
        raise HTTPException(500, f"Gagal deteksi kertas: {str(e)}")


@app.post("/api/render-live")
async def render_live_endpoint(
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
):
    """Render live cepat saat user mengetik (tanpa re-upload / tulis disk)."""
    if ink_weight not in ("thin", "normal", "bold"):
        raise HTTPException(400, "ink_weight harus 'thin', 'normal', atau 'bold'.")
    if paper_filter not in pipeline.VALID_FILTERS:
        raise HTTPException(400, "Preset filter tidak valid.")
    try:
        pipeline._hex_to_rgb(ink_color)
    except Exception:
        raise HTTPException(400, "Format warna tinta tidak valid.")

    clamped_chaos = pipeline._safe_unit(chaos, 0.25, 1.0, 1.0)
    clamped_opacity = pipeline._safe_unit(filter_opacity, 0.0, 1.0, 1.0)
    clamped_contrast = pipeline._safe_unit(filter_contrast, -1.0, 1.0, 0.0)
    clamped_brightness = pipeline._safe_unit(filter_brightness, -1.0, 1.0, 0.0)
    clamped_shadows = pipeline._safe_unit(filter_shadows, -1.0, 1.0, 0.0)
    clamped_saturation = pipeline._safe_unit(filter_saturation, -1.0, 1.0, 0.0)

    try:
        result = pipeline.render_live(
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
        )
        return JSONResponse(content=result)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        raise HTTPException(500, "Terjadi kesalahan saat merender pratinjau.")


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
):
    """Export full-resolution ke folder output/ (JPG + PNG + PDF, opsional ZIP)."""
    if ink_weight not in ("thin", "normal", "bold"):
        raise HTTPException(400, "ink_weight harus 'thin', 'normal', atau 'bold'.")
    if paper_filter not in pipeline.VALID_FILTERS:
        raise HTTPException(400, "Preset filter tidak valid.")
    image_bytes = None
    if file is not None:
        if not file.content_type or not file.content_type.startswith("image/"):
            raise HTTPException(400, "File harus berupa gambar (JPG/PNG).")
        image_bytes = await file.read()
        if len(image_bytes) == 0:
            image_bytes = None

    if image_bytes is None and not paper_id:
        raise HTTPException(400, "File gambar atau paper_id wajib diisi.")

    try:
        pipeline._hex_to_rgb(ink_color)
    except Exception:
        raise HTTPException(400, "Format warna tinta tidak valid.")

    clamped_chaos = pipeline._safe_unit(chaos, 0.25, 1.0, 1.0)
    clamped_opacity = pipeline._safe_unit(filter_opacity, 0.0, 1.0, 1.0)
    clamped_contrast = pipeline._safe_unit(filter_contrast, -1.0, 1.0, 0.0)
    clamped_brightness = pipeline._safe_unit(filter_brightness, -1.0, 1.0, 0.0)
    clamped_shadows = pipeline._safe_unit(filter_shadows, -1.0, 1.0, 0.0)
    clamped_saturation = pipeline._safe_unit(filter_saturation, -1.0, 1.0, 0.0)
    selected_formats = []
    if formats:
        seen = set()
        for raw_fmt in formats.split(","):
            fmt = raw_fmt.strip().lower()
            if fmt in ("png", "jpg", "pdf") and fmt not in seen:
                seen.add(fmt)
                selected_formats.append(fmt)

    try:
        result = pipeline.run(
            image_bytes=image_bytes,
            text=text,
            style_name=style_name,
            ink_color_hex=ink_color,
            seed=seed,
            paper_mode=paper_mode,
            output_filename=output_filename,
            paper_id=paper_id,
            start_line=start_line,
            ink_weight=ink_weight,
            chaos=clamped_chaos,
            zip_formats=selected_formats if len(selected_formats) >= 2 else None,
            paper_filter=paper_filter,
            filter_opacity=clamped_opacity,
            filter_contrast=clamped_contrast,
            filter_brightness=clamped_brightness,
            filter_shadows=clamped_shadows,
            filter_saturation=clamped_saturation,
        )
        fname_jpg = Path(result["output_path"]).name
        fname_png = Path(result["output_png_path"]).name
        fname_pdf = Path(result["output_pdf_path"]).name
        result["download_jpg"] = f"/api/output/{fname_jpg}"
        result["download_png"] = f"/api/output/{fname_png}"
        result["download_pdf"] = f"/api/output/{fname_pdf}"
        if result.get("output_zip_path"):
            fname_zip = Path(result["output_zip_path"]).name
            result["download_zip"] = f"/api/output/{fname_zip}"
        return JSONResponse(content=result)

    except FileNotFoundError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except Exception:
        raise HTTPException(500, "Terjadi kesalahan saat mengekspor hasil.")


@app.get("/api/output/{filename}")
async def download_output(filename: str):
    file_path = (OUTPUT_DIR / filename).resolve()
    if file_path.parent != OUTPUT_DIR.resolve() or not file_path.exists():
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
