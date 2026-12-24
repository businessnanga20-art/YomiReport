# ruff: noqa: E501
"""Autres graphiques SVG des rapports : aires empilées, Pareto, nuages, chaleur, cascade, etc.

Mêmes règles que ``svg.py`` : textes échappés, nombres au format français, une seule
couleur quand il n'y a qu'une série.
"""

from __future__ import annotations

import math
from typing import Any

from app.analysis.executor import fmt_number
from app.reports.svg import GRID, MUTED, TEXT, Series, _legend, _svg, _t, nice_ticks, palette

NEUTRAL = "#94A3B8"
OTHERS = "Autres"
Brand = str | list[str] | None


def short(value: float | None, kind: str = "number") -> str:
    """Nombre court pour un axe ou une étiquette : 1,2 M · 350 k · 45 %."""
    if value is None:
        return ""
    if kind == "percent":
        return fmt_number(round(value * 100)) + " %"
    for size, unit in ((1e9, "Md"), (1e6, "M"), (1e3, "k")):
        if abs(value) >= size and abs(value) >= 1e4:
            return f"{fmt_number(round(value / size, 1))} {unit}"
    return fmt_number(round(value, 2))


def office_format(values: list[float | None], default: str = "#,##0") -> str:
    """Format Office : les grands nombres s'affichent en millions ou milliards."""
    top = max((abs(v) for v in values if v is not None), default=0)
    if top < 1e6:
        return default
    return '[>=1000000000]0.00,,," Md";[>=1000000]0.0,," M";#,##0'


def tint(color: str, part: float) -> str:
    n = int(color.lstrip("#")[:6], 16)
    return "#" + "".join(f"{round(((n >> s) & 255) * part + 255 * (1 - part)):02X}" for s in (16, 8, 0))


def _text(x: float, y: float, text: Any, *, size: float = 9, fill: str = MUTED, anchor: str = "middle", bold: bool = False, limit: int = 28) -> str:
    weight = ' font-weight="600"' if bold else ""
    return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill}" text-anchor="{anchor}"{weight}>{_t(text, limit)}</text>'


def _rect(x: float, y: float, w: float, h: float, fill: str, rx: float = 2, extra: str = "") -> str:
    return f'<rect x="{x:.1f}" y="{y:.1f}" width="{max(0.5, w):.1f}" height="{max(0.5, h):.1f}" rx="{rx}" fill="{fill}"{extra}/>'


class _Plot:
    """Zone de tracé avec axe des valeurs à gauche."""

    def __init__(self, lo: float, hi: float, kind: str, *, width: int = 640, height: int = 280, top: float = 16, left: float = 52, right: float = 16, bottom: float = 40, ticks: list[float] | None = None) -> None:
        self.width, self.height, self.kind = width, height, kind
        self.left, self.top = left, top
        self.w, self.h = width - left - right, height - top - bottom
        self.ticks = ticks or nice_ticks(lo, hi)
        self.lo, self.hi = self.ticks[0], self.ticks[-1]

    def y(self, v: float) -> float:
        return self.top + self.h - (v - self.lo) / (self.hi - self.lo) * self.h

    def grid(self) -> str:
        return "".join(
            f'<line x1="{self.left}" y1="{self.y(t):.1f}" x2="{self.left + self.w}" y2="{self.y(t):.1f}" stroke="{GRID}"/>' + _text(self.left - 6, self.y(t) + 3, short(t, self.kind), anchor="end")
            for t in self.ticks
        )

    def names(self, labels: list[str]) -> str:
        band = self.w / max(1, len(labels))
        base = self.top + self.h
        if sum(min(len(x), 16) + 2 for x in labels) * 5 > self.w:
            return "".join(
                f'<text transform="translate({self.left + band * (i + 0.5):.1f},{base + 10}) rotate(-32)" font-size="8.5" fill="{TEXT}" text-anchor="end">{_t(x, 15)}</text>' for i, x in enumerate(labels)
            )
        return "".join(_text(self.left + band * (i + 0.5), base + 14, x, fill=TEXT, limit=18) for i, x in enumerate(labels))


def _wrap(p: _Plot, body: list[str], title: str | None) -> str:
    return _svg(p.width, p.height, "".join(body), title)


