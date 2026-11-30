"""
paper_detector.py  (v3 — UVDoc Windows Fix + Cached Model + Smart Fallback)
---------------------------------------------------------------------------
Tahap 1: Pelurusan & Crop Kertas

Perbaikan utama v3:
  1. Memperbaiki bug Windows pada docuwarp/unwarp.py:
     docuwarp mengirim np.array(original_size) sebagai int32 di Windows,
     sedangkan bilinear_unwarping.onnx mewajibkan int64.
     Kita memanggil session ONNX docuwarp secara langsung dengan dtype=np.int64.
  2. Cache singleton model UVDoc agar tidak di-load ulang tiap request
     (mendukung live typing yang cepat).
  3. Fallback OpenCV 3-lapis (approxPolyDP -> convex hull -> minAreaRect).
"""

from __future__ import annotations
import io
import cv2
import numpy as np
from dataclasses import dataclass
from typing import Optional
import base64
import logging
from PIL import Image as PILImage

logger = logging.getLogger(__name__)

MAX_IMAGE_PIXELS_GUARD = 45_000_000  # tolak image decompression bomb sebelum cv2.imdecode

_UVDOC_MODEL = None
_UVDOC_FAILED = False


class NotAPaperError(ValueError):
    """Dilempar ketika gambar yang diunggah tidak terdeteksi sebagai lembaran kertas."""


@dataclass
class PaperDetectionResult:
    warped: np.ndarray            # gambar kertas sudah diluruskan / di-crop
    original: np.ndarray          # gambar asli (setelah resize)
    corners: Optional[np.ndarray] # 4 titik sudut (jika terdeteksi)
    confidence: float             # 0.0 – 1.0
    preview_b64: str              # gambar anotasi (base64 PNG)
    method: str                   # "uvdoc" | "contour" | "hull" | "minarearect" | "fullframe"


# ─── UVDoc / docuwarp (Cached + Windows int64 Fix) ───────────────────────────

def _get_uvdoc():
    global _UVDOC_MODEL, _UVDOC_FAILED
    if _UVDOC_FAILED:
        return None
    if _UVDOC_MODEL is None:
        try:
            from docuwarp.unwarp import Unwarp
            _UVDOC_MODEL = Unwarp()
        except Exception as e:
            logger.warning("Gagal memuat docuwarp UVDoc: %s", e)
            _UVDOC_FAILED = True
            return None
    return _UVDOC_MODEL


def _is_fullframe_paper_edges(img_bgr: np.ndarray) -> bool:
    """Cek apakah keempat tepi bingkai sudah terisi penuh bidang kertas (foto lurus pas)."""
    h, w = img_bgr.shape[:2]
    s = min(240.0 / max(h, w), 1.0)
    small = cv2.resize(
        img_bgr,
        (max(16, int(round(w * s))), max(16, int(round(h * s)))),
        interpolation=cv2.INTER_AREA,
    )
    sh, sw = small.shape[:2]
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    mask = ((hsv[:, :, 2] >= 75) & (hsv[:, :, 1] <= 95)).astype(np.float32)
    b = max(int(min(sh, sw) * 0.03), 3)
    top_r = float(mask[:b, :].mean())
    bot_r = float(mask[-b:, :].mean())
    left_r = float(mask[:, :b].mean())
    right_r = float(mask[:, -b:].mean())
    tot_r = float(mask.mean())
    return tot_r >= 0.90 and min(top_r, bot_r, left_r, right_r) >= 0.82


