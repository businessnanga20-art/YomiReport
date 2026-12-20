"""Import d'un fichier : lecture brute, Parquet, version 1, profil des colonnes."""

from __future__ import annotations

import json
from typing import Any

from app.io import FileReadError, read_table
from app.jobs.context import JobContext, JobError
from app.jobs.versions import create_version
from app.supa import assert_org_path


def run_import(ctx: JobContext) -> dict[str, Any]:
    p = ctx.payload
    org = ctx.organization_id
    dataset_id = p["dataset_id"]
    raw_path = p["raw_path"]
    assert_org_path(org, raw_path)

    dataset = ctx.supa.select_one(
        "datasets", {"id": f"eq.{dataset_id}", "organization_id": f"eq.{org}"}
    )
    if not dataset:
        raise JobError("Le jeu de données n'existe plus.")

    try:
        ctx.progress(5, "Lecture du fichier…", force=True)
        data = ctx.supa.download("datasets", raw_path)
        ctx.progress(15, "Détection de l'encodage, des séparateurs et de l'en-tête…")
        table = read_table(
            data,
            p.get("filename") or raw_path.rsplit("/", 1)[-1],
            sheet=p.get("sheet"),
            header_row=p.get("header_row"),
            encoding=p.get("encoding"),
            delimiter=p.get("delimiter"),
        )
        df = table.df
        max_rows = p.get("max_rows")
        if max_rows and len(df) > int(max_rows):
            raise JobError(
                f"Ce fichier contient {len(df):,} lignes, au-delà de la limite de votre formule "
                f"({int(max_rows):,} lignes).".replace(",", " ")
            )
        if df.shape[1] == 0:
            raise JobError("Aucune colonne n'a été trouvée dans ce fichier.")

        ctx.supa.upload(
            "datasets",
            f"{org}/{dataset_id}/brut/meta.json",
            json.dumps(table.meta.model_dump(), ensure_ascii=False).encode(),
            "application/octet-stream",
        )
        version = create_version(
            ctx, dataset, df, note="Import du fichier d'origine", progress=(35, 90)
        )
        ctx.progress(95, "Lancement de l'audit…", force=True)
        audit_job = ctx.enqueue("audit", {"dataset_id": dataset_id, "version_id": version["id"]})
        return {
            "version_id": version["id"],
            "rows": int(len(df)),
            "columns": int(df.shape[1]),
            "warnings": table.warnings,
            "audit_job_id": audit_job,
        }
    except FileReadError as exc:
        _fail_dataset(ctx, dataset_id)
        raise JobError(str(exc)) from exc
    except JobError:
        _fail_dataset(ctx, dataset_id)
        raise


def _fail_dataset(ctx: JobContext, dataset_id: str) -> None:
    ctx.supa.update("datasets", {"id": dataset_id}, {"status": "erreur"})
