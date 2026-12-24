# ruff: noqa: E501
"""Choix du graphique et phrase de lecture d'un résultat.

Le graphique dépend de trois choses, dans cet ordre : ce que demande la question
(« répartition », « évolution », « lien entre »…), la forme du calcul (temps,
catégories, tranches, nombre de mesures) et les valeurs obtenues (nombre de
groupes, valeurs négatives, longueur des libellés, concentration).
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from app.profiling.values import strip_accents

if TYPE_CHECKING:
    from app.analysis.plan import AnalysisPlan

ADDITIVE = {"count", "sum", "percent_of_total"}
PIE_MAX, BAR_MAX, TREEMAP_MAX = 5, 7, 60

_INTENTS: tuple[tuple[str, str], ...] = (
    ("relation", r"correl|relation entre|lien entre|\bselon le niveau de|influence|impact de"),
    ("pareto", r"pareto|80\s?/\s?20|concentration|l essentiel d"),
    ("funnel", r"entonnoir|conversion|tunnel|pipeline|etapes? d"),
    ("waterfall", r"cascade|passage de .* a |contribution|decomposition"),
    ("distribution", r"distribution|dispersion|histogramme|pyramide"),
    ("share", r"repartition|\bparts?\b|proportion|composition|structure d|poids d|pourcentage|ventilation"),
    ("trend", r"evolution|tendance|au fil|par mois|par an\b|mensuel|trimestriel|annuel|historique"),
    ("ranking", r"\btop\b|classement|palmares|meilleur|plus (?:grand|fort|eleve|vendu)|principaux|premiers|derniers"),
)


def intent_of(text: str | None) -> str | None:
    """Intention lue dans la question ou le titre (« Répartition des ventes » → « share »)."""
    clean = re.sub(r"[^a-z0-9/ ]", " ", strip_accents(text or "").lower())
    return next((name for name, pattern in _INTENTS if re.search(pattern, clean)), None)


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v else None


def _values(rows: list[dict[str, Any]], key: str) -> list[float]:
    return [v for v in (_num(r.get(key)) for r in rows) if v is not None]


def _long(labels: list[str]) -> bool:
    return bool(labels) and (max(map(len, labels)) > 18 or sum(map(len, labels)) / len(labels) > 11)


def _bars(labels: list[str]) -> str:
    return "horizontal_bar" if len(labels) > BAR_MAX or (len(labels) > 3 and _long(labels)) else "bar"


def _comparable(rows: list[dict[str, Any]], measures: list[dict[str, Any]]) -> bool:
    """Mesures de même nature et du même ordre de grandeur : un seul axe suffit."""
    if len({m["type"] == "percent" for m in measures}) > 1:
        return False
    tops = [max(map(abs, _values(rows, m["key"])), default=0) for m in measures]
    tops = [t for t in tops if t > 0]
    return not tops or max(tops) / min(tops) <= 12


def suggest_chart(plan: AnalysisPlan, columns: list[dict[str, Any]], rows: list[dict[str, Any]]) -> str:
    """Graphique le plus lisible pour ce résultat ; ``plan.chart`` est toujours respecté."""
    if plan.chart:
        return plan.chart
    if plan.count_groups or not plan.dimensions:
        return "kpi"
    measures = [c for c in columns if c["role"] == "measure"]
    if not rows or not measures:
        return "table"
    labels = list(dict.fromkeys(str(r.get("d0")) for r in rows))
    if plan.comparison:
        return "table" if len(rows) > 25 else _bars(labels)
    if len(plan.dimensions) > 2:
        return "pivot"

    intent = intent_of(plan.title)
    first = plan.dimensions[0]
    if len(plan.dimensions) == 2:
        return _two_dimensions(plan, measures, rows, labels, intent)

    if len(measures) > 1:
        return _several_measures(plan, measures, rows, labels, intent)

    m = measures[0]
    vals = _values(rows, m["key"])
    additive = m.get("agg") in ADDITIVE and min(vals, default=0) >= 0
    n = len(labels)
    if first.bucket:
        return "line" if n >= 3 else "bar"
    if first.bins is not None or first.auto_bins or first.transform:
        return "histogram" if m.get("agg") == "count" else "bar"
    if min(vals, default=0) < 0 < max(vals, default=0) and (intent == "waterfall" or m.get("agg") in {"sum", "difference"}):
        return "waterfall" if n <= 12 else "horizontal_bar"
    if intent == "funnel" and additive and 3 <= n <= 8:
        return "funnel"
    whole = additive and n >= 2 and not (plan.limit and n >= plan.limit) and sum(vals) > 0
    if whole:
        ranked = sorted(vals, reverse=True)
        if n <= PIE_MAX and intent != "ranking" and ranked[-1] / sum(vals) >= 0.02:
            return "donut"
        if intent == "pareto" or (8 <= n <= 25 and sum(ranked[: max(1, round(n * 0.3))]) / sum(vals) >= 0.7):
            return "pareto" if n >= 4 else _bars(labels)
        if intent == "share" and n <= TREEMAP_MAX:
            return "treemap"
        if 25 < n <= TREEMAP_MAX and intent != "ranking":
            return "treemap"
    return "table" if n > TREEMAP_MAX else _bars(labels)


def _several_measures(plan: AnalysisPlan, measures: list[dict[str, Any]], rows: list[dict[str, Any]], labels: list[str], intent: str | None) -> str:
    n = len(labels)
    same = _comparable(rows, measures)
    if [m.get("agg") for m in measures[:5]] == ["min", "q1", "median", "q3", "max"]:
        return "boxplot"
    if plan.dimensions[0].bucket:
        return "line" if same else "combo"
    if intent == "relation" and n >= 4:
        return "bubble" if len(measures) >= 3 else "scatter"
    if same:
        if 3 <= n <= 8 and len(measures) <= 3 and all(m["type"] == "percent" for m in measures):
            return "radar"
        return _bars(labels) if n <= 20 else "table"
    if n >= 8:
        return "bubble" if len(measures) == 3 else ("scatter" if len(measures) == 2 else "table")
    return "table"


def _two_dimensions(plan: AnalysisPlan, measures: list[dict[str, Any]], rows: list[dict[str, Any]], labels: list[str], intent: str | None) -> str:
    m = measures[0]
    groups = list(dict.fromkeys(str(r.get("d1")) for r in rows))
    n, g = len(labels), len(groups)
    additive = m.get("agg") in ADDITIVE and min(_values(rows, m["key"]), default=0) >= 0
    first = plan.dimensions[0]
    if first.bucket:
        if not additive:
            return "line" if g <= 6 else "heatmap"
        if g > 8:
            return "heatmap"
        if intent == "share":
            return "percent_bar"
        return "stacked_area" if n >= 8 else "stacked_bar"
    if first.bins is not None and g == 2 and additive:
        return "pyramid"
    if n * g > 60 or (n > 8 and g > 8) or g > 8:
        return "heatmap"
    if not additive:
        return "bar" if n * g <= 24 else "heatmap"
    if intent == "share":
        return "percent_bar" if n <= BAR_MAX and not _long(labels) else "horizontal_percent_bar"
    if g <= 3 and n <= 6 and intent != "distribution" and first.bins is None:
        return "bar"
    return "horizontal_stacked_bar" if n > BAR_MAX or _long(labels) else "stacked_bar"


# --------------------------------------------------------------------------- lecture


def _join(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " et " + parts[-1]


def _q(label: Any) -> str:
    return f"« {label} »"


def spoken(value: float | None, kind: str = "number") -> str:
    """Nombre tel qu'on le dit : 884,8 millions, 3,06 milliards, 21,4 %."""
    from app.analysis.executor import fmt_number

    if value is None:
        return "—"
    if kind == "percent":
        return fmt_number(round(value, 3), "percent")
    for size, one, many in ((1e9, "milliard", "milliards"), (1e6, "million", "millions")):
        if abs(value) >= size:
            n = value / size
            text = fmt_number(round(n, 2 if abs(n) < 10 else 1 if abs(n) < 1000 else 0))
            return f"{text} {many if abs(n) >= 2 else one}"
    return fmt_number(round(value) if abs(value) >= 100 else round(value, 2))


