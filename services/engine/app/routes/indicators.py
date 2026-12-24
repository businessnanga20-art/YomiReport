"""Routes internes : indicateurs, plans d'analyse, comparaisons (sections 7 et 9.2)."""

from __future__ import annotations

import datetime as dt
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.analysis import PlanError, column_values, date_bounds, plan_json_schema, run_plan
from app.analysis.plan import AnalysisPlan, Comparison, Filter, Period, parse_plan
from app.datastore import ensure_local
from app.indicators import IndicatorDefinition, compute_indicators, propose_indicators
from app.indicators.propose import adapt_rhythm
from app.supa import Supa, SupabaseError, assert_org_path

router = APIRouter(tags=["indicateurs"])


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _local(organization_id: str, *paths: str | None) -> list[Path | None]:
    """Vérifie l'appartenance des chemins à l'organisation puis les télécharge si besoin."""
    try:
        for p in paths:
            if p:
                assert_org_path(organization_id, p)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    supa = Supa()
    try:
        return [ensure_local(supa, p) if p else None for p in paths]
    except SupabaseError as exc:
        raise HTTPException(502, "La version de données n'a pas pu être chargée.") from exc
    finally:
        supa.close()


class ColumnIn(_In):
    name: str = Field(min_length=1, max_length=200)
    role: str | None = None
    type: str | None = None
    distinct: int | None = None


class ProposeIn(_In):
    organization_id: str
    columns: list[ColumnIn] = Field(max_length=500)
    domain: str | None = None
    storage_path: str | None = None


@router.post("/indicators/propose")
def propose(body: ProposeIn) -> dict[str, Any]:
    items = propose_indicators([c.model_dump() for c in body.columns], body.domain)
    dimensions = [d for i in items for d in i["plan"].get("dimensions") or []]
    dates = {d["column"] for d in dimensions if d.get("bucket")}
    if body.storage_path and dates:
        (path,) = _local(body.organization_id, body.storage_path)
        assert path is not None
        spans: dict[str, int] = {}
        for column in dates:
            try:
                bounds = date_bounds(path, column)
            except PlanError:
                continue
            if bounds.get("min") and bounds.get("max"):
                lo, hi = (dt.date.fromisoformat(str(bounds[k])[:10]) for k in ("min", "max"))
                spans[column] = (hi - lo).days + 1
        items = adapt_rhythm(items, spans)
    return {"indicators": items}


class ComputeIn(_In):
    organization_id: str
    storage_path: str
    indicators: list[dict[str, Any]] = Field(max_length=60)
    filters: list[Filter] = Field(default_factory=list, max_length=30)
    period: Period | None = None
    compare_previous: bool = True
    today: dt.date | None = None


@router.post("/indicators/compute")
def compute(body: ComputeIn) -> dict[str, Any]:
    (path,) = _local(body.organization_id, body.storage_path)
    assert path is not None
    valid: list[IndicatorDefinition] = []
    invalid: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for i, raw in enumerate(body.indicators):
        ident = str(raw.get("id") or f"indicateur_{i + 1}")[:80]
        order.append(ident)
        try:
            plan = parse_plan(raw.get("plan"))
            valid.append(IndicatorDefinition.model_validate({**raw, "id": ident, "plan": plan}))
        except PlanError as exc:
            invalid[ident] = {"id": ident, "name": raw.get("name"), "ok": False, "error": str(exc)}
        except ValidationError:
            invalid[ident] = {
                "id": ident,
                "name": raw.get("name"),
                "ok": False,
                "error": "Définition d'indicateur invalide (nom, format, cible ou seuils).",
            }
    try:
        results = compute_indicators(
            valid,
            path,
            filters=body.filters,
            period=body.period,
            compare_previous=body.compare_previous,
            today=body.today,
        )
    except PlanError as exc:
        raise HTTPException(422, str(exc)) from exc
    by_id = {r["id"]: r for r in results} | invalid
    return {"results": [by_id[i] for i in order if i in by_id]}


class RunIn(_In):
    organization_id: str
    storage_path: str
    plan: dict[str, Any]
    compare_storage_path: str | None = None
    include_code: bool = False
    filters: list[Filter] = Field(default_factory=list, max_length=30)
    period: Period | None = None
    today: dt.date | None = None


def _with_globals(plan_data: dict[str, Any], filters: list[Filter], period: Period | None) -> Any:
    if not filters and period is None:
        return plan_data
    plan = parse_plan(plan_data)
    update: dict[str, Any] = {}
    if filters:
        update["filters"] = [*plan.filters, *filters]
    if period is not None and plan.period is None:
        update["period"] = period
    return plan.model_copy(update=update)


