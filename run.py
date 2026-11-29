"""
run.py
------
Script untuk menjalankan backend FastAPI.
Jalankan dari root project: python run.py
"""
import subprocess
import sys
import os
from pathlib import Path


def main():
    backend_dir = Path(__file__).parent / "backend"
    
    # Pastikan output/ ada
    (Path(__file__).parent / "output").mkdir(exist_ok=True)

    print("=" * 55)
    print("  🖊️  Handwriting System — Backend")
    print("=" * 55)
    print(f"  Backend dir : {backend_dir}")
    print(f"  Output dir  : {Path(__file__).parent / 'output'}")
    print(f"  API docs    : http://localhost:8000/docs")
    print(f"  API base    : http://localhost:8000")
    print("=" * 55)
    print()
    print("  ⚠️  Pastikan font .ttf sudah ada di folder fonts/")
    print("  Lihat fonts/FONTS.md untuk panduan download.")
    print()

    subprocess.run(
        [
            sys.executable, "-m", "uvicorn",
            "main:app",
            "--reload",
            "--host", "0.0.0.0",
            "--port", "8000",
            "--app-dir", str(backend_dir),
        ],
        cwd=str(backend_dir),
    )


if __name__ == "__main__":
    main()

