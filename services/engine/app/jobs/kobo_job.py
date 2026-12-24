# ruff: noqa: E501
"""Import et mise à jour d'un formulaire KoboToolbox (traitement ``kobo_sync``).

Charge utile : ``{"dataset_id": <table principale>, "max_rows": int | None}``.
Le jeu de données principal porte la connexion (``kobo_connection_id``) et le
formulaire (``kobo_asset_uid``). Chaque groupe répété devient un jeu de données
lié du même projet (``kobo_repeat_group``).

Étapes : téléchargement de toutes les réponses (réimport complet, toujours
cohérent), nouvelle version par table, rejeu de la recette liée le cas échéant
(nouvelle version + rapport des étapes non appliquées), puis audit relancé.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pandas as pd

from app.jobs.alert_job import queue_alert_check
from app.jobs.context import JobContext, JobError
from app.jobs.versions import create_version
from app.kobo import CryptoError, KoboClient, KoboError, KoboTable, build_tables, decrypt_token
from app.transforms import apply_recipe


def run_kobo_job(ctx: JobContext) -> dict[str, Any]:
    p = ctx.payload
    org = ctx.organization_id
    dataset_id = p["dataset_id"]
    dataset = _dataset(ctx, dataset_id)
    if not dataset:
        raise JobError("Le jeu de données n'existe plus.")
    first_import = not dataset.get("current_version_id")
    try:
        return _sync(ctx, dataset, first_import, p.get("max_rows"))
    except (KoboError, CryptoError) as exc:
        if first_import:
            ctx.supa.update(
                "datasets", {"id": dataset_id, "organization_id": org}, {"status": "erreur"}
            )
        raise JobError(str(exc)) from exc
    except JobError:
        if first_import:
            ctx.supa.update(
                "datasets", {"id": dataset_id, "organization_id": org}, {"status": "erreur"}
            )
        raise


def _dataset(ctx: JobContext, dataset_id: str) -> dict[str, Any] | None:
    return ctx.supa.select_one(
        "datasets", {"id": f"eq.{dataset_id}", "organization_id": f"eq.{ctx.organization_id}"}
    )


def _sync(
    ctx: JobContext, dataset: dict[str, Any], first_import: bool, max_rows: Any
) -> dict[str, Any]:
    org = ctx.organization_id
    if dataset.get("source") != "kobo" or not dataset.get("kobo_asset_uid"):
        raise JobError("Ce jeu de données ne provient pas de KoboToolbox.")
    if dataset.get("kobo_repeat_group"):
        raise JobError("Lancez la mise à jour depuis la table principale du formulaire.")
    connection_id = dataset.get("kobo_connection_id")
    if not connection_id:
        raise JobError(
            "La connexion KoboToolbox de ce formulaire a été supprimée : reconnectez le compte, "
            "puis importez de nouveau le formulaire."
        )
    connection = ctx.supa.select_one(
        "kobo_connections",
        {
            "select": "id,server_url,api_token_encrypted",
            "id": f"eq.{connection_id}",
            "organization_id": f"eq.{org}",
        },
    )
    if not connection:
        raise JobError("La connexion KoboToolbox est introuvable : reconnectez le compte.")

    ctx.progress(3, "Connexion à KoboToolbox…", force=True)
    token = decrypt_token(connection["api_token_encrypted"], org)
    uid = dataset["kobo_asset_uid"]
    limit = int(max_rows) if max_rows else None
    with KoboClient(connection["server_url"], token) as client:
        asset = client.get_form(uid)
        form_name = str(asset.get("name") or dataset["name"])[:150]
        ctx.progress(8, "Téléchargement des réponses…", force=True)
        submissions: list[dict[str, Any]] = []
        for page, total in client.iter_submissions(uid, max_rows=limit):
            submissions.extend(page)
            pct = 8 + int(30 * len(submissions) / max(total, 1))
            ctx.progress(pct, f"Téléchargement des réponses… ({len(submissions)} sur {total})")
    del token

    if not submissions:
        raise JobError("Ce formulaire n'a encore reçu aucune réponse sur KoboToolbox.")

    ctx.progress(40, "Conversion des réponses (libellés, groupes répétés)…", force=True)
    tables = build_tables(asset.get("content") or {}, submissions, form_name)

    targets: list[tuple[KoboTable, dict[str, Any]]] = []
    skipped: list[str] = []
    for table in tables:
        if table.repeat_path is None:
            targets.append((table, dataset))
            continue
        existing = ctx.supa.select_one(
            "datasets",
            {
                "project_id": f"eq.{dataset['project_id']}",
                "organization_id": f"eq.{org}",
                "kobo_asset_uid": f"eq.{uid}",
                "kobo_repeat_group": f"eq.{table.repeat_path}",
            },
        )
        if table.df.empty:
            if existing:
                skipped.append(existing["name"])
            continue
        if not existing:
            existing = ctx.supa.insert(
                "datasets",
                {
                    "organization_id": org,
                    "project_id": dataset["project_id"],
                    "name": f"{form_name} — {table.label}"[:200],
                    "source": "kobo",
                    "source_file_name": form_name,
                    "kobo_connection_id": connection_id,
                    "kobo_asset_uid": uid,
                    "kobo_repeat_group": table.repeat_path,
                    "status": "import_en_cours",
                    "created_by": ctx.job.get("created_by"),
                },
            )[0]
        targets.append((table, existing))

    results: list[dict[str, Any]] = []
    audit_jobs: list[str] = []
    span = 50 / max(len(targets), 1)
    for i, (table, ds) in enumerate(targets):
        lo = 42 + int(i * span)
        hi = 42 + int((i + 1) * span)
        mid = lo + (hi - lo) // 2
        ds = _dataset(ctx, ds["id"]) or ds
        note = (
            f"Import KoboToolbox ({len(table.df)} lignes)"
            if not ds.get("current_version_id")
            else f"Mise à jour KoboToolbox ({len(table.df)} lignes)"
        )
        version = create_version(
            ctx,
            ds,
            table.df,
            note=note,
            parent_version_id=ds.get("current_version_id"),
            progress=(lo, mid),
        )
        final_version, recipe_report, final_rows = version, None, len(table.df)
        if ds.get("kobo_recipe_id"):
            final_version, recipe_report, final_rows = _replay_recipe(
                ctx, ds, table.df, version, (mid, hi)
            )
        ctx.supa.update(
            "datasets",
            {"id": ds["id"], "organization_id": org},
            {"kobo_synced_at": datetime.now(UTC).isoformat()},
        )
        audit_jobs.append(
            ctx.enqueue("audit", {"dataset_id": ds["id"], "version_id": final_version["id"]})
        )
        queue_alert_check(ctx, ds)
        results.append(
            {
                "dataset_id": ds["id"],
                "name": ds["name"],
                "repeat_group": table.repeat_path,
                "version_id": final_version["id"],
                "rows": int(final_rows),
                "columns": int(table.df.shape[1]),
                "recipe": recipe_report,
            }
        )

    ctx.supa.update(
        "kobo_connections",
        {"id": connection_id, "organization_id": org},
        {"last_used_at": datetime.now(UTC).isoformat()},
    )
    ctx.progress(97, "Lancement de l'audit…", force=True)
    return {
        "first_import": first_import,
        "submissions": len(submissions),
        "tables": results,
        "skipped_empty": skipped,
        "audit_job_ids": audit_jobs,
        # Compatibilité avec le suivi d'import : version de la table principale.
        "version_id": results[0]["version_id"] if results else None,
    }


def _replay_recipe(
    ctx: JobContext,
    ds: dict[str, Any],
    df: pd.DataFrame,
    version: dict[str, Any],
    progress: tuple[int, int],
) -> tuple[dict[str, Any], dict[str, Any] | None, int]:
    """Rejoue la recette liée ; renvoie (version finale, rapport, lignes)."""
    org = ctx.organization_id
    recipe = ctx.supa.select_one(
        "recipes",
        {"id": f"eq.{ds['kobo_recipe_id']}", "organization_id": f"eq.{org}"},
    )
    if not recipe:
        return version, None, len(df)
    steps = [s for s in (recipe.get("steps") or []) if isinstance(s, dict)]
    lo, hi = progress
    ctx.progress(lo, f"Rejeu de la recette « {recipe['name']} »…", force=True)
    result = apply_recipe(df, steps)
    report = {
        "recipe_id": recipe["id"],
        "name": recipe["name"],
        "applied": [
            {k: v for k, v in item.items() if k in ("index", "op", "description", "rows_affected")}
            for item in result.applied
        ],
        "failed": result.failed,
    }
    if not result.applied:
        return version, report, len(df)

    new_version = create_version(
        ctx,
        ds,
        result.df,
        note=f"Recette « {recipe['name']} » rejouée après la mise à jour KoboToolbox"[:500],
        parent_version_id=version["id"],
        progress=(lo + (hi - lo) // 3, hi),
    )
    history = []
    for item in result.applied:
        step = steps[item["index"]]
        history.append(
            {
                "organization_id": org,
                "dataset_id": ds["id"],
                "from_version_id": version["id"],
                "to_version_id": new_version["id"],
                "operation": step.get("op"),
                "params": {**(step.get("params") or {}), "_description": item.get("description")},
                "rows_affected": int(item.get("rows_affected") or 0),
                "applied_by": ctx.job.get("created_by"),
            }
        )
    if history:
        ctx.supa.insert("transform_steps", history, returning=False)
    return new_version, report, len(result.df)
