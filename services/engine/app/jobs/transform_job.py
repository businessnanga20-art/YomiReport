# ruff: noqa: E501
"""Application d'étapes de correction (ou d'une recette) : nouvelle version + audit relancé."""

from __future__ import annotations

import hashlib
import hmac
from typing import Any

from app.config import get_settings
from app.datastore import load_version
from app.jobs.alert_job import queue_alert_check
from app.jobs.context import JobContext, JobError
from app.jobs.versions import create_version
from app.transforms import apply_recipe, normalize_step


def organization_salt(organization_id: str) -> str:
    """Sel de pseudonymisation propre à l'organisation, stable et secret (dérivé du secret moteur)."""
    secret = get_settings().engine_secret.encode() or b"yomireport-dev"
    return hmac.new(secret, f"salt:{organization_id}".encode(), hashlib.sha256).hexdigest()[:32]


def with_org_salt(step: dict[str, Any], organization_id: str) -> dict[str, Any]:
    if step.get("op") == "hash_column" and not (step.get("params") or {}).get("salt"):
        return {**step, "params": {**(step.get("params") or {}), "salt": organization_salt(organization_id)}}
    return step


def run_transform_job(ctx: JobContext) -> dict[str, Any]:
    p = ctx.payload
    org = ctx.organization_id
    dataset_id = p["dataset_id"]
    from_version_id = p["from_version_id"]
    steps_in: list[dict[str, Any]] = p.get("steps") or []
    if not steps_in:
        raise JobError("Aucune étape de correction à appliquer.")

    dataset = ctx.supa.select_one(
        "datasets", {"id": f"eq.{dataset_id}", "organization_id": f"eq.{org}"}
    )
    if not dataset:
        raise JobError("Le jeu de données n'existe plus.")
    version = ctx.supa.select_one(
        "dataset_versions",
        {
            "id": f"eq.{from_version_id}",
            "dataset_id": f"eq.{dataset_id}",
            "organization_id": f"eq.{org}",
        },
    )
    if not version or not version.get("storage_path"):
        raise JobError("La version de départ est introuvable.")
    if dataset.get("current_version_id") != from_version_id:
        raise JobError("Les données ont changé entre-temps : rechargez la page puis réessayez.")

    ctx.progress(5, "Chargement des données…", force=True)
    df = load_version(ctx.supa, version["storage_path"])

    # Normalisation (valeurs par défaut explicites → recette reproductible).
    steps: list[dict[str, Any]] = []
    invalid: list[dict[str, Any]] = []
    for i, step in enumerate(steps_in):
        try:
            steps.append(normalize_step(with_org_salt(step, org)))
        except Exception as exc:  # TransformError : message français
            invalid.append(
                {"index": i, "op": step.get("op"), "reason": getattr(exc, "message", str(exc))}
            )
    if not steps:
        raise JobError(invalid[0]["reason"] if invalid else "Étapes invalides.")

    ctx.progress(15, f"Application de {len(steps)} étape{'s' if len(steps) > 1 else ''}…")
    result = apply_recipe(df, steps)
    if not result.applied:
        reason = (
            result.failed[0]["reason"] if result.failed else "Aucune étape n'a pu être appliquée."
        )
        raise JobError(reason)

    note = p.get("note") or (
        result.applied[0]["description"]
        if len(result.applied) == 1
        else f"{len(result.applied)} corrections appliquées"
    )
    new_version = create_version(
        ctx, dataset, result.df, note=note, parent_version_id=from_version_id, progress=(30, 85)
    )

    ctx.progress(90, "Enregistrement de l'historique…")
    history = []
    for order, item in enumerate(result.applied):
        step = steps[item["index"]]
        history.append(
            {
                "organization_id": org,
                "dataset_id": dataset_id,
                "from_version_id": from_version_id,
                "to_version_id": new_version["id"],
                "operation": step["op"],
                "params": {**step["params"], "_description": item["description"], "_order": order},
                "rows_affected": int(item.get("rows_affected") or 0),
                "applied_by": ctx.job.get("created_by"),
            }
        )
    ctx.supa.insert("transform_steps", history, returning=False)

    # Anomalies corrigées : marquées comme telles (l'audit relancé confirmera).
    for anomaly_id in p.get("anomaly_ids") or []:
        ctx.supa.update(
            "anomalies", {"id": anomaly_id, "organization_id": org}, {"status": "corrigee"}
        )

    ctx.progress(95, "Relance de l'audit…", force=True)
    audit_job = ctx.enqueue("audit", {"dataset_id": dataset_id, "version_id": new_version["id"]})
    queue_alert_check(ctx, dataset)
    return {
        "version_id": new_version["id"],
        "applied": result.applied,
        "failed": result.failed + invalid,
        "rows": int(len(result.df)),
        "audit_job_id": audit_job,
    }