def _try_uvdoc_smart(img_bgr: np.ndarray) -> tuple[Optional[np.ndarray], str]:
    """
    Luruskan gambar HD memakai model ONNX UVDoc. Jika seluruh tepi foto sudah
    terisi kertas lurus/datar (tanpa lengkungan/kemiringan berarti), lewati
    warp agar kertas lurus pas tidak terpotong atau ter-zoom paksa.
    """
    unwarp = _get_uvdoc()
    if unwarp is None:
        return None, "failed"
    try:
        from PIL import Image as PILImage

        h, w = img_bgr.shape[:2]
        img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
        pil_img = PILImage.fromarray(img_rgb)

        # Hanya resize input jaringan (488x712) tanpa memboroskan memori float32 full-res
        resized_img = pil_img.resize(unwarp.image_size, PILImage.BILINEAR)
        resized_arr = np.expand_dims(
            np.array(resized_img, dtype=np.float32).transpose(2, 0, 1) / 255.0,
            0,
        )
        points, _ = unwarp.session.run(
            None, {"input": resized_arr.astype(np.float16)}
        )

        # Upsample grid 45x31 memakai koordinat align_corners=True persis seperti PyTorch grid_sample
        gx_small = points[0, 0].astype(np.float32)
        gy_small = points[0, 1].astype(np.float32)

        if _is_fullframe_paper_edges(img_bgr) and gx_small.shape[0] > 10 and gx_small.shape[1] > 10:
            row_bend = float(np.ptp(gy_small[4:-4, 4:-4], axis=1).mean())
            col_bend = float(np.ptp(gx_small[4:-4, 4:-4], axis=0).mean())
            if row_bend < 0.06 and col_bend < 0.08:
                return img_bgr.copy(), "fullframe"

        gh, gw = gx_small.shape
        ux, uy = np.meshgrid(
            np.linspace(0.0, gw - 1, w, dtype=np.float32),
            np.linspace(0.0, gh - 1, h, dtype=np.float32),
        )
        gx = cv2.remap(gx_small, ux, uy, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        gy = cv2.remap(gy_small, ux, uy, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

        map_x = (gx + 1.0) * 0.5 * (w - 1)
        map_y = (gy + 1.0) * 0.5 * (h - 1)
        warped = cv2.remap(
            img_bgr,
            map_x,
            map_y,
            interpolation=cv2.INTER_LANCZOS4,
            borderMode=cv2.BORDER_REPLICATE,
        )
        return warped, "uvdoc"
    except Exception as e:
        logger.warning("UVDoc inference gagal, fallback ke OpenCV: %s", e)
        return None, "failed"


def _try_uvdoc(img_bgr: np.ndarray) -> Optional[np.ndarray]:
    warped, _ = _try_uvdoc_smart(img_bgr)
    return warped


# ─── OpenCV Fallback ─────────────────────────────────────────────────────────

def order_points(pts: np.ndarray) -> np.ndarray:
    rect = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect


def perspective_warp(img: np.ndarray, pts: np.ndarray) -> np.ndarray:
    rect = order_points(pts)
    tl, tr, br, bl = rect
    max_w = max(int(np.linalg.norm(br - bl)), int(np.linalg.norm(tr - tl)))
    max_h = max(int(np.linalg.norm(tr - br)), int(np.linalg.norm(tl - bl)))
    dst = np.array([[0, 0], [max_w - 1, 0], [max_w - 1, max_h - 1], [0, max_h - 1]], dtype=np.float32)
    M = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(img, M, (max_w, max_h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)


def _build_edge_map(gray: np.ndarray) -> np.ndarray:
    blur = cv2.bilateralFilter(gray, 9, 80, 80)
    canny = cv2.Canny(blur, 20, 90)
    at = cv2.adaptiveThreshold(
        blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 21, 8
    )
    combined = cv2.bitwise_or(canny, at)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    return cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel, iterations=2)


def _extract_4_corners(pts: np.ndarray) -> Optional[np.ndarray]:
    if len(pts) < 4:
        return None
    cx, cy = pts.mean(axis=0)
    quadrants = {0: None, 1: None, 2: None, 3: None}
    for p in pts:
        q = (0 if p[0] < cx else 1) + (0 if p[1] < cy else 2)
        if quadrants[q] is None or np.linalg.norm(p - [cx, cy]) > np.linalg.norm(quadrants[q] - [cx, cy]):
            quadrants[q] = p
    corners = [quadrants[i] for i in range(4) if quadrants[i] is not None]
    if len(corners) < 4:
        return None
    return np.array(corners, dtype=np.float32)


def _find_paper_contour(gray: np.ndarray, img: np.ndarray):
    edges = _build_edge_map(gray)
    total_area = img.shape[0] * img.shape[1]
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    contours = sorted(contours, key=cv2.contourArea, reverse=True)

    for cnt in contours[:15]:
        area = cv2.contourArea(cnt)
        if area < total_area * 0.08:
            continue
        peri = cv2.arcLength(cnt, True)
        for eps_factor in [0.02, 0.03, 0.04, 0.05]:
            approx = cv2.approxPolyDP(cnt, eps_factor * peri, True)
            if len(approx) == 4:
                corners = approx.reshape(4, 2).astype(np.float32)
                conf = min(area / total_area * 1.5, 1.0)
                return corners, conf, "contour"

    for cnt in contours[:5]:
        area = cv2.contourArea(cnt)
        if area < total_area * 0.08:
            continue
        hull = cv2.convexHull(cnt)
        peri = cv2.arcLength(hull, True)
        for eps_factor in [0.03, 0.05, 0.08]:
            approx = cv2.approxPolyDP(hull, eps_factor * peri, True)
            if 4 <= len(approx) <= 8:
                pts = approx.reshape(-1, 2).astype(np.float32)
                corners = _extract_4_corners(pts)
                if corners is not None:
                    conf = min(area / total_area * 1.3, 1.0)
                    return corners, conf, "hull"

    for cnt in contours[:3]:
        area = cv2.contourArea(cnt)
        if area < total_area * 0.08:
            continue
        rect = cv2.minAreaRect(cnt)
        box = cv2.boxPoints(rect).astype(np.float32)
        conf = min(area / total_area * 1.0, 0.65)
        return box, conf, "minarearect"

    return None, 0.0, "failed"


def _annotate(img: np.ndarray, corners: Optional[np.ndarray],
              confidence: float, method: str) -> str:
    h, w = img.shape[:2]
    vis_scale = min(1500.0 / max(h, w), 1.0)
    if vis_scale < 1.0:
        vis = cv2.resize(
            img,
            (max(1, int(round(w * vis_scale))), max(1, int(round(h * vis_scale)))),
            interpolation=cv2.INTER_AREA,
        )
    else:
        vis = img.copy()

    color_map = {
        "uvdoc": (0, 180, 100),
        "contour": (0, 220, 0),
        "hull": (0, 190, 200),
        "minarearect": (200, 140, 0),
        "fullframe": (150, 150, 150),
    }
    color = color_map.get(method, (0, 220, 0))
    if corners is not None:
        pts = (corners * vis_scale).astype(np.int32).reshape((-1, 1, 2))
        cv2.polylines(vis, [pts], True, color, 3)
        for p in (corners * vis_scale):
            cv2.circle(vis, tuple(p.astype(int)), 8, (0, 100, 255), -1)
    label = f"{method.upper()} | Conf: {confidence:.0%}"
    cv2.putText(vis, label, (14, 38), cv2.FONT_HERSHEY_SIMPLEX, 0.9, color, 2)
    _, buf = cv2.imencode(".png", vis)
    return base64.b64encode(buf).decode()


# ─── Entry Point ─────────────────────────────────────────────────────────────

MAX_PAPER_DIM = 2600


def _validate_is_paper(warped_bgr: np.ndarray, method: str) -> None:
    """
    Validasi cepat apakah gambar hasil deteksi benar-benar lembaran kertas
    (putih/krem/bergaris/blanko) dan bukan ikon aplikasi, foto pemandangan/objek,
    atau gambar gelap/penuh warna pekat.
    """
    h, w = warped_bgr.shape[:2]
    if h < 32 or w < 32:
        raise NotAPaperError("Resolusi gambar terlalu kecil untuk diproses sebagai kertas.")

    s = min(240.0 / max(h, w), 1.0)
    small = cv2.resize(
        warped_bgr,
        (max(1, int(round(w * s))), max(1, int(round(h * s)))),
        interpolation=cv2.INTER_AREA,
    )
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    sat = hsv[:, :, 1]
    val = hsv[:, :, 2]

    paper_ratio = float(np.mean((val >= 80) & (sat <= 95)))
    high_sat_ratio = float(np.mean(sat > 115))
    med_sat = float(np.median(sat))
    med_val = float(np.median(val))

    min_paper_ratio = 0.65 if method == "fullframe" else 0.55
    if (
        high_sat_ratio > 0.22
        or med_sat > 72.0
        or med_val < 85.0
        or paper_ratio < min_paper_ratio
    ):
        raise NotAPaperError(
            "Gambar yang diunggah terdeteksi bukan lembaran kertas "
            "(warna terlalu pekat, gelap, atau bukan bidang kertas)."
        )


def _guard_image_header(image_bytes: bytes) -> None:
    """Periksa dimensi header gambar via Pillow tanpa mendecode seluruh piksel ke RAM."""
    prev_limit = PILImage.MAX_IMAGE_PIXELS
    PILImage.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS_GUARD
    try:
        with PILImage.open(io.BytesIO(image_bytes)) as im:
            w, h = im.size
            if w <= 0 or h <= 0 or (w * h) > MAX_IMAGE_PIXELS_GUARD:
                raise ValueError("Dimensi gambar melebihi batas aman (maks 45 megapiksel).")
    except PILImage.DecompressionBombError as e:
        raise ValueError("Resolusi gambar terlalu besar (berpotensi image bomb).") from e
    except ValueError:
        raise
    except Exception as e:
        raise ValueError("File gambar rusak atau format tidak dikenali.") from e
    finally:
        PILImage.MAX_IMAGE_PIXELS = prev_limit


def detect_paper(
    image_bytes: bytes,
    use_uvdoc: bool = True,
    crop_paper: bool = True,
) -> PaperDetectionResult:
    """Deteksi & luruskan kertas dari bytes gambar dengan menjaga ketajaman HD (hingga 2600px)."""
    _guard_image_header(image_bytes)
    nparr = np.frombuffer(image_bytes, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("File gambar tidak bisa didekode.")

    h, w = img.shape[:2]
    scale = min(MAX_PAPER_DIM / max(h, w), 1.0)
    if scale < 1.0:
        img = cv2.resize(
            img,
            (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
            interpolation=cv2.INTER_AREA,
        )

    if not crop_paper:
        warped = img.copy()
        _validate_is_paper(warped, "fullframe")
        preview = _annotate(warped, None, 1.0, "fullframe")
        return PaperDetectionResult(
            warped=warped,
            original=img,
            corners=None,
            confidence=1.0,
            preview_b64=preview,
            method="fullframe",
        )

    if use_uvdoc:
        warped_bgr, uv_method = _try_uvdoc_smart(img)
        if warped_bgr is not None:
            _validate_is_paper(warped_bgr, uv_method)
            preview = _annotate(warped_bgr, None, 1.0, uv_method)
            return PaperDetectionResult(
                warped=warped_bgr,
                original=img,
                corners=None,
                confidence=1.0,
                preview_b64=preview,
                method=uv_method,
            )

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    corners, confidence, method = _find_paper_contour(gray, img)

    if corners is not None:
        warped = perspective_warp(img, corners)
    else:
        warped = img.copy()
        confidence = 0.0
        method = "fullframe"

    _validate_is_paper(warped, method)
    preview = _annotate(img, corners, confidence, method)
    return PaperDetectionResult(
        warped=warped,
        original=img,
        corners=corners,
        confidence=confidence,
        preview_b64=preview,
        method=method,
    )
