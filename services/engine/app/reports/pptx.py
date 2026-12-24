# ruff: noqa: E501
"""Présentation PowerPoint (section 8) : diapositives modifiables, graphiques natifs, notes de l'orateur.

Même contenu que le rapport PDF (:class:`ReportDocument`) : les libellés issus de
colonnes personnelles sont déjà masqués.
"""

from __future__ import annotations

import base64
import io
import re
from typing import Any

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

from app.reports.builder import Kpi, ReportDocument, Section, fmt_cell

FONT = "Calibri"
INK, MUTED, LINE, CARD = "0F172A", "64748B", "E2E8F0", "F8FAFC"
STATUS = {"vert": ("15803D", "Objectif atteint"), "orange": ("B45309", "À surveiller"), "rouge": ("B91C1C", "Objectif non atteint")}
PALETTE = ["0D9488", "D97706", "DB2777", "2563EB", "65A30D", "7C3AED", "475569"]
MAX_KPIS, MAX_CATEGORIES, MAX_POINTS, MAX_SERIES, MAX_ROWS = 6, 12, 60, 6, 9
W, H, M = 13.333, 7.5, 0.7

_CHARTS = {
    "bar": XL_CHART_TYPE.COLUMN_CLUSTERED,
    "horizontal_bar": XL_CHART_TYPE.BAR_CLUSTERED,
    "stacked_bar": XL_CHART_TYPE.COLUMN_STACKED,
    "line": XL_CHART_TYPE.LINE_MARKERS,
    "area": XL_CHART_TYPE.AREA,
    "pie": XL_CHART_TYPE.PIE,
    "donut": XL_CHART_TYPE.DOUGHNUT,
}


def _rgb(value: str) -> RGBColor:
    return RGBColor.from_string(value.lstrip("#").upper())


def _clean(text: Any) -> str:
    """Retire les caractères de contrôle interdits dans un fichier Office."""
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(text or ""))


def _cut(text: Any, limit: int) -> str:
    s = " ".join(_clean(text).split())
    if len(s) <= limit:
        return s
    return s[:limit].rsplit(" ", 1)[0].rstrip(",;:. ") + "…"


def _num(value: Any) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


