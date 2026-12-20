"""Aperçu d'import et pagination de la grille de données."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.datastore import page
from app.io import FileReadError, inspect_file
from app.supa import Supa, SupabaseError, assert_org_path

router = APIRouter(tags=["données"])


class PreviewIn(BaseModel):
    organization_id: str
    storage_path: str
    filename: str
    sheet: str | None = None
    header_row: int | None = None


@router.post("/preview")
def preview(body: PreviewIn) -> dict[str, Any]:
    try:
        assert_org_path(body.organization_id, body.storage_path)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    supa = Supa()
    try:
        data = supa.download("datasets", body.storage_path)
        inspection = inspect_file(data, body.filename, sheet=body.sheet, header_row=body.header_row)
        return inspection.model_dump()
    except FileReadError as exc:
        raise HTTPException(422, str(exc)) from exc
    except SupabaseError as exc:
        raise HTTPException(502, "Le fichier n'a pas pu être lu depuis le stockage.") from exc
    finally:
        supa.close()


class PageIn(BaseModel):
    organization_id: str
    storage_path: str
    offset: int = 0
    limit: int = Field(200, le=1000)
    sort: str | None = None
    direction: str = "asc"
    search: str | None = None
    filters: list[dict[str, Any]] = Field(default_factory=list)
    row_indices: list[int] | None = None


@router.post("/data/page")
def data_page(body: PageIn) -> dict[str, Any]:
    try:
        assert_org_path(body.organization_id, body.storage_path)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    supa = Supa()
    try:
        return page(
            supa,
            body.storage_path,
            offset=body.offset,
            limit=body.limit,
            sort=body.sort,
            direction=body.direction,
            search=body.search,
            filters=body.filters,
            row_indices=body.row_indices,
        )
    except SupabaseError as exc:
        raise HTTPException(502, "La version de données n'a pas pu être chargée.") from exc
    finally:
        supa.close()
