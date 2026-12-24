"""Routes internes : découvertes automatiques, aperçu d'une alerte, vérification Google Sheets."""

from __future__ import annotations

import datetime as dt
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.alerts import AlertRule, evaluate_alert
from app.analysis.plan import PlanError
from app.insights import discover
from app.io import FileReadError, read_table
from app.routes.indicators import _local
from app.sheets import SheetError, fetch_sheet

router = APIRouter(tags=["decouvertes"])


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ColumnIn(_In):
    name: str = Field(min_length=1, max_length=200)
    detected_type: str | None = None
    semantic_role: str | None = None
    is_sensitive: bool = False


class DiscoverIn(_In):
    organization_id: str
    storage_path: str
    columns: list[ColumnIn] = Field(max_length=500)
    today: dt.date | None = None


@router.post("/insights/discover")
def insights(body: DiscoverIn) -> dict[str, Any]:
    (path,) = _local(body.organization_id, body.storage_path)
    assert path is not None
    return discover(path, [c.model_dump() for c in body.columns], today=body.today)


class AlertPreviewIn(_In):
    organization_id: str
    storage_path: str
    name: str = Field(min_length=1, max_length=200)
    plan: dict[str, Any]
    format: str = "nombre"
    unit: str | None = Field(default=None, max_length=40)
    rule: dict[str, Any]
    today: dt.date | None = None


@router.post("/alerts/preview")
def alert_preview(body: AlertPreviewIn) -> dict[str, Any]:
    try:
        rule = AlertRule.model_validate(body.rule)
    except ValidationError as exc:
        err = exc.errors()[0]
        text = str(err.get("msg", "")).removeprefix("Value error, ")
        if err.get("type") != "value_error":
            text = "Cette règle d'alerte est incomplète."
        raise HTTPException(422, text) from exc
    (path,) = _local(body.organization_id, body.storage_path)
    assert path is not None
    try:
        return evaluate_alert(
            body.plan, rule, path, name=body.name, fmt=body.format, unit=body.unit, today=body.today
        )
    except PlanError as exc:
        raise HTTPException(422, str(exc)) from exc


class SheetCheckIn(_In):
    organization_id: str
    sheet_id: str = Field(max_length=120)
    gid: str | None = Field(default=None, max_length=15)


@router.post("/sheets/check")
def sheet_check(body: SheetCheckIn) -> dict[str, Any]:
    """Vérifie le lien avant l'import : nom, colonnes et nombre de lignes."""
    try:
        data, title = fetch_sheet(body.sheet_id, body.gid)
        df = read_table(data, "feuille.csv", encoding="utf-8", delimiter=",").df
    except (SheetError, FileReadError) as exc:
        raise HTTPException(422, str(exc)) from exc
    if not len(df):
        raise HTTPException(422, "Cette feuille ne contient aucune donnée.")
    return {
        "title": title,
        "rows": int(len(df)),
        "columns": [str(c) for c in df.columns][:200],
        "size_bytes": len(data),
    }
