# ruff: noqa: E501
"""Import et actualisation d'une source connectée ou publique (traitement ``source_sync``).

Charge utile : ``{"dataset_id": …, "max_rows": int | None}``. Même principe que Google Sheets :
nouvelle version seulement si le contenu a changé, puis rejeu des corrections.
"""

from __future__ import annotations

from typing import Any

from app.jobs.context import JobContext, JobError
from app.jobs.sheet_job import record_failure, sync_frame
from app.kobo import CryptoError, decrypt_token
from app.sources import SourceError, load_source
from app.sources.base import fingerprint
from app.sources.loader import DEFAULT_LIMIT

PUBLIC = "les données de la Banque mondiale"


def connection_secret(ctx: JobContext, connection_id: str | None) -> tuple[dict[str, Any], str]:
    row = connection_id and ctx.supa.select_one("connections", {"id": f"eq.{connection_id}", "organization_id": f"eq.{ctx.organization_id}"})
    if not row:
        raise SourceError("La connexion utilisée a été supprimée : recréez-la dans les réglages.")
    return row, decrypt_token(row["secret_encrypted"], ctx.organization_id)


def run_source_job(ctx: JobContext) -> dict[str, Any]:
    dataset = ctx.supa.select_one("datasets", {"id": f"eq.{ctx.payload['dataset_id']}", "organization_id": f"eq.{ctx.organization_id}"})
    if not dataset:
        raise JobError("Le jeu de données n'existe plus.")
    source = dataset.get("source_config") or {}
    limit = min(int(ctx.payload.get("max_rows") or DEFAULT_LIMIT), DEFAULT_LIMIT)
    try:
        if dataset.get("source") == "public":
            kind, config, secret, origin = "public", {}, "", PUBLIC
        elif dataset.get("source") == "connection":
            row, secret = connection_secret(ctx, dataset.get("connection_id"))
            kind, config, origin = row["kind"], row.get("config") or {}, f"« {row['name']} »"
        else:
            raise JobError("Ce jeu de données ne provient pas d'une source connectée.")
        ctx.progress(5, "Lecture de la source…", force=True)
        df = load_source(kind, config, secret, source, limit)
        ctx.payload["max_rows"] = limit
        return sync_frame(ctx, dataset, fingerprint(df), lambda: df, origin)
    except (SourceError, CryptoError, JobError) as exc:
        record_failure(ctx, dataset, str(exc))
        raise JobError(str(exc)) from exc
