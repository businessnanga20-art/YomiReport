# ruff: noqa: E501
"""Graphiques SVG autonomes pour les rapports PDF (barres, courbes, anneaux).

Aucune dépendance externe : le SVG est écrit directement, intégré dans le HTML
puis rendu par WeasyPrint. Les textes sont échappés ; les nombres sont au format
français (1 250 000 · 12,5 %).
"""

from __future__ import annotations

import math
import re
from html import escape
from typing import Any

from app.analysis.executor import fmt_number

PALETTE = ["#4338CA", "#0D9488", "#D97706", "#DB2777", "#2563EB", "#65A30D", "#7C3AED", "#475569"]
TEXT = "#0E1220"
MUTED = "#5B6475"
GRID = "#E3E7EF"
FONT = "Inter, 'Helvetica Neue', Arial, sans-serif"

Series = tuple[str, list[float | None]]


def palette(brand: str | list[str] | None = None) -> list[str]:
    """Palette des graphiques : celle de l'organisation, ou sa couleur en premier."""
    if isinstance(brand, list):
        own = [c.upper() for c in brand]
        return [*own, *(c for c in PALETTE if c not in own)][:8]
    if brand and brand.upper() not in PALETTE:
        return [brand, *PALETTE[1:]]
    if brand:
        return [brand, *[c for c in PALETTE if c != brand.upper()]]
    return list(PALETTE)


def _t(text: Any, limit: int = 28) -> str:
    s = "" if text is None else str(text)
    if len(s) > limit:
        s = s[: limit - 1] + "…"
    return escape(s, quote=True)


def _num(value: float | None, kind: str) -> str:
    from app.reports.svg_more import short

    return short(value, kind) or "—"


def nice_ticks(lo: float, hi: float, count: int = 5) -> list[float]:
    """Graduations « rondes » couvrant [lo, hi] (0 inclus)."""
    lo, hi = min(lo, 0.0), max(hi, 0.0)
    if math.isclose(lo, hi):
        hi = lo + 1
    raw = (hi - lo) / max(1, count)
    mag = 10 ** math.floor(math.log10(raw))
    step = next(m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw)
    start = math.floor(lo / step) * step
    ticks = []
    v = start
    while v < hi + step * 0.5:
        ticks.append(round(v, 10))
        v += step
    if ticks[-1] < hi:
        ticks.append(round(ticks[-1] + step, 10))
    return ticks


def _svg(width: int, height: int, body: str, title: str | None) -> str:
    label = f'<title>{_t(title, 200)}</title>' if title else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" font-family="{FONT}">{label}{body}</svg>'
    )


def _legend(series: list[Series], colors: list[str], x: float, y: float, width: float) -> tuple[str, float]:
    if len(series) < 2:
        return "", 0
    parts = []
    cx, cy = x, y
    for i, (name, _) in enumerate(series):
        w = 18 + min(len(str(name)), 30) * 6.2
        if cx + w > x + width and cx > x:
            cx, cy = x, cy + 16
        parts.append(
            f'<rect x="{cx:.1f}" y="{cy - 8:.1f}" width="10" height="10" rx="2" fill="{colors[i % len(colors)]}"/>'
            f'<text x="{cx + 14:.1f}" y="{cy + 1:.1f}" font-size="10" fill="{MUTED}">{_t(name, 30)}</text>'
        )
        cx += w + 10
    return "".join(parts), cy - y + 18


