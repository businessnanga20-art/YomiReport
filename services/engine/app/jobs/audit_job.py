"""Audit d'une version : anomalies, score de qualité, rôles proposés."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import pandas as pd

from app.audit import AuditContext, run_audit
from app.config import get_settings
from app.datastore import json_value, load_version
from app.jobs.context import JobContext, JobError


def to_text_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Cellules texte (str / None), comme à la lecture d'un fichier : format attendu par l'audit."""
    out = {}
    for name in df.columns:
        values = []
        for v in df[name].tolist():
            j = json_value(v) if v is not pd.NA else None
            if j is None or (isinstance(j, float) and j != j):
                values.append(None)
            elif isinstance(j, bool):
                values.append("Oui" if j else "Non")
            elif isinstance(j, float) and j.is_integer():
                values.append(str(int(j)))
            else:
                values.append(str(j))
        out[name] = values
    return pd.DataFrame(out, columns=list(df.columns), dtype=object)


def run_audit_job(ctx: JobContext) -> dict[str, Any]:
    p = ctx.payload
    org = ctx.organization_id
    dataset_id = p["dataset_id"]
    version_id = p["version_id"]

    dataset = ctx.supa.select_one(
        "datasets", {"id": f"eq.{dataset_id}", "organization_id": f"eq.{org}"}
    )
    version = ctx.supa.select_one(
        "dataset_versions",
        {
            "id": f"eq.{version_id}",
            "dataset_id": f"eq.{dataset_id}",
            "organization_id": f"eq.{org}",
        },
    )
    if not dataset or not version or not version.get("storage_path"):
        raise JobError("La version à auditer est introuvable.")

    audit = ctx.supa.insert(
        "audits",
        {
            "organization_id": org,
            "dataset_version_id": version_id,
            "status": "en_cours",
            "started_at": datetime.now(UTC).isoformat(),
        },
    )[0]
    try:
        ctx.progress(3, "Chargement des données…", force=True)
        df = to_text_frame(load_version(ctx.supa, version["storage_path"]))

        cols = ctx.supa.select(
            "columns", {"select": "name,semantic_role", "dataset_version_id": f"eq.{version_id}"}
        )
        roles = {c["name"]: c["semantic_role"] for c in cols if c.get("semantic_role")}
        rules = ctx.supa.select(
            "custom_rules",
            {
                "select": "id,name,definition",
                "project_id": f"eq.{dataset['project_id']}",
                "organization_id": f"eq.{org}",
                "active": "is.true",
            },
        )
        raw_meta = None
        if version.get("version_number") == 1:
            try:
                raw_meta = json.loads(
                    ctx.supa.download("datasets", f"{org}/{dataset_id}/brut/meta.json")
                )
            except Exception:
                raw_meta = None
        context = AuditContext(
            raw_meta=raw_meta,
            custom_rules=[
                {"id": r["id"], "name": r["name"], **(r.get("definition") or {})} for r in rules
            ],
            default_phone_region=get_settings().default_phone_region,
        )

        def progress(pct: int, label: str) -> None:
            ctx.progress(5 + int(pct * 0.85), label)

        result = run_audit(df, roles or None, context, progress=progress)

        ctx.progress(92, "Enregistrement des anomalies…", force=True)
        rows = [
            {
                "organization_id": org,
                "audit_id": audit["id"],
                "code": a.code,
                "family": a.family,
                "title": a.title,
                "severity": a.severity,
                "column_names": a.column_names,
                "affected_rows": a.affected_rows,
                "affected_pct": round(min(100.0, max(0.0, a.affected_pct)), 3),
                "row_indices": a.row_indices,
                "examples": json.loads(json.dumps(a.examples, default=str)),
                "explanation": a.explanation,
                "suggested_steps": json.loads(json.dumps(a.suggested_steps, default=str)),
                "safe": a.safe,
                "details": json.loads(json.dumps(a.details, default=str)),
            }
            for a in result.anomalies
        ]
        for i in range(0, len(rows), 200):
            ctx.supa.insert("anomalies", rows[i : i + 200], returning=False)

        score = round(float(result.score.total), 2)
        ctx.supa.update(
            "audits",
            {"id": audit["id"]},
            {
                "status": "termine",
                "finished_at": datetime.now(UTC).isoformat(),
                "quality_score": score,
                "dimension_scores": json.loads(json.dumps(result.score.dimensions)),
                "summary": json.loads(
                    json.dumps(
                        {
                            "anomaly_count": len(result.anomalies),
                            "by_severity": {
                                s: sum(1 for a in result.anomalies if a.severity == s)
                                for s in ("bloquante", "importante", "mineure")
                            },
                            "column_scores": result.score.columns,
                            "sampled": result.sampled,
                            "sampling_note": result.sampling_note,
                            "duration_ms": result.duration_ms,
                            "failed_checks": result.failed_checks,
                            "roles": result.roles,
                        },
                        default=str,
                    )
                ),
            },
        )
        ctx.supa.update("dataset_versions", {"id": version_id}, {"quality_score": score})
        # Rôles proposés pour les colonnes non confirmées.
        for name, role in (result.roles or {}).items():
            if roles.get(name) != role:
                ctx.supa._client.patch(  # noqa: SLF001 — filtre composé
                    f"{ctx.supa.url}/rest/v1/columns",
                    params={
                        "dataset_version_id": f"eq.{version_id}",
                        "name": f"eq.{name}",
                        "role_confirmed": "is.false",
                    },
                    json={"semantic_role": role},
                )
        current = ctx.supa.select_one(
            "datasets", {"id": f"eq.{dataset_id}", "select": "current_version_id"}
        )
        if current and current.get("current_version_id") == version_id:
            ctx.supa.update("datasets", {"id": dataset_id}, {"quality_score": score})
        ctx.progress(100, "Audit terminé.", force=True)
        return {"audit_id": audit["id"], "score": score, "anomalies": len(rows)}
    except Exception as exc:
        ctx.supa.update(
            "audits",
            {"id": audit["id"]},
            {"status": "echoue", "finished_at": datetime.now(UTC).isoformat()},
        )
        if isinstance(exc, JobError):
            raise
        raise
