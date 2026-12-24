"""Valeur d'un plan période par période (alertes et découvertes automatiques)."""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pyarrow.compute as pc

from app.analysis.columns import typed_column
from app.analysis.executor import run_plan
from app.analysis.periods import (
    DateRange,
    bucket_key,
    bucket_label,
    bucket_range,
    previous_bucket,
)
from app.analysis.plan import AnalysisPlan, Dimension, Period, parse_plan


@dataclass(frozen=True)
class Point:
    range: DateRange
    key: str
    label: str
    #: None : aucune ligne pour cette période.
    value: float | None


def last_complete(today: dt.date, unit: str) -> DateRange:
    """Dernière période entièrement écoulée à la date ``today``."""
    return previous_bucket(bucket_range(today, unit), unit)


def is_scalar(plan: AnalysisPlan) -> bool:
    return not plan.dimensions and not plan.count_groups


def series_plan(plan: Any, column: str, unit: str, start: dt.date, end: dt.date) -> AnalysisPlan:
    """Même calcul, découpé par période."""
    base = parse_plan(plan)
    return base.model_copy(
        update={
            "dimensions": [Dimension(column=column, bucket=unit)],
            "period": Period(column=column, start=start, end=end),
            "comparison": None,
            "sort": [],
            "limit": None,
            "chart": "line",
        }
    )


def compute_series(
    plan: Any,
    path: Path,
    column: str,
    unit: str,
    *,
    today: dt.date,
    max_points: int = 36,
) -> tuple[list[Point], dict[str, Any] | None]:
    """Points jusqu'à la dernière période complète, sans les dates futures (erreurs de saisie).

    Les périodes sans aucune ligne sont présentes, avec la valeur None.
    """
    dates = typed_column(path, column, "date")
    limit = last_complete(today, unit)
    past = dates.filter(pc.less_equal(dates, limit.end))
    first = pc.min(past).as_py() if len(past) else None
    if first is None:
        return [], None
    window: list[DateRange] = [limit]
    while len(window) < max_points and window[-1].start > first:
        window.append(previous_bucket(window[-1], unit))
    window.reverse()
    split = series_plan(plan, column, unit, window[0].start, limit.end)
    result = run_plan(split, path, today=today)
    key = next(c["key"] for c in result["columns"] if c["role"] == "measure")
    values = {r["d0"]: r.get(key) for r in result["rows"]}
    points = []
    for r in window:
        k = bucket_key(r, unit)
        label = bucket_label(unit, k) or k
        v = values.get(label)
        ok = isinstance(v, (int, float)) and not isinstance(v, bool)
        points.append(Point(r, k, label, float(v) if ok else None))
    return points, result



