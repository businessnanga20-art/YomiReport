# ruff: noqa: E501
"""Génération d'un rapport (section 8) : PDF d'activité, classeur Excel, présentation PowerPoint ou PDF d'audit.

Charge utile de la tâche (``jobs.payload``) :

- ``report_id`` (obligatoire) ;
- ``period`` (facultatif) : période de regénération ``{column, start, end}`` ou ``{column, relative}`` ;
  ``null`` explicite = toutes les dates ; absente = période enregistrée dans le rapport ;
- ``dataset_id`` (facultatif) : autre jeu de données de même structure, dans le même projet ;
- ``branding`` : afficher le logo de l'organisation (selon la formule, décidé par le serveur web).
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from app.datastore import load_version
from app.jobs.context import JobContext, JobError
from app.reports.builder import ReportError, build_document
from app.reports.loader import load_report
from app.supa import Supa, assert_org_path

BUCKET = "reports"
MAX_HISTORY = 12
MIME = {
    "pdf": "application/pdf",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def increment_reports(supa: Supa, organization_id: str, now: dt.datetime | None = None) -> None:
    """+1 sur ``usage_counters.reports_generated`` pour le mois en cours."""
    now = now or dt.datetime.now(dt.UTC)
    period = f"{now.year}-{now.month:02d}"
    row = supa.select_one(
        "usage_counters",
        {"select": "id,reports_generated", "organization_id": f"eq.{organization_id}", "period": f"eq.{period}"},
    )
    if row:
        supa.update("usage_counters", {"id": row["id"]}, {"reports_generated": int(row["reports_generated"] or 0) + 1})
    else:
        try:
            supa.insert(
                "usage_counters",
                {"organization_id": organization_id, "period": period, "reports_generated": 1},
                returning=False,
            )
        except Exception:
            # Créé entre-temps par un autre traitement : on relit puis on incrémente.
            row = supa.select_one(
                "usage_counters",
                {"select": "id,reports_generated", "organization_id": f"eq.{organization_id}", "period": f"eq.{period}"},
            )
            if row:
                supa.update("usage_counters", {"id": row["id"]}, {"reports_generated": int(row["reports_generated"] or 0) + 1})


def run_report_job(ctx: JobContext) -> dict[str, Any]:
    p = ctx.payload
    org = ctx.organization_id
    report_id = str(p.get("report_id") or "")
    overrides: dict[str, Any] = {}
    if "period" in p:
        overrides["period"] = p.get("period")
    if p.get("dataset_id"):
        overrides["dataset_id"] = p["dataset_id"]

    ctx.progress(3, "Préparation du rapport…", force=True)
    try:
        loaded = load_report(ctx.supa, org, report_id, overrides=overrides, branding=bool(p.get("branding")))
    except ReportError as exc:
        raise JobError(str(exc)) from exc
    report = loaded.report
    kind = report["type"]
    ctx.progress(12, "Chargement des données…", force=True)

    def progress(pct: int, label: str) -> None:
        ctx.progress(12 + int(pct * 0.68), label)

    try:
        doc = build_document(loaded.inputs, progress=progress)
    except ReportError as exc:
        raise JobError(str(exc)) from exc

    if kind == "excel":
        from app.reports.excel import build_workbook

        data = None
        if (report.get("config") or {}).get("include_data", True) is not False and loaded.data_storage_path:
            ctx.progress(82, "Écriture des données propres…", force=True)
            data = load_version(ctx.supa, loaded.data_storage_path)
        ctx.progress(88, "Mise en forme du classeur Excel…", force=True)
        content, ext = build_workbook(doc, data, loaded.logo), "xlsx"
    elif kind == "presentation":
        from app.reports.pptx import build_presentation

        ctx.progress(85, "Création des diapositives…", force=True)
        content, ext = build_presentation(doc), "pptx"
    else:
        from app.reports.pdf import PdfUnavailable, render_pdf

        ctx.progress(85, "Mise en page du PDF…", force=True)
        try:
            content, ext = render_pdf(doc), "pdf"
        except PdfUnavailable as exc:
            raise JobError(str(exc)) from exc

    ctx.progress(94, "Enregistrement du fichier…", force=True)
    now = dt.datetime.now(dt.UTC)
    path = f"{org}/{report_id}/{now.strftime('%Y%m%d-%H%M%S')}.{ext}"
    assert_org_path(org, path)
    ctx.supa.upload(BUCKET, path, content, MIME[ext])

    # Relu juste avant l'écriture : ne pas écraser une modification faite pendant la génération.
    fresh = ctx.supa.select_one("reports", {"select": "config", "id": f"eq.{report_id}", "organization_id": f"eq.{org}"})
    if fresh is None:
        ctx.supa.remove(BUCKET, [path])
        raise JobError("Le rapport a été supprimé pendant sa génération.")
    config = dict(fresh.get("config") or {})
    entry = {
        "path": path,
        "generated_at": now.isoformat(),
        "period_label": doc.period_label,
        "dataset_name": doc.dataset_name,
        "dataset_id": (loaded.inputs.dataset or {}).get("id"),
        "size": len(content),
    }
    history = [h for h in (config.get("history") or []) if isinstance(h, dict) and isinstance(h.get("path"), str)]
    history = [entry, *history]
    dropped = [h["path"] for h in history[MAX_HISTORY:] if h["path"].startswith(f"{org}/{report_id}/")]
    config["history"] = history[:MAX_HISTORY]
    if not config.get("commentary"):
        # Synthèse proposée : l'utilisateur pourra la relire et la modifier avant la prochaine génération.
        config["commentary"] = doc.commentary.to_dict()
    ctx.supa.update(
        "reports",
        {"id": report_id},
        {"last_file_path": path, "generated_at": now.isoformat(), "config": config},
    )
    if dropped:
        try:
            ctx.supa.remove(BUCKET, dropped)
        except Exception:  # pragma: no cover - nettoyage seulement
            pass
    try:
        increment_reports(ctx.supa, org, now)
    except Exception:  # pragma: no cover - le compteur ne doit pas faire échouer le rapport
        pass
    ctx.progress(100, "Rapport prêt.", force=True)
    return {
        "report_id": report_id,
        "file_path": path,
        "format": ext,
        "size": len(content),
        "period_label": doc.period_label,
        "warnings": doc.warnings,
    }
