# ruff: noqa: E501
"""Contrôle des alertes d'un jeu de données (traitement ``alert_check``).

Lancé après chaque nouvelle version des données et une fois par jour. Un
déclenchement n'est enregistré qu'une fois par période : pas de rappel en boucle.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from pydantic import ValidationError

from app.alerts import AlertRule, evaluate_alert
from app.analysis.plan import PlanError
from app.datastore import ensure_local
from app.jobs.context import JobContext
from app.jobs.notify import notify

log = logging.getLogger("yomireport.alerts")


def has_alerts(ctx: JobContext, project_id: str | None) -> bool:
    if not project_id:
        return False
    return bool(
        ctx.supa.select_one(
            "alerts",
            {"select": "id", "project_id": f"eq.{project_id}", "organization_id": f"eq.{ctx.organization_id}", "active": "is.true"},
        )
    )


def queue_alert_check(ctx: JobContext, dataset: dict[str, Any]) -> None:
    """Demande un contrôle après une nouvelle version. Ne fait jamais échouer le traitement en cours."""
    try:
        if has_alerts(ctx, dataset.get("project_id")):
            ctx.enqueue("alert_check", {"dataset_id": dataset["id"], "project_id": dataset["project_id"]})
    except Exception as exc:
        log.warning("Contrôle des alertes non programmé : %s", exc)


def run_alert_job(ctx: JobContext) -> dict[str, Any]:
    org = ctx.organization_id
    dataset_id = ctx.payload["dataset_id"]
    dataset = ctx.supa.select_one("datasets", {"id": f"eq.{dataset_id}", "organization_id": f"eq.{org}"})
    if not dataset or not dataset.get("current_version_id"):
        return {"checked": 0, "fired": 0}
    version = ctx.supa.select_one(
        "dataset_versions", {"id": f"eq.{dataset['current_version_id']}", "organization_id": f"eq.{org}"}
    )
    if not version or not version.get("storage_path"):
        return {"checked": 0, "fired": 0}
    alerts = ctx.supa.select(
        "alerts",
        {"project_id": f"eq.{dataset['project_id']}", "organization_id": f"eq.{org}", "active": "is.true"},
    )
    indicators = {
        i["id"]: i
        for i in ctx.supa.select(
            "indicators", {"project_id": f"eq.{dataset['project_id']}", "organization_id": f"eq.{org}"}
        )
    }
    mine = [
        (a, indicators[a["indicator_id"]])
        for a in alerts
        if a["indicator_id"] in indicators
        and (indicators[a["indicator_id"]].get("definition") or {}).get("dataset_id") == dataset_id
    ]
    if not mine:
        return {"checked": 0, "fired": 0}
    path = ensure_local(ctx.supa, version["storage_path"])
    fired = 0
    for n, (alert, indicator) in enumerate(mine):
        ctx.progress(int(100 * n / len(mine)), "Contrôle des alertes…")
        fired += _check(ctx, alert, indicator, path)
    return {"checked": len(mine), "fired": fired}


def _check(ctx: JobContext, alert: dict[str, Any], indicator: dict[str, Any], path: Any) -> int:
    match = {"id": alert["id"], "organization_id": ctx.organization_id}
    now = datetime.now(UTC).isoformat()
    try:
        rule = AlertRule(
            condition=alert["condition"],
            threshold=float(alert["threshold"]) if alert.get("threshold") is not None else None,
            date_column=alert.get("date_column"),
            granularity=alert.get("granularity"),
        )
        res = evaluate_alert(
            (indicator.get("definition") or {}).get("plan"),
            rule,
            path,
            name=indicator["name"],
            fmt=indicator.get("format") or "nombre",
            unit=indicator.get("unit"),
        )
    except (PlanError, ValidationError) as exc:
        text = str(exc) if isinstance(exc, PlanError) else "La règle de cette alerte n'est plus valide : modifiez-la."
        ctx.supa.update("alerts", match, {"state": "erreur", "last_message": text[:1000], "last_checked_at": now})
        return 0
    is_new = res["state"] == "declenchee" and (
        alert.get("state") != "declenchee" or alert.get("last_period") != res["period_key"]
    )
    if is_new:
        ctx.supa.insert(
            "alert_events",
            {
                "organization_id": ctx.organization_id,
                "project_id": alert["project_id"],
                "alert_id": alert["id"],
                "period_label": res["period_label"],
                "value": res["value"],
                "message": res["message"][:1000],
            },
            returning=False,
        )
        href = f"/projets/{alert['project_id']}/alertes"
        notify(ctx, alert["project_id"], "alerte", f"Alerte : {indicator['name']}", res["message"], href)
    ctx.supa.update(
        "alerts",
        match,
        {
            "state": res["state"],
            "last_value": res["value"],
            "last_period": res["period_key"],
            "last_message": res["message"][:1000],
            "last_checked_at": now,
        },
    )
    return int(is_new)
