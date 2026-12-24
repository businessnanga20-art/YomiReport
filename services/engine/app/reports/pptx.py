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
from xml.sax.saxutils import escape

from pptx import Presentation
from pptx.chart.data import BubbleChartData, CategoryChartData, XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import (
    XL_CHART_TYPE,
    XL_LABEL_POSITION,
    XL_LEGEND_POSITION,
    XL_MARKER_STYLE,
    XL_TICK_LABEL_POSITION,
)
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml import parse_xml
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

from app.reports.builder import Kpi, ReportDocument, Section, fmt_cell
from app.reports.svg import table_of
from app.reports.svg_more import office_format, short, tint

FONT = "Calibri"
INK, MUTED, LINE, CARD = "0F172A", "64748B", "E2E8F0", "F8FAFC"
STATUS = {"vert": ("15803D", "Objectif atteint"), "orange": ("B45309", "À surveiller"), "rouge": ("B91C1C", "Objectif non atteint")}
PALETTE = ["0D9488", "D97706", "DB2777", "2563EB", "65A30D", "7C3AED", "475569"]
MAX_KPIS, MAX_CATEGORIES, MAX_POINTS, MAX_ROWS = 6, 12, 60, 9
W, H, M = 13.333, 7.5, 0.7

_CHARTS = {
    "bar": XL_CHART_TYPE.COLUMN_CLUSTERED,
    "horizontal_bar": XL_CHART_TYPE.BAR_CLUSTERED,
    "stacked_bar": XL_CHART_TYPE.COLUMN_STACKED,
    "percent_bar": XL_CHART_TYPE.COLUMN_STACKED_100,
    "horizontal_stacked_bar": XL_CHART_TYPE.BAR_STACKED,
    "horizontal_percent_bar": XL_CHART_TYPE.BAR_STACKED_100,
    "line": XL_CHART_TYPE.LINE_MARKERS,
    "area": XL_CHART_TYPE.AREA,
    "stacked_area": XL_CHART_TYPE.AREA_STACKED,
    "percent_area": XL_CHART_TYPE.AREA_STACKED_100,
    "pie": XL_CHART_TYPE.PIE,
    "donut": XL_CHART_TYPE.DOUGHNUT,
    "radar": XL_CHART_TYPE.RADAR_MARKERS,
}
# Modèles sans équivalent modifiable : le plus proche, avec les mêmes chiffres.
_NEAREST = {"funnel": "horizontal_bar", "treemap": "horizontal_bar", "map": "horizontal_bar", "sunburst": "horizontal_stacked_bar", "bump": "line"}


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
        blocks = [(t, items) for t, items in (("À retenir", c.strengths), ("À surveiller", c.attention)) if items]
        if len(blocks) == 1:
            half = W - 2 * M
        for i, (label, items) in enumerate(blocks):
            x = M + i * (half + 0.6)
            self.text(slide, x, 3.05, half, 0.4, label, size=18, bold=True)
            self.text(slide, x, 3.55, half, 3.2, [_cut(t, 260 if half > 7 else 190) for t in items[:4]], size=15, space=9)

    def story(self) -> None:
        """Contexte et données, puis ce qui n'allait pas et ce qui a été fait."""
        b = self.doc.brief
        if not b:
            return
        if b["context"] or b["data"]:
            slide = self.slide("Le contexte et les données", [b["context"], b["data"]])
            self.text(slide, M, 1.55, W - 2 * M, 1.9, _cut(b["context"], 420), size=20)
            self.text(slide, M, 3.6, W - 2 * M, 1.4, _cut(b["data"], 380), size=16, color=MUTED)
            facts = b["facts"][:5]
            w = (W - 2 * M) / max(1, len(facts))
            for i, f in enumerate(facts):
                self.text(slide, M + i * w, 5.25, w - 0.2, 0.7, f["value"], size=32, bold=True)
                self.text(slide, M + i * w, 5.95, w - 0.2, 0.4, f["label"], size=13, color=MUTED)
        for title, intro, items in (("Ce qui n'allait pas dans les données", b["problems_intro"], b["problems"]), ("Ce qui a été fait", b["solutions_intro"], b["solutions"])):
            if items:
                self.points(title, intro, items)

    def points(self, title: str, intro: str, items: list[dict[str, str]]) -> None:
        slide = self.slide(title, [intro, *(f"{p['title']} : {p['text']}" for p in items)])
        self.text(slide, M, 1.5, W - 2 * M, 0.85, _cut(intro, 240), size=16, color=MUTED)
        shown = items[:6]
        cols = 1 if len(shown) == 1 else 2
        rows = -(-len(shown) // cols)
        w, h = (W - 2 * M - 0.6 * (cols - 1)) / cols, 4.4 / rows
        for i, p in enumerate(shown):
            x, y = M + (i % cols) * (w + 0.6), 2.5 + (i // cols) * h
            self.text(slide, x, y, w, 0.4, _cut(p["title"], 52), size=17, bold=True)
            self.text(slide, x, y + 0.42, w, h - 0.5, _cut(p["text"], 220 if rows < 3 else 185), size=13, color=MUTED)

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
        elif not self.chart(slide, s.chart or "table", s.result, top, height):
            self.table(slide, cols, rows, top, height)

    def _colors(self) -> list[str]:
        own = [c.lstrip("#").upper() for c in self.doc.colors] or [self.brand]
        return [*own, *(c for c in PALETTE if c not in own)]

    def chart(self, slide: Any, kind: str, result: dict[str, Any], top: float, height: float) -> bool:
        t = table_of(result)
        if t is None or kind in {"table", "pivot", "kpi", "gauge", "boxplot", "stock"}:
            return False
        two, positive = len(t["dims"]) >= 2, all((v or 0) >= 0 for _, vs in t["series"] for v in vs)
        kind = "bar" if t["comparison"] else _NEAREST.get(kind, kind)
        if kind == "heatmap":
            return two and self.heatmap(slide, t, top, height)
        if kind in {"scatter", "bubble"}:
            return not two and len(t["series"]) >= 2 and self.cloud(slide, kind, t, top, height)
        timeline = t["dims"][0].get("type") == "period"
        cap = MAX_POINTS if timeline else 20 if kind == "pareto" else MAX_CATEGORIES
        cats: list[str] = [_cut(c, 40) for c in t["cats"]]
        series: list[tuple[str, list[float | None]]] = [(str(n), list(v)) for n, v in t["series"]]
        if kind in {"pareto", "waterfall", "histogram", "pie", "donut"} and two:
            series = [(t["measures"][0]["label"], [sum(v[i] or 0 for _, v in series) for i in range(len(cats))])]
        if not any(v is not None for _, values in series for v in values):
            return False
        percent = t["measures"][0].get("type") == "percent"
        fmt = "0.0%" if percent else "#,##0" if all(v is None or abs(v) >= 100 or float(v).is_integer() for _, vs in series for v in vs) else "#,##0.0"
        if not percent:
            fmt = office_format([v for _, vs in series for v in vs], fmt)
        overlay: tuple[str, list[float | None], str] | None = None
        hidden_base = False
        native = kind
        gap = 60
        if kind in {"pie", "donut"} and (len(series) > 1 or not positive):
            native = "bar"
        if native in {"pie", "donut"}:
            pairs = sorted(((c, v or 0) for c, v in zip(cats, series[0][1], strict=True) if v), key=lambda x: -x[1])
            if len(pairs) > 7:
                pairs = [*pairs[:6], ("Autres", sum(v for _, v in pairs[6:]))]
            cats, series = [c for c, _ in pairs], [(series[0][0], [v for _, v in pairs])]
        elif kind == "pareto":
            pairs = sorted(((c, v or 0) for c, v in zip(cats, series[0][1], strict=True)), key=lambda x: -x[1])
            total = sum(v for _, v in pairs) or 1
            acc, line = 0.0, []
            for _, v in pairs:
                acc += v
                line.append(acc / total)
            cats, series = [c for c, _ in pairs], [(series[0][0], [v for _, v in pairs])]
            overlay, native = ("Part cumulée", line, "0%"), "bar"
        elif kind == "combo" and len(series) >= 2 and not two:
            second = "0.0%" if t["measures"][1].get("type") == "percent" else office_format(series[1][1])
            overlay, native, series = (series[1][0], series[1][1], second), "bar", series[:1]
        elif kind == "waterfall":
            values, acc = [v or 0 for v in series[0][1]], 0.0
            base, up, down = [], [], []
            for v in values:
                base.append(min(acc, acc + v))
                up.append(v if v >= 0 else None)
                down.append(-v if v < 0 else None)
                acc += v
            if min([*base, acc]) < 0 or len(cats) >= cap:
                native = "bar"
            else:
                cats = [*cats, "Total"]
                series = [("Base", [*base, None]), ("Hausse", [*up, None]), ("Baisse", [*down, None]), ("Total", [*[None] * len(values), acc])]
                native, hidden_base, gap = "stacked_bar", True, 40
        elif kind == "histogram":
            native, gap = "bar", 6
        elif kind == "pyramid" and len(series) == 2:
            series = [(series[0][0], [-(v or 0) for v in series[0][1]]), series[1]]
            native, fmt, gap = "horizontal_stacked_bar", "#,##0;#,##0", 15
        elif kind not in _CHARTS:
            native = "bar"
        if native == "bar" and not overlay and kind != "histogram" and (len(cats) > 8 or (len(cats) > 3 and max(map(len, cats)) > 18)) and not timeline:
            native = "horizontal_bar"
        hidden = max(0, len(cats) - cap)
        window = slice(-cap, None) if timeline else slice(0, cap)
        cats, series = cats[window], [(n, v[window]) for n, v in series]

        data = CategoryChartData(number_format=fmt)
        data.categories = cats
        for name, values in series:
            data.add_series(_cut(name, 60), values)
        if overlay:
            data.add_series(_cut(overlay[0], 60), overlay[1][window], number_format=overlay[2])
        frame = slide.shapes.add_chart(_CHARTS[native], Inches(M), Inches(top), Inches(W - 2 * M), Inches(height - (0.3 if hidden else 0)), data)
        chart = frame.chart
        circular, lines = native in {"pie", "donut"}, native in {"line", "radar"}
        self._frame(chart, legend=not hidden_base and (circular or len(series) > 1 or overlay is not None), right=circular)
        colors = self._colors()
        plot = chart.plots[0]
        if circular:
            for i in range(len(cats)):
                fill = plot.series[0].points[i].format.fill
                fill.solid()
                fill.fore_color.rgb = _rgb("94A3B8" if cats[i] == "Autres" else colors[i % len(colors)])
            self._labels(plot, "0%", "FFFFFF")
            plot.data_labels.show_percentage, plot.data_labels.show_value = True, False
            return True
        for i, ser in enumerate(plot.series):
            tone = colors[i % len(colors)]
            if hidden_base:
                tone = ("FFFFFF", PALETTE[0], PALETTE[2], colors[0])[i]
            color = _rgb("94A3B8" if ser.name == "Autres" else tone)
            if lines:
                ser.format.line.color.rgb, ser.format.line.width = color, Pt(2.5)
                ser.smooth = False
                ser.marker.format.fill.solid()
                ser.marker.format.fill.fore_color.rgb = color
                ser.marker.format.line.color.rgb = color
            elif hidden_base and i == 0:
                ser.format.fill.background()
                ser.format.line.fill.background()
            else:
                ser.format.fill.solid()
                ser.format.fill.fore_color.rgb = color
                if native == "area":
                    # Aplat clair et contour net : la courbe se lit, la surface reste discrète.
                    ser.format.fill.fore_color.brightness = 0.8
                    ser.format.line.color.rgb, ser.format.line.width = color, Pt(2.25)
                if hasattr(ser, "invert_if_negative"):
                    ser.invert_if_negative = False
                if "stacked" in native or "percent" in native:
                    ser.format.line.color.rgb = _rgb("FFFFFF")
            if hidden_base and i:
                self._labels(ser, fmt, INK if i < 3 else "FFFFFF")
        if hasattr(plot, "gap_width") and "bar" in native:
            plot.gap_width = gap
            if kind == "pyramid":
                plot.overlap = 100
        if native in {"bar", "horizontal_bar"} and len(series) == 1 and not overlay and len(cats) <= 16:
            self._labels(plot, fmt, INK)
        if native == "radar":
            chart.value_axis.major_gridlines.format.line.color.rgb = _rgb(LINE)
            chart.value_axis.tick_labels.font.size = Pt(9)
            chart.value_axis.tick_labels.number_format = fmt
            chart.value_axis.tick_labels.number_format_is_linked = False
            return True
        value_axis, cat_axis = chart.value_axis, chart.category_axis
        value_axis.major_gridlines.format.line.color.rgb = _rgb(LINE)
        value_axis.format.line.fill.background()
        value_axis.tick_labels.number_format = "0%" if "percent" in native else fmt
        value_axis.tick_labels.number_format_is_linked = False
        cat_axis.format.line.color.rgb = _rgb(LINE)
        if timeline and len(cats) > 14:
            self._thin_ticks(cat_axis, -(-len(cats) // 10))
        if native.startswith("horizontal") and kind != "pyramid":
            cat_axis.reverse_order = True
            if native == "horizontal_bar":
                value_axis.visible = False
                value_axis.has_major_gridlines = False
        elif kind == "pyramid":
            cat_axis.tick_label_position = XL_TICK_LABEL_POSITION.LOW
        elif not positive:
            cat_axis.tick_label_position = XL_TICK_LABEL_POSITION.LOW
        if overlay:
            self._second_axis(chart, colors[2], overlay[2], top_at_one=kind == "pareto")
        if hidden:
            text = f"Les {len(cats)} périodes les plus récentes sur {len(cats) + hidden}." if timeline else f"Les {len(cats)} premières catégories sur {len(cats) + hidden}."
            self.text(slide, M, top + height - 0.25, W - 2 * M, 0.3, text, size=11, color=MUTED)
        return True

    @staticmethod
    def _thin_ticks(axis: Any, every: int) -> None:
        """Une date sur ``every`` : l'ordre des balises est imposé par le format PowerPoint."""
        el = axis._element
        after = [el.find(qn(f"c:{t}")) for t in ("noMultiLvlLbl", "extLst")]
        for tag in ("tickLblSkip", "tickMarkSkip"):
            node = el.makeelement(qn(f"c:{tag}"), {"val": str(every)})
            anchor = next((a for a in after if a is not None), None)
            el.append(node) if anchor is None else anchor.addprevious(node)

    def _frame(self, chart: Any, *, legend: bool, right: bool = False) -> None:
        chart.font.name, chart.font.size = FONT, Pt(12)
        chart.font.color.rgb = _rgb(MUTED)
        chart.has_title = False
        chart.has_legend = legend
        if legend:
            chart.legend.position = XL_LEGEND_POSITION.RIGHT if right else XL_LEGEND_POSITION.TOP
            chart.legend.include_in_layout = False

    @staticmethod
    def _labels(owner: Any, fmt: str, color: str) -> None:
        if hasattr(owner, "has_data_labels"):
            owner.has_data_labels = True
        labels = owner.data_labels
        labels.show_value = True
        labels.number_format, labels.number_format_is_linked = fmt, False
        labels.font.size = Pt(12)
        labels.font.color.rgb = _rgb(color)

    @staticmethod
    def _second_axis(chart: Any, color: str, fmt: str, *, top_at_one: bool) -> None:
        """Déplace la dernière série des barres vers une courbe sur l'axe de droite (graphique combiné natif)."""
        bars = chart._chartSpace.chart.plotArea.find(qn("c:barChart"))
        ser = bars.findall(qn("c:ser"))[-1]
        bars.remove(ser)
        for tag in ("c:invertIfNegative", "c:spPr"):
            for el in ser.findall(qn(tag)):
                ser.remove(el)
        ns = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
        fill = f'<a:solidFill><a:srgbClr val="{color}"/></a:solidFill>'
        ser.find(qn("c:tx")).addnext(parse_xml(f'<c:spPr {ns}><a:ln w="28575" cap="rnd">{fill}<a:round/></a:ln></c:spPr>'))
        ser.find(qn("c:spPr")).addnext(parse_xml(f'<c:marker {ns}><c:symbol val="circle"/><c:size val="6"/><c:spPr>{fill}</c:spPr></c:marker>'))
        ser.append(parse_xml(f'<c:smooth {ns} val="0"/>'))
        line = parse_xml(f'<c:lineChart {ns}><c:grouping val="standard"/><c:varyColors val="0"/><c:marker val="1"/><c:axId val="50010"/><c:axId val="50020"/></c:lineChart>')
        line.find(qn("c:varyColors")).addnext(ser)
        bars.addnext(line)
        last = chart._chartSpace.chart.plotArea.findall(qn("c:valAx"))[-1]
        high = '<c:max val="1"/><c:min val="0"/>' if top_at_one else ""
        val = parse_xml(
            f'<c:valAx {ns}><c:axId val="50020"/><c:scaling><c:orientation val="minMax"/>{high}</c:scaling><c:delete val="0"/><c:axPos val="r"/>'
            f'<c:numFmt formatCode="{escape(fmt, {chr(34): "&quot;"})}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>'
            '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr><c:crossAx val="50010"/><c:crosses val="max"/></c:valAx>'
        )
        cat = parse_xml(
            f'<c:catAx {ns}><c:axId val="50010"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="1"/><c:axPos val="b"/>'
            '<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="50020"/><c:crosses val="autoZero"/></c:catAx>'
        )
        last.addnext(val)
        val.addnext(cat)

    def cloud(self, slide: Any, kind: str, t: dict[str, Any], top: float, height: float) -> bool:
        xs, ys = t["series"][0][1], t["series"][1][1]
        sizes = t["series"][2][1] if kind == "bubble" and len(t["series"]) >= 3 else None
        pts = [(c, x, y, abs((sizes[i] if sizes else 1) or 0)) for i, (c, x, y) in enumerate(zip(t["cats"], xs, ys, strict=True)) if x is not None and y is not None]
        if not pts:
            return False
        data: Any = BubbleChartData() if sizes else XyChartData()
        ser = data.add_series(_cut(t["measures"][1]["label"], 60))
        for _, x, y, size in pts:
            ser.add_data_point(x, y, size) if sizes else ser.add_data_point(x, y)
        frame = slide.shapes.add_chart(XL_CHART_TYPE.BUBBLE if sizes else XL_CHART_TYPE.XY_SCATTER, Inches(M), Inches(top), Inches(W - 2 * M), Inches(height), data)
        chart = frame.chart
        self._frame(chart, legend=False)
        shown = chart.plots[0].series[0]
        color = _rgb(self._colors()[0])
        if sizes:
            chart.plots[0].bubble_scale = 30
            shown.format.fill.solid()
            shown.format.fill.fore_color.rgb = _rgb(tint(self._colors()[0], 0.55))
            shown.format.line.color.rgb = _rgb("FFFFFF")
        else:
            shown.format.line.fill.background()
            shown.marker.style, shown.marker.size = XL_MARKER_STYLE.CIRCLE, 9
            shown.marker.format.fill.solid()
            shown.marker.format.fill.fore_color.rgb = color
            shown.marker.format.line.color.rgb = _rgb("FFFFFF")
        if len(pts) <= 15:
            for i, (name, *_) in enumerate(pts):
                tf = shown.points[i].data_label.text_frame
                tf.text = _cut(name, 24)
                tf.paragraphs[0].runs[0].font.size = Pt(11)
                shown.points[i].data_label.position = XL_LABEL_POSITION.ABOVE
        for axis, m, vals in ((chart.category_axis, t["measures"][0], xs), (chart.value_axis, t["measures"][1], ys)):
            axis.has_title = True
            if sizes and all((v or 0) >= 0 for v in vals):
                axis.minimum_scale = 0
            axis.axis_title.text_frame.text = _cut(m["label"], 60)
            axis.axis_title.text_frame.paragraphs[0].runs[0].font.size = Pt(12)
            axis.major_gridlines.format.line.color.rgb = _rgb(LINE)
            axis.tick_labels.number_format = "0%" if m.get("type") == "percent" else office_format(vals)
            axis.tick_labels.number_format_is_linked = False
        return True

    def heatmap(self, slide: Any, t: dict[str, Any], top: float, height: float) -> bool:
        """Carte de chaleur : vrai tableau, cellules teintées selon la valeur."""
        groups, cats, cells = t["groups"][:9], t["cats"][:11], t["cells"]
        values = [v for c in cats for g in groups if (v := cells.get((c, g))) is not None]
        if not values:
            return False
        lo, hi = min(0, min(values)), max(values)
        grid = slide.shapes.add_table(len(groups) + 1, len(cats) + 1, Inches(M), Inches(top), Inches(W - 2 * M), Inches(min(height - 0.2, 0.42 * (len(groups) + 1)))).table
        self._cell(grid.cell(0, 0), "", False)
        for j, c in enumerate(cats):
            self._cell(grid.cell(0, j + 1), _cut(c, 18), True)
        for i, g in enumerate(groups):
            self._cell(grid.cell(i + 1, 0), _cut(g, 26), False)
            for j, c in enumerate(cats):
                v = cells.get((c, g))
                part = 0.08 + 0.92 * ((v - lo) / ((hi - lo) or 1)) if v is not None else 0
                cell = grid.cell(i + 1, j + 1)
                self._cell(cell, short(v, "percent" if t["measures"][0].get("type") == "percent" else "number"), True)
                cell.fill.fore_color.rgb = _rgb(tint(self.brand, part))
                if part > 0.55:
                    for r in cell.text_frame.paragraphs[0].runs:
                        r.font.color.rgb = _rgb(self._on_brand())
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
        remaining = [r["title"] + (f" : {_cut(r['columns'], 60)}" if r["columns"] else "") for r in q.remaining[:5]]
        slide = self.slide("Fiabilité des données", [f"Audit du {q.audit_date} : {q.anomaly_count} anomalies relevées, {len(q.corrections)} corrections appliquées.", q.sampling_note])
        self.text(slide, M, 1.9, 3.6, 1.2, f"{round(q.score)} / 100", size=48, color=self.brand, bold=True)
        self.text(slide, M, 3.05, 3.6, 0.9, "Note obtenue après contrôle du fichier", size=14, color=MUTED)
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
    deck.story()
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
