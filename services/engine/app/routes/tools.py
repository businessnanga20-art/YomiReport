"""Routes internes : outils (PDF vers Excel, modèles Excel, génération de code)."""

from __future__ import annotations

import base64
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from app.ai.client import AIError, ai_available
from app.ai.translate import Language, TranslateError, categories, translate
from app.io import read_table
from app.pdf import PdfError, extract_tables, to_workbook
from app.routes.indicators import _local
from app.supa import Supa, SupabaseError, assert_org_path
from app.tools.generate import Kind, generate
from app.tools.templates import TEMPLATES, build_template

router = APIRouter(tags=["outils"])

PREVIEW_ROWS = 15
# Le résultat transite par le serveur web : au-delà, la réponse serait refusée.
MAX_RESULT_BYTES = 3_000_000


class PdfIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: str
    storage_path: str
    pages: str | None = Field(default=None, max_length=200)
    combine: bool = False


@router.post("/tools/pdf")
def pdf_to_excel(body: PdfIn) -> dict[str, Any]:
    """Convertit le PDF déposé, puis l'efface du stockage dans tous les cas."""
    try:
        assert_org_path(body.organization_id, body.storage_path)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    supa = Supa()
    try:
        data = supa.download("datasets", body.storage_path)
        tables, warnings, pages = extract_tables(data, body.pages)
        workbook = to_workbook(tables, body.combine)
        if len(workbook) > MAX_RESULT_BYTES:
            raise PdfError(
                "Le résultat est trop volumineux : convertissez le document par parties."
            )
        return {
            "pages": pages,
            "warnings": warnings,
            "tables": [
                {
                    "pages": t.pages,
                    "row_count": len(t.rows),
                    "column_count": len(t.rows[0]),
                    "preview": t.rows[:PREVIEW_ROWS],
                }
                for t in tables
            ],
            "file": base64.b64encode(workbook).decode("ascii"),
        }
    except PdfError as exc:
        raise HTTPException(422, str(exc)) from exc
    except SupabaseError as exc:
        raise HTTPException(502, "Le fichier n'a pas pu être lu depuis le stockage.") from exc
    finally:
        try:
            supa.remove("datasets", [body.storage_path])
        except SupabaseError:
            pass
        supa.close()


@router.post("/tools/status")
def status() -> dict[str, bool]:
    return {"ai": ai_available()}


class TemplateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str


@router.post("/tools/template")
def template(body: TemplateIn) -> Response:
    if body.key not in TEMPLATES:
        raise HTTPException(404, "Ce modèle n'existe pas.")
    return Response(
        build_template(body.key),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


class GenerateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: str
    user_id: str | None = None
    kind: Kind
    request: str = Field(min_length=5, max_length=2000)


@router.post("/tools/generate")
def generate_code(body: GenerateIn) -> dict[str, str]:
    supa = Supa()
    try:
        return generate(
            body.kind,
            body.request,
            supa=supa,
            organization_id=body.organization_id,
            user_id=body.user_id,
        )
    except AIError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        supa.close()


class TranslateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: str
    user_id: str | None = None
    storage_path: str
    column: str = Field(min_length=1, max_length=300)
    language: Language


@router.post("/tools/translate")
def translate_column(body: TranslateIn) -> dict[str, dict[str, str]]:
    """Propose une table de correspondance ; rien n'est modifié dans les données."""
    if not ai_available():
        raise HTTPException(422, "La traduction demande l'IA, qui n'est pas encore activée.")
    (path,) = _local(body.organization_id, body.storage_path)
    df = read_table(path)
    if body.column not in df.columns:
        raise HTTPException(422, "Cette colonne n'existe plus : rechargez la page.")
    supa = Supa()
    try:
        values = categories(df[body.column])
        return {
            "mapping": translate(
                values,
                body.language,
                supa=supa,
                organization_id=body.organization_id,
                user_id=body.user_id,
            )
        }
    except (TranslateError, AIError) as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        supa.close()
