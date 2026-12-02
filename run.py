"""
run.py
------
Script untuk menjalankan HandWriting Studio (FastAPI backend + frontend).
Jalankan dari root project: python run.py
Opsi opsional: python run.py --port 8080 --host 0.0.0.0
"""
import argparse
import importlib.util
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path


_REQUIRED_MODULES = (
    ("uvicorn", "uvicorn"),
    ("fastapi", "fastapi"),
    ("multipart", "python-multipart"),
    ("cv2", "opencv-python"),
    ("numpy", "numpy"),
    ("onnxruntime", "onnxruntime"),
    ("docuwarp", "docuwarp"),
)


def _preflight_dependencies(env: dict, root_dir: Path) -> None:
    """
    Validasi dependensi inti sebelum menyalakan uvicorn agar error lingkungan
    langsung tertangkap rapi, termasuk kasus folder 'pil' huruf kecil di Windows.
    """
    missing: list[str] = []
    if importlib.util.find_spec("PIL") is None:
        if importlib.util.find_spec("pil") is not None:
            env["PYTHONCASEOK"] = "1"
        else:
            missing.append("Pillow")

    for mod_name, pkg_name in _REQUIRED_MODULES:
        if importlib.util.find_spec(mod_name) is None:
            missing.append(pkg_name)

    if missing:
        req_path = root_dir / "requirements.txt"
        print("=" * 58)
        print("  ⚠️  Dependensi Python belum lengkap!")
        print("=" * 58)
        print(f"  Python aktif : {sys.executable}")
        print(f"  Paket kurang : {', '.join(missing)}")
        print()
        print("  Jalankan perintah berikut untuk memperbaikinya:")
        print(f'  "{sys.executable}" -m pip install -r "{req_path}"')
        print("=" * 58)
        sys.exit(1)


def _is_port_open(host: str, port: int) -> bool:
    """Return True jika port sedang dipakai (tidak bebas)."""
    probe_host = "127.0.0.1" if host in ("0.0.0.0", "::", "localhost", "") else host
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.25)
        return s.connect_ex((probe_host, port)) == 0


def _find_open_port(host: str, preferred_port: int, strict: bool = False) -> tuple[int, bool]:
    """Cari port terbuka mulai dari preferred_port. Return (port, switched)."""
    if strict or not _is_port_open(host, preferred_port):
        return preferred_port, False
    for offset in range(1, 50):
        candidate = preferred_port + offset
        if not _is_port_open(host, candidate):
            return candidate, True
    return preferred_port, False


def _display_host(bind_host: str) -> str:
    if bind_host in ("0.0.0.0", "127.0.0.1", "::", "", "localhost"):
        return "localhost"
    return bind_host


def _wait_and_announce(bind_host: str, port: int, display_url: str, stop_event: threading.Event) -> None:
    """Tunggu server siap merespons /api/health lalu tampilkan URL localhost + panduan CTRL+C."""
    probe_host = "127.0.0.1" if bind_host in ("0.0.0.0", "::", "localhost", "") else bind_host
    health_url = f"http://{probe_host}:{port}/api/health"
    deadline = time.time() + 25.0

    while not stop_event.is_set() and time.time() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=0.6) as resp:
                if resp.status == 200:
                    # Beri jeda singkat agar log 'Application startup complete.' selesai cetak dulu
                    time.sleep(0.2)
                    if not stop_event.is_set():
                        print()
                        print("─" * 58)
                        print("  ✓ Server HandWriting Studio aktif!")
                        print(f"  ➜ Buka aplikasi : {display_url}")
                        print("    (Ctrl + Klik link di atas untuk langsung membuka di browser)")
                        print("  ⏻ Hentikan      : Klik terminal ini lalu tekan CTRL + C")
                        print("─" * 58)
                        print(flush=True)
                    return
        except Exception:
            time.sleep(0.15)


