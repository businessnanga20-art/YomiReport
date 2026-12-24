"""PDF vers Excel, sans IA : tableaux tracés, puis tableaux alignés sans traits.

1. Une page avec des traits : pdfplumber lit les cellules.
2. Sinon : les mots sont regroupés en lignes, puis en colonnes d'après leurs alignements.
3. Un tableau qui continue sur la page suivante est recollé, en-tête répété compris.

Rien n'est inventé : un PDF numérisé (image) est refusé avec une explication.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from typing import Any

import pdfplumber
import xlsxwriter

MAX_PAGES = 60
MAX_CELLS = 200_000
_PLAIN = re.compile(r"-?\d+(?:[.,]\d+)?")
_GROUPED_SPACE = re.compile(r"-?\d{1,3}(?: \d{3})+(?:[.,]\d+)?")
_GROUPED_DOT = re.compile(r"-?\d{1,3}(?:\.\d{3})+,\d+")
_GROUPED_COMMA = re.compile(r"-?\d{1,3}(?:,\d{3})+\.\d+")

Row = list[str]


class PdfError(ValueError):
    """Erreur affichable en français."""


@dataclass
class PdfTable:
    page: int
    rows: list[Row]
    pages: list[int] = field(default_factory=list)


def parse_pages(text: str | None, total: int) -> list[int]:
    """« 1-3, 5 » → [1, 2, 3, 5] ; vide = toutes les pages."""
    if not text or not text.strip():
        pages = list(range(1, total + 1))
    else:
        found: set[int] = set()
        for part in text.split(","):
            m = re.fullmatch(r"\s*(\d{1,5})\s*(?:-\s*(\d{1,5})\s*)?", part)
            if not m:
                raise PdfError("Pages à lire : écrivez par exemple « 1-3, 5 ».")
            first, last = int(m[1]), int(m[2] or m[1])
            if first < 1 or last < first:
                raise PdfError("Pages à lire : écrivez par exemple « 1-3, 5 ».")
            found.update(range(first, min(last, total) + 1))
        pages = sorted(found)
    if not pages:
        raise PdfError(f"Ce document ne contient que {total} page(s).")
    if len(pages) > MAX_PAGES:
        raise PdfError(f"{MAX_PAGES} pages au maximum par conversion : indiquez les pages à lire.")
    return pages


def _clean(value: Any) -> str:
    return re.sub(
        r"\s+", " ", str(value or "").replace("\u00a0", " ").replace("\u202f", " ")
    ).strip()


def _tidy(rows: list[Row]) -> list[Row]:
    rows = [r for r in rows if any(r)]
    if not rows:
        return []
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    keep = [j for j in range(width) if any(r[j] for r in rows)]
    return [[r[j] for j in keep] for r in rows]


def _lined(page: Any) -> list[tuple[tuple[float, ...], list[Row]]]:
    out = []
    for table in page.find_tables():
        rows = _tidy([[_clean(c) for c in r] for r in table.extract()])
        if len(rows) >= 2 and len(rows[0]) >= 2:
            out.append((table.bbox, rows))
    return out


def _segments(page: Any) -> list[list[tuple[float, float, str]]]:
    """Lignes de la page ; chaque ligne est découpée aux grands espaces."""
    words = page.extract_words(use_text_flow=False, keep_blank_chars=False)
    lines: list[list[dict[str, Any]]] = []
    for w in sorted(words, key=lambda w: ((w["top"] + w["bottom"]) / 2, w["x0"])):
        middle = (w["top"] + w["bottom"]) / 2
        if lines:
            ref = lines[-1][0]
            if abs(middle - (ref["top"] + ref["bottom"]) / 2) <= (ref["bottom"] - ref["top"]) * 0.5:
                lines[-1].append(w)
                continue
        lines.append([w])
    out = []
    for line in lines:
        line.sort(key=lambda w: w["x0"])
        gap = max(5.0, 0.75 * (line[0]["bottom"] - line[0]["top"]))
        parts: list[tuple[float, float, str]] = []
        for w in line:
            if parts and w["x0"] - parts[-1][1] < gap:
                x0, _, text = parts[-1]
                parts[-1] = (x0, w["x1"], f"{text} {w['text']}")
            else:
                parts.append((w["x0"], w["x1"], w["text"]))
        out.append(parts)
    return out


def _aligned(page: Any) -> list[list[Row]]:
    """Tableaux sans traits : au moins 3 lignes voisines partageant les mêmes colonnes."""
    groups: list[list[list[tuple[float, float, str]]]] = [[]]
    for parts in _segments(page):
        if len(parts) >= 2:
            groups[-1].append(parts)
        elif groups[-1]:
            groups.append([])
    out = []
    for group in groups:
        if len(group) < 3:
            continue
        bands: list[list[float]] = []
        for x0, x1 in sorted((p[0], p[1]) for line in group for p in line):
            if bands and x0 < bands[-1][1]:
                bands[-1][1] = max(bands[-1][1], x1)
            else:
                bands.append([x0, x1])
        if len(bands) < 2:
            continue
        rows = []
        for line in group:
            row = [""] * len(bands)
            for x0, x1, text in line:
                j = next(i for i, b in enumerate(bands) if x0 >= b[0] and x1 <= b[1])
                row[j] = f"{row[j]} {text}".strip()
            rows.append([_clean(c) for c in row])
        out.append(_tidy(rows))
    return out


def extract_tables(data: bytes, pages: str | None = None) -> tuple[list[PdfTable], list[str], int]:
    """Renvoie (tableaux, avertissements, nombre de pages lues)."""
    if b"%PDF-" not in data[:1024]:
        raise PdfError("Ce fichier n'est pas un document PDF valide.")
    try:
        doc = pdfplumber.open(io.BytesIO(data))
        total = len(doc.pages)
    except Exception as exc:
        raise PdfError(
            "Ce PDF ne peut pas être ouvert : il est protégé par un mot de passe ou endommagé."
        ) from exc
    tables: list[PdfTable] = []
    empty: list[int] = []
    cells = 0
    with doc:
        wanted = parse_pages(pages, total)
        for number in wanted:
            page = doc.pages[number - 1]
            if not page.chars:
                empty.append(number)
                page.close()
                continue
            lined = _lined(page)
            found = [rows for _, rows in lined] or _aligned(page)
            for i, rows in enumerate(found):
                cells += len(rows) * len(rows[0])
                if cells > MAX_CELLS:
                    raise PdfError(
                        "Ce document contient trop de données : convertissez-le par parties."
                    )
                last = tables[-1] if tables else None
                if (
                    i == 0
                    and last
                    and last.pages[-1] == number - 1
                    and len(last.rows[0]) == len(rows[0])
                ):
                    last.rows.extend(rows[1:] if rows[0] == last.rows[0] else rows)
                    last.pages.append(number)
                else:
                    tables.append(PdfTable(number, rows, [number]))
            page.close()  # libère la mémoire de la page
    if len(empty) == len(wanted):
        raise PdfError(
            "Ce PDF est une image (document numérisé) : il ne contient aucun texte lisible. "
            "Utilisez un PDF créé depuis un logiciel."
        )
    if not tables:
        raise PdfError("Aucun tableau n'a été trouvé dans ce document.")
    warnings = []
    if empty:
        warnings.append(f"Pages numérisées (images) non lues : {', '.join(map(str, empty))}.")
    return tables, warnings, len(wanted)


def to_number(text: str) -> float | None:
    """Nombre sans ambiguïté ; « 00123 », les longs numéros et « 1,250 » restent du texte."""
    s = text.replace("\u2212", "-")
    if _PLAIN.fullmatch(s):
        digits = s.lstrip("-")
        whole = re.split(r"[.,]", digits)[0]
        if len(whole) > 1 and whole.startswith("0"):
            return None
        if len(re.sub(r"\D", "", s)) > 15 or re.fullmatch(r"\d{1,3}[.,]\d{3}", digits):
            return None
        return float(s.replace(",", "."))
    if _GROUPED_SPACE.fullmatch(s):
        return float(s.replace(" ", "").replace(",", "."))
    if _GROUPED_DOT.fullmatch(s):
        return float(s.replace(".", "").replace(",", "."))
    if _GROUPED_COMMA.fullmatch(s):
        return float(s.replace(",", ""))
    return None


def to_workbook(tables: list[PdfTable], combine: bool = False) -> bytes:
    """Classeur Excel : une feuille par tableau, ou tout à la suite dans une seule."""
    buffer = io.BytesIO()
    # Texte du document jamais interprété comme une formule ou un lien.
    options = {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False}
    book = xlsxwriter.Workbook(buffer, options)
    head = book.add_format({"bold": True, "bg_color": "#EEF0FB", "bottom": 1})
    groups = [tables] if combine else [[t] for t in tables]
    for n, group in enumerate(groups, 1):
        sheet = book.add_worksheet("Tableaux" if combine else f"Tableau {n}")
        line = 0
        widths: dict[int, int] = {}
        for table in group:
            for i, row in enumerate(table.rows):
                for j, value in enumerate(row):
                    number = to_number(value) if i else None
                    if number is not None:
                        sheet.write_number(line, j, number)
                    elif value:
                        sheet.write_string(line, j, value[:32000], head if i == 0 else None)
                    widths[j] = min(50, max(widths.get(j, 8), len(value) + 2))
                line += 1
            line += 1
        for j, width in widths.items():
            sheet.set_column(j, j, width)
        if not combine:
            sheet.freeze_panes(1, 0)
    book.close()
    return buffer.getvalue()
