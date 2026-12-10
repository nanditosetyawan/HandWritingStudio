"""
table_parser.py
---------------
Parser dokumen campuran untuk memisahkan paragraf teks biasa (`TextBlock`)
dan blok tabel (`TableBlock`) dari input user.

Format tabel yang dikenali otomatis:
  1. Markdown Pipe Table (dengan atau tanpa baris pemisah `|---|---|`)
     Contoh hasil copy-paste ChatGPT, Gemini, Claude, Notion, atau Smart Paste.
  2. Tab-Separated Table (TSV) — minimal 2 baris berturut-turut bertab konsisten
     (hasil copy-paste langsung dari Word, Excel, Google Sheets, atau tabel web).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import AbstractSet, List, Optional, Tuple, Union


_MD_SEP_CELL_RE = re.compile(r"^:?-{2,}:?$")
_OPT_INDENT_TAG_RE = re.compile(r"^[ \t]*(?:\[(?:indent[ \t]+\d+|right)\][ \t]*)*", re.IGNORECASE)


@dataclass
class TextBlock:
    lines: List[str] = field(default_factory=list)


@dataclass
class TableBlock:
    headers: List[str] = field(default_factory=list)
    rows: List[List[str]] = field(default_factory=list)
    has_header: bool = True

    @property
    def num_cols(self) -> int:
        if self.headers:
            return len(self.headers)
        return max((len(r) for r in self.rows), default=0)

    def all_rows(self) -> List[Tuple[List[str], bool]]:
        """Return list of (cells, is_header) in render order."""
        out: List[Tuple[List[str], bool]] = []
        if self.has_header and self.headers:
            out.append((self.headers, True))
        for r in self.rows:
            out.append((r, False))
        return out


@dataclass
class ImageBlock:
    token: str = ""


DocBlock = Union[TextBlock, TableBlock, ImageBlock]


def _split_pipe_cells(line: str) -> Optional[List[str]]:
    """
    Pecah baris Markdown pipe menjadi list sel.
    Return None jika baris bukan kandidat baris tabel pipe.
    """
    s = line.strip()
    if not s or "|" not in s:
        return None

    # Pisahkan berdasarkan `|` yang tidak di-escape (`\|`)
    cells: List[str] = []
    buf: List[str] = []
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch == "\\" and i + 1 < n and s[i + 1] == "|":
            buf.append("|")
            i += 2
            continue
        if ch == "|":
            cells.append("".join(buf).strip())
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    cells.append("".join(buf).strip())

    # Buang elemen kosong akibat leading/trailing pipe `| a | b |`
    if s.startswith("|") and cells and cells[0] == "":
        cells = cells[1:]
    if s.endswith("|") and cells and cells[-1] == "":
        cells = cells[:-1]

    if len(cells) < 2:
        return None
    return cells


def _is_md_separator(cells: List[str]) -> bool:
    """True jika seluruh sel adalah pemisah Markdown (`---`, `:---:`, `---:`)."""
    if len(cells) < 2:
        return False
    return all(bool(_MD_SEP_CELL_RE.fullmatch(c.replace(" ", ""))) for c in cells)


def _split_tsv_cells(line: str) -> Optional[List[str]]:
    """Pecah baris bertab internal menjadi list sel jika minimal 2 kolom (abaikan tab awal baris)."""
    core = line.strip(" \t")
    if "\t" not in core:
        return None
    parts = [p.strip() for p in core.split("\t")]
    if len(parts) < 2 or not any(parts):
        return None
    return parts


def _normalize_table(
    raw_rows: List[List[str]],
    has_sep_after_first: bool,
    force_no_header: bool = False,
) -> TableBlock:
    """Samakan jumlah kolom semua baris dan pisahkan header + data rows."""
    # Tentukan jumlah kolom target (maksimum yang masuk akal, batas 8 kolom agar terbaca di kertas)
    col_counts = [len(r) for r in raw_rows]
    target_cols = min(max(col_counts), 8)

    norm_rows: List[List[str]] = []
    for r in raw_rows:
        if len(r) < target_cols:
            norm_rows.append(r + [""] * (target_cols - len(r)))
        elif len(r) > target_cols:
            # Gabungkan sisa sel ke kolom terakhir agar teks tidak hilang
            merged = r[: target_cols - 1] + [" ".join(x for x in r[target_cols - 1 :] if x)]
            norm_rows.append(merged)
        else:
            norm_rows.append(list(r))

    if not norm_rows:
        return TableBlock()

    if force_no_header:
        return TableBlock(headers=[], rows=norm_rows, has_header=False)

    if has_sep_after_first or len(norm_rows) >= 2:
        return TableBlock(
            headers=norm_rows[0],
            rows=norm_rows[1:],
            has_header=True,
        )
    return TableBlock(headers=[], rows=norm_rows, has_header=False)


def _try_consume_pipe_table(lines: List[str], start: int) -> Optional[Tuple[TableBlock, int]]:
    """Coba konsumsi blok tabel Markdown pipe mulai dari indeks `start`."""
    first_cells = _split_pipe_cells(lines[start])
    if first_cells is None:
        return None

    # Lanjutan tabel tanpa header: diawali baris pemisah `| --- | --- |` diikuti >=1 baris isi
    if _is_md_separator(first_cells):
        sep_cols = len(first_cells)
        collected_cont: List[List[str]] = []
        idx_c = start + 1
        n_c = len(lines)
        while idx_c < n_c:
            cells = _split_pipe_cells(lines[idx_c])
            if cells is None:
                break
            if _is_md_separator(cells):
                idx_c += 1
                continue
            if abs(len(cells) - sep_cols) > 1:
                break
            collected_cont.append(cells)
            idx_c += 1
        if not collected_cont:
            return None
        return _normalize_table(collected_cont, has_sep_after_first=False, force_no_header=True), idx_c

    collected: List[List[str]] = [first_cells]
    has_sep = False
    idx = start + 1
    n = len(lines)

    if idx < n:
        second_cells = _split_pipe_cells(lines[idx])
        if second_cells is None:
            return None
        if _is_md_separator(second_cells):
            has_sep = True
            idx += 1
        else:
            # Tanpa separator: mensyaratkan jumlah kolom konsisten (±1) agar prose biasa tidak salah deteksi
            if abs(len(second_cells) - len(first_cells)) > 1:
                return None
            collected.append(second_cells)
            idx += 1
    else:
        return None

    while idx < n:
        cells = _split_pipe_cells(lines[idx])
        if cells is None:
            break
        if _is_md_separator(cells):
            idx += 1
            continue
        collected.append(cells)
        idx += 1

    # Harus ada minimal 2 baris (atau 1 header + separator)
    if not has_sep and len(collected) < 2:
        return None
    if has_sep and len(collected) < 1:
        return None

    return _normalize_table(collected, has_sep_after_first=has_sep), idx


def _try_consume_tsv_table(lines: List[str], start: int) -> Optional[Tuple[TableBlock, int]]:
    """Coba konsumsi blok tabel bertab (TSV) mulai dari indeks `start`."""
    first_cells = _split_tsv_cells(lines[start])
    if first_cells is None:
        return None

    collected: List[List[str]] = [first_cells]
    base_cols = len(first_cells)
    idx = start + 1
    n = len(lines)

    while idx < n:
        cells = _split_tsv_cells(lines[idx])
        if cells is None:
            break
        if abs(len(cells) - base_cols) > 1:
            break
        collected.append(cells)
        idx += 1

    if len(collected) < 2:
        return None

    return _normalize_table(collected, has_sep_after_first=False), idx


def _parse_blocks_with_line_ranges(
    text: str,
    known_image_tokens: Optional[AbstractSet[str]] = None,
) -> Tuple[List[str], List[Tuple[int, int]], List[Tuple[DocBlock, int, int]]]:
    """
    Parser internal yang mengembalikan `(raw_lines, line_char_spans, [(block, start_li, end_li), ...])`
    agar caller dapat mengetahui offset karakter eksak setiap paragraf, tabel, dan gambar sisipan.
    """
    if not text:
        return [], [], []

    norm_text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = norm_text.split("\n")
    line_spans: List[Tuple[int, int]] = []
    pos = 0
    for ln in lines:
        line_spans.append((pos, pos + len(ln)))
        pos += len(ln) + 1

    blocks: List[Tuple[DocBlock, int, int]] = []
    text_buf: List[str] = []
    text_start_li = 0

    def _flush_text(end_li: int) -> None:
        nonlocal text_buf
        if text_buf:
            blocks.append((TextBlock(lines=text_buf), text_start_li, end_li))
            text_buf = []

    i = 0
    n = len(lines)
    while i < n:
        if known_image_tokens:
            cand = _OPT_INDENT_TAG_RE.sub("", lines[i]).strip()
            if cand and cand in known_image_tokens:
                _flush_text(i)
                blocks.append((ImageBlock(token=cand), i, i + 1))
                text_start_li = i + 1
                i += 1
                continue

        res = _try_consume_pipe_table(lines, i)
        if res is None:
            res = _try_consume_tsv_table(lines, i)

        if res is not None:
            tbl, next_i = res
            _flush_text(i)
            blocks.append((tbl, i, next_i))
            text_start_li = next_i
            i = next_i
            continue

        if not text_buf:
            text_start_li = i
        text_buf.append(lines[i])
        i += 1

    _flush_text(n)
    return lines, line_spans, blocks


def parse_document_blocks(text: str) -> List[DocBlock]:
    """
    Ubah teks input mentah menjadi urutan `TextBlock` dan `TableBlock`.
    Jika tidak ada tabel, mengembalikan satu `TextBlock` berisi seluruh baris asli.
    """
    _, _, items = _parse_blocks_with_line_ranges(text)
    return [blk for blk, _, _ in items]


def parse_document_blocks_with_spans(
    text: str,
    known_image_tokens: Optional[AbstractSet[str]] = None,
) -> Tuple[str, List[Tuple[int, int]], List[Tuple[DocBlock, int, int]]]:
    """Kembalikan `(normalized_text, line_char_spans, [(block, start_li, end_li)])`."""
    if not text:
        return "", [], []
    norm_text = text.replace("\r\n", "\n").replace("\r", "\n")
    _, line_spans, items = _parse_blocks_with_line_ranges(norm_text, known_image_tokens=known_image_tokens)
    return norm_text, line_spans, items


def format_table_to_markdown(headers: List[str], rows: List[List[str]], has_header: bool = True) -> str:
    """Format ulang baris/kolom tabel menjadi Markdown pipe table valid."""
    def _esc(val: str) -> str:
        return str(val or "").replace("\n", " ").replace("|", "\\|").strip()

    all_r: List[List[str]] = []
    if has_header and headers:
        n_c = len(headers)
        all_r.append([_esc(c) for c in headers])
        all_r.append(["---"] * n_c)
    else:
        n_c = max((len(r) for r in rows), default=(len(headers) if headers else 0))
        if n_c > 0 and rows:
            # Baris pemisah pembuka menandakan tabel lanjutan tanpa header (aman meski hanya sisa 1 baris)
            all_r.append(["---"] * n_c)

    for r in rows:
        padded = list(r) + [""] * max(0, n_c - len(r))
        all_r.append([_esc(c) for c in padded[:n_c]])

    return "\n".join("| " + " | ".join(r) + " |" for r in all_r if r)


def has_table_blocks(text: str) -> bool:
    """Cek cepat apakah teks mengandung minimal 1 blok tabel valid."""
    if not text or ("|" not in text and "\t" not in text):
        return False
    return any(isinstance(b, TableBlock) for b in parse_document_blocks(text))
