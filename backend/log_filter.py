"""
log_filter.py
-------------
Custom logging filter untuk Uvicorn agar pesan URL startup di terminal
menampilkan hostname localhost yang aktif & dinamis + panduan CTRL+C yang jelas.
"""
import logging


class LocalhostLogFilter(logging.Filter):
    def __init__(self, display_host: str = "localhost", port: int = 8000):
        super().__init__()
        self.display_host = display_host
        self.port = port

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
        except Exception:
            return True

        if "Uvicorn running on" in msg:
            target_url = f"http://{self.display_host}:{self.port}"
            record.msg = (
                f"Server berjalan di {target_url} "
                f"(Klik terminal & tekan CTRL+C untuk berhenti)"
            )
            record.args = ()
        return True

