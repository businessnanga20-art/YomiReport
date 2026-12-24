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
from app.reports.svg import palette, table_of
from app.reports.svg_more import office_format

SUMMARY_SHEET = "Synthèse"
DATA_SHEET = "Données propres"
DICTIONARY_SHEET = "Dictionnaire"
QUALITY_SHEET = "Qualité"
METHOD_SHEET = "Méthodologie"
_INVALID = re.compile(r"[\[\]:*?/\\]")

NATIVE_CHARTS: dict[str, tuple[str, str | None]] = {
    "bar": ("column", None),
    "horizontal_bar": ("bar", None),
    "stacked_bar": ("column", "stacked"),
    "percent_bar": ("column", "percent_stacked"),
    "horizontal_stacked_bar": ("bar", "stacked"),
    "horizontal_percent_bar": ("bar", "percent_stacked"),
    "line": ("line", None),
    "area": ("area", None),
    "stacked_area": ("area", "stacked"),
    "percent_area": ("area", "percent_stacked"),
    "pie": ("pie", None),
    "donut": ("doughnut", None),
    "radar": ("radar", "with_markers"),
    "scatter": ("scatter", None),
}
# Modèles qu'Excel ne laisse pas construire depuis un fichier : le plus proche.
NEAREST = {"funnel": "horizontal_bar", "treemap": "horizontal_bar", "map": "horizontal_bar", "sunburst": "horizontal_stacked_bar", "bump": "line", "bubble": "scatter"}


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
    ws.write(row, 0, "L'essentiel", f.h2)
    row += 1
    ws.merge_range(row, 0, row, 4, doc.commentary.summary or "—", f.text)
    ws.set_row(row, max(30, 15 * (len(doc.commentary.summary) // 110 + 1)))
    row += 2
    for title, lines in (("À retenir", doc.commentary.strengths), ("À surveiller", doc.commentary.attention)):
        ws.write(row, 0, title, f.bold)
        row += 1
        for line in lines or ["Rien de particulier."]:
            ws.merge_range(row, 0, row, 4, f"• {line}", f.text)
            ws.set_row(row, max(15, 15 * (len(line) // 110 + 1)))
            row += 1
        row += 1
    if doc.brief:
        b = doc.brief
        for title, intro, points in (
            ("Le contexte", b["context"], []),
            ("Les données", b["data"], []),
            ("Ce qui n'allait pas", b["problems_intro"], b["problems"]),
            ("Ce qui a été fait", b["solutions_intro"], b["solutions"]),
        ):
            if not intro and not points:
                continue
            ws.write(row, 0, title, f.h2)
            row += 1
            for line in [intro, *(f"{p['title']}. {p['text']}" for p in points)]:
                if line:
                    ws.merge_range(row, 0, row, 4, line, f.text)
                    ws.set_row(row, max(15, 15 * (len(line) // 105 + 1)))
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
        ws.write(row, 0, "Fiabilité (sur 100)", f.cell)
        ws.write_number(row, 1, round(doc.quality.score, 1), f.big)
        row += 1
        for s in SEVERITIES:
            ws.write(row, 0, f"Anomalies {SEVERITY_LABELS[s].lower()}s restantes", f.cell)
            ws.write_number(row, 1, doc.quality.open_by_severity.get(s, 0), f.int)
            row += 1
    if doc.warnings:
        row += 1
        ws.merge_range(row, 0, row, 4, " ".join(doc.warnings), f.error)


def _native_chart(wb: Workbook, ws: Worksheet, sname: str, s: Section, colors: list[str], f: _Formats) -> None:
    """Graphique natif, alimenté par un petit tableau « Données du graphique » posé sous lui."""
    result = s.result or {}
    t = table_of(result)
    kind = s.chart or result.get("chart") or "bar"
    if t is None or kind in {"table", "kpi", "gauge"}:
        return
    two = len(t["dims"]) >= 2
    if t["comparison"]:
        kind = "bar"
    kind = NEAREST.get(kind, kind)
    cats: list[Any] = [str(c) for c in t["cats"][:60]]
    series: list[tuple[str, list[float | None]]] = [(str(n), list(v[:60])) for n, v in t["series"]]
    left = len(result.get("columns") or []) + 1
    matrix = two and kind in {"heatmap", "pivot"}
    if matrix:
        series = [(g, [t["cells"].get((c, g)) for c in t["cats"][:60]]) for g in t["groups"][:40]]
    elif two and kind in {"pareto", "waterfall", "histogram", "pie", "donut"}:
        series = [(t["measures"][0]["label"], [sum(v[i] or 0 for _, v in series) for i in range(len(cats))])]
    line: int | None = None  # série tracée en courbe sur l'axe de droite
    hide_first = False
    gap: int | None = 60
    base = kind
    if kind in {"pareto", "pie", "donut"}:
        pairs = sorted(zip(cats, series[0][1], strict=True), key=lambda x: -(x[1] or 0))
        if kind != "pareto" and len(pairs) > 7:
            pairs = [*pairs[:6], ("Autres", sum(v or 0 for _, v in pairs[6:]))]
        cats, first = [c for c, _ in pairs], [v for _, v in pairs]
        series = [(series[0][0], first)]
        if kind == "pareto":
            total, acc, share = sum(v or 0 for v in first) or 1, 0.0, []
            for v in first:
                acc += v or 0
                share.append(acc / total)
            series.append(("Part cumulée", share))
            base, line = "bar", 1
    elif kind == "combo" and len(series) >= 2 and not two:
        series, base, line = series[:2], "bar", 1
    elif kind == "histogram":
        base, gap = "bar", 5
    elif kind == "waterfall":
        acc, low, up, down = 0.0, [], [], []
        for v in series[0][1]:
            low.append(min(acc, acc + (v or 0)))
            up.append(v if (v or 0) >= 0 else None)
            down.append(-v if v is not None and v < 0 else None)
            acc += v or 0
        base = "bar"
        if min([*low, acc], default=0) >= 0:
            n = len(cats)
            cats = [*cats, "Total"]
            series = [("Base", [*low, None]), ("Hausse", [*up, None]), ("Baisse", [*down, None]), ("Total", [*[None] * n, acc])]
            base, hide_first, gap = "stacked_bar", True, 40
    elif kind == "pyramid" and len(series) == 2:
        series = [(series[0][0], [-(v or 0) for v in series[0][1]]), series[1]]
        base, gap = "horizontal_stacked_bar", 15
    if base == "scatter" and (two or len(series) < 2):
        base = "bar"

    top = 2 if matrix else 21
    ws.write(top - 1, left, "Tableau croisé" if matrix else "Données du graphique", f.label)
    ws.write(top, left, str(t["dims"][0].get("label") or ""), f.header)
    number = f.pct if t["measures"][0].get("type") == "percent" else f.int
    for k, (name, values) in enumerate(series):
        ws.write(top, left + 1 + k, name[:255], f.header)
        for i, v in enumerate(values):
            if v is not None:
                ws.write_number(top + 1 + i, left + 1 + k, v, f.pct if name == "Part cumulée" else number)
    for i, c in enumerate(cats):
        ws.write_string(top + 1 + i, left, c, f.cell)
    last = top + len(cats)
    ws.set_column(left, left, 24)
    ws.set_column(left + 1, left + max(1, len(series)), 14)
    if matrix:
        ws.conditional_format(top + 1, left + 1, last, left + len(series), {"type": "2_color_scale", "min_color": "#FFFFFF", "max_color": colors[0]})
        return
    if base not in NATIVE_CHARTS:
        return  # boîtes à moustaches, boursier : le tableau suffit
    kind_x, subtype = NATIVE_CHARTS[base]
    plain = "0%" if t["measures"][0].get("type") == "percent" else office_format([v for k, (_, vs) in enumerate(series) if k != line for v in vs])
    negative = any((v or 0) < 0 for _, vs in series for v in vs)
    options: dict[str, Any] = {"type": kind_x, **({"subtype": subtype} if subtype else {})}
    chart = wb.add_chart(options)
    curve = wb.add_chart({"type": "line"}) if line is not None else None
    circular = kind_x in ("pie", "doughnut")

    def ref(col: int) -> list[Any]:
        return [sname, top + 1, col, last, col]

    for k, (name, _) in enumerate(series[:1] if circular else series):
        if kind_x == "scatter":
            if k != 1:
                continue
            chart.add_series({"name": [sname, top, left + 2], "categories": ref(left + 1), "values": ref(left + 2), "marker": {"type": "circle", "size": 8, "fill": {"color": colors[0]}, "border": {"color": "#FFFFFF"}}})
            continue
        color = "#94A3B8" if name == "Autres" else colors[k % len(colors)]
        if hide_first:
            color = ["#FFFFFF", colors[1], colors[3], colors[0]][k]
        one: dict[str, Any] = {"name": [sname, top, left + 1 + k], "categories": ref(left), "values": ref(left + 1 + k)}
        if circular:
            one["points"] = [{"fill": {"color": "#94A3B8" if c == "Autres" else colors[i % len(colors)]}} for i, c in enumerate(cats)]
            one["data_labels"] = {"percentage": True, "font": {"color": "#FFFFFF", "bold": True}}
        elif k == line or kind_x in ("line", "radar"):
            color = colors[2] if k == line else color
            one["line"] = {"color": color, "width": 2.25}
            one["marker"] = {"type": "circle", "size": 5, "fill": {"color": "#FFFFFF"}, "border": {"color": color}}
        else:
            one["fill"] = {"none": True} if hide_first and k == 0 else {"color": color}
            one["border"] = {"none": True}
            if kind_x in ("column", "bar") and gap is not None:
                one["gap"] = gap
            if len(series) == 1 and len(cats) <= 16 and kind_x != "area":
                one["data_labels"] = {"value": True, "num_format": plain}
        if k == line and curve is not None:
            curve.add_series({**one, "y2_axis": True})
        else:
            chart.add_series(one)
    if curve is not None:
        chart.combine(curve)
        curve.set_y2_axis({"num_format": "0%" if kind == "pareto" else office_format(series[1][1]), **({"max": 1, "min": 0} if kind == "pareto" else {}), "major_gridlines": {"visible": False}})
    chart.set_title({"name": s.title[:120], "name_font": {"size": 11, "bold": True}})
    if hide_first:
        chart.set_legend({"none": True})
    else:
        chart.set_legend({"position": "bottom"} if (len(series) > 1 and kind_x != "scatter") or circular else {"none": True})
    chart.set_chartarea({"border": {"none": True}})
    if not circular and kind_x != "radar":
        grid: dict[str, Any] = {"major_gridlines": {"visible": True, "line": {"color": "#E3E7EF"}}, "line": {"none": True}, "num_format": "0%" if subtype == "percent_stacked" else plain}
        if kind_x == "bar":
            chart.set_x_axis({**grid, **({"num_format": "#,##0;#,##0"} if kind == "pyramid" else {}), "visible": len(series) > 1 or len(cats) > 16})
            chart.set_y_axis({"label_position": "low"} if kind == "pyramid" else {"reverse": True, "interval_unit": 1})
        elif kind_x == "scatter":
            chart.set_x_axis({"name": series[0][0][:80], "num_format": office_format(series[0][1])})
            chart.set_y_axis({**grid, "name": series[1][0][:80], "num_format": office_format(series[1][1])})
        else:
            chart.set_y_axis(grid)
            if negative:
                chart.set_x_axis({"label_position": "low"})
    chart.set_size({"width": 640, "height": 340})
    ws.insert_chart(1, left, chart, {"x_offset": 5, "y_offset": 5})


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
    if data:
        _native_chart(wb, ws, sname, s, colors, f)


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
    wb.set_properties({"title": doc.title, "company": doc.organization, "comments": "Réalisé avec YomiReport"})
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
