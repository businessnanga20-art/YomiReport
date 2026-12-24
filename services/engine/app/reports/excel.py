# ruff: noqa: E501
"""Rapport Excel (section 8.2) : synthèse, feuilles d'indicateurs avec graphiques natifs,
données propres et dictionnaire des données (xlsxwriter)."""

from __future__ import annotations

import datetime as dt
import io
import re
from typing import Any

import pandas as pd
import xlsxwriter
from xlsxwriter.workbook import Workbook
from xlsxwriter.worksheet import Worksheet

from app.io.export import MAX_EXCEL_ROWS, _cell_value
from app.reports.builder import SEVERITIES, SEVERITY_LABELS, ReportDocument, Section
from app.reports.svg import palette

SUMMARY_SHEET = "Synthèse"
DATA_SHEET = "Données propres"
DICTIONARY_SHEET = "Dictionnaire"
QUALITY_SHEET = "Qualité"
METHOD_SHEET = "Méthodologie"
_INVALID = re.compile(r"[\[\]:*?/\\]")

NATIVE_CHARTS = {
    "bar": "column",
    "stacked_bar": "column",
    "horizontal_bar": "bar",
    "line": "line",
    "area": "area",
    "pie": "pie",
    "donut": "doughnut",
}


def sheet_name(title: str, used: set[str]) -> str:
    """Nom de feuille Excel valide (31 caractères, sans caractères interdits) et unique."""
    base = _INVALID.sub(" ", title).strip().strip("'")[:31] or "Feuille"
    name, n = base, 2
    while name.lower() in {u.lower() for u in used}:
        suffix = f" ({n})"
        name = base[: 31 - len(suffix)] + suffix
        n += 1
    used.add(name)
    return name


class _Formats:
    def __init__(self, wb: Workbook, brand: str) -> None:
        self.title = wb.add_format({"bold": True, "font_size": 18, "font_color": "#0E1220"})
        self.subtitle = wb.add_format({"font_size": 11, "font_color": "#5B6475"})
        self.h2 = wb.add_format({"bold": True, "font_size": 12, "font_color": brand, "bottom": 2, "bottom_color": brand})
        self.label = wb.add_format({"font_color": "#5B6475", "font_size": 9})
        self.text = wb.add_format({"text_wrap": True, "valign": "top"})
        self.bold = wb.add_format({"bold": True})
        self.header = wb.add_format({"bold": True, "font_color": "#FFFFFF", "bg_color": brand, "border": 1, "border_color": brand, "text_wrap": True, "valign": "vcenter"})
        self.cell = wb.add_format({"border": 1, "border_color": "#E3E7EF", "valign": "top", "text_wrap": True})
        self.int = wb.add_format({"num_format": "#,##0", "border": 1, "border_color": "#E3E7EF"})
        self.dec = wb.add_format({"num_format": "#,##0.00", "border": 1, "border_color": "#E3E7EF"})
        self.pct = wb.add_format({"num_format": "0.0%", "border": 1, "border_color": "#E3E7EF"})
        self.pts = wb.add_format({"num_format": '+0.0" pts";-0.0" pts"', "border": 1, "border_color": "#E3E7EF"})
        self.big = wb.add_format({"bold": True, "font_size": 16, "num_format": "#,##0.##", "border": 1, "border_color": "#E3E7EF"})
        self.green = wb.add_format({"bg_color": "#ECFDF5", "font_color": "#047857", "border": 1, "border_color": "#E3E7EF"})
        self.orange = wb.add_format({"bg_color": "#FFFBEB", "font_color": "#B45309", "border": 1, "border_color": "#E3E7EF"})
        self.red = wb.add_format({"bg_color": "#FEF2F2", "font_color": "#B91C1C", "border": 1, "border_color": "#E3E7EF"})
        self.error = wb.add_format({"font_color": "#B91C1C", "text_wrap": True})
        self.date = wb.add_format({"num_format": "dd/mm/yyyy"})
        self.datetime = wb.add_format({"num_format": "dd/mm/yyyy hh:mm"})
        self.d_int = wb.add_format({"num_format": "#,##0"})
        self.d_dec = wb.add_format({"num_format": "#,##0.00"})


def _number_format(col: dict[str, Any], f: _Formats):
    if col.get("compare") == "pct" or col.get("type") == "percent":
        return f.pct
    if col.get("type") == "points":
        return f.pts
    if col.get("type") == "integer":
        return f.int
    return f.dec



