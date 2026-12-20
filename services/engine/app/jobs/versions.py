# ruff: noqa: E501
"""Création d'une version de données : Parquet, ligne dataset_versions, dictionnaire des colonnes."""

from __future__ import annotations

import json
from typing import Any

import pandas as pd

from app.datastore import save_version, version_path
from app.jobs.context import JobContext
from app.profiling import guess_domain, guess_roles, profile_dataframe


def next_version_number(ctx: JobContext, dataset_id: str) -> int:
    rows = ctx.supa.select(
        "dataset_versions",
        {
            "select": "version_number",
            "dataset_id": f"eq.{dataset_id}",
            "order": "version_number.desc",
            "limit": "1",
        },
    )
    return (rows[0]["version_number"] + 1) if rows else 1


def previous_roles(ctx: JobContext, version_id: str | None) -> dict[str, dict[str, Any]]:
    """Rôles (et confirmations) de la version précédente, à conserver si la colonne existe toujours."""
    if not version_id:
        return {}
    rows = ctx.supa.select(
        "columns",
        {"select": "name,semantic_role,role_confirmed", "dataset_version_id": f"eq.{version_id}"},
    )
    return {r["name"]: r for r in rows}


def create_version(
    ctx: JobContext,
    dataset: dict[str, Any],
    df: pd.DataFrame,
    *,
    note: str,
    parent_version_id: str | None = None,
    progress: tuple[int, int] = (30, 90),
) -> dict[str, Any]:
    org = ctx.organization_id
    dataset_id = dataset["id"]
    lo, hi = progress
    number = next_version_number(ctx, dataset_id)
    path = version_path(org, dataset_id, number)

    ctx.progress(lo, "Enregistrement de la nouvelle version…")
    save_version(ctx.supa, df, path)

    ctx.progress(lo + (hi - lo) // 3, "Profilage des colonnes…")
    profiles = profile_dataframe(df)
    roles = guess_roles(df, profiles)
    kept = previous_roles(ctx, parent_version_id)

    version = ctx.supa.insert(
        "dataset_versions",
        {
            "organization_id": org,
            "dataset_id": dataset_id,
            "version_number": number,
            "parent_version_id": parent_version_id,
            "storage_path": path,
            "row_count": int(len(df)),
            "column_count": int(df.shape[1]),
            "created_by": ctx.job.get("created_by"),
            "note": note[:500],
        },
    )[0]

    ctx.progress(lo + 2 * (hi - lo) // 3, "Enregistrement du dictionnaire des colonnes…")
    rows = []
    for prof in profiles:
        prev = kept.get(prof.name)
        confirmed = bool(prev and prev.get("role_confirmed"))
        rows.append(
            {
                "organization_id": org,
                "dataset_version_id": version["id"],
                "name": prof.name,
                "position": prof.position,
                "detected_type": prof.detected_type,
                "semantic_role": prev["semantic_role"] if confirmed else roles.get(prof.name),
                "role_confirmed": confirmed,
                "is_sensitive": prof.is_sensitive,
                "profile": json.loads(prof.model_dump_json()),
            }
        )
    if rows:
        ctx.supa.insert("columns", rows, returning=False)

    update: dict[str, Any] = {
        "current_version_id": version["id"],
        "row_count": int(len(df)),
        "column_count": int(df.shape[1]),
        "status": "pret",
        "quality_score": None,
    }
    if not dataset.get("domain"):
        update["domain"] = guess_domain(list(map(str, df.columns)), roles)
    ctx.supa.update("datasets", {"id": dataset_id}, update)
    ctx.progress(hi, "Version enregistrée.")
    return version
