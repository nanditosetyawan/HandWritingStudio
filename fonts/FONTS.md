# 🖊️ Font untuk Handwriting System

Sistem memerlukan file font `.ttf` di folder ini.
Tiap style merujuk ke satu file font berbeda.

---

## 📥 Download Font (Gratis dari Google Fonts)

Buka link berikut dan klik **Download family**:

| Style JSON   | Font yang cocok         | Link Google Fonts                                              | Simpan sebagai     |
|--------------|-------------------------|----------------------------------------------------------------|--------------------|
| `casual`     | Caveat                  | https://fonts.google.com/specimen/Caveat                      | `casual.ttf`       |
| `neat`       | Patrick Hand            | https://fonts.google.com/specimen/Patrick+Hand                | `neat.ttf`         |
| `messy`      | Covered By Your Grace   | https://fonts.google.com/specimen/Covered+By+Your+Grace       | `messy.ttf`        |
| `cursive`    | Dancing Script          | https://fonts.google.com/specimen/Dancing+Script              | `cursive.ttf`      |

---

## 📂 Cara Install

1. Download ZIP dari Google Fonts
2. Extract → ambil file `.ttf` di dalam folder
3. Rename sesuai kolom **"Simpan sebagai"** di atas
4. Taruh di folder `fonts/` ini

**Contoh hasil akhir:**
```
fonts/
  casual.ttf
  neat.ttf
  messy.ttf
  cursive.ttf
  FONTS.md        ← file ini
```

---

## 🔄 Fallback Otomatis

Jika salah satu font tidak ada, sistem akan mencoba font `.ttf` lain
yang ada di folder `fonts/`. Jika tidak ada sama sekali, akan error
dengan pesan instruksi.

---

## 🎨 Rekomendasi Font Lain

Kategori **Handwriting** di Google Fonts:
https://fonts.google.com/?category=Handwriting

Font favorit lainnya:
- **Kalam** — rapi, natural
- **Indie Flower** — santai, lucu
- **Homemade Apple** — cursive ekstrem
- **Shadows Into Light** — ringan, tipis

