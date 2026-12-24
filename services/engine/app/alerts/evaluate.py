# ruff: noqa: E501
"""Alertes sur indicateurs : contrôle de la dernière période et rejeu sur l'historique.

Le même calcul sert à l'aperçu (« l'alerte se serait déclenchée 4 fois ») et au
contrôle réel : ce que l'utilisateur voit avant d'enregistrer est ce qui se passera.
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.analysis.columns import schema_columns
from app.analysis.executor import fmt_number, run_plan
from app.analysis.plan import PlanError, parse_plan
from app.analysis.series import Point, compute_series, is_scalar


class AlertRule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    condition: Literal["above", "below", "change_up", "change_down", "no_data"]
    #: Dans l'unité affichée (un pourcentage se saisit « 80 ») ; en % pour une variation.
    threshold: float | None = None
    date_column: str | None = Field(default=None, max_length=200)
    granularity: Literal["day", "week", "month", "quarter"] | None = None

    @model_validator(mode="after")
    def _check(self) -> AlertRule:
        if self.condition != "no_data" and self.threshold is None:
            raise ValueError("Indiquez le seuil de l'alerte.")
        if self.condition.startswith("change") and (self.threshold or 0) <= 0:
            raise ValueError("Indiquez une variation supérieure à zéro.")
        if (self.date_column is None) != (self.granularity is None):
            raise ValueError("Choisissez la colonne de dates et la fréquence.")
        if self.condition not in ("above", "below") and self.date_column is None:
            raise ValueError("Cette condition demande une colonne de dates.")
        return self


def _show(value: float, fmt: str, unit: str | None) -> str:
    if fmt == "pourcentage":
        return f"{fmt_number(round(value, 1))} %"
    text = fmt_number(round(value, 2) if abs(value) < 1000 else round(value))
    return f"{text} {unit}" if unit else text


def _fires(rule: AlertRule, value: float | None, previous: float | None) -> tuple[bool, float | None]:
    """(déclenchée, variation en %)."""
    if rule.condition == "no_data":
        return value is None, None
    if value is None:
        return False, None
    limit = rule.threshold or 0.0
    if rule.condition == "above":
        return value > limit, None
    if rule.condition == "below":
        return value < limit, None
    if previous is None or previous == 0:
        return False, None
    change = (value - previous) / abs(previous) * 100
    return (change >= limit if rule.condition == "change_up" else change <= -limit), change


def _message(
    rule: AlertRule,
    name: str,
    value: float | None,
    change: float | None,
    label: str | None,
    fmt: str,
    unit: str | None,
    fired: bool,
) -> str:
    when = f" ({label})" if label else ""
    if value is None:
        return f"« {name} » : aucune donnée reçue{when}."
    shown = _show(value, fmt, unit)
    if change is not None:
        sense = "hausse" if change >= 0 else "baisse"
        return f"« {name} » : {shown}{when}, en {sense} de {fmt_number(round(abs(change), 1))} % par rapport à la période précédente."
    if not fired or rule.threshold is None:
        return f"« {name} » : {shown}{when}."
    side = "au-dessus" if rule.condition == "above" else "en dessous"
    return f"« {name} » : {shown}{when}, {side} du seuil de {_show(rule.threshold, fmt, unit)}."


def evaluate_alert(
    plan_data: Any,
    rule: AlertRule,
    path: Path,
    *,
    name: str,
    fmt: str = "nombre",
    unit: str | None = None,
    today: dt.date | None = None,
) -> dict[str, Any]:
    """État actuel de l'alerte et déclenchements passés. Lève PlanError si le calcul est impossible."""
    today = today or dt.date.today()
    plan = parse_plan(plan_data)
    if not is_scalar(plan):
        raise PlanError("Une alerte se pose sur un indicateur qui donne un seul chiffre, sans répartition par catégorie.")
    factor = 100.0 if fmt == "pourcentage" else 1.0
    base: dict[str, Any] = {"series": [], "fired_count": 0, "period_key": None, "period_label": None}

    if rule.date_column is None:
        result = run_plan(plan.model_copy(update={"comparison": None}), path, today=today)
        key = next(c["key"] for c in result["columns"] if c["role"] == "measure")
        raw = result["rows"][0].get(key) if result["rows"] else None
        if not isinstance(raw, (int, float)) or isinstance(raw, bool):
            return {**base, "state": "sans_donnees", "value": None, "message": f"« {name} » : aucune valeur à contrôler."}
        value = float(raw) * factor
        fired, _ = _fires(rule, value, None)
        return {
            **base,
            "state": "declenchee" if fired else "normale",
            "value": value,
            "message": _message(rule, name, value, None, None, fmt, unit, fired),
        }

    if rule.date_column not in schema_columns(path):
        raise PlanError(f"La colonne « {rule.date_column} » n'existe plus dans ce jeu de données.")
    points, _ = compute_series(plan, path, rule.date_column, rule.granularity or "month", today=today)
    if not points:
        return {**base, "state": "sans_donnees", "value": None, "message": f"« {name} » : aucune période complète à contrôler."}

    series: list[dict[str, Any]] = []
    checked: list[tuple[Point, float | None, float | None, bool]] = []
    previous: float | None = None
    for p in points:
        value = p.value * factor if p.value is not None else None
        fired, change = _fires(rule, value, previous)
        checked.append((p, value, change, fired))
        series.append({"key": p.key, "label": p.label, "value": value, "fired": fired})
        previous = value
    # Sauf pour « aucune donnée », on contrôle la dernière période qui contient des données.
    usable = checked if rule.condition == "no_data" else [c for c in checked if c[1] is not None]
    if not usable:
        return {**base, "series": series, "state": "sans_donnees", "value": None, "message": f"« {name} » : aucune valeur à contrôler."}
    p, value, change, fired = usable[-1]
    return {
        "series": series,
        "fired_count": sum(1 for s in series if s["fired"]),
        "state": "declenchee" if fired else "normale",
        "value": value,
        "period_key": p.key,
        "period_label": p.label,
        "message": _message(rule, name, value, change, p.label, fmt, unit, fired),
    }
