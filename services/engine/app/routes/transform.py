"""Corrections : catalogue, validation, aperçu avant/après, exports et scripts."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.datastore import load_version
from app.io.export import ExportError, export_csv, export_xlsx
from app.jobs.transform_job import with_org_salt
from app.supa import Supa, SupabaseError, assert_org_path
from app.transforms import (
    TransformError,
    describe_step,
    is_safe_step,
    list_operations,
    normalize_step,
    preview_step,
    to_python_script,
    to_r_script,
)

router = APIRouter(tags=["corrections"])


def _load(organization_id: str, storage_path: str):
    try:
        assert_org_path(organization_id, storage_path)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    supa = Supa()
    try:
        return load_version(supa, storage_path)
    except SupabaseError as exc:
        raise HTTPException(502, "La version de données n'a pas pu être chargée.") from exc
    finally:
        supa.close()


@router.post("/transform/operations")
def operations() -> list[dict[str, Any]]:
    return list_operations()


class StepsIn(BaseModel):
    steps: list[dict[str, Any]] = Field(default_factory=list, max_length=500)


@router.post("/transform/validate")
def validate(body: StepsIn) -> dict[str, Any]:
    """Valide et complète des étapes ; renvoie les erreurs en français, étape par étape."""
    out: list[dict[str, Any]] = []
    for i, step in enumerate(body.steps):
        try:
            norm = normalize_step(step)
            out.append(
                {
                    "index": i,
                    "ok": True,
                    "step": norm,
                    "description": describe_step(norm),
                    "safe": is_safe_step(norm),
                }
            )
        except TransformError as exc:
            out.append({"index": i, "ok": False, "error": exc.message})
    return {"steps": out}


class PreviewIn(BaseModel):
    organization_id: str
    storage_path: str
    step: dict[str, Any]
    sample_size: int = Field(20, ge=1, le=100)


@router.post("/transform/preview")
def preview(body: PreviewIn) -> dict[str, Any]:
    df = _load(body.organization_id, body.storage_path)
    try:
        norm = normalize_step(with_org_salt(body.step, body.organization_id))
        result = preview_step(df, norm, sample_size=body.sample_size)
        result["step"] = norm
        return result
    except TransformError as exc:
        raise HTTPException(422, exc.message) from exc


class ExportIn(BaseModel):
    organization_id: str
    storage_path: str
    format: Literal["xlsx", "csv"] = "xlsx"
    separator: Literal[";", ",", "\t"] = ";"
    dictionary: list[dict[str, Any]] = Field(default_factory=list)


@router.post("/export")
def export(body: ExportIn) -> Response:
    df = _load(body.organization_id, body.storage_path)
    try:
        if body.format == "xlsx":
            data = export_xlsx(df, body.dictionary)
            media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        else:
            data = export_csv(df, sep=body.separator)
            media = "text/csv; charset=utf-8"
    except ExportError as exc:
        raise HTTPException(422, str(exc)) from exc
    return Response(content=data, media_type=media)


class ScriptIn(BaseModel):
    steps: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    source_filename: str
    read_options: dict[str, Any] = Field(default_factory=dict)
    language: Literal["python", "r"] = "python"


@router.post("/script")
def script(body: ScriptIn) -> dict[str, str]:
    try:
        fn = to_python_script if body.language == "python" else to_r_script
        return {"script": fn(body.steps, body.source_filename, body.read_options)}
    except TransformError as exc:
        raise HTTPException(422, exc.message) from exc