@router.post("/analysis/run")
def analysis_run(body: RunIn) -> dict[str, Any]:
    path, other = _local(body.organization_id, body.storage_path, body.compare_storage_path)
    assert path is not None
    try:
        return run_plan(
            _with_globals(body.plan, body.filters, body.period),
            path,
            compare_path=other,
            include_code=body.include_code,
            today=body.today,
        )
    except PlanError as exc:
        raise HTTPException(422, str(exc)) from exc


class CompareIn(_In):
    organization_id: str
    storage_path: str
    plan: dict[str, Any]
    mode: Literal["previous_period", "same_period_last_year", "periods", "versions"]
    period_a: Period | None = None
    period_b: Period | None = None
    compare_storage_path: str | None = None
    filters: list[Filter] = Field(default_factory=list, max_length=30)
    include_code: bool = False
    today: dt.date | None = None


@router.post("/analysis/compare")
def analysis_compare(body: CompareIn) -> dict[str, Any]:
    """Comparaison A / B : périodes (B = ``period_b`` ou la période du plan) ou versions."""
    if body.mode == "versions" and not body.compare_storage_path:
        raise HTTPException(422, "Choisissez la version ou le fichier à comparer.")
    path, other = _local(body.organization_id, body.storage_path, body.compare_storage_path)
    assert path is not None
    try:
        plan: AnalysisPlan = parse_plan(_with_globals(body.plan, body.filters, None))
        update: dict[str, Any] = {
            "comparison": Comparison(
                type=body.mode, period=body.period_a if body.mode == "periods" else None
            )
        }
        if body.period_b is not None:
            update["period"] = body.period_b
        plan = parse_plan(plan.model_copy(update=update).model_dump(mode="json", exclude_none=True))
        return run_plan(
            plan,
            path,
            compare_path=other if body.mode == "versions" else None,
            include_code=body.include_code,
            today=body.today,
        )
    except PlanError as exc:
        raise HTTPException(422, str(exc)) from exc


class ValuesIn(_In):
    organization_id: str
    storage_path: str
    columns: list[str] = Field(min_length=1, max_length=20)
    date_columns: list[str] = Field(default_factory=list, max_length=10)
    limit: int = Field(100, ge=1, le=1000)


@router.post("/analysis/values")
def analysis_values(body: ValuesIn) -> dict[str, Any]:
    """Valeurs les plus fréquentes (filtres globaux) et bornes des colonnes de dates."""
    (path,) = _local(body.organization_id, body.storage_path)
    assert path is not None
    out: dict[str, Any] = {"values": {}, "dates": {}}
    for c in body.columns:
        try:
            out["values"][c] = column_values(path, c, body.limit)
        except PlanError:
            continue
    for c in body.date_columns:
        try:
            out["dates"][c] = date_bounds(path, c)
        except PlanError:
            continue
    return out


@router.post("/analysis/schema")
def analysis_schema() -> dict[str, Any]:
    """Schéma JSON du plan d'analyse (pour l'assistant)."""
    return {"plan": plan_json_schema()}


class DescribeIn(_In):
    organization_id: str = Field(pattern=r"^[0-9a-fA-F-]{36}$")
    user_id: str | None = Field(default=None, pattern=r"^[0-9a-fA-F-]{36}$")
    version_id: str = Field(pattern=r"^[0-9a-fA-F-]{36}$")
    storage_path: str
    description: str = Field(min_length=3, max_length=1000)
    domain: str | None = Field(default=None, max_length=60)
    row_count: int | None = None
    today: dt.date | None = None


@router.post("/indicators/describe")
def describe(body: DescribeIn) -> dict[str, Any]:
    """Indicateur décrit en français → définition proposée par l'IA (contexte masqué)."""
    from app.ai.indicator_describe import DescribeError, describe_indicator

    (path,) = _local(body.organization_id, body.storage_path)
    assert path is not None
    supa = Supa()
    try:
        columns = supa.select(
            "columns",
            {
                "select": "name,detected_type,semantic_role,is_sensitive,profile,position",
                "dataset_version_id": f"eq.{body.version_id}",
                "organization_id": f"eq.{body.organization_id}",
                "order": "position.asc",
            },
        )
        return describe_indicator(
            body.description,
            columns,
            path,
            organization_id=body.organization_id,
            user_id=body.user_id,
            row_count=body.row_count,
            domain=body.domain,
            supa=supa,
            today=body.today,
        )
    except DescribeError as exc:
        raise HTTPException(422, str(exc)) from exc
    except SupabaseError as exc:
        raise HTTPException(502, "Le profil du jeu de données n'a pas pu être chargé.") from exc
    finally:
        supa.close()