def stacked_area(categories: list[str], series: list[Series], *, kind: str, percent: bool = False, brand: Brand = None, title: str | None = None) -> str:
    colors = palette(brand)
    totals = [sum(v[i] or 0 for _, v in series) for i in range(len(categories))]
    if len(categories) < 2 or not any(totals):
        return ""
    legend, legend_h = _legend(series, colors, 8, 14, 620)
    p = _Plot(0, 1 if percent else max(totals), "percent" if percent else kind, top=12 + legend_h, ticks=[0, 0.25, 0.5, 0.75, 1] if percent else None)
    body = [legend, p.grid()]
    step = p.w / (len(categories) - 1)
    under = [0.0] * len(categories)
    for k, (_, values) in enumerate(series):
        over = [u + ((v or 0) / (t or 1) if percent else (v or 0)) for u, v, t in zip(under, values, totals, strict=True)]
        up = " L".join(f"{p.left + i * step:.1f},{p.y(v):.1f}" for i, v in enumerate(over))
        down = " L".join(f"{p.left + i * step:.1f},{p.y(under[i]):.1f}" for i in reversed(range(len(under))))
        color = colors[k % len(colors)]
        body.append(f'<path d="M{up} L{down} Z" fill="{color}" fill-opacity="0.82" stroke="#FFFFFF" stroke-width="1"/>')
        under = over
    every = math.ceil(len(categories) / 10)
    for i, c in enumerate(categories):
        if i % every == 0:
            body.append(_text(p.left + i * step, p.top + p.h + 14, c, fill=TEXT, limit=12, anchor="start" if i == 0 else "middle"))
    return _wrap(p, body, title)