def bar_chart(
    categories: list[str],
    series: list[Series],
    *,
    kind: str = "number",
    horizontal: bool = False,
    stacked: bool = False,
    brand: str | list[str] | None = None,
    width: int = 640,
    height: int = 280,
    title: str | None = None,
) -> str:
    """Histogramme vertical ou horizontal, groupé ou empilé."""
    colors = palette(brand)
    categories = [str(c) for c in categories][:30]
    series = [(n, list(v[: len(categories)])) for n, v in series][:8]
    if not categories or not series:
        return ""
    vals = [v or 0 for _, vs in series for v in vs]
    if stacked:
        pos = [sum(max(0, s[1][i] or 0) for s in series) for i in range(len(categories))]
        neg = [sum(min(0, s[1][i] or 0) for s in series) for i in range(len(categories))]
        lo, hi = min(neg + [0]), max(pos + [0])
    else:
        lo, hi = min(vals + [0]), max(vals + [0])
    ticks = nice_ticks(lo, hi)
    vmin, vmax = ticks[0], ticks[-1]
    legend, legend_h = _legend(series, colors, 8, 14, width - 16)
    top = 12 + legend_h + (8 if len(series) == 1 else 0)
    parts: list[str] = [legend]

    if horizontal:
        height = max(height, top + 26 + len(categories) * 22)
        left, right, bottom = 130, 56 if len(series) == 1 else 20, 24
        plot_w, plot_h = width - left - right, height - top - bottom

        def sx(v: float) -> float:
            return left + (v - vmin) / (vmax - vmin) * plot_w

        for t in ticks:
            x = sx(t)
            parts.append(f'<line x1="{x:.1f}" y1="{top}" x2="{x:.1f}" y2="{top + plot_h}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<text x="{x:.1f}" y="{top + plot_h + 14}" font-size="9" fill="{MUTED}" text-anchor="middle">{_num(t, kind)}</text>')
        band = plot_h / len(categories)
        bar_h = band * 0.7 / (1 if stacked else len(series))
        for i, cat in enumerate(categories):
            y0 = top + i * band + band * 0.15
            parts.append(f'<text x="{left - 6}" y="{y0 + band * 0.35 + 3:.1f}" font-size="10" fill="{TEXT}" text-anchor="end">{_t(cat, 22)}</text>')
            acc_p, acc_n = 0.0, 0.0
            for k, (_, values) in enumerate(series):
                v = values[i] or 0
                if stacked:
                    base = acc_p if v >= 0 else acc_n
                    x1, x2 = sx(base), sx(base + v)
                    if v >= 0:
                        acc_p += v
                    else:
                        acc_n += v
                    yy = y0
                else:
                    x1, x2 = sx(0), sx(v)
                    yy = y0 + k * bar_h
                parts.append(
                    f'<rect x="{min(x1, x2):.1f}" y="{yy:.1f}" width="{max(0.5, abs(x2 - x1)):.1f}" height="{max(1, bar_h - 1):.1f}" rx="2" fill="{colors[k % len(colors)]}"/>'
                )
            if len(series) == 1 and not stacked:
                v = series[0][1][i]
                parts.append(f'<text x="{sx(max(0, v or 0)) + 4:.1f}" y="{y0 + bar_h / 2 + 3:.1f}" font-size="9" fill="{MUTED}">{_num(v, kind)}</text>')
        return _svg(width, height, "".join(parts), title)

    left, right, bottom = 56, 12, 46
    plot_w, plot_h = width - left - right, height - top - bottom

    def sy(v: float) -> float:
        return top + plot_h - (v - vmin) / (vmax - vmin) * plot_h

    for t in ticks:
        y = sy(t)
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{left + plot_w}" y2="{y:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{left - 6}" y="{y + 3:.1f}" font-size="9" fill="{MUTED}" text-anchor="end">{_num(t, kind)}</text>')
    band = plot_w / len(categories)
    bar_w = band * 0.68 / (1 if stacked else len(series))
    rotate = len(categories) > 8
    for i, cat in enumerate(categories):
        x0 = left + i * band + band * 0.16
        acc_p, acc_n = 0.0, 0.0
        for k, (_, values) in enumerate(series):
            v = values[i] or 0
            if stacked:
                base = acc_p if v >= 0 else acc_n
                y1, y2 = sy(base), sy(base + v)
                if v >= 0:
                    acc_p += v
                else:
                    acc_n += v
                xx = x0
            else:
                y1, y2 = sy(0), sy(v)
                xx = x0 + k * bar_w
            parts.append(
                f'<rect x="{xx:.1f}" y="{min(y1, y2):.1f}" width="{max(1, bar_w - 1):.1f}" height="{max(0.5, abs(y2 - y1)):.1f}" rx="2" fill="{colors[k % len(colors)]}"/>'
            )
        cx = left + i * band + band / 2
        if len(series) == 1 and len(categories) <= 14:
            v = series[0][1][i]
            parts.append(f'<text x="{cx:.1f}" y="{sy(max(0, v or 0)) - 5:.1f}" font-size="9" font-weight="600" fill="{TEXT}" text-anchor="middle">{_num(v, kind)}</text>')
        if rotate:
            parts.append(f'<text transform="translate({cx:.1f},{top + plot_h + 10}) rotate(-35)" font-size="9" fill="{TEXT}" text-anchor="end">{_t(cat, 16)}</text>')
        else:
            parts.append(f'<text x="{cx:.1f}" y="{top + plot_h + 14}" font-size="9" fill="{TEXT}" text-anchor="middle">{_t(cat, max(6, int(band / 5.5)))}</text>')
    return _svg(width, height, "".join(parts), title)


def line_chart(
    categories: list[str],
    series: list[Series],
    *,
    kind: str = "number",
    area: bool = False,
    brand: str | list[str] | None = None,
    width: int = 640,
    height: int = 260,
    title: str | None = None,
) -> str:
    """Courbe(s) d'évolution ; ``area`` remplit la surface sous la première série."""
    colors = palette(brand)
    categories = [str(c) for c in categories][:60]
    series = [(n, list(v[: len(categories)])) for n, v in series][:8]
    if not categories or not series:
        return ""
    vals = [v for _, vs in series for v in vs if v is not None]
    if not vals:
        return ""
    ticks = nice_ticks(min(vals), max(vals))
    vmin, vmax = ticks[0], ticks[-1]
    legend, legend_h = _legend(series, colors, 8, 14, width - 16)
    top = 12 + legend_h
    left, right, bottom = 56, 16, 40
    plot_w, plot_h = width - left - right, height - top - bottom
    n = len(categories)

    def sx(i: int) -> float:
        return left + (plot_w * i / (n - 1) if n > 1 else plot_w / 2)

    def sy(v: float) -> float:
        return top + plot_h - (v - vmin) / (vmax - vmin) * plot_h

    parts = [legend]
    for t in ticks:
        y = sy(t)
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{left + plot_w}" y2="{y:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{left - 6}" y="{y + 3:.1f}" font-size="9" fill="{MUTED}" text-anchor="end">{_num(t, kind)}</text>')
    step = max(1, math.ceil(n / 12))
    for i, cat in enumerate(categories):
        if i % step == 0 or i == n - 1:
            parts.append(f'<text x="{sx(i):.1f}" y="{top + plot_h + 14}" font-size="9" fill="{TEXT}" text-anchor="middle">{_t(cat, 12)}</text>')
    for k, (_, values) in enumerate(series):
        color = colors[k % len(colors)]
        pts = [(sx(i), sy(v)) for i, v in enumerate(values) if v is not None]
        if not pts:
            continue
        path = " ".join(f"{'M' if j == 0 else 'L'}{x:.1f},{y:.1f}" for j, (x, y) in enumerate(pts))
        if area and k == 0 and len(pts) > 1:
            base = sy(max(vmin, 0))
            parts.append(
                f'<path d="{path} L{pts[-1][0]:.1f},{base:.1f} L{pts[0][0]:.1f},{base:.1f} Z" fill="{color}" fill-opacity="0.12"/>'
            )
        parts.append(f'<path d="{path}" fill="none" stroke="{color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>')
        if len(pts) <= 24:
            for x, y in pts:
                parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.8" fill="#FFFFFF" stroke="{color}" stroke-width="1.6"/>')
    return _svg(width, height, "".join(parts), title)


def donut_chart(
    labels: list[str],
    values: list[float | None],
    *,
    kind: str = "number",
    donut: bool = True,
    brand: str | list[str] | None = None,
    width: int = 640,
    height: int = 240,
    title: str | None = None,
) -> str:
    """Anneau (ou camembert) avec légende et parts en pourcentage. Au-delà de 7 parts : « Autres »."""
    colors = palette(brand)
    pairs = [(str(lbl), float(v)) for lbl, v in zip(labels, values, strict=False) if v is not None and v > 0]
    if not pairs:
        return ""
    pairs.sort(key=lambda p: -p[1])
    if len(pairs) > 7:
        rest = sum(v for _, v in pairs[6:])
        pairs = [*pairs[:6], ("Autres", rest)]
    total = sum(v for _, v in pairs)
    cx, cy, r = 120, height / 2, min(100, height / 2 - 14)
    inner = r * 0.58 if donut else 0
    parts: list[str] = []
    angle = -math.pi / 2
    for i, (_, v) in enumerate(pairs):
        frac = v / total
        color = colors[i % len(colors)]
        if frac >= 0.9999:
            parts.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{color}"/>')
        else:
            a2 = angle + frac * 2 * math.pi
            large = 1 if frac > 0.5 else 0
            x1, y1 = cx + r * math.cos(angle), cy + r * math.sin(angle)
            x2, y2 = cx + r * math.cos(a2), cy + r * math.sin(a2)
            parts.append(
                f'<path d="M{cx},{cy} L{x1:.2f},{y1:.2f} A{r},{r} 0 {large} 1 {x2:.2f},{y2:.2f} Z" fill="{color}" stroke="#FFFFFF" stroke-width="1.5"/>'
            )
            angle = a2
    if donut:
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="{inner:.1f}" fill="#FFFFFF"/>')
        parts.append(f'<text x="{cx}" y="{cy - 2}" font-size="15" font-weight="600" fill="{TEXT}" text-anchor="middle">{_num(total, kind)}</text>')
        parts.append(f'<text x="{cx}" y="{cy + 13}" font-size="9" fill="{MUTED}" text-anchor="middle">Total</text>')
    lx = 260
    ly = cy - len(pairs) * 11 + 8
    for i, (lbl, v) in enumerate(pairs):
        y = ly + i * 22
        parts.append(f'<rect x="{lx}" y="{y - 9}" width="11" height="11" rx="2" fill="{colors[i % len(colors)]}"/>')
        parts.append(f'<text x="{lx + 18}" y="{y}" font-size="10.5" fill="{TEXT}">{_t(lbl, 34)}</text>')
        parts.append(
            f'<text x="{width - 10}" y="{y}" font-size="10.5" fill="{MUTED}" text-anchor="end">{fmt_number(round(v / total, 3), "percent") if kind == "percent" else _num(v, kind) + " · " + fmt_number(round(v / total, 3), "percent")}</text>'
        )
    return _svg(width, height, "".join(parts), title)


def gauge_chart(value: float | None, *, maximum: float = 100.0, brand: str | None = None, label: str = "", width: int = 220, height: int = 130) -> str:
    """Jauge semi-circulaire (score de qualité, taux d'atteinte)."""
    color = brand or PALETTE[0]
    v = 0.0 if value is None else max(0.0, min(float(value), maximum))
    frac = v / maximum if maximum else 0
    cx, cy, r = width / 2, height - 22, min(width / 2 - 12, height - 30)

    def pt(f: float) -> tuple[float, float]:
        a = math.pi * (1 - f)
        return cx + r * math.cos(a), cy - r * math.sin(a)

    x0, y0 = pt(0)
    x1, y1 = pt(1)
    xv, yv = pt(frac)
    body = (
        f'<path d="M{x0:.1f},{y0:.1f} A{r},{r} 0 0 1 {x1:.1f},{y1:.1f}" fill="none" stroke="{GRID}" stroke-width="14" stroke-linecap="round"/>'
        + (
            f'<path d="M{x0:.1f},{y0:.1f} A{r},{r} 0 0 1 {xv:.1f},{yv:.1f}" fill="none" stroke="{color}" stroke-width="14" stroke-linecap="round"/>'
            if frac > 0.001
            else ""
        )
        + f'<text x="{cx}" y="{cy - 6}" font-size="26" font-weight="700" fill="{TEXT}" text-anchor="middle">{"—" if value is None else _num(round(v), "number")}</text>'
        + f'<text x="{cx}" y="{cy + 14}" font-size="10" fill="{MUTED}" text-anchor="middle">{_t(label, 40)}</text>'
    )
    return _svg(width, height, body, label or None)


# --------------------------------------------------------------------------- résultats d'analyse


def _measure_kind(col: dict[str, Any]) -> str:
    return "percent" if col.get("type") == "percent" else "number"


MAX_SERIES = 7
MISSING = "Non renseigné"


def table_of(result: dict[str, Any]) -> dict[str, Any] | None:
    """Résultat mis à plat pour un graphique : catégories, séries, cellules (partagé PDF / PowerPoint / Excel)."""
    cols = result.get("columns") or []
    rows = result.get("rows") or []
    dims = [c for c in cols if c.get("role") == "dimension"]
    ab = [c for c in cols if c.get("compare") in ("a", "b")]
    measures = ab or [c for c in cols if c.get("role") == "measure" and not c.get("compare")]
    if dims and any(d.get("bucket") for d in dims) and len(rows) > 1:
        time = next(d["key"] for d in dims if d.get("bucket"))
        rows = [r for r in rows if r.get(time) != MISSING]
    if not dims or not rows or not measures:
        return None
    m, d0 = measures[0], dims[0]["key"]
    add = m.get("agg") not in {"mean", "median", "min", "max", "ratio", "q1", "q3", "share"}
    if len(dims) == 1 or ab:
        cats = [str(r.get(d0)) for r in rows]
        names = ["Période de référence", "Période analysée"] if ab else [x["label"] for x in measures]
        series = [(n, [_f(r.get(x["key"])) for r in rows]) for n, x in zip(names, measures, strict=False)]
        cells: dict[tuple[str, str], float | None] = {}
        groups: list[str] = []
    else:
        d1 = dims[1]["key"]
        cells = {(str(r.get(d0)), str(r.get(d1))): _f(r.get(m["key"])) for r in rows}
        cats = list(dict.fromkeys(c for c, _ in cells))
        weight: dict[str, float] = {}
        for (_, g), v in cells.items():
            weight[g] = weight.get(g, 0) + abs(v or 0)
        groups = sorted(weight, key=lambda g: -weight[g])
        if add and not dims[0].get("bucket") and dims[0].get("type") != "range":
            cats.sort(key=lambda c: -sum(cells.get((c, g)) or 0 for g in groups))
        kept = groups if len(groups) <= MAX_SERIES + 1 else groups[:MAX_SERIES]
        series = [(g, [cells.get((c, g)) for c in cats]) for g in kept]
        if add and len(kept) < len(groups):
            series.append(("Autres", [sum(cells.get((c, g)) or 0 for g in groups[MAX_SERIES:]) for c in cats]))
    if dims[0].get("bucket") == "day" and len(cats) > 1 and len({c[-5:] for c in cats}) == 1 and re.fullmatch(r" \d{4}", cats[0][-5:]):
        # « 12 janv. 2026 » → « 12 janv. » quand toute la série tient dans la même année.
        year = cats[0][-5:]
        cells = {(c.removesuffix(year), g): v for (c, g), v in cells.items()}
        cats = [c.removesuffix(year) for c in cats]
    return {"dims": dims, "measures": measures, "cats": cats, "series": series, "cells": cells, "groups": groups, "comparison": bool(ab), "additive": add}


def chart_for_result(result: dict[str, Any], chart: str | None = None, brand: str | list[str] | None = None) -> str:
    """SVG adapté à un résultat de ``run_plan`` ; chaîne vide si un tableau suffit."""
    from app.reports import svg_more as more

    if chart == "auto":
        chart = None
    chart = chart or result.get("chart") or "table"
    t = table_of(result)
    if t is None or chart in {"kpi", "table", "pivot", "gauge"}:
        return ""
    title = result.get("title")
    kind = _measure_kind(t["measures"][0])
    cats, series = t["cats"], t["series"]
    kw: dict[str, Any] = {"brand": brand, "title": title}
    if t["comparison"]:
        grey = [more.NEUTRAL, palette(brand)[0]]
        return bar_chart(cats[:20], [(n, v[:20]) for n, v in series[:2]], kind=kind, horizontal=len(cats) > 8, brand=grey, title=title)
    values = series[0][1]
    positive = all((v or 0) >= 0 for _, vs in series for v in vs)
    two = len(t["dims"]) >= 2
    ms = t["measures"]
    if two and chart in {"pareto", "histogram", "funnel", "waterfall", "pie", "donut", "treemap"}:
        # Un seul niveau de détail sur papier : le total du premier regroupement.
        values = [sum(v[i] or 0 for _, v in series) for i in range(len(cats))]
    if chart == "boxplot" and len(series) >= 5:
        return more.boxplot(cats, [[s[1][i] for s in series[:5]] for i in range(len(cats))], kind=kind, **kw)
    if chart == "stock" and len(series) >= 4:
        o, h, low, c = (s[1] for s in series[:4])
        five = [[low[i], None if o[i] is None or c[i] is None else min(o[i], c[i]), c[i], None if o[i] is None or c[i] is None else max(o[i], c[i]), h[i]] for i in range(len(cats))]
        return more.boxplot(cats, five, kind=kind, **kw)
    if chart in {"scatter", "bubble"} and len(series) >= 2 and not two:
        size = series[2][1] if chart == "bubble" and len(series) >= 3 else None
        return more.scatter(cats, series[0][1], series[1][1], size, names=(ms[0]["label"], ms[1]["label"]), kinds=(kind, _measure_kind(ms[1])), **kw)
    if chart == "combo" and len(series) >= 2 and not two:
        return more.combo(cats[:24], (series[0][0], values[:24]), (series[1][0], series[1][1][:24]), kinds=(kind, _measure_kind(ms[1])), **kw)
    if chart == "heatmap" and two:
        return more.heatmap(cats, t["groups"], t["cells"], kind=kind, **kw)
    if chart == "pyramid" and len(series) >= 2:
        return more.pyramid(cats, series[0], series[1], kind=kind, **kw)
    if chart == "radar" and len(cats) >= 3 and positive:
        return more.radar(cats, series, **kw)
    if chart == "waterfall" and len(cats) <= 20:
        return more.waterfall(cats, values, kind=kind, **kw)
    if chart in {"pie", "donut"} and positive:
        return donut_chart(cats, values, kind=kind, donut=chart == "donut", **kw)
    if positive and any(values):
        if chart == "pareto":
            return more.pareto(cats, values, kind=kind, **kw)
        if chart == "histogram" and len(cats) <= 24:
            return more.histogram(cats, values, kind=kind, **kw)
        if chart == "funnel":
            return more.funnel(cats, values, kind=kind, **kw)
        if chart == "treemap":
            return more.treemap(cats, values, kind=kind, **kw)
        if chart in {"stacked_area", "percent_area"} and len(series) > 1 and len(cats) > 1:
            return more.stacked_area(cats[:60], [(n, v[:60]) for n, v in series], kind=kind, percent=chart == "percent_area", **kw)
    if chart in {"line", "area", "stacked_area", "percent_area", "bump"}:
        return line_chart(cats, series[:8], kind=kind, area=chart == "area" or (len(series) == 1 and t["additive"]), **kw)
    percent = "percent" in chart and positive and len(series) > 1
    stacked = percent or "stacked" in chart or chart == "sunburst"
    long = sum(len(c) for c in cats) / len(cats) > 14
    horizontal = chart.startswith("horizontal") or chart in {"map", "sunburst"} or len(cats) > 12 or (long and len(cats) > 3)
    limit = 25 if horizontal else 30
    if percent:
        totals = [sum(v[i] or 0 for _, v in series) or 1 for i in range(len(cats))]
        series, kind = [(n, [None if x is None else x / totals[i] for i, x in enumerate(v)]) for n, v in series], "percent"
    return bar_chart(cats[:limit], [(n, v[:limit]) for n, v in series], kind=kind, horizontal=horizontal, stacked=stacked, **kw)


def _f(v: Any) -> float | None:
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return None if isinstance(v, float) and (math.isnan(v) or math.isinf(v)) else float(v)
    return None
