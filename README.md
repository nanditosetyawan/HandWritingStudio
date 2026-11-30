<p align="center">
  <img src="docs/hw-logo.svg" width="72" height="72" alt="HandWriting Studio logo" />
</p>

<h1 align="center">HandWriting Studio</h1>

<p align="center">
  Simulasikan tulisan tangan di atas kertas nyata — langsung dari browser.
</p>

<br />

<p align="center">
  <img src="docs/demo-ui.png" alt="Tampilan utama HandWriting Studio" width="860" />
</p>

<br />

---

## Apa itu HandWriting Studio?

HandWriting Studio mengubah teks biasa menjadi tulisan tangan yang realistis di atas foto kertas asli. Tidak ada AI generatif — setiap huruf dibentuk dari font tangan yang sesungguhnya, lalu diproses dengan variasi tekanan, kemiringan, dan noise untuk hasil yang alami.

Hasil akhir dapat diunduh sebagai **PNG**, **JPG**, atau **PDF** langsung dari browser — tunggal maupun multi-lembar, siap pakai.

<br />

---

## Fitur Utama

- **15+ gaya tulisan tangan** — casual, cursive, messy, neat, dan lainnya; semua font di-bundle dalam repo
- **Multi-lembar** — tulis sebanyak halaman yang diinginkan, hasilnya otomatis tersusun rapi di PDF atau dipaketkan sebagai ZIP
- **Filter kertas** — suhu warna, kontras, efek scan; pratinjau langsung
- **Ekspor HD** — output minimum 2400 px, anti-alias tajam
- **Watermark** — tanda tangan tersembunyi yang bisa diaktifkan / dimatikan sebelum ekspor

<br />

---

## Tech Stack

| Layer | Teknologi |
|---|---|
| Backend | Python 3.11+, FastAPI, Uvicorn |
| Pemrosesan Gambar | OpenCV, Pillow, NumPy |
| Unwarping Kertas | docuwarp + onnxruntime (model UVDoc ONNX) |
| Frontend | HTML / CSS / JavaScript (vanilla, tanpa bundler) |
| Font | TTF bundle — open-source, sudah ada di repo |

<br />

---

## Instalasi

> Panduan ini ditujukan untuk semua kalangan, termasuk yang belum pernah memakai Python sebelumnya.

<br />

### 1 — Install Python 3.11 atau lebih baru

Buka halaman unduhan resmi Python:

```
https://www.python.org/downloads/
```

Pilih versi **3.11** atau **3.12**. Saat instalasi, centang opsi **"Add Python to PATH"** sebelum klik *Install Now*.

Verifikasi instalasi di terminal:

```bash
python --version
```

Output yang benar: `Python 3.11.x` atau lebih baru.

<br />

### 2 — Clone repositori ini

```bash
git clone https://github.com/nanditosetyawan/HandWriting.git
```

```bash
cd HandWriting
```

<br />

### 3 — Buat virtual environment

```bash
python -m venv .venv
```

Aktifkan virtual environment:

**Windows:**
```bash
.venv\Scripts\activate
```

**macOS / Linux:**
```bash
source .venv/bin/activate
```

Setelah aktif, prompt terminal akan menampilkan `(.venv)` di awal baris.

<br />

### 4 — Install dependensi

```bash
pip install -r requirements.txt
```

Proses ini membutuhkan koneksi internet dan memakan waktu beberapa menit pada percobaan pertama.

<br />

### 5 — Jalankan aplikasi

```bash
python run.py
```

<br />

### 6 — Buka browser

```
http://localhost:8000
```

Aplikasi siap digunakan.

<br />

---

## Contoh Hasil

<p align="center">
  <img src="docs/demo-output.png" alt="Contoh output tulisan tangan" width="480" />
</p>

<br />

---

## Watermark

<p align="center">
  <img src="docs/watermark-toggle.png" alt="Panel pengaturan watermark" width="360" />
</p>

Aplikasi memiliki fitur watermark **tersembunyi** — teks `MADE BY GITHUB @nanditosetyawan` yang tersebar di seluruh halaman dengan rotasi 45°.

**Cara menggunakannya:**

1. Klik ikon **HW** di pojok kiri atas header
2. Jendela pengaturan akan muncul
3. Gunakan toggle **ON / OFF** untuk mengaktifkan atau menonaktifkan watermark
4. Unduh seperti biasa — watermark hanya diterapkan saat ekspor, tidak muncul di pratinjau

Watermark **aktif secara default** setiap kali halaman dibuka atau di-reload. Nonaktifkan sebelum ekspor jika tidak diperlukan.

<br />

---

## Loading Screen

<p align="center">
  <img src="docs/demo-loading.png" alt="Loading screen HandWriting Studio" width="400" />
</p>

<br />

---

<p align="center">
  Made with care &nbsp;·&nbsp; <a href="https://github.com/nanditosetyawan">@nanditosetyawan</a>
</p>
