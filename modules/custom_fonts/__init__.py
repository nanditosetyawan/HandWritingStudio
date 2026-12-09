"""Modul Custom Handwriting Font Generator (Localhost + Draw Your Font CLI)."""

from .routes import router as custom_fonts_router
from .service import init_custom_fonts_module

__all__ = ["custom_fonts_router", "init_custom_fonts_module"]

