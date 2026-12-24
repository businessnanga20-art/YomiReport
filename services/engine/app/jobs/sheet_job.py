# ruff: noqa: E501
"""Import et actualisation d'une feuille Google Sheets (traitement ``sheet_sync``).

Charge utile : ``{"dataset_id": …, "max_rows": int | None}``. Si la feuille n'a pas
changé, rien n'est créé. Sinon : nouvelle version, puis rejeu automatique des
corrections déjà appliquées par l'utilisateur, puis audit.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pandas as pd

from app.io import FileReadError, read_table
from app.jobs.alert_job import queue_alert_check
from app.jobs.context import JobContext, JobError
from app.jobs.versions import create_version
from app.sheets import SheetError, fetch_sheet
from app.transforms import apply_recipe


def run_sheet_job(ctx: JobContext) -> dict[str, Any]:
    org = ctx.organization_id
    dataset_id = ctx.payload["dataset_id"]
    match = {"id": dataset_id, "organization_id": org}
    dataset = ctx.supa.select_one("datasets", {k: f"eq.{v}" for k, v in match.items()})
    if not dataset:
        raise JobError("Le jeu de données n'existe plus.")
    if dataset.get("source") != "google_sheets" or not dataset.get("sheet_id"):
        raise JobError("Ce jeu de données ne provient pas de Google Sheets.")
    try:
        ctx.progress(5, "Lecture de la feuille Google Sheets…", force=True)
        data, _ = fetch_sheet(dataset["sheet_id"], dataset.get("sheet_gid"))
        return sync_frame(
            ctx,
            dataset,
            hashlib.sha256(data).hexdigest(),
            lambda: read_table(data, "feuille.csv", encoding="utf-8", delimiter=",").df,
            "la feuille Google Sheets",
        )
    except (SheetError, FileReadError, JobError) as exc:
        record_failure(ctx, dataset, str(exc))
        raise JobError(str(exc)) from exc


def record_failure(ctx: JobContext, dataset: dict[str, Any], message: str) -> None:
    """Garde l'erreur sur le jeu de données ; ce qui est déjà importé reste utilisable."""
    values: dict[str, Any] = {"sheet_error": message[:500]}
    if not dataset.get("current_version_id"):
        values["status"] = "erreur"
    ctx.supa.update("datasets", {"id": dataset["id"], "organization_id": ctx.organization_id}, values)


def sync_frame(ctx: JobContext, dataset: dict[str, Any], digest: str, load: Callable[[], pd.DataFrame], origin: str) -> dict[str, Any]:
    """Nouvelle version si le contenu a changé, puis rejeu des corrections. Commun à toutes les sources relues."""
    match = {"id": dataset["id"], "organization_id": ctx.organization_id}
    now = datetime.now(UTC).isoformat()
    if dataset.get("current_version_id") and digest == dataset.get("sheet_hash"):
        ctx.supa.update("datasets", match, {"sheet_synced_at": now, "sheet_error": None})
        return {"unchanged": True, "rows": dataset.get("row_count")}

    ctx.progress(20, "Détection de l'en-tête et des colonnes…")
    df = load()
    if df.shape[1] == 0 or len(df) == 0:
        raise JobError("Cette source ne contient aucune donnée.")
    max_rows = ctx.payload.get("max_rows")
    if max_rows and len(df) > int(max_rows):
        raise JobError(
            f"Cette source contient plus de {int(max_rows):,} lignes, au-delà de la limite de votre formule.".replace(",", " ")
        )

    steps = _user_steps(ctx, dataset)
    first = not dataset.get("current_version_id")
    base = create_version(
        ctx,
        dataset,
        df,
        note=f"Import depuis {origin}" if first else f"Actualisation depuis {origin}",
        parent_version_id=dataset.get("current_version_id"),
        progress=(30, 60),
    )
    ctx.supa.update(
        "datasets",
        match,
        {"sheet_hash": digest, "sheet_base_version_id": base["id"], "sheet_synced_at": now, "sheet_error": None},
    )
    final, rows, report = base, len(df), None
    if steps:
        final, rows, report = _replay(ctx, dataset, df, base, steps)
    ctx.progress(97, "Lancement de l'audit…", force=True)
    audit = ctx.enqueue("audit", {"dataset_id": dataset["id"], "version_id": final["id"]})
    queue_alert_check(ctx, dataset)
    return {
        "unchanged": False,
        "version_id": final["id"],
        "rows": int(rows),
        "columns": int(df.shape[1]),
        "corrections": report,
        "audit_job_id": audit,
    }


def _user_steps(ctx: JobContext, dataset: dict[str, Any]) -> list[dict[str, Any]]:
    """Corrections toujours actives depuis la dernière lecture de la feuille, dans l'ordre."""
    base_id = dataset.get("sheet_base_version_id")
    if not base_id:
        return []
    scope = {"organization_id": f"eq.{ctx.organization_id}"}
    base = ctx.supa.select_one("dataset_versions", {"id": f"eq.{base_id}", **scope})
    if not base:
        return []
    rows = ctx.supa.select(
        "transform_steps",
        {
            "dataset_id": f"eq.{dataset['id']}",
            **scope,
            "undone": "is.false",
            "applied_at": f"gte.{base['created_at']}",
            "order": "applied_at.asc,id.asc",
        },
    )
    rows.sort(key=lambda r: (r["applied_at"], (r.get("params") or {}).get("_order", 0)))
    return [
        {"op": r["operation"], "params": {k: v for k, v in (r.get("params") or {}).items() if not k.startswith("_")}}
        for r in rows
    ]


def _replay(
    ctx: JobContext, dataset: dict[str, Any], df: Any, base: dict[str, Any], steps: list[dict[str, Any]]
) -> tuple[dict[str, Any], int, dict[str, Any]]:
    ctx.progress(62, "Application de vos corrections sur les nouvelles données…", force=True)
    result = apply_recipe(df, steps)
    report = {"applied": len(result.applied), "failed": result.failed}
    if not result.applied:
        return base, len(df), report
    version = create_version(
        ctx,
        dataset,
        result.df,
        note=f"{len(result.applied)} correction(s) réappliquée(s) après l'actualisation",
        parent_version_id=base["id"],
        progress=(70, 95),
    )
    ctx.supa.insert(
        "transform_steps",
        [
            {
                "organization_id": ctx.organization_id,
                "dataset_id": dataset["id"],
                "from_version_id": base["id"],
                "to_version_id": version["id"],
                "operation": steps[item["index"]]["op"],
                "params": {**steps[item["index"]]["params"], "_description": item.get("description"), "_order": n},
                "rows_affected": int(item.get("rows_affected") or 0),
                "applied_by": ctx.job.get("created_by"),
            }
            for n, item in enumerate(result.applied)
        ],
        returning=False,
    )
    return version, len(result.df), report
