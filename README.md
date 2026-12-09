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
- **Font Tulisan Saya (Custom Font)** — ubah foto tulisan tangan asli di kertas putih polos (tanpa template cetak) menjadi font pribadi lokal (`TTF`, `WOFF`, `WOFF2`) lewat jendela **More Fonts → + Buat Font Saya**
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
| Custom Font Engine | `draw-your-font` (Node.js 18+ CLI, lokal) + SQLite (`data/app.sqlite3`) |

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

### 4b — Setup engine Custom Handwriting Font (sekali saja)

Fitur **Font Tulisan Saya** memerlukan **Node.js 18+** (unduh di `https://nodejs.org/`) dan engine open-source `draw-your-font` di folder `engines/draw-your-font`:

```bash
git clone https://github.com/danilo-znamerovszkij/draw-your-font.git engines/draw-your-font
cd engines/draw-your-font
npm install
cd ../..
```

Verifikasi cepat:

```bash
node engines/draw-your-font/src/cli.js --help
```

> Jika `engines/draw-your-font` sudah ada di folder proyek, cukup jalankan `npm install` di dalam folder tersebut sekali saja. Fitur utama HandWriting Studio tetap berjalan normal meskipun engine custom font belum dipasang.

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

## Watermark

<p align="center">
  <img src="docs/tutor.gif" alt="Tutorial cara membuka dan mengatur watermark" width="860" />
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

## Custom Handwriting Font (Font Tulisan Saya)

Anda dapat membuat font dari foto tulisan tangan sendiri di atas kertas putih polos (tanpa perlu mencetak template PDF), seluruhnya diproses **100% lokal di localhost**.

**Cara membuat dan memakai font pribadi:**

1. Upload foto kertas dan isi teks seperti biasa, lalu klik **More** di bagian **Gaya Tulisan**
2. Di jendela **Gaya Tulisan Lainnya**, klik tombol **+ Buat Font Saya** pada bagian **Font Tulisan Saya**
3. Pilih mode alfabet (**Kapital + Kecil 52**, **Huruf Kecil 26**, atau **Kapital 26**), tulis huruf terpisah di kertas putih polos dengan pena gelap sesuai panduan, lalu upload fotonya (`JPG`/`PNG`, maks. 15 MB)
4. Klik **Analisis Tulisan**, periksa potongan karakter pada layar **Review** (bisa ubah label, klik **Abaikan** untuk noda dengan geser urutan otomatis, atau klik **Gabung ←** untuk menyatukan titik `i`/`j` yang terpisah)
5. Klik **Buat Font**, uji coba hasil font langsung di pratinjau, lalu klik **Gunakan di Editor**

Setiap font pribadi otomatis mendukung **variasi seed acak**, ketebalan tinta, warna tinta, tabel, serta **fallback otomatis per-karakter** ke gaya tulisan tangan bawaan untuk angka dan tanda baca yang tidak ada di sampel huruf.

**Penyimpanan lokal & pembersihan data:**

- Metadata job & daftar font: `data/app.sqlite3`
- Folder proses sementara per job: `storage/custom_fonts/jobs/<job_id>/` (job lama dibersihkan otomatis)
- File font final (`TTF`, `WOFF`, `WOFF2`, `preview.png`, `glyphs.png`): `storage/custom_fonts/fonts/<font_id>/`
- Untuk menghapus font pribadi: klik ikon **Hapus** di kartu font pada jendela **More Fonts** (klik dua kali untuk konfirmasi). Untuk menghapus seluruh sisa job sementara secara manual, hapus isi folder `storage/custom_fonts/jobs/`.

<br />


---

<p align="center">
  Made with care &nbsp;·&nbsp; <a href="https://github.com/nanditosetyawan">@nanditosetyawan</a>
</p>