def _create_uvicorn_log_config(display_host: str, port: int) -> Path:
    """
    Buat config log sementara untuk uvicorn agar 'Uvicorn running on http://0.0.0.0:...'
    tidak membingungkan dan tetap menampilkan host localhost dinamis + CTRL+C.
    """
    from uvicorn.config import LOGGING_CONFIG
    import copy

    cfg = copy.deepcopy(LOGGING_CONFIG)
    cfg.setdefault("filters", {})
    cfg["filters"]["localhost_rewrite"] = {
        "()": "backend.log_filter.LocalhostLogFilter",
        "display_host": display_host,
        "port": port,
    }
    if "default" in cfg.get("handlers", {}):
        cfg["handlers"]["default"].setdefault("filters", []).append("localhost_rewrite")

    tmp = Path(tempfile.gettempdir()) / f"hw_uvicorn_log_{os.getpid()}.json"
    tmp.write_text(json.dumps(cfg), encoding="utf-8")
    return tmp


def main():
    parser = argparse.ArgumentParser(description="Jalankan HandWriting Studio Server")
    parser.add_argument("--host", default=os.getenv("HOST", "127.0.0.1"), help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT", "8000")), help="Port server (default: 8000)")
    parser.add_argument("--strict-port", action="store_true", help="Jangan pindah port otomatis jika port sudah terpakai")
    parser.add_argument("--no-reload", action="store_true", help="Matikan auto-reload file")
    args = parser.parse_args()

    root_dir = Path(__file__).parent
    env = os.environ.copy()
    _preflight_dependencies(env, root_dir)

    backend_dir = root_dir / "backend"
    fonts_dir = root_dir / "fonts"
    output_dir = root_dir / "output"
    output_dir.mkdir(exist_ok=True)

    port, switched = _find_open_port(args.host, args.port, strict=args.strict_port)
    d_host = _display_host(args.host)
    display_url = f"http://{d_host}:{port}"

    ttf_files = sorted(p.name for p in fonts_dir.glob("*.ttf")) if fonts_dir.exists() else []

    print("=" * 58)
    print("  HandWriting Studio — Local Server")
    print("=" * 58)
    print(f"  URL Aktif   : {display_url}")
    if switched:
        print(f"  Info Port   : Port {args.port} sedang dipakai, beralih ke :{port}")
    print(f"  Backend dir : {backend_dir}")
    print(f"  Output dir  : {output_dir}")
    if ttf_files:
        print(f"  Font siap   : {len(ttf_files)} file ({', '.join(ttf_files)})")
    else:
        print("  ⚠️  Font .ttf belum ada di folder fonts/ — lihat fonts/FONTS.md")
    print("=" * 58)
    print("  Menyalakan server... (tekan CTRL + C kapan saja untuk keluar)")
    print()

    env["HW_DISPLAY_URL"] = display_url
    env["HW_PORT"] = str(port)
    env["HW_HOST"] = args.host
    env["PYTHONPATH"] = str(root_dir) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")

    log_cfg_path = _create_uvicorn_log_config(d_host, port)

    cmd = [
        sys.executable, "-m", "uvicorn",
        "main:app",
        "--host", args.host,
        "--port", str(port),
        "--app-dir", str(backend_dir),
        "--log-config", str(log_cfg_path),
    ]
    if not args.no_reload:
        cmd.insert(4, "--reload")

    stop_event = threading.Event()
    announcer = threading.Thread(
        target=_wait_and_announce,
        args=(args.host, port, display_url, stop_event),
        daemon=True,
    )
    announcer.start()

    try:
        subprocess.run(cmd, cwd=str(backend_dir), env=env)
    except KeyboardInterrupt:
        print("\n  ✓ Server dihentikan (CTRL + C). Sampai jumpa!")
    finally:
        stop_event.set()
        try:
            log_cfg_path.unlink(missing_ok=True)
        except Exception:
            pass


if __name__ == "__main__":
    main()
