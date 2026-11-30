"""
watermark.py
------------
Modul mandiri untuk menambahkan layer watermark diagonal paling atas
pada setiap lembar gambar output saat proses ekspor.
Terpisah sepenuhnya dari engine tulisan tangan agar font & tata letak tidak terpengaruh.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Optional
from PIL import Image, ImageDraw, ImageFilter, ImageFont

WATERMARK_TEXT = "MADE BY GITHUB @nanditosetyawan"

_FONT_CANDIDATES = (
    Path(r"C:\Windows\Fonts\segoeui.ttf"),    # Segoe UI Regular + stroke tipis (~50% lebih tebal dari Semilight)
    Path(r"C:\Windows\Fonts\calibri.ttf"),
    Path(r"C:\Windows\Fonts\arial.ttf"),
    Path(r"C:\Windows\Fonts\segoeuisl.ttf"),
)


def _resolve_watermark_font_path() -> Optional[str]:
    for cand in _FONT_CANDIDATES:
        if cand.is_file():
            return str(cand)
    return None


@lru_cache(maxsize=16)
def _build_watermark_stamp(font_size: int, text: str) -> Image.Image:
    """
    Buat satu ubin watermark putih semi-tipis yang diputar 45° searah jarum jam
    (rotate 45° ke kanan), dengan bayangan mikro sangat halus agar tetap terbaca
    di atas kertas putih maupun area foto bernuansa gelap.
    """
    ss = 2
    hi_size = max(16, font_size * ss)
    font_path = _resolve_watermark_font_path()
    if font_path:
        font = ImageFont.truetype(font_path, size=hi_size)
    else:
        font = ImageFont.load_default()

    stroke_hi = max(1, hi_size // 34)
    probe = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    pdraw = ImageDraw.Draw(probe)
    bbox = pdraw.textbbox((0, 0), text, font=font, stroke_width=stroke_hi)
    tw = max(bbox[2] - bbox[0], 20)
    th = max(bbox[3] - bbox[1], 10)
    pad = max(16, hi_size // 2)

    canvas_w = tw + pad * 2
    canvas_h = th + pad * 2
    tx = pad - bbox[0]
    ty = pad - bbox[1]

    # Naikkan ketebalan (stroke_hi) dan kepekatan ~50% dibanding versi awal
    shadow = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.text(
        (tx + ss, ty + ss),
        text,
        font=font,
        fill=(78, 84, 94, 72),
        stroke_width=stroke_hi,
        stroke_fill=(78, 84, 94, 72),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=1.0))

    fg = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    fdraw = ImageDraw.Draw(fg)
    fdraw.text(
        (tx, ty),
        text,
        font=font,
        fill=(255, 255, 255, 250),
        stroke_width=stroke_hi,
        stroke_fill=(255, 255, 255, 250),
    )

    stamp_hi = Image.alpha_composite(shadow, fg)
    stamp = stamp_hi.resize((max(8, canvas_w // ss), max(8, canvas_h // ss)), Image.LANCZOS)

    # Pillow memakai sudut berlawanan jarum jam -> -45 putar 45° searah jarum jam (ke kanan)
    rotated = stamp.rotate(-45, expand=True, resample=Image.BICUBIC)
    crop_box = rotated.getbbox()
    return rotated.crop(crop_box) if crop_box else rotated


def apply_watermark(image: Image.Image, text: str = WATERMARK_TEXT) -> Image.Image:
    """Tempelkan layer watermark diagonal menyebar di posisi paling atas gambar RGB."""
    base = image.convert("RGBA")
    w, h = base.size
    if w <= 0 or h <= 0:
        return image.convert("RGB")

    min_dim = min(w, h)
    font_size = max(14, min(42, int(round(min_dim * 0.022))))
    stamp = _build_watermark_stamp(font_size, text)
    sw, sh = stamp.size

    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    step_x = max(int(round(sw * 1.38)), int(round(w * 0.30)), 140)
    step_y = max(int(round(sh * 1.42)), int(round(h * 0.22)), 140)

    row = 0
    y = -sh // 3
    while y < h + sh // 3:
        x_offset = (step_x // 2) if (row % 2 == 1) else 0
        x = -sw // 2 + x_offset
        while x < w + sw // 2:
            overlay.paste(stamp, (x, y), stamp)
            x += step_x
        y += step_y
        row += 1

    composited = Image.alpha_composite(base, overlay)
    return composited.convert("RGB")
