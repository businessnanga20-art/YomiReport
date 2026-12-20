"""Routes internes des rapports (section 8) : brouillon de commentaire, aperçu HTML.

La génération des fichiers passe par la file de traitements (tâche ``report``,
voir ``app/jobs/report_job.py``).
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.reports.builder import ReportError, build_document
from app.reports.commentary import draft_commentary
from app.reports.loader import load_report
from app.reports.pdf import render_html
from app.supa import Supa, SupabaseError

router = APIRouter(tags=["rapports"])


class ReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: str = Field(min_length=36, max_length=36)
    report_id: str = Field(min_length=36, max_length=36)
    user_id: str | None = Field(default=None, max_length=36)
    period: dict[str, Any] | None = None
    use_period: bool = False
    dataset_id: str | None = Field(default=None, max_length=36)
    branding: bool = False


def _document(body: ReportIn, supa: Supa, *, ignore_commentary: bool):
    overrides: dict[str, Any] = {}
    if body.use_period:
        overrides["period"] = body.period
    if body.dataset_id:
        overrides["dataset_id"] = body.dataset_id
    try:
        loaded = load_report(
            supa, body.organization_id, body.report_id, overrides=overrides, branding=body.branding
        )
        if ignore_commentary:
            loaded.inputs.commentary = None
        return build_document(loaded.inputs)
    except ReportError as exc:
        raise HTTPException(422, str(exc)) from exc
    except SupabaseError as exc:
        raise HTTPException(502, "Les données du rapport n'ont pas pu être chargées.") from exc


@router.post("/reports/commentary")
def commentary(body: ReportIn) -> dict[str, Any]:
    """Brouillon de commentaire (IA si configurée, sinon synthèse automatique), à relire."""
    supa = Supa()
    try:
        doc = _document(body, supa, ignore_commentary=True)
        text = draft_commentary(
            doc, supa=supa, organization_id=body.organization_id, user_id=body.user_id
        )
    finally:
        supa.close()
    return {"commentary": text.to_dict(), "source": text.source}


@router.post("/reports/preview")
def preview(body: ReportIn) -> dict[str, Any]:
    """HTML du rapport PDF (aperçu avant génération)."""
    supa = Supa()
    try:
        doc = _document(body, supa, ignore_commentary=False)
    finally:
        supa.close()
    return {"html": render_html(doc), "warnings": doc.warnings}
