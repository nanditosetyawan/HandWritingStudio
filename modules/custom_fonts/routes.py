"""FastAPI router untuk modul Custom Handwriting Font Generator."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from starlette.concurrency import run_in_threadpool

from .config import MAX_UPLOAD_BYTES
from .engine import EngineError
from .service import (
    clear_job_variant_slot,
    create_upload_job,
    delete_saved_font,
    get_engine_status,
    get_job_review,
    get_job_status,
    get_job_variant_review,
    get_saved_font,
    list_saved_fonts,
    merge_job_blobs,
    merge_job_variant_blobs,
    remerge_job_blobs,
    remerge_job_variant_blobs,
    rename_saved_font,
    resolve_font_asset,
    resolve_job_contact_path,
    resolve_job_crop_path,
    resolve_job_variant_contact_path,
    resolve_job_variant_crop_path,
    start_build_job,
    update_job_labels,
    update_job_variant_labels,
    upload_job_variant_photo,
)

router = APIRouter(prefix="/api/custom-fonts", tags=["custom-fonts"])


class LabelItemPayload(BaseModel):
    blob_id: int
    label: str = ""
    ignored: bool = False


class UpdateLabelsRequest(BaseModel):
    items: List[LabelItemPayload] = Field(default_factory=list)
    auto_shift: bool = False
    reset_order: bool = False
    font_name: Optional[str] = None


class MergeBlobsRequest(BaseModel):
    target_blob_id: int
    source_blob_id: int
    auto_shift: bool = True


class RemergeLevelRequest(BaseModel):
    merge_level: str = "normal"
    auto_shift: bool = True


class BuildFontRequest(BaseModel):
    font_name: Optional[str] = None
    smooth: int = Field(default=1, ge=0, le=2)
    weight: int = Field(default=0, ge=-2, le=2)


class RenameFontRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)


async def _read_bounded_photo(upload: UploadFile) -> bytes:
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(512 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            mb = MAX_UPLOAD_BYTES // (1024 * 1024)
            raise HTTPException(
                413,
                f"Ukuran foto terlalu besar (maksimal {mb} MB). Pilih foto yang lebih kecil.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.get("/health")
async def custom_font_engine_health():
    return get_engine_status()


@router.post("/jobs")
async def upload_custom_font_job(
    photo: UploadFile = File(...),
    charset_mode: str = Form("basic_latin"),
    font_name: str = Form("Tulisan Tanganku"),
):
    photo_bytes = await _read_bounded_photo(photo)
    try:
        result = create_upload_job(
            photo_bytes=photo_bytes,
            charset_mode=charset_mode,
            font_name=font_name,
        )
        return JSONResponse(status_code=202, content=result)
    except EngineError as exc:
        raise HTTPException(503, exc.user_message)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.get("/jobs/{job_id}")
async def get_custom_font_job_status(job_id: str):
    data = get_job_status(job_id)
    if not data:
        raise HTTPException(404, "Job pembuatan font tidak ditemukan.")
    return data


@router.get("/jobs/{job_id}/review")
async def get_custom_font_job_review(job_id: str):
    data = get_job_review(job_id)
    if not data:
        raise HTTPException(404, "Data review job tidak ditemukan.")
    return data


@router.get("/jobs/{job_id}/contact")
async def get_custom_font_contact_sheet(job_id: str):
    try:
        fp = resolve_job_contact_path(job_id)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Contact sheet tidak ditemukan.")
    return FileResponse(str(fp), media_type="image/png", headers={"Cache-Control": "no-store"})


@router.get("/jobs/{job_id}/crops/{blob_id}")
async def get_custom_font_crop(job_id: str, blob_id: int):
    try:
        fp = resolve_job_crop_path(job_id, blob_id)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Crop karakter tidak ditemukan.")
    return FileResponse(str(fp), media_type="image/png", headers={"Cache-Control": "no-store"})


@router.put("/jobs/{job_id}/labels")
async def put_custom_font_labels(job_id: str, body: UpdateLabelsRequest):
    try:
        items = [it.model_dump() for it in body.items]
        return update_job_labels(
            job_id=job_id,
            updates=items,
            auto_shift=body.auto_shift,
            reset_order=body.reset_order,
            font_name=body.font_name,
        )
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/jobs/{job_id}/merge")
async def post_merge_job_blobs(job_id: str, body: MergeBlobsRequest):
    try:
        return merge_job_blobs(
            job_id=job_id,
            target_blob_id=body.target_blob_id,
            source_blob_id=body.source_blob_id,
            auto_shift=body.auto_shift,
        )
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/jobs/{job_id}/remerge")
async def post_remerge_job_blobs(job_id: str, body: RemergeLevelRequest):
    try:
        return remerge_job_blobs(
            job_id=job_id,
            merge_level=body.merge_level,
            auto_shift=body.auto_shift,
        )
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.get("/jobs/{job_id}/variants/{case_type}")
async def get_custom_font_variant_review(job_id: str, case_type: str):
    try:
        return get_job_variant_review(job_id, case_type)
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/jobs/{job_id}/variants/{case_type}")
async def post_upload_variant_photo(job_id: str, case_type: str, photo: UploadFile = File(...)):
    photo_bytes = await _read_bounded_photo(photo)
    try:
        return await run_in_threadpool(upload_job_variant_photo, job_id, case_type, photo_bytes)
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except EngineError as exc:
        raise HTTPException(422 if exc.code == "NO_BLOBS_DETECTED" else 503, exc.user_message)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.put("/jobs/{job_id}/variants/{case_type}/labels")
async def put_custom_font_variant_labels(job_id: str, case_type: str, body: UpdateLabelsRequest):
    try:
        items = [it.model_dump() for it in body.items]
        return update_job_variant_labels(job_id=job_id, case_type=case_type, updates=items)
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/jobs/{job_id}/variants/{case_type}/merge")
async def post_merge_variant_blobs(job_id: str, case_type: str, body: MergeBlobsRequest):
    try:
        return merge_job_variant_blobs(
            job_id=job_id,
            case_type=case_type,
            target_blob_id=body.target_blob_id,
            source_blob_id=body.source_blob_id,
        )
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/jobs/{job_id}/variants/{case_type}/remerge")
async def post_remerge_variant_blobs(job_id: str, case_type: str, body: RemergeLevelRequest):
    try:
        return remerge_job_variant_blobs(
            job_id=job_id,
            case_type=case_type,
            merge_level=body.merge_level,
        )
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.delete("/jobs/{job_id}/variants/{case_type}")
async def delete_custom_font_variant_slot(job_id: str, case_type: str):
    try:
        return clear_job_variant_slot(job_id, case_type)
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.get("/jobs/{job_id}/variants/{case_type}/contact")
async def get_variant_contact_sheet(job_id: str, case_type: str):
    try:
        fp = resolve_job_variant_contact_path(job_id, case_type)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Contact sheet variasi tidak ditemukan.")
    return FileResponse(str(fp), media_type="image/png", headers={"Cache-Control": "no-store"})


@router.get("/jobs/{job_id}/variants/{case_type}/crops/{blob_id}")
async def get_variant_crop(job_id: str, case_type: str, blob_id: int):
    try:
        fp = resolve_job_variant_crop_path(job_id, case_type, blob_id)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Crop variasi tidak ditemukan.")
    return FileResponse(str(fp), media_type="image/png", headers={"Cache-Control": "no-store"})


@router.post("/jobs/{job_id}/build")
async def post_build_custom_font(job_id: str, body: Optional[BuildFontRequest] = None):
    req = body or BuildFontRequest()
    try:
        result = start_build_job(
            job_id=job_id,
            font_name=req.font_name,
            smooth=req.smooth,
            weight=req.weight,
        )
        return JSONResponse(status_code=202, content=result)
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc))
    except EngineError as exc:
        raise HTTPException(503, exc.user_message)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.get("")
async def get_custom_fonts_list():
    fonts = list_saved_fonts()
    return {"fonts": fonts, "total": len(fonts)}


@router.get("/{font_id}")
async def get_custom_font_detail(font_id: str):
    item = get_saved_font(font_id)
    if not item:
        raise HTTPException(404, "Font tidak ditemukan.")
    return item


@router.patch("/{font_id}")
async def patch_custom_font_name(font_id: str, body: RenameFontRequest):
    item = rename_saved_font(font_id, body.name)
    if not item:
        raise HTTPException(404, "Font tidak ditemukan.")
    return item


@router.get("/{font_id}/file/{fmt}")
async def get_custom_font_binary(font_id: str, fmt: str):
    norm_fmt = (fmt or "").strip().lower()
    if norm_fmt not in ("ttf", "woff", "woff2"):
        raise HTTPException(400, "Format font harus ttf, woff, atau woff2.")
    try:
        fp, media_type, dl_name = resolve_font_asset(font_id, norm_fmt)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "File font tidak ditemukan.")
    headers = {"Cache-Control": "public, max-age=3600"}
    if norm_fmt == "ttf":
        return FileResponse(str(fp), media_type=media_type, filename=dl_name, headers=headers)
    return FileResponse(str(fp), media_type=media_type, headers=headers)


@router.get("/{font_id}/preview")
async def get_custom_font_preview(font_id: str):
    try:
        fp, media_type, _ = resolve_font_asset(font_id, "preview")
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Preview font tidak ditemukan.")
    return FileResponse(str(fp), media_type=media_type, headers={"Cache-Control": "no-store"})


@router.get("/{font_id}/glyphs")
async def get_custom_font_glyph_sheet(font_id: str):
    try:
        fp, media_type, _ = resolve_font_asset(font_id, "glyphs")
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "Glyph sheet font tidak ditemukan.")
    return FileResponse(str(fp), media_type=media_type, headers={"Cache-Control": "no-store"})


@router.delete("/{font_id}")
async def delete_custom_font_item(font_id: str):
    deleted = delete_saved_font(font_id)
    if not deleted:
        raise HTTPException(404, "Font tidak ditemukan.")
    return {"deleted": True, "font": deleted}