def _write_summary(wb: Workbook, ws: Worksheet, doc: ReportDocument, f: _Formats, logo: tuple[bytes, str] | None) -> None:
    ws.hide_gridlines(2)
    ws.set_column("A:A", 38)
    ws.set_column("B:E", 20)
    row = 0
    if logo:
        data, ext = logo
        try:
            ws.insert_image(0, 4, f"logo.{ext}", {"image_data": io.BytesIO(data), "x_scale": 0.5, "y_scale": 0.5, "object_position": 3})
        except Exception:  # pragma: no cover - image illisible : ignorée
            pass
    ws.write(row, 0, doc.title, f.title)
    row += 1
    ws.write(row, 0, doc.organization + (f" · {doc.subtitle}" if doc.subtitle else ""), f.subtitle)
    row += 2
    for label, value in (
        ("Période", doc.period_label or "Toutes les données"),
        ("Source", (doc.dataset_name or "—") + (f" (version {doc.version_number})" if doc.version_number else "")),
        ("Date du rapport", doc.generated_label),
    ):
        ws.write(row, 0, label, f.label)
        ws.write(row, 1, value, f.bold)
        row += 1
    row += 1
    ws.write(row, 0, "Résumé exécutif", f.h2)
    row += 1
    ws.merge_range(row, 0, row, 4, doc.commentary.summary or "—", f.text)
    ws.set_row(row, max(30, 15 * (len(doc.commentary.summary) // 110 + 1)))
    row += 2
    for title, lines in (("Points forts", doc.commentary.strengths), ("Points d'attention", doc.commentary.attention)):
        ws.write(row, 0, title, f.bold)
        row += 1
        for line in lines or ["—"]:
            ws.merge_range(row, 0, row, 4, f"• {line}", f.text)
            ws.set_row(row, max(15, 15 * (len(line) // 110 + 1)))
            row += 1
        row += 1
    if doc.kpis:
        ws.write(row, 0, "Indicateurs clés", f.h2)
        row += 1
        headers = ["Indicateur", "Valeur", "Période précédente", "Évolution", "Statut"]
        for c, h in enumerate(headers):
            ws.write(row, c, h, f.header)
        row += 1
        status_fmt = {"vert": f.green, "orange": f.orange, "rouge": f.red}
        status_txt = {"vert": "Objectif atteint", "orange": "À surveiller", "rouge": "En retard"}
        for k in doc.kpis:
            ws.write(row, 0, k.name, f.cell)
            if k.error:
                ws.merge_range(row, 1, row, 4, k.error, f.error)
            else:
                fmt = f.pct if k.format == "pourcentage" else f.dec
                if isinstance(k.value, (int, float)):
                    ws.write_number(row, 1, k.value, fmt)
                else:
                    ws.write(row, 1, k.value_text, f.cell)
                if isinstance(k.previous, (int, float)):
                    ws.write_number(row, 2, k.previous, fmt)
                else:
                    ws.write(row, 2, "—", f.cell)
                if isinstance(k.pct, (int, float)):
                    ws.write_number(row, 3, k.pct, f.pct)
                else:
                    ws.write(row, 3, "—", f.cell)
                ws.write(row, 4, status_txt.get(k.status or "", "—"), status_fmt.get(k.status or "", f.cell))
            row += 1
        row += 1
    if doc.quality and doc.quality.score is not None:
        ws.write(row, 0, "Qualité des données", f.h2)
        row += 1
        ws.write(row, 0, "Score de qualité (sur 100)", f.cell)
        ws.write_number(row, 1, round(doc.quality.score, 1), f.big)
        row += 1
        for s in SEVERITIES:
            ws.write(row, 0, f"Anomalies {SEVERITY_LABELS[s].lower()}s restantes", f.cell)
            ws.write_number(row, 1, doc.quality.open_by_severity.get(s, 0), f.int)
            row += 1
    if doc.warnings:
        row += 1
        ws.merge_range(row, 0, row, 4, " ".join(doc.warnings), f.error)


def _native_chart(wb: Workbook, ws: Worksheet, sname: str, s: Section, first_row: int, n_rows: int, colors: list[str]) -> None:
    result = s.result or {}
    cols = result.get("columns") or []
    dims = [i for i, c in enumerate(cols) if c.get("role") == "dimension"]
    if not dims or n_rows == 0:
        return
    chart_type = s.chart or result.get("chart") or "bar"
    if result.get("comparison"):
        measure_idx = [i for i, c in enumerate(cols) if c.get("compare") in ("a", "b")][:2]
        chart_type = "bar"
    else:
        measure_idx = [i for i, c in enumerate(cols) if c.get("role") == "measure"][:4]
    if not measure_idx or chart_type not in NATIVE_CHARTS or len(dims) > 1:
        return
    kind = NATIVE_CHARTS[chart_type]
    options: dict[str, Any] = {"type": kind}
    if chart_type == "stacked_bar":
        options["subtype"] = "stacked"
    chart = wb.add_chart(options)
    last = first_row + min(n_rows, 50)
    for k, mi in enumerate(measure_idx if kind not in ("pie", "doughnut") else measure_idx[:1]):
        series: dict[str, Any] = {
            "name": [sname, first_row - 1, mi],
            "categories": [sname, first_row, dims[0], last - 1, dims[0]],
            "values": [sname, first_row, mi, last - 1, mi],
        }
        if kind in ("pie", "doughnut"):
            series["points"] = [{"fill": {"color": colors[i % len(colors)]}} for i in range(last - first_row)]
            series["data_labels"] = {"percentage": True}
        elif kind == "line":
            series["line"] = {"color": colors[k % len(colors)], "width": 2.25}
            series["marker"] = {"type": "circle", "size": 5, "fill": {"color": "#FFFFFF"}, "border": {"color": colors[k % len(colors)]}}
        else:
            series["fill"] = {"color": colors[k % len(colors)]}
            series["border"] = {"none": True}
        chart.add_series(series)
    chart.set_title({"name": s.title[:120], "name_font": {"size": 11, "bold": True}})
    chart.set_legend({"position": "bottom"} if len(measure_idx) > 1 or kind in ("pie", "doughnut") else {"none": True})
    chart.set_chartarea({"border": {"none": True}})
    if kind not in ("pie", "doughnut"):
        chart.set_y_axis({"major_gridlines": {"visible": True, "line": {"color": "#E3E7EF"}}, "line": {"none": True}})
    chart.set_size({"width": 620, "height": 330})
    ws.insert_chart(1, len(cols) + 1, chart, {"x_offset": 15, "y_offset": 5})


def _write_section(wb: Workbook, ws: Worksheet, sname: str, s: Section, f: _Formats, colors: list[str]) -> None:
    ws.write(0, 0, s.title, f.title)
    result = s.result or {}
    cols = result.get("columns") or []
    rows = result.get("rows") or []
    if s.error:
        ws.write(2, 0, f"Cette analyse n'a pas pu être calculée : {s.error}", f.error)
        return
    start = 2
    if s.summary:
        ws.write(1, 0, s.summary, f.subtitle)
    if not cols:
        return
    data = []
    for r in rows[:MAX_EXCEL_ROWS - 10]:
        line = []
        for c in cols:
            v = r.get(c["key"])
            line.append(v if isinstance(v, (int, float, str)) or v is None else str(v))
        data.append(line)
    table_cols = []
    for c in cols:
        spec: dict[str, Any] = {"header": str(c.get("label") or c["key"])[:255], "header_format": f.header}
        if c.get("role") == "measure":
            spec["format"] = _number_format(c, f)
        table_cols.append(spec)
    last_row = start + max(1, len(data))
    ws.add_table(
        start,
        0,
        last_row,
        len(cols) - 1,
        {"data": data, "columns": table_cols, "style": "Table Style Light 9", "autofilter": len(data) > 1},
    )
    for i, c in enumerate(cols):
        width = max(12, min(40, max([len(str(c.get("label") or ""))] + [len(str(r.get(c["key"]) or "")) for r in rows[:200]]) + 2))
        ws.set_column(i, i, width)
    row = last_row + 2
    if s.note:
        ws.write(row, 0, "Commentaire", f.bold)
        ws.write(row + 1, 0, s.note, f.text)
        row += 3
    for line in s.method:
        ws.write(row, 0, line, f.label)
        row += 1
    _native_chart(wb, ws, sname, s, start + 1, len(data), colors)


def _write_data(ws: Worksheet, df: pd.DataFrame, f: _Formats) -> None:
    columns = list(df.columns)
    for c, name in enumerate(columns):
        ws.write_string(0, c, str(name), f.header)
        ws.set_column(c, c, max(10, min(40, len(str(name)) + 4)))
    ws.freeze_panes(1, 0)
    limit = min(len(df), MAX_EXCEL_ROWS)
    for c, name in enumerate(columns):
        series = df[name]
        number_format = f.d_int if pd.api.types.is_integer_dtype(series) else (f.d_dec if pd.api.types.is_float_dtype(series) else None)
        for r, raw in enumerate(series.tolist()[:limit], start=1):
            value = _cell_value(raw)
            if value is None:
                continue
            if isinstance(value, bool):
                ws.write_boolean(r, c, value)
            elif isinstance(value, (int, float)):
                ws.write_number(r, c, value, number_format)
            elif isinstance(value, (dt.datetime, dt.date)):
                ws.write_datetime(r, c, value, f.date)
            else:
                ws.write_string(r, c, str(value)[:32767])
    if columns:
        ws.autofilter(0, 0, max(1, limit), len(columns) - 1)


def _write_dictionary(ws: Worksheet, doc: ReportDocument, f: _Formats) -> None:
    headers = ["Colonne", "Type", "Rôle", "Valeurs manquantes", "Valeurs distinctes", "Donnée personnelle"]
    data = [
        [d["name"], d["type"], d["role"], d["missing_rate"], d["distinct"], "Oui" if d["sensitive"] else "Non"]
        for d in doc.dictionary
    ]
    ws.add_table(
        0,
        0,
        max(1, len(data)),
        len(headers) - 1,
        {
            "data": data,
            "columns": [
                {"header": h, "header_format": f.header, **({"format": f.pct} if h == "Valeurs manquantes" else {})}
                for h in headers
            ],
            "style": "Table Style Light 9",
        },
    )
    ws.set_column(0, 0, 32)
    ws.set_column(1, 2, 20)
    ws.set_column(3, 5, 18)


def _write_quality(ws: Worksheet, doc: ReportDocument, f: _Formats) -> None:
    q = doc.quality
    if not q:
        return
    ws.write(0, 0, "Qualité des données", f.title)
    ws.write(1, 0, f"Audit du {q.audit_date}", f.subtitle)
    ws.write(3, 0, "Score de qualité", f.bold)
    ws.write(3, 1, round(q.score, 1) if q.score is not None else "—", f.big)
    row = 5
    for label, v in q.dimensions:
        ws.write(row, 0, label, f.cell)
        if v is not None:
            ws.write_number(row, 1, round(v, 1), f.dec)
        row += 1
    row += 1
    headers = ["Famille", "Bloquantes", "Importantes", "Mineures", "Restantes", "Lignes concernées"]
    data = [[fam["label"], fam["bloquante"], fam["importante"], fam["mineure"], fam["open"], fam["rows"]] for fam in q.by_family]
    if data:
        ws.add_table(row, 0, row + len(data), len(headers) - 1, {"data": data, "columns": [{"header": h, "header_format": f.header} for h in headers], "style": "Table Style Light 9"})
        row += len(data) + 2
    if q.corrections:
        ws.write(row, 0, "Corrections appliquées", f.h2)
        row += 1
        cdata = [[c["description"], c["rows"], c["date"]] for c in q.corrections]
        ws.add_table(row, 0, row + len(cdata), 2, {"data": cdata, "columns": [{"header": h, "header_format": f.header} for h in ("Correction", "Lignes", "Date")], "style": "Table Style Light 9"})
    ws.set_column(0, 0, 60)
    ws.set_column(1, 5, 14)


def build_workbook(
    doc: ReportDocument,
    data: pd.DataFrame | None = None,
    logo: tuple[bytes, str] | None = None,
) -> bytes:
    """Classeur Excel complet du rapport."""
    buffer = io.BytesIO()
    wb = xlsxwriter.Workbook(
        buffer,
        {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False, "strings_to_numbers": False},
    )
    wb.set_properties({"title": doc.title, "company": doc.organization, "comments": "Généré avec YomiReport"})
    f = _Formats(wb, doc.brand)
    colors = palette(doc.colors or doc.brand)
    used: set[str] = set()
    summary = wb.add_worksheet(sheet_name(SUMMARY_SHEET, used))
    _write_summary(wb, summary, doc, f, logo)
    for i, s in enumerate(doc.sections, start=1):
        sname = sheet_name(f"{i}. {s.title}", used)
        _write_section(wb, wb.add_worksheet(sname), sname, s, f, colors)
    if doc.quality:
        _write_quality(wb.add_worksheet(sheet_name(QUALITY_SHEET, used)), doc, f)
    if data is not None and len(data.columns):
        _write_data(wb.add_worksheet(sheet_name(DATA_SHEET, used)), data, f)
    if doc.dictionary:
        _write_dictionary(wb.add_worksheet(sheet_name(DICTIONARY_SHEET, used)), doc, f)
    method = wb.add_worksheet(sheet_name(METHOD_SHEET, used))
    method.set_column(0, 0, 120)
    method.write(0, 0, "Méthodologie", f.title)
    for r, line in enumerate(doc.methodology, start=2):
        method.write(r, 0, line, f.text)
    summary.activate()
    wb.close()
    return buffer.getvalue()
