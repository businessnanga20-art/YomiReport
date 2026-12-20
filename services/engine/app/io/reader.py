"""Aperçu et lecture des fichiers importés (section 4).

Principe : aucune conversion de type à la lecture. Chaque cellule est conservée
en texte (``str``) ou ``None`` si elle est vide, pour que l'audit voie les
données exactement comme l'utilisateur les a saisies (« 00123 », « 6.22E+08 »,
« 1.250,50 », « 45321 »…).
"""

from __future__ import annotations

import os
from collections import Counter

import pandas as pd

from app.io.excel import SheetGrid, read_xls, read_xlsx
from app.io.models import FileInspection, MergedRange, RawMeta, RawTable, SheetInfo, TableBlock
from app.io.text import (
    decode,
    detect_decimal,
    detect_delimiter,
    detect_encoding,
    detect_quote_char,
    parse_rows,
)
from app.profiling.column import ColumnData
from app.profiling.values import is_blank, parse_date_token, parse_number

TEXT_FORMATS = {"csv", "tsv", "txt"}
EXCEL_FORMATS = {"xlsx", "xls"}
PREVIEW_ROWS = 50
MAX_HEADER_SCAN = 30
ROW_INDEX_CAP = 10_000

_ENCODING_LABELS = {
    "utf-8": "UTF-8",
    "utf-8-sig": "UTF-8 (avec BOM)",
    "utf-16": "UTF-16",
    "windows-1252": "Windows-1252",
    "iso-8859-1": "Latin-1 (ISO-8859-1)",
    "iso-8859-15": "Latin-9 (ISO-8859-15)",
}
_DELIMITER_LABELS = {
    ";": "point-virgule",
    ",": "virgule",
    "\t": "tabulation",
    "|": "barre verticale",
}


class FileReadError(ValueError):
    """Erreur de lecture avec un message en français, affichable tel quel."""


# ---------------------------------------------------------------------------
# Détection du format
# ---------------------------------------------------------------------------


def detect_format(data: bytes, filename: str) -> str:
    ext = os.path.splitext(filename or "")[1].lower().lstrip(".")
    if data[:4] == b"PK\x03\x04":
        return "xlsx"
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return "xls"
    if ext in TEXT_FORMATS | EXCEL_FORMATS:
        if ext in EXCEL_FORMATS:
            raise FileReadError(
                "Le fichier porte l'extension Excel mais son contenu n'est pas un classeur "
                "Excel valide. Enregistrez-le à nouveau depuis Excel puis réessayez."
            )
        return ext
    raise FileReadError(
        "Format non pris en charge. Formats acceptés : .xlsx, .xls, .csv, .tsv, .txt."
    )


# ---------------------------------------------------------------------------
# En-tête et blocs
# ---------------------------------------------------------------------------


def _kind(value: str | None) -> str:
    if is_blank(value):
        return "e"
    if parse_number(value) is not None:
        return "n"
    if parse_date_token(value) is not None:
        return "d"
    return "t"


def _is_year_label(value: str) -> bool:
    return value.isdigit() and len(value) == 4 and 1900 <= int(value) <= 2100


def _row_stats(row: list[str | None]) -> tuple[int, float, float]:
    cells = [c.strip() for c in row if not is_blank(c)]
    if not cells:
        return 0, 0.0, 0.0
    text = sum(_kind(c) == "t" or _is_year_label(c) for c in cells) / len(cells)
    unique = len(set(cells)) / len(cells)
    return len(cells), text, unique


