"""Lecture des classeurs Excel (.xlsx via openpyxl, .xls via xlrd).

Les cellules sont restituées en texte, tel qu'Excel les affiche autant que
possible : les zéros en tête imposés par un format (« 00123 »), la notation
scientifique (« 6.22E+08 »), les pourcentages (« 12% »). Les vraies dates Excel
sont écrites au format ISO (« 2026-01-12 »), non ambigu. Un numéro de série
saisi comme simple nombre (« 45321 ») reste tel quel pour être détecté (TYP-04).
"""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from xml.etree import ElementTree

from app.profiling.values import parse_number


@dataclass
class SheetGrid:
    name: str
    rows: list[list[str | None]]
    merged: list[tuple[int, int, int, int]] = field(
        default_factory=list
    )  # r1, c1, r2, c2 (0-based)
    text_numeric: set[tuple[int, int]] = field(default_factory=set)
    date_cells: set[tuple[int, int]] = field(default_factory=set)


_ZEROS_FORMAT = re.compile(r"^0{2,}$")
_SCI_FORMAT = re.compile(r"0(?:\.(0+))?E\+0+", re.IGNORECASE)
_DECIMALS_FORMAT = re.compile(r"0\.(0+)")


def _is_text_number(value: str) -> bool:
    """Nombre saisi comme texte dans Excel (sans symbole ni unité)."""
    parsed = parse_number(value)
    return parsed is not None and parsed.symbol is None


def format_number(value: float | int, number_format: str | None) -> str:
    fmt = (number_format or "General").split(";")[0]
    if isinstance(value, bool):
        return "VRAI" if value else "FAUX"
    if _ZEROS_FORMAT.match(fmt) and float(value).is_integer():
        return str(int(value)).zfill(len(fmt))
    sci = _SCI_FORMAT.search(fmt)
    if sci:
        decimals = len(sci.group(1) or "")
        return f"{float(value):.{decimals}E}"
    if "%" in fmt:
        dec = _DECIMALS_FORMAT.search(fmt)
        decimals = len(dec.group(1)) if dec else 0
        return f"{float(value) * 100:.{decimals}f}%"
    if isinstance(value, int) or float(value).is_integer():
        if abs(value) < 1e15:
            return str(int(value))
    text = f"{float(value):.15g}"
    if "e" in text:
        text = f"{float(value):.6E}"
    return text


def format_temporal(value: datetime | date | time | timedelta) -> str:
    if isinstance(value, datetime):
        if value.hour == value.minute == value.second == 0 and value.microsecond == 0:
            return value.strftime("%Y-%m-%d")
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, date):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, time):
        return value.strftime("%H:%M:%S")
    return str(value)


def _merged_ranges_from_xml(data: bytes) -> dict[str, list[tuple[int, int, int, int]]]:
    """Lit les plages fusionnées directement dans le XML (compatible avec le mode lecture seule)."""
    from openpyxl.utils.cell import range_boundaries

    result: dict[str, list[tuple[int, int, int, int]]] = {}
    ns = {
        "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
    }
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            wb = ElementTree.fromstring(zf.read("xl/workbook.xml"))
            rels = ElementTree.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            targets = {r.get("Id"): r.get("Target") for r in rels.findall("rel:Relationship", ns)}
            for sheet in wb.findall("m:sheets/m:sheet", ns):
                rid = sheet.get(f"{{{ns['r']}}}id")
                target = targets.get(rid, "")
                path = target.lstrip("/") if target.startswith("/") else "xl/" + target
                try:
                    xml = zf.read(path).decode("utf-8", errors="replace")
                except KeyError:
                    continue
                ranges = []
                for ref in re.findall(r'<(?:\w+:)?mergeCell\s+ref="([A-Z]+\d+:[A-Z]+\d+)"', xml):
                    c1, r1, c2, r2 = range_boundaries(ref)
                    ranges.append((r1 - 1, c1 - 1, r2 - 1, c2 - 1))
                result[sheet.get("name")] = ranges
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError):
        return {}
    return result


def read_xlsx(
    data: bytes, only_sheet: str | None = None, names_only: bool = False
) -> list[SheetGrid]:
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    merged = _merged_ranges_from_xml(data)
    grids: list[SheetGrid] = []
    try:
        for ws in wb.worksheets:
            if only_sheet is not None and ws.title != only_sheet:
                grids.append(SheetGrid(ws.title, []))
                continue
            grid = SheetGrid(ws.title, [], merged.get(ws.title, []))
            if names_only:
                grids.append(grid)
                continue
            ws.reset_dimensions()
            for r, row in enumerate(ws.iter_rows(min_row=1, min_col=1)):
                values: list[str | None] = []
                for c, cell in enumerate(row):
                    value = getattr(cell, "value", None)
                    if value is None:
                        values.append(None)
                    elif isinstance(value, str):
                        values.append(value if value != "" else None)
                        if _is_text_number(value):
                            grid.text_numeric.add((r, c))
                    elif isinstance(value, (datetime, date, time, timedelta)):
                        values.append(format_temporal(value))
                        grid.date_cells.add((r, c))
                    elif isinstance(value, (int, float)):
                        values.append(format_number(value, getattr(cell, "number_format", None)))
                    else:
                        values.append(str(value))
                grid.rows.append(values)
            grids.append(grid)
    finally:
        wb.close()
    return grids


def read_xls(
    data: bytes, only_sheet: str | None = None, names_only: bool = False
) -> list[SheetGrid]:
    import xlrd

    try:
        book = xlrd.open_workbook(file_contents=data, formatting_info=True)
    except NotImplementedError:  # pragma: no cover - selon les fichiers
        book = xlrd.open_workbook(file_contents=data)
    grids: list[SheetGrid] = []
    for sh in book.sheets():
        if (only_sheet is not None and sh.name != only_sheet) or names_only:
            grids.append(SheetGrid(sh.name, []))
            continue
        merged = [(r1, c1, r2 - 1, c2 - 1) for r1, r2, c1, c2 in getattr(sh, "merged_cells", [])]
        grid = SheetGrid(sh.name, [], merged)
        for r in range(sh.nrows):
            values: list[str | None] = []
            for c in range(sh.ncols):
                cell = sh.cell(r, c)
                ctype = cell.ctype
                if ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
                    values.append(None)
                elif ctype == xlrd.XL_CELL_TEXT:
                    text = cell.value
                    values.append(text if text != "" else None)
                    if _is_text_number(text):
                        grid.text_numeric.add((r, c))
                elif ctype == xlrd.XL_CELL_DATE:
                    try:
                        values.append(
                            format_temporal(
                                xlrd.xldate.xldate_as_datetime(cell.value, book.datemode)
                            )
                        )
                        grid.date_cells.add((r, c))
                    except (ValueError, OverflowError):
                        values.append(format_number(cell.value, None))
                elif ctype == xlrd.XL_CELL_NUMBER:
                    fmt = None
                    try:
                        xf = book.xf_list[cell.xf_index]
                        fmt = book.format_map[xf.format_key].format_str
                    except (AttributeError, IndexError, KeyError):
                        fmt = None
                    values.append(format_number(cell.value, fmt))
                elif ctype == xlrd.XL_CELL_BOOLEAN:
                    values.append("VRAI" if cell.value else "FAUX")
                else:
                    values.append(None)
            grid.rows.append(values)
        grids.append(grid)
    return grids