class _Deck:
    def __init__(self, doc: ReportDocument) -> None:
        self.doc = doc
        self.brand = doc.brand.lstrip("#")
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Inches(W), Inches(H)
        self.number = 0

    # ---------------------------------------------------------------- éléments

    def text(self, slide: Any, x: float, y: float, w: float, h: float, paragraphs: list[str] | str, *, size: float = 16, color: str = INK, bold: bool = False, align: Any = PP_ALIGN.LEFT, anchor: Any = MSO_ANCHOR.TOP, space: float = 0) -> Any:
        box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        tf = box.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = anchor
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        lines = [paragraphs] if isinstance(paragraphs, str) else paragraphs
        for i, line in enumerate(lines):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = align
            p.space_after = Pt(space)
            r = p.add_run()
            r.text = _clean(line)
            r.font.name, r.font.size, r.font.bold = FONT, Pt(size), bold
            r.font.color.rgb = _rgb(color)
        return box

    def box(self, slide: Any, x: float, y: float, w: float, h: float, fill: str, line: str | None = None) -> Any:
        s = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
        s.fill.solid()
        s.fill.fore_color.rgb = _rgb(fill)
        s.shadow.inherit = False
        if line:
            s.line.color.rgb = _rgb(line)
            s.line.width = Pt(0.75)
        else:
            s.line.fill.background()
        return s

    def slide(self, title: str, notes: list[str | None]) -> Any:
        """Diapositive de contenu : vrai titre (plan, accessibilité), pied de page, notes."""
        self.number += 1
        slide = self.prs.slides.add_slide(self.prs.slide_layouts[5])
        t = slide.shapes.title
        t.left, t.top, t.width, t.height = Inches(M), Inches(0.45), Inches(W - 2 * M), Inches(0.95)
        self._title(t, title, 28, INK)
        d = self.doc
        foot = " · ".join(x for x in (d.organization, d.period_label, d.footer) if x)
        self.text(slide, M, 7.0, 10, 0.3, _cut(foot, 120), size=11, color=MUTED)
        self.text(slide, W - M - 1.5, 7.0, 1.5, 0.3, str(self.number + 1), size=11, color=MUTED, align=PP_ALIGN.RIGHT)
        self.notes(slide, notes)
        return slide

    def _title(self, shape: Any, title: str, size: float, color: str) -> None:
        tf = shape.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        tf.margin_left = tf.margin_right = 0
        tf.text = _cut(title, 110)
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.LEFT
        f = p.runs[0].font if p.runs else p.font
        f.name, f.size, f.bold = FONT, Pt(size), True
        f.color.rgb = _rgb(color)

    def notes(self, slide: Any, parts: list[str | None]) -> None:
        text = "\n\n".join(_clean(p) for p in parts if p)
        if text:
            slide.notes_slide.notes_text_frame.text = text[:6000]

    # ------------------------------------------------------------ diapositives

    def cover(self) -> None:
        d = self.doc
        slide = self.prs.slides.add_slide(self.prs.slide_layouts[5])
        self.box(slide, 0, 0, W, H, self.brand)
        t = slide.shapes.title
        slide.shapes._spTree.remove(t._element)
        slide.shapes._spTree.append(t._element)
        t.left, t.top, t.width, t.height = Inches(M), Inches(2.3), Inches(W - 2 * M), Inches(1.6)
        light = self._on_brand()
        self._title(t, d.title, 40, light)
        lines = [x for x in (d.subtitle, d.period_label) if x]
        if lines:
            self.text(slide, M, 4.05, W - 2 * M, 1.0, [_cut(x, 140) for x in lines], size=20, color=light, space=6)
        self.text(slide, M, 6.55, W - 2 * M, 0.4, f"{d.organization} · {d.generated_label}", size=14, color=light)
        if d.logo_data_uri and "base64," in d.logo_data_uri and "svg" not in d.logo_data_uri[:40]:
            try:
                raw = base64.b64decode(d.logo_data_uri.split("base64,", 1)[1])
                pic = slide.shapes.add_picture(io.BytesIO(raw), Inches(M), Inches(0.7), height=Inches(0.9))
                if pic.width > Inches(4):
                    pic.height = Emu(int(pic.height * Inches(4) / pic.width))
                    pic.width = Inches(4)
            except Exception:  # logo illisible : la présentation reste utile sans lui
                pass
        source = f"Source : « {d.dataset_name} »" if d.dataset_name else None
        self.notes(slide, [source, d.commentary.summary])

    def _on_brand(self) -> str:
        r, g, b = (int(self.brand[i : i + 2], 16) for i in (0, 2, 4))
        return "FFFFFF" if (0.299 * r + 0.587 * g + 0.114 * b) < 160 else INK

    def summary(self) -> None:
        c = self.doc.commentary
        if not (c.summary or c.strengths or c.attention):
            return
        slide = self.slide("L'essentiel", [c.summary, *c.strengths, *c.attention])
        self.text(slide, M, 1.5, W - 2 * M, 1.3, _cut(c.summary, 330), size=18)
        half = (W - 2 * M - 0.6) / 2
        for i, (label, items, color) in enumerate((("Points forts", c.strengths, "15803D"), ("Points d'attention", c.attention, "B45309"))):
            x = M + i * (half + 0.6)
            self.text(slide, x, 3.05, half, 0.4, label, size=18, color=color, bold=True)
            self.text(slide, x, 3.55, half, 3.2, [_cut(t, 150) for t in items[:4]] or ["—"], size=15, space=9)

    def kpis(self, kpis: list[Kpi]) -> None:
        valid = [k for k in kpis if not k.error and k.value is not None]
        for start in range(0, len(valid), MAX_KPIS):
            chunk = valid[start : start + MAX_KPIS]
            notes = [f"{k.name} : {k.value_text}" + (f" (période précédente : {k.previous_text}, {k.pct_text})" if k.previous_text and k.pct_text else "") for k in chunk]
            slide = self.slide("Indicateurs clés" + (" (suite)" if start else ""), ["\n".join(notes)])
            cols = 3 if len(chunk) > 4 or len(chunk) == 3 else max(1, min(2, len(chunk)))
            rows = -(-len(chunk) // cols)
            gap = 0.3
            w = (W - 2 * M - gap * (cols - 1)) / cols
            h = min(2.45, (5.2 - gap * (rows - 1)) / rows)
            for i, k in enumerate(chunk):
                x, y = M + (i % cols) * (w + gap), 1.6 + (i // cols) * (h + gap)
                self.box(slide, x, y, w, h, CARD, LINE)
                self.text(slide, x + 0.25, y + 0.2, w - 0.5, 0.55, _cut(k.name, 60), size=14, color=MUTED)
                size = 32 if len(k.value_text) <= 14 else 24 if len(k.value_text) <= 22 else 18
                self.text(slide, x + 0.25, y + 0.8, w - 0.5, 0.7, k.value_text, size=size, bold=True, anchor=MSO_ANCHOR.MIDDLE)
                detail = f"{k.pct_text} vs période précédente" if k.pct_text else ""
                if detail:
                    self.text(slide, x + 0.25, y + 1.55, w - 0.5, 0.3, detail, size=12, color=MUTED)
                if k.status in STATUS:
                    color, label = STATUS[k.status]
                    self.text(slide, x + 0.25, y + 1.88, w - 0.5, 0.3, label + (f" (cible {k.target_text})" if k.target_text else ""), size=12, color=color, bold=True)

    def section(self, s: Section) -> None:
        if s.error or not s.result:
            return
        notes = [s.note, s.summary, "Méthode : " + " ".join(s.method) if s.method else None, *s.warnings, f"Source : {s.source}" if s.source else None]
        slide = self.slide(s.title, notes)
        lead = _cut(s.note or s.summary, 220)
        top = 1.5
        if lead:
            self.text(slide, M, top, W - 2 * M, 0.75, lead, size=16, color=MUTED)
            top = 2.35
        height = 6.8 - top
        rows = s.result.get("rows") or []
        cols = s.result.get("columns") or []
        if not rows:
            self.text(slide, M, top, W - 2 * M, 1, "Aucune donnée pour ces critères.", size=18, color=MUTED)
        elif s.kpi_text:
            self.text(slide, M, top, W - 2 * M, height - 0.6, s.kpi_text, size=66, color=self.brand, bold=True, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        elif not self.chart(slide, s.chart or "table", cols, rows, top, height):
            self.table(slide, cols, rows, top, height)

    def chart(self, slide: Any, kind: str, cols: list[dict[str, Any]], rows: list[dict[str, Any]], top: float, height: float) -> bool:
        if kind not in _CHARTS:
            return False
        dims = [c for c in cols if c.get("role") == "dimension"]
        measures = [c for c in cols if c.get("role") == "measure"]
        ab = [c for c in measures if c.get("compare") in ("a", "b")]
        measures = ab or [c for c in measures if not c.get("compare")]
        if not dims or not measures:
            return False
        timeline = dims[0].get("type") == "period"
        cap = MAX_POINTS if timeline else MAX_CATEGORIES
        d0 = dims[0]["key"]

        def label(v: Any) -> str:
            return _cut("—" if v is None else v, 40)

        categories: list[str] = list(dict.fromkeys(label(r.get(d0)) for r in rows))
        hidden = max(0, len(categories) - cap)
        categories = categories[-cap:] if timeline else categories[:cap]
        series: list[tuple[str, list[float | None]]] = []
        if len(dims) >= 2:
            d1, mk = dims[1]["key"], measures[0]["key"]
            cells = {(label(r.get(d0)), label(r.get(d1))): _num(r.get(mk)) for r in rows}
            groups = list(dict.fromkeys(label(r.get(d1)) for r in rows))
            if len(groups) > MAX_SERIES:
                return False
            series = [(g, [cells.get((c, g)) for c in categories]) for g in groups]
        else:
            index = {label(r.get(d0)): r for r in rows}
            series = [(str(m.get("label") or m["key"]), [_num(index[c].get(m["key"])) for c in categories]) for m in measures[:MAX_SERIES]]
        if not any(v is not None for _, values in series for v in values):
            return False
        percent = measures[0].get("type") == "percent"
        fmt = "0.0%" if percent else "#,##0" if all(v is None or abs(v) >= 100 or v.is_integer() for _, vs in series for v in vs) else "#,##0.0"
        circular = kind in ("pie", "donut")
        if circular and (len(series) > 1 or any((v or 0) < 0 for v in series[0][1])):
            kind, circular = "bar", False
        data = CategoryChartData(number_format=fmt)
        data.categories = categories
        for name, values in series:
            data.add_series(_cut(name, 60), values)
        frame = slide.shapes.add_chart(_CHARTS[kind], Inches(M), Inches(top), Inches(W - 2 * M), Inches(height - (0.3 if hidden else 0)), data)
        chart = frame.chart
        chart.font.name, chart.font.size = FONT, Pt(12)
        chart.font.color.rgb = _rgb(MUTED)
        chart.has_title = False
        chart.has_legend = circular or len(series) > 1
        if chart.has_legend:
            chart.legend.position = XL_LEGEND_POSITION.RIGHT if circular else XL_LEGEND_POSITION.TOP
            chart.legend.include_in_layout = False
        own = [c.lstrip("#").upper() for c in self.doc.colors] or [self.brand]
        colors = [*own, *(c for c in PALETTE if c not in own)]
        plot = chart.plots[0]
        if circular:
            for i in range(len(categories)):
                fill = plot.series[0].points[i].format.fill
                fill.solid()
                fill.fore_color.rgb = _rgb(colors[i % len(colors)])
            plot.has_data_labels = True
            plot.data_labels.show_percentage, plot.data_labels.show_value = True, False
            plot.data_labels.number_format, plot.data_labels.number_format_is_linked = "0%", False
            plot.data_labels.font.size = Pt(12)
            plot.data_labels.font.color.rgb = _rgb("FFFFFF")
        else:
            for i, ser in enumerate(plot.series):
                color = _rgb(colors[i % len(colors)])
                if kind == "line":
                    ser.format.line.color.rgb, ser.format.line.width = color, Pt(2.5)
                    ser.smooth = False
                    ser.marker.format.fill.solid()
                    ser.marker.format.fill.fore_color.rgb = color
                    ser.marker.format.line.color.rgb = color
                else:
                    ser.format.fill.solid()
                    ser.format.fill.fore_color.rgb = color
            if kind in ("bar", "horizontal_bar", "stacked_bar"):
                plot.gap_width = 60
            if kind in ("bar", "horizontal_bar") and len(series) == 1:
                plot.has_data_labels = True
                plot.data_labels.number_format, plot.data_labels.number_format_is_linked = fmt, False
                plot.data_labels.font.size = Pt(12)
            value_axis, cat_axis = chart.value_axis, chart.category_axis
            value_axis.major_gridlines.format.line.color.rgb = _rgb(LINE)
            value_axis.format.line.fill.background()
            value_axis.tick_labels.number_format, value_axis.tick_labels.number_format_is_linked = fmt, False
            cat_axis.format.line.color.rgb = _rgb(LINE)
            if kind == "horizontal_bar":
                cat_axis.reverse_order = True
                value_axis.visible = False
        if hidden:
            text = f"Les {len(categories)} périodes les plus récentes sur {len(categories) + hidden}." if timeline else f"Les {len(categories)} premières catégories sur {len(categories) + hidden}."
            self.text(slide, M, top + height - 0.25, W - 2 * M, 0.3, text, size=11, color=MUTED)
        return True

    def table(self, slide: Any, cols: list[dict[str, Any]], rows: list[dict[str, Any]], top: float, height: float) -> None:
        cols = cols[:7]
        shown = rows[:MAX_ROWS]
        grid = slide.shapes.add_table(len(shown) + 1, len(cols), Inches(M), Inches(top), Inches(W - 2 * M), Inches(min(height - 0.35, 0.4 * (len(shown) + 1)))).table
        for j, c in enumerate(cols):
            right = c.get("role") == "measure"
            self._cell(grid.cell(0, j), _cut(c.get("label") or c.get("key"), 40), right, header=True)
            for i, r in enumerate(shown):
                self._cell(grid.cell(i + 1, j), _cut(fmt_cell(r.get(c["key"]), c), 45), right, stripe=i % 2 == 1)
        if len(rows) > len(shown):
            self.text(slide, M, 6.6, W - 2 * M, 0.3, f"{len(shown)} premières lignes sur {len(rows)}.", size=11, color=MUTED)

    def _cell(self, cell: Any, text: str, right: bool, *, header: bool = False, stripe: bool = False) -> None:
        cell.text = text
        cell.vertical_anchor = MSO_ANCHOR.MIDDLE
        cell.margin_top = cell.margin_bottom = Inches(0.04)
        cell.fill.solid()
        cell.fill.fore_color.rgb = _rgb(self.brand if header else CARD if stripe else "FFFFFF")
        p = cell.text_frame.paragraphs[0]
        p.alignment = PP_ALIGN.RIGHT if right else PP_ALIGN.LEFT
        for r in p.runs:
            r.font.name, r.font.size, r.font.bold = FONT, Pt(13), header
            r.font.color.rgb = _rgb(self._on_brand() if header else INK)

    def quality(self) -> None:
        q = self.doc.quality
        if not q or q.score is None:
            return
        remaining = [f"{r['title']} ({r['severity_label'].lower()})" for r in q.remaining[:5]]
        slide = self.slide("Fiabilité des données", [f"Audit du {q.audit_date} : {q.anomaly_count} anomalies relevées, {len(q.corrections)} corrections appliquées.", q.sampling_note])
        self.text(slide, M, 1.9, 3.6, 1.2, f"{round(q.score)} / 100", size=48, color=self.brand, bold=True)
        self.text(slide, M, 3.05, 3.6, 0.9, "Score de qualité calculé par l'audit YomiReport", size=14, color=MUTED)
        x = M + 4.3
        self.text(slide, x, 1.6, 7.6, 0.4, "Corrections appliquées", size=18, bold=True)
        done = [c["description"] for c in q.corrections[:4]] or ["Aucune correction appliquée."]
        self.text(slide, x, 2.1, 7.6, 2.0, [_cut(t, 130) for t in done], size=14, space=6)
        self.text(slide, x, 4.3, 7.6, 0.4, "Points restant à traiter", size=18, bold=True)
        self.text(slide, x, 4.8, 7.6, 2.0, [_cut(t, 130) for t in remaining] or ["Aucune anomalie ouverte."], size=14, space=6)

    def method(self) -> None:
        if not self.doc.methodology:
            return
        slide = self.slide("Méthode et sources", list(self.doc.methodology))
        self.text(slide, M, 1.6, W - 2 * M, 5.2, [_cut(t, 230) for t in self.doc.methodology[:8]], size=15, space=10)


def build_presentation(doc: ReportDocument) -> bytes:
    deck = _Deck(doc)
    deck.cover()
    deck.summary()
    deck.kpis(doc.kpis)
    for section in doc.sections:
        deck.section(section)
    deck.quality()
    deck.method()
    props = deck.prs.core_properties
    props.title, props.author, props.language = _cut(doc.title, 200), _cut(doc.organization, 200), "fr-FR"
    out = io.BytesIO()
    deck.prs.save(out)
    return out.getvalue()
