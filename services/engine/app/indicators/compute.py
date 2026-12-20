# ruff: noqa: E501
"""Calcul d'une liste d'indicateurs avec filtres globaux (tableaux de bord, section 7.4)."""

from __future__ import annotations

import datetime as dt
from pathlib import Path
from typing import Any

from app.analysis.columns import schema_columns
from app.analysis.executor import run_plan
from app.analysis.plan import AnalysisPlan, Comparison, Filter, Period, PlanError
from app.indicators.models import IndicatorDefinition, status_for


def apply_globals(
    plan: AnalysisPlan, filters: list[Filter], period: Period | None, schema: dict[str, str]
) -> tuple[AnalysisPlan, list[str]]:
    """Ajoute les filtres globaux (colonnes présentes) et la période globale si l'indicateur n'en a pas."""
    notes: list[str] = []
    extra = [f for f in filters if f.column in schema]
    skipped = [f.column for f in filters if f.column not in schema]
    if skipped:
        notes.append(
            "Filtre(s) ignoré(s), colonne absente : " + ", ".join(f"« {c} »" for c in skipped) + "."
        )
    update: dict[str, Any] = {}
    if extra:
        update["filters"] = [*plan.filters, *extra]
    if period is not None and plan.period is None and period.column in schema:
        update["period"] = period
    return (plan.model_copy(update=update) if update else plan), notes


def _value_key(result: dict[str, Any]) -> str | None:
    base = [
        c for c in result["columns"] if c["role"] == "measure" and c.get("compare") in (None, "b")
    ]
    if not base:
        return None
    return base[0]["key"]


def compute_indicators(
    definitions: list[IndicatorDefinition],
    path: Path,
    *,
    filters: list[Filter] | None = None,
    period: Period | None = None,
    compare_previous: bool = True,
    today: dt.date | None = None,
) -> list[dict[str, Any]]:
    schema = schema_columns(path)
    filters = [Filter.model_validate(f) if isinstance(f, dict) else f for f in filters or []]
    if isinstance(period, dict):
        period = Period.model_validate(period)
    out: list[dict[str, Any]] = []
    for d in definitions:
        item: dict[str, Any] = {
            "id": d.id,
            "name": d.name,
            "format": d.format,
            "unit": d.unit,
            "target": d.target,
        }
        try:
            plan, notes = apply_globals(d.plan, filters or [], period, schema)
            scalar = not plan.dimensions or plan.count_groups
            if scalar and compare_previous and plan.period and plan.comparison is None:
                plan = plan.model_copy(update={"comparison": Comparison(type="previous_period")})
            try:
                result = run_plan(plan, path, today=today)
            except PlanError:
                if plan.comparison and d.plan.comparison is None:
                    result = run_plan(
                        plan.model_copy(update={"comparison": None}), path, today=today
                    )
                else:
                    raise
            result["warnings"] = [*notes, *result.get("warnings", [])]
            item["ok"] = True
            item["result"] = result
            if scalar:
                item["kind"] = "value"
                row = result["rows"][0] if result["rows"] else {}
                if result.get("comparison"):
                    key = _value_key(result) or ""
                    mid = key.removesuffix("__b")
                    item["value"] = row.get(f"{mid}__b")
                    item["previous"] = row.get(f"{mid}__a")
                    item["diff"] = row.get(f"{mid}__diff")
                    item["pct"] = row.get(f"{mid}__pct")
                    item["periods"] = result.get("periods")
                else:
                    key = _value_key(result)
                    item["value"] = row.get(key) if key else None
                v = item.get("value")
                if isinstance(v, (int, float)):
                    shown = v * 100 if d.format == "pourcentage" else v
                    item["status"] = status_for(shown, d.target, d.thresholds)
                    if d.target:
                        item["progress"] = shown / d.target
            else:
                item["kind"] = "table"
        except PlanError as exc:
            item.update(ok=False, error=str(exc))
        out.append(item)
    return out