def _change(a: float | None, b: float | None) -> str:
    from app.analysis.executor import fmt_number

    if a is None or b is None or a == 0:
        return ""
    pct = (b - a) / abs(a)
    if abs(pct) < 0.005:
        return "stable"
    if pct >= 2:
        return f"multiplié par {fmt_number(round(b / a, 1))}" if a > 0 else "en forte hausse"
    return f"{'en hausse de' if pct > 0 else 'en baisse de'} {fmt_number(round(abs(pct), 3), 'percent')}"


def reading(plan: AnalysisPlan, columns: list[dict[str, Any]], rows: list[dict[str, Any]], when: str = "") -> str:
    """Ce que montre le résultat, dit comme le ferait un analyste."""
    from app.analysis.executor import MISSING_LABEL, fmt_number

    measures = [c for c in columns if c["role"] == "measure"]
    if not measures:
        return ""
    if not rows:
        return "Aucune donnée ne correspond à ces critères."
    m = measures[0]

    def val(v: Any) -> str:
        return spoken(v, m["type"])

    if not plan.dimensions or plan.count_groups:
        if plan.comparison:
            r = rows[0]
            a, b = r.get(f"{m['key']}__a"), r.get(f"{m['key']}__b")
            change = _change(a, b)
            return f"{m['label']} : {fmt_number(b, m['type'])} contre {fmt_number(a, m['type'])}{', ' + change if change else ''}."
        return f"{m['label']}{when} : {fmt_number(rows[0].get(m['key']), m['type'])}."

    if plan.comparison:
        moves = [(r.get("d0"), _num(r.get(f"{m['key']}__diff"))) for r in rows]
        moves = [(k, d) for k, d in moves if d]
        if not moves:
            return "Aucun écart entre les deux périodes."
        up, down = max(moves, key=lambda x: x[1]), min(moves, key=lambda x: x[1])
        parts = []
        if up[1] > 0:
            parts.append(f"la plus forte progression vient de {_q(up[0])} (+{val(up[1])})")
        if down[1] < 0:
            parts.append(f"le recul le plus net concerne {_q(down[0])} ({val(down[1])})")
        text = " ; ".join(parts)
        return text[:1].upper() + text[1:] + "."

    if plan.dimensions[0].bucket and len(plan.dimensions) == 1:
        points = [(r.get("d0"), _num(r.get(m["key"]))) for r in rows if r.get("d0") != MISSING_LABEL]
        points = [(k, v) for k, v in points if v is not None]
        if len(points) < 2:
            return f"{m['label']} : {val(points[0][1])} ({points[0][0]})." if points else ""
        (k0, v0), (k1, v1) = points[0], points[-1]
        best, low = max(points, key=lambda x: x[1]), min(points, key=lambda x: x[1])
        change = _change(v0, v1)
        text = f"De {val(v0)} ({k0}) à {val(v1)} ({k1}){', ' + change if change else ''}."
        if len(points) > 2 and best[1] != low[1]:
            text += f" Point haut : {best[0]}, avec {val(best[1])} ; point bas : {low[0]}, avec {val(low[1])}."
        return text

    totals: dict[str, float] = {}
    for r in rows:
        v = _num(r.get(m["key"]))
        if v is not None:
            totals[str(r.get("d0"))] = totals.get(str(r.get("d0")), 0) + v
    additive = m.get("agg") in ADDITIVE and min(totals.values(), default=0) >= 0
    if not totals:
        return ""
    if len(plan.dimensions) > 1 and not additive:
        cells = [(r.get("d0"), r.get("d1"), _num(r.get(m["key"]))) for r in rows]
        cells = [c for c in cells if c[2] is not None]
        hi, lo = max(cells, key=lambda c: c[2]), min(cells, key=lambda c: c[2])
        return f"Le niveau le plus élevé est atteint pour {_q(hi[0])} / {_q(hi[1])} ({val(hi[2])}), le plus bas pour {_q(lo[0])} / {_q(lo[1])} ({val(lo[2])})."
    if len(plan.dimensions) > 1 and plan.dimensions[0].bucket:
        groups: dict[str, float] = {}
        for r in rows:
            groups[str(r.get("d1"))] = groups.get(str(r.get("d1")), 0) + (_num(r.get(m["key"])) or 0)
        (g, v), total = max(groups.items(), key=lambda x: x[1]), sum(groups.values()) or 1
        periods = [(k, v2) for k, v2 in totals.items() if k != MISSING_LABEL]
        best = max(periods, key=lambda x: x[1], default=None)
        text = f"{_q(g)} pèse {spoken(v / total, 'percent')} du total sur l'ensemble de la période."
        return text + (f" Le total culmine en {best[0]}, avec {val(best[1])}." if best and len(periods) > 1 else "")
    named = sorted(((k, v) for k, v in totals.items() if k != MISSING_LABEL), key=lambda x: -x[1])
    if not named:
        return ""
    grand = sum(totals.values())
    if len(named) == 1:
        return f"Une seule valeur : {_q(named[0][0])}, avec {val(named[0][1])}."
    complete = additive and grand > 0 and not (plan.limit and len(rows) >= plan.limit)
    ordinal = plan.dimensions[0].bins is not None or plan.dimensions[0].auto_bins
    if complete:
        k, v = named[0]
        share = spoken(v / grand, "percent")
        head = f"{'La tranche ' if ordinal else ''}{_q(k)} représente {share} du total"
        if m["type"] != "percent":
            head += f" ({val(v)})"
        rest = [f"{_q(k2)} ({spoken(v2 / grand, 'percent')})" for k2, v2 in named[1:3]]
        text = f"{head}, devant {_join(rest)}."
        if len(named) >= 6 and not ordinal:
            top3 = sum(v for _, v in named[:3]) / grand
            if top3 >= 0.6:
                text += f" À elles seules, les trois premières valeurs pèsent {spoken(top3, 'percent')}."
        return text
    (k, v), (k2, v2) = named[0], named[-1]
    if v == v2:
        return f"Toutes les valeurs sont au même niveau ({val(v)})."
    if plan.limit and len(rows) >= plan.limit:
        return f"{_q(k)} arrive en tête avec {val(v)}, suivi de {_join([f'{_q(a)} ({val(b)})' for a, b in named[1:3]])}."
    return f"De {val(v2)} pour {_q(k2)} à {val(v)} pour {_q(k)}."