def detect_header(rows: list[list[str | None]]) -> tuple[int | None, list[int], bool]:
    """Retourne (index de la ligne d'en-tête ou None, candidats, en-tête sur plusieurs lignes)."""
    scan = rows[:MAX_HEADER_SCAN]
    if not scan:
        return None, [], False
    fills = sorted(_row_stats(r)[0] for r in rows[: MAX_HEADER_SCAN + 50])
    fills = [f for f in fills if f > 0]
    typical = fills[len(fills) // 2] if fills else 1
    width_ref = max(typical, 1)
    scores: list[float] = []
    for row in scan:
        ne, text, unique = _row_stats(row)
        fill = min(1.0, ne / width_ref)
        ok = ne >= 1 and text >= 0.7 and fill >= 0.5
        scores.append(fill * text * unique if ok else 0.0)
    best = max(scores)
    if best < 0.5:
        return None, [], False
    candidates = [i for i, s in enumerate(scores) if s >= 0.85 * best]
    header = candidates[0]
    multirow = False
    # Ligne de regroupement au-dessus (titres de groupes sur cellules fusionnées)
    if header > 0:
        ne_above, text_above, _ = _row_stats(rows[header - 1])
        ne_h = _row_stats(rows[header])[0]
        if ne_above >= 2 and text_above >= 0.8 and ne_above < ne_h:
            multirow = True
    # Sous-en-tête juste en dessous (« Qté | Montant » sous « Ventes »)
    if header + 1 < len(rows):
        ne_next, text_next, _ = _row_stats(rows[header + 1])
        below = rows[header + 2 : header + 12]
        if ne_next >= 2 and text_next >= 0.8 and below:
            numeric_below = sum(_kind(c) in ("n", "d") for r in below for c in r) / max(
                1, sum(not is_blank(c) for r in below for c in r)
            )
            if numeric_below >= 0.3:
                ne_h = _row_stats(rows[header])[0]
                if ne_next >= ne_h:
                    header += 1
                    multirow = True
    return header, candidates, multirow


def _trim(rows: list[list[str | None]]) -> list[list[str | None]]:
    while rows and all(is_blank(c) for c in rows[-1]):
        rows.pop()
    return rows


def _detect_blocks(
    data_rows: list[list[str | None]],
    names: list[str],
    header_present: bool,
    header_raw: list[str | None],
) -> list[TableBlock]:
    n = len(data_rows)
    width = len(names)
    if n == 0 or width == 0:
        return []
    empty = [all(is_blank(c) for c in r) for r in data_rows]
    segments: list[tuple[int, int]] = []
    start = None
    for i, e in enumerate(empty):
        if not e and start is None:
            start = i
        elif e and start is not None:
            segments.append((start, i - 1))
            start = None
    if start is not None:
        segments.append((start, n - 1))
    blocks: list[TableBlock] = []
    header_values = {h.strip().lower() for h in header_raw if h and h.strip()}
    if segments:
        first_start, first_end = segments[0]
        first_rows = data_rows[first_start : first_end + 1][:200]
        numeric_cols = set()
        for j in range(width):
            col = [r[j] for r in first_rows if j < len(r) and not is_blank(r[j])]
            if col and sum(_kind(v) in ("n", "d") for v in col) / len(col) >= 0.7:
                numeric_cols.add(j)
        blocks.append(
            TableBlock(
                start_row=first_start,
                end_row=first_end,
                start_col=0,
                end_col=width - 1,
                header_like=header_present,
            )
        )
        for s, e in segments[1:]:
            row = data_rows[s]
            ne, text, _ = _row_stats(row)
            same_as_header = sum(1 for c in row if c and c.strip().lower() in header_values)
            text_in_numeric = sum(1 for j in numeric_cols if j < len(row) and _kind(row[j]) == "t")
            header_like = (
                ne >= 2
                and text >= 0.8
                and (
                    same_as_header >= max(2, ne // 2)
                    or (numeric_cols and text_in_numeric >= max(1, len(numeric_cols) // 2))
                )
            )
            blocks.append(
                TableBlock(
                    start_row=s, end_row=e, start_col=0, end_col=width - 1, header_like=header_like
                )
            )
    # Tableaux côte à côte : colonne vide (en-tête compris) séparant deux groupes
    # de colonnes remplies
    col_empty = []
    for j in range(width):
        head_blank = not header_present or is_blank(header_raw[j] if j < len(header_raw) else None)
        col_empty.append(
            head_blank and all(is_blank(r[j]) if j < len(r) else True for r in data_rows)
        )
    groups: list[tuple[int, int]] = []
    gstart = None
    for j, e in enumerate(col_empty):
        if not e and gstart is None:
            gstart = j
        elif e and gstart is not None:
            groups.append((gstart, j - 1))
            gstart = None
    if gstart is not None:
        groups.append((gstart, width - 1))
    side_by_side = [g for g in groups if g[1] - g[0] + 1 >= 2]
    if len(side_by_side) >= 2:
        blocks = [
            TableBlock(start_row=0, end_row=n - 1, start_col=g0, end_col=g1, header_like=True)
            for g0, g1 in side_by_side
        ]
    return blocks


def _multiple_tables(blocks: list[TableBlock]) -> bool:
    if len(blocks) < 2:
        return False
    if any(b.start_col > 0 for b in blocks):
        return True
    return any(b.header_like for b in blocks[1:])


def _unique_names(raw: list[str | None]) -> list[str]:
    names: list[str] = []
    seen: Counter[str] = Counter()
    for j, value in enumerate(raw):
        base = value if (value is not None and value.strip() != "") else f"Colonne_{j + 1}"
        seen[base] += 1
        name = base if seen[base] == 1 else f"{base} ({seen[base]})"
        while name in names:
            seen[base] += 1
            name = f"{base} ({seen[base]})"
        names.append(name)
    return names


def build_table(
    grid_rows: list[list[str | None]],
    header_row: int | None = None,
    *,
    source_format: str,
    sheet_name: str | None = None,
    merged: list[tuple[int, int, int, int]] | None = None,
    text_numeric: set[tuple[int, int]] | None = None,
    date_cells: set[tuple[int, int]] | None = None,
) -> RawTable:
    """Construit la table (DataFrame texte + métadonnées) à partir d'une grille brute.

    ``header_row`` : index 0-based de la ligne d'en-tête ; ``None`` = détection automatique ;
    ``-1`` = pas de ligne d'en-tête.
    """
    rows = _trim([list(r) for r in grid_rows])
    width = max((len(r) for r in rows), default=0)
    rows = [r + [None] * (width - len(r)) for r in rows]
    candidates: list[int] = []
    multirow = False
    detected = True
    if header_row is None:
        header_row, candidates, multirow = detect_header(rows)
        detected = header_row is not None
    elif header_row < 0:
        header_row = None
        detected = False
    elif header_row >= len(rows) and rows:
        raise FileReadError(
            f"La ligne d'en-tête demandée ({header_row + 1}) dépasse la fin du fichier."
        )
    if header_row is not None:
        header_raw = rows[header_row] if rows else []
        above = rows[:header_row]
        data_rows = rows[header_row + 1 :]
        first_data = header_row + 1
    else:
        header_raw = [None] * width
        above = []
        data_rows = rows
        first_data = 0
    # Colonnes de fin sans en-tête ni donnée : supprimées
    keep = width
    while (
        keep > 0
        and is_blank(header_raw[keep - 1] if keep - 1 < len(header_raw) else None)
        and all(is_blank(r[keep - 1]) for r in data_rows)
    ):
        keep -= 1
    header_raw = list(header_raw[:keep])
    data_rows = [r[:keep] for r in data_rows]
    if header_row is None:
        names = [f"Colonne_{j + 1}" for j in range(keep)]
    else:
        names = _unique_names(header_raw)
    df = pd.DataFrame(data_rows, columns=names, dtype=object) if names else pd.DataFrame()
    if len(df.columns):
        df = df.astype(object).where(pd.notna(df), None)

    merged_ranges: list[MergedRange] = []
    from openpyxl.utils.cell import get_column_letter

    for r1, c1, r2, c2 in merged or []:
        data_idx = [
            r - first_data for r in range(r1, r2 + 1) if 0 <= r - first_data < len(data_rows)
        ]
        cols = [names[c] for c in range(c1, c2 + 1) if c < len(names)]
        ref = f"{get_column_letter(c1 + 1)}{r1 + 1}:{get_column_letter(c2 + 1)}{r2 + 1}"
        merged_ranges.append(
            MergedRange(
                ref=ref,
                first_row=r1,
                last_row=r2,
                first_col=c1,
                last_col=c2,
                data_rows=data_idx,
                columns=cols,
            )
        )
    tn: dict[str, list[int]] = {}
    for r, c in sorted(text_numeric or []):
        i = r - first_data
        if 0 <= i < len(data_rows) and c < len(names):
            lst = tn.setdefault(names[c], [])
            if len(lst) < ROW_INDEX_CAP:
                lst.append(i)
    date_cols = sorted(
        {names[c] for r, c in (date_cells or set()) if c < len(names) and r >= first_data},
        key=names.index,
    )
    blocks = _detect_blocks(data_rows, names, header_row is not None, header_raw)
    meta = RawMeta(
        source_format=source_format,
        sheet_name=sheet_name,
        header_row=header_row,
        header_detected=detected,
        header_raw=header_raw,
        rows_above_header=[r[:keep] for r in above],
        header_multirow=multirow,
        header_candidates=candidates,
        first_data_row=first_data,
        merged_ranges=merged_ranges,
        table_blocks=blocks,
        text_numeric_cells=tn,
        native_date_columns=date_cols,
        total_rows=len(df),
        total_columns=len(names),
    )
    return RawTable(df=df, meta=meta)


# ---------------------------------------------------------------------------
# API publique
# ---------------------------------------------------------------------------


def _load_text(data: bytes, encoding: str | None, delimiter: str | None, fmt: str):
    enc = encoding or detect_encoding(data)
    try:
        text = decode(data, enc)
    except LookupError as exc:
        raise FileReadError(f"Encodage inconnu : « {enc} ».") from exc
    if delimiter is None:
        delimiter = "\t" if fmt == "tsv" else detect_delimiter(text)
    quote = detect_quote_char(text, delimiter)
    rows = parse_rows(text, delimiter, quote)
    return enc, delimiter, quote, rows


def _excel_grids(data: bytes, fmt: str, sheet: str | None) -> list[SheetGrid]:
    try:
        return read_xlsx(data, sheet) if fmt == "xlsx" else read_xls(data, sheet)
    except FileReadError:
        raise
    except Exception as exc:  # fichiers corrompus, protégés par mot de passe…
        raise FileReadError(
            "Impossible de lire ce classeur Excel. Il est peut-être corrompu ou protégé "
            "par un mot de passe."
        ) from exc


def _pick_sheet(grids: list[SheetGrid], sheet: str | None) -> SheetGrid:
    if sheet is not None:
        for g in grids:
            if g.name == sheet:
                return g
        raise FileReadError(f"La feuille « {sheet} » n'existe pas dans ce classeur.")
    for g in grids:
        if any(any(not is_blank(c) for c in r) for r in g.rows):
            return g
    if not grids:
        raise FileReadError("Le classeur ne contient aucune feuille.")
    return grids[0]


def read_table(
    data: bytes,
    filename: str,
    sheet: str | None = None,
    header_row: int | None = None,
    encoding: str | None = None,
    delimiter: str | None = None,
) -> RawTable:
    """Lit un fichier en conservant toutes les cellules en texte brut."""
    if not data:
        raise FileReadError("Le fichier est vide.")
    fmt = detect_format(data, filename)
    warnings: list[str] = []
    if fmt in EXCEL_FORMATS:
        grids = _excel_grids(data, fmt, sheet)
        grid = _pick_sheet(grids, sheet)
        table = build_table(
            grid.rows,
            header_row,
            source_format=fmt,
            sheet_name=grid.name,
            merged=grid.merged,
            text_numeric=grid.text_numeric,
            date_cells=grid.date_cells,
        )
        table.sheets = [SheetInfo(name=g.name, rows=0, cols=0) for g in grids]
    else:
        enc, delim, quote, rows = _load_text(data, encoding, delimiter, fmt)
        table = build_table(rows, header_row, source_format=fmt)
        table.meta.encoding = enc
        table.meta.delimiter = delim
        table.meta.quote_char = quote
        table.meta.decimal_separator = detect_decimal(rows[1:501])
    table.warnings = warnings + _warnings(table.meta)
    return table


def _warnings(meta: RawMeta) -> list[str]:
    out: list[str] = []
    if meta.total_rows == 0:
        out.append("Aucune ligne de données n'a été trouvée sous la ligne d'en-tête.")
    if not meta.header_detected:
        out.append(
            "Aucune ligne d'en-tête n'a été reconnue : les colonnes ont été nommées « Colonne_1 », "
            "« Colonne_2 »… Vous pouvez choisir la ligne d'en-tête manuellement."
        )
    elif meta.header_row and meta.header_row > 0:
        out.append(
            f"La ligne d'en-tête détectée est la ligne {meta.header_row + 1} : les "
            f"{meta.header_row} ligne(s) au-dessus (titre, notes) ne seront pas importées. "
            "Vous pouvez modifier ce choix."
        )
    if meta.header_multirow:
        out.append(
            "L'en-tête semble réparti sur plusieurs lignes : vérifiez les noms de colonnes "
            "proposés."
        )
    if meta.merged_ranges:
        out.append(
            f"La feuille contient {len(meta.merged_ranges)} plage(s) de cellules fusionnées : "
            "seule la première cellule de chaque plage contient la valeur."
        )
    if _multiple_tables(meta.table_blocks):
        out.append(
            "Plusieurs tableaux semblent présents sur la même feuille : ils devraient être séparés "
            "avant l'analyse."
        )
    if meta.total_rows > 500_000:
        out.append(
            "Le fichier dépasse 500 000 lignes : la limite de la formule actuelle peut s'appliquer."
        )
    if meta.encoding and meta.encoding not in ("utf-8", "utf-8-sig"):
        label = _ENCODING_LABELS.get(meta.encoding, meta.encoding)
        out.append(f"Encodage détecté : {label}. Les accents seront convertis automatiquement.")
    return out


def inspect_file(
    data: bytes, filename: str, sheet: str | None = None, header_row: int | None = None
) -> FileInspection:
    """Aperçu avant import : format, feuilles, encodage, séparateur, en-tête,
    50 premières lignes."""
    if not data:
        raise FileReadError("Le fichier est vide.")
    fmt = detect_format(data, filename)
    inspection = FileInspection(filename=filename, format=fmt, size_bytes=len(data))
    if fmt in EXCEL_FORMATS:
        grids = _excel_grids(data, fmt, None)
        selected = _pick_sheet(grids, sheet)
        sheets: list[SheetInfo] = []
        table = None
        for g in grids:
            t = build_table(
                g.rows,
                header_row if g is selected else None,
                source_format=fmt,
                sheet_name=g.name,
                merged=g.merged,
                text_numeric=g.text_numeric,
                date_cells=g.date_cells,
            )
            sheets.append(
                SheetInfo(
                    name=g.name,
                    rows=t.meta.total_rows,
                    cols=t.meta.total_columns,
                    has_merged_cells=bool(g.merged),
                    multiple_tables_suspected=_multiple_tables(t.meta.table_blocks),
                )
            )
            if g is selected:
                table = t
        assert table is not None
        inspection.sheets = sheets
        inspection.selected_sheet = selected.name
        if len(grids) > 1:
            inspection.warnings.append(
                f"Le classeur contient {len(grids)} feuilles : chaque feuille "
                "importée deviendra un jeu de données du projet."
            )
    else:
        enc, delim, quote, rows = _load_text(data, None, None, fmt)
        table = build_table(rows, header_row, source_format=fmt)
        table.meta.encoding = enc
        table.meta.delimiter = delim
        table.meta.quote_char = quote
        table.meta.decimal_separator = detect_decimal(rows[1:501])
        inspection.encoding = enc
        inspection.delimiter = delim
        inspection.quote_char = quote
        inspection.decimal_separator = table.meta.decimal_separator
        inspection.sheets = [
            SheetInfo(
                name=os.path.splitext(filename)[0] or "Données",
                rows=table.meta.total_rows,
                cols=table.meta.total_columns,
                multiple_tables_suspected=_multiple_tables(table.meta.table_blocks),
            )
        ]
        inspection.warnings.append(
            f"Séparateur détecté : {_DELIMITER_LABELS.get(delim, delim)} ; "
            f"séparateur décimal : « {table.meta.decimal_separator} »."
        )
    df = table.df
    inspection.header_row = table.meta.header_row
    inspection.columns = [str(c) for c in df.columns]
    inspection.detected_types = {
        str(name): ColumnData.from_series(df.iloc[:5000, i].rename(str(name)), i).detected_type
        for i, name in enumerate(df.columns)
    }
    inspection.preview_rows = [
        [v if v is None else str(v) for v in row]
        for row in df.head(PREVIEW_ROWS).itertuples(index=False, name=None)
    ]
    inspection.total_rows = table.meta.total_rows
    inspection.total_columns = table.meta.total_columns
    inspection.warnings.extend(_warnings(table.meta))
    return inspection