def histogram(categories: list[str], values: list[float | None], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    color = palette(brand)[0]
    p = _Plot(0, max((v or 0) for v in values) or 1, kind, top=22)
    band = p.w / len(categories)
    body = [p.grid(), p.names(categories)]
    for i, v in enumerate(values):
        x = p.left + i * band + 1
        body.append(_rect(x, p.y(v or 0), band - 2, p.y(0) - p.y(v or 0), color))
        body.append(_text(x + band / 2 - 1, p.y(v or 0) - 5, short(v, kind), fill=TEXT, bold=True))
    return _wrap(p, body, title)


def pareto(categories: list[str], values: list[float | None], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    colors = palette(brand)
    pairs = sorted(((c, v or 0) for c, v in zip(categories, values, strict=True)), key=lambda x: -x[1])[:25]
    total = sum(v for _, v in pairs) or 1
    p = _Plot(0, pairs[0][1] or 1, kind, right=44, bottom=62, height=300)
    band = p.w / len(pairs)
    body = [p.grid(), p.names([c for c, _ in pairs])]
    acc, points, reached = 0.0, [], False
    for i, (_, v) in enumerate(pairs):
        body.append(_rect(p.left + i * band + band * 0.14, p.y(v), band * 0.72, p.y(0) - p.y(v), tint(colors[0], 0.35) if reached else colors[0]))
        acc += v / total
        reached = reached or acc >= 0.8
        points.append((p.left + (i + 0.5) * band, p.top + p.h * (1 - acc)))
    limit = p.top + p.h * 0.2
    body.append(f'<line x1="{p.left}" y1="{limit:.1f}" x2="{p.left + p.w}" y2="{limit:.1f}" stroke="{MUTED}" stroke-dasharray="4 3"/>')
    body += [_text(p.left + p.w + 6, p.top + p.h * (1 - t) + 3, short(t, "percent"), anchor="start") for t in (0, 0.2, 0.4, 0.6, 0.8, 1)]
    body.append(f'<polyline points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in points)}" fill="none" stroke="{colors[2]}" stroke-width="2"/>')
    body += [f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.6" fill="{colors[2]}" stroke="#FFFFFF"/>' for x, y in points]
    return _wrap(p, body, title)


def scatter(labels: list[str], xs: list[float | None], ys: list[float | None], sizes: list[float | None] | None, *, names: tuple[str, str], kinds: tuple[str, str], brand: Brand = None, title: str | None = None) -> str:
    color = palette(brand)[0]
    pts = [(lbl, x, y, abs((sizes[i] if sizes else 0) or 0)) for i, (lbl, x, y) in enumerate(zip(labels, xs, ys, strict=True)) if x is not None and y is not None]
    if not pts:
        return ""

    def ticks(vals: list[float]) -> list[float]:
        lo, hi = min(vals), max(vals)
        # L'axe part de zéro sauf si les valeurs sont serrées loin de l'origine.
        if lo <= 0 or lo < hi * 0.4:
            return nice_ticks(lo, hi)
        span = nice_ticks(0, (hi - lo) or abs(hi) or 1)
        step = span[1] - span[0]
        start = math.floor(lo / step) * step
        return [start + step * i for i in range(math.ceil((hi - start) / step) + 1)] if hi > start else [start, start + step]

    tx = ticks([p[1] for p in pts])
    p = _Plot(0, 1, kinds[1], left=66, bottom=46, top=24, right=30, ticks=ticks([q[2] for q in pts]))

    def sx(v: float) -> float:
        return p.left + (v - tx[0]) / (tx[-1] - tx[0]) * p.w

    body = [p.grid(), *(_text(sx(t), p.top + p.h + 14, short(t, kinds[0])) for t in tx)]
    body.append(_text(p.left + p.w / 2, p.height - 8, names[0], fill=TEXT, limit=60))
    body.append(f'<text transform="translate(12,{p.top + p.h / 2:.1f}) rotate(-90)" font-size="9" fill="{TEXT}" text-anchor="middle">{_t(names[1], 40)}</text>')
    big = max((q[3] for q in pts), default=0) or 1
    for lbl, x, y, s in pts:
        r = 4 + 16 * math.sqrt(s / big) if sizes else 4.5
        body.append(f'<circle cx="{sx(x):.1f}" cy="{p.y(y):.1f}" r="{r:.1f}" fill="{color}" fill-opacity="{0.45 if sizes else 0.75}" stroke="#FFFFFF" stroke-width="1.2"/>')
        if len(pts) <= 12:
            body.append(_text(sx(x), p.y(y) - r - 3, lbl, limit=16, size=8))
    return _wrap(p, body, title)


def heatmap(cats: list[str], groups: list[str], cells: dict[tuple[str, str], float | None], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    color = palette(brand)[0]
    cats, groups = cats[:14], groups[:16]
    vals = [v for c in cats for g in groups if (v := cells.get((c, g))) is not None]
    if not vals:
        return ""
    lo, hi = min(0, min(vals)), max(vals)
    left, top, row = 116, 6, 24
    cw = (640 - left - 6) / len(cats)
    body = []
    for j, g in enumerate(groups):
        body.append(_text(left - 8, top + j * row + row / 2 + 3, g, fill=TEXT, anchor="end", limit=20))
        for i, c in enumerate(cats):
            v = cells.get((c, g))
            part = 0.08 + 0.92 * ((v - lo) / ((hi - lo) or 1)) if v is not None else 0
            body.append(_rect(left + i * cw + 1, top + j * row + 1, cw - 2, row - 2, tint(color, part) if v is not None else "#F8FAFC", 3))
            if v is not None and cw > 34:
                body.append(_text(left + (i + 0.5) * cw, top + j * row + row / 2 + 3, short(v, kind), size=8.5, fill="#FFFFFF" if part > 0.55 else TEXT))
    base = top + len(groups) * row
    body += [_text(left + (i + 0.5) * cw, base + 13, c, fill=TEXT, limit=max(5, int(cw / 5))) for i, c in enumerate(cats)]
    return _svg(640, int(base + 22), "".join(body), title)


def waterfall(categories: list[str], values: list[float | None], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    colors = palette(brand)
    acc, spans = 0.0, []
    for c, v in zip(categories, values, strict=True):
        spans.append((c, acc, acc + (v or 0), v or 0))
        acc += v or 0
    spans.append(("Total", 0.0, acc, acc))
    ends = [e for _, a, b, _ in spans for e in (a, b)]
    p = _Plot(min(ends), max(ends), kind, top=24)
    band = p.w / len(spans)
    body = [p.grid(), p.names([s[0] for s in spans])]
    for i, (_, a, b, v) in enumerate(spans):
        last = i == len(spans) - 1
        x = p.left + i * band + band * 0.18
        body.append(_rect(x, p.y(max(a, b)), band * 0.64, abs(p.y(a) - p.y(b)), colors[0] if last else colors[1] if v >= 0 else colors[3]))
        body.append(_text(x + band * 0.32, p.y(max(a, b)) - 5, ("+" if v > 0 and not last else "") + short(v, kind), fill=TEXT, bold=True))
        if not last:
            body.append(f'<line x1="{x + band * 0.64:.1f}" y1="{p.y(b):.1f}" x2="{x + band:.1f}" y2="{p.y(b):.1f}" stroke="{NEUTRAL}" stroke-dasharray="2 2"/>')
    return _wrap(p, body, title)


def funnel(categories: list[str], values: list[float | None], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    color = palette(brand)[0]
    pairs = sorted(((c, v) for c, v in zip(categories, values, strict=True) if v and v > 0), key=lambda x: -x[1])[:10]
    if not pairs:
        return ""
    top, row = pairs[0][1], 30
    body = []
    for i, (c, v) in enumerate(pairs):
        w = max(8, 330 * v / top)
        body.append(_rect(175 - w / 2, 6 + i * row, w, row - 4, tint(color, 1 - 0.6 * i / max(1, len(pairs) - 1)), 4))
        body.append(_text(360, 6 + i * row + 16, c, fill=TEXT, size=10.5, anchor="start", limit=30))
        body.append(_text(632, 6 + i * row + 16, f"{short(v, kind)} · {short(v / top, 'percent')}", size=10, anchor="end", limit=40))
    return _svg(640, 12 + len(pairs) * row, "".join(body), title)


def treemap(categories: list[str], values: list[float | None], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    color = palette(brand)[0]
    items = sorted(((c, v) for c, v in zip(categories, values, strict=True) if v and v > 0), key=lambda x: -x[1])
    if not items:
        return ""
    if len(items) > 24:
        items = [*items[:23], (OTHERS, sum(v for _, v in items[23:]))]
    total = sum(v for _, v in items)
    body: list[str] = []
    x, y, w, h = 0.0, 0.0, 640.0, 280.0
    rest, left_over = list(items), total
    rank = 0
    while rest:
        # Rangée posée sur le petit côté, allongée tant que les pavés deviennent plus carrés.
        side = min(w, h)
        scale = w * h / left_over
        best, row = math.inf, 1
        for k in range(1, len(rest) + 1):
            areas = [v * scale for _, v in rest[:k]]
            depth = sum(areas) / side
            worst = max(max(depth * depth / a, a / (depth * depth)) for a in areas)
            if worst > best:
                break
            best, row = worst, k
        chunk, rest = rest[:row], rest[row:]
        amount = sum(v for _, v in chunk)
        depth, pos = amount * scale / side, 0.0
        for c, v in chunk:
            size = side * v / amount
            rx, ry, rw, rh = (x, y + pos, depth, size) if w >= h else (x + pos, y, size, depth)
            body.append(_rect(rx + 1, ry + 1, rw - 2, rh - 2, NEUTRAL if c == OTHERS else tint(color, max(0.6, 1 - rank * 0.035)), 3))
            if rw > 46 and rh > 26:
                body.append(_text(rx + 8, ry + 16, c, fill="#FFFFFF", anchor="start", size=9.5, bold=True, limit=max(4, int(rw / 6))))
                if rh > 38 and rw > 70:
                    body.append(_text(rx + 8, ry + 29, f"{short(v, kind)} · {short(v / total, 'percent')}", fill="#FFFFFF", anchor="start", size=8.5))
            pos += size
            rank += 1
        if w >= h:
            x, w = x + depth, w - depth
        else:
            y, h = y + depth, h - depth
        left_over -= amount
    return _svg(640, 280, "".join(body), title)


def radar(categories: list[str], series: list[Series], *, brand: Brand = None, title: str | None = None) -> str:
    colors = palette(brand)
    categories = categories[:12]
    top = max((v or 0 for _, vs in series for v in vs[: len(categories)]), default=0)
    if len(categories) < 3 or top <= 0:
        return ""
    legend, legend_h = _legend(series, colors, 8, 14, 620)
    cx, cy, r = 320, 158 + legend_h, 112

    def pt(i: int, f: float) -> tuple[float, float]:
        a = 2 * math.pi * i / len(categories) - math.pi / 2
        return cx + r * f * math.cos(a), cy + r * f * math.sin(a)

    def ring(fs: list[float]) -> str:
        return " ".join(f"{x:.1f},{y:.1f}" for x, y in (pt(i, f) for i, f in enumerate(fs)))

    body = [legend, *(f'<polygon points="{ring([k / 4] * len(categories))}" fill="none" stroke="{GRID}"/>' for k in (1, 2, 3, 4))]
    for i, c in enumerate(categories):
        x, y = pt(i, 1.1)
        body.append(_text(x, y + 3, c, fill=TEXT, limit=18, anchor="middle" if abs(x - cx) < 12 else "start" if x > cx else "end"))
    for k, (_, vs) in enumerate(series):
        c = colors[k % len(colors)]
        body.append(f'<polygon points="{ring([(v or 0) / top for v in vs[: len(categories)]])}" fill="{c}" fill-opacity="0.12" stroke="{c}" stroke-width="2"/>')
    return _svg(640, int(300 + legend_h), "".join(body), title)


def boxplot(categories: list[str], five: list[list[float | None]], *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    color = palette(brand)[0]
    keep = [(c, [float(x) for x in f]) for c, f in zip(categories, five, strict=True) if all(x is not None for x in f)][:20]
    if not keep:
        return ""
    p = _Plot(min(f[0] for _, f in keep), max(f[4] for _, f in keep), kind)
    band = p.w / len(keep)
    body = [p.grid(), p.names([c for c, _ in keep])]
    for i, (_, (lo, q1, med, q3, hi)) in enumerate(keep):
        cx, w = p.left + (i + 0.5) * band, min(46, band * 0.55)
        line = f'stroke="{color}" stroke-width="1.4"'
        body.append(f'<line x1="{cx:.1f}" y1="{p.y(lo):.1f}" x2="{cx:.1f}" y2="{p.y(hi):.1f}" {line}/>')
        body.append(_rect(cx - w / 2, p.y(q3), w, p.y(q1) - p.y(q3), tint(color, 0.18), 2, f" {line}"))
        body += [f'<line x1="{cx - ww / 2:.1f}" y1="{p.y(v):.1f}" x2="{cx + ww / 2:.1f}" y2="{p.y(v):.1f}" {line}/>' for v, ww in ((lo, w / 2), (hi, w / 2), (med, w))]
    return _wrap(p, body, title)


def pyramid(categories: list[str], left: Series, right: Series, *, kind: str, brand: Brand = None, title: str | None = None) -> str:
    colors = palette(brand)
    top = nice_ticks(0, max(abs(v or 0) for v in [*left[1], *right[1]]) or 1)[-1]
    legend, legend_h = _legend([left, right], colors, 8, 14, 620)
    row, y0, mid, half = 22, 10 + legend_h, 360, 230
    body = [legend]
    n = len(categories)
    for i, c in enumerate(categories):
        # La première tranche (la plus basse) est en bas, comme sur une pyramide des âges.
        y = y0 + (n - 1 - i) * row
        body.append(_text(118, y + 14, c, fill=TEXT, anchor="end", limit=18))
        for side, (_, vs), color in ((-1, left, colors[0]), (1, right, colors[1])):
            v = abs(vs[i] or 0)
            w = half * v / top
            body.append(_rect(mid - w if side < 0 else mid, y + 2, w, row - 4, color))
            body.append(_text(mid + side * (w + 5), y + 14, short(v, kind), size=8.5, anchor="end" if side < 0 else "start"))
    return _svg(640, int(y0 + n * row + 8), "".join(body), title)


def combo(categories: list[str], bars: Series, line: Series, *, kinds: tuple[str, str], brand: Brand = None, title: str | None = None) -> str:
    colors = palette(brand)
    legend, legend_h = _legend([bars, line], [colors[0], colors[2]], 8, 14, 620)
    p = _Plot(min((v or 0 for v in bars[1]), default=0), max((v or 0 for v in bars[1]), default=1), kinds[0], top=14 + legend_h, right=52)
    ticks = nice_ticks(min((v or 0 for v in line[1]), default=0), max((v or 0 for v in line[1]), default=1))
    band = p.w / len(categories)
    body = [legend, p.grid(), p.names(categories)]

    def y2(v: float) -> float:
        return p.top + p.h - (v - ticks[0]) / (ticks[-1] - ticks[0]) * p.h

    body += [_text(p.left + p.w + 6, y2(t) + 3, short(t, kinds[1]), anchor="start") for t in ticks]
    for i, v in enumerate(bars[1]):
        body.append(_rect(p.left + i * band + band * 0.2, min(p.y(0), p.y(v or 0)), band * 0.6, abs(p.y(0) - p.y(v or 0)), colors[0]))
    pts = [(p.left + (i + 0.5) * band, y2(v)) for i, v in enumerate(line[1]) if v is not None]
    body.append(f'<polyline points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="none" stroke="{colors[2]}" stroke-width="2.2"/>')
    body += [f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3" fill="{colors[2]}" stroke="#FFFFFF"/>' for x, y in pts]
    return _wrap(p, body, title)


