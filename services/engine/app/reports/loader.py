# ruff: noqa: E501
"""Chargement d'un rapport et de tout son contenu depuis Supabase (clé service_role).

Chaque requête filtre explicitement sur ``organization_id`` : la clé contourne la RLS,
la séparation entre organisations est vérifiée ici.
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

from app.datastore import ensure_local
from app.reports.builder import ReportError, ReportInputs
from app.reports.pdf import logo_data_uri
from app.supa import Supa, assert_org_path

UUID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")
LOGO_MIME = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "svg": "image/svg+xml"}


@dataclass
class LoadedReport:
    report: dict[str, Any]
    inputs: ReportInputs
    logo: tuple[bytes, str] | None
    data_storage_path: str | None


def _uuid(value: Any) -> str | None:
    return str(value) if isinstance(value, str) and UUID_RE.match(value) else None


def _logo(supa: Supa, org: dict[str, Any]) -> tuple[bytes, str] | None:
    """Logo de l'organisation, lu dans le bucket « branding » de l'organisation uniquement (jamais d'URL externe)."""
    url = org.get("logo_url")
    if not isinstance(url, str) or "/branding/" not in url:
        return None
    path = unquote(urlparse(url).path.split("/branding/", 1)[1])
    try:
        assert_org_path(org["id"], path)
    except PermissionError:
        return None
    ext = path.rsplit(".", 1)[-1].lower()
    if ext not in LOGO_MIME:
        return None
    try:
        data = supa.download("branding", path)
    except Exception:
        return None
    return (data, ext) if len(data) <= 2 * 1024 * 1024 else None


def _current_version(supa: Supa, org: str, dataset_id: str, project_id: str) -> tuple[dict[str, Any], dict[str, Any]] | None:
    ds = supa.select_one(
        "datasets",
        {
            "select": "id,name,project_id,domain,current_version_id,status",
            "id": f"eq.{dataset_id}",
            "organization_id": f"eq.{org}",
            "project_id": f"eq.{project_id}",
        },
    )
    if not ds or not ds.get("current_version_id"):
        return None
    version = supa.select_one(
        "dataset_versions",
        {
            "select": "id,version_number,storage_path,row_count,column_count,quality_score,created_at",
            "id": f"eq.{ds['current_version_id']}",
            "organization_id": f"eq.{org}",
        },
    )
    if not version or not version.get("storage_path"):
        return None
    assert_org_path(org, version["storage_path"])
    return ds, version


def load_report(
    supa: Supa,
    organization_id: str,
    report_id: str,
    *,
    overrides: dict[str, Any] | None = None,
    branding: bool = False,
    today: dt.date | None = None,
) -> LoadedReport:
    """Rapport + jeu de données + indicateurs + éléments + audit, prêts pour :func:`build_document`.

    ``overrides`` : ``{"period": {...} | None, "dataset_id": "..."}`` pour regénérer un modèle
    sur une nouvelle période ou un autre fichier de même structure.
    """
    org = organization_id
    overrides = overrides or {}
    if not _uuid(report_id):
        raise ReportError("Rapport introuvable.")
    report = supa.select_one("reports", {"id": f"eq.{report_id}", "organization_id": f"eq.{org}"})
    if not report:
        raise ReportError("Rapport introuvable.")
    config: dict[str, Any] = report.get("config") or {}
    organization = supa.select_one(
        "organizations", {"select": "id,name,logo_url,brand_color,brand_palette,brand_footer,default_currency", "id": f"eq.{org}"}
    ) or {"id": org, "name": "Organisation"}
    project_id = report["project_id"]

    dataset_id = _uuid(overrides.get("dataset_id")) or _uuid(config.get("dataset_id"))
    period = overrides["period"] if "period" in overrides else config.get("period")
    if period is not None and not isinstance(period, dict):
        period = None
    if period and not period.get("column"):
        period = None

    dataset: dict[str, Any] | None = None
    path: Path | None = None
    columns: list[dict[str, Any]] = []
    storage_path: str | None = None
    version: dict[str, Any] | None = None
    if dataset_id:
        found = _current_version(supa, org, dataset_id, project_id)
        if not found:
            raise ReportError("Le jeu de données du rapport est introuvable ou n'a pas encore de version exploitable.")
        ds, version = found
        storage_path = version["storage_path"]
        path = ensure_local(supa, storage_path)
        dataset = {
            "id": ds["id"],
            "name": ds["name"],
            "domain": ds.get("domain"),
            "version_number": version.get("version_number"),
            "row_count": version.get("row_count"),
            "column_count": version.get("column_count"),
        }
        columns = supa.select(
            "columns",
            {
                "select": "name,position,detected_type,semantic_role,is_sensitive,profile",
                "dataset_version_id": f"eq.{version['id']}",
                "organization_id": f"eq.{org}",
                "order": "position.asc",
            },
        )
    elif report["type"] == "audit":
        raise ReportError("Choisissez le jeu de données à auditer.")

    # Indicateurs enregistrés du projet.
    indicators: list[dict[str, Any]] = []
    ids = [i for i in (config.get("indicator_ids") or []) if _uuid(i)][:60]
    if ids and report["type"] != "audit":
        rows = supa.select(
            "indicators",
            {
                "select": "id,name,definition,format,unit,target,thresholds",
                "id": f"in.({','.join(ids)})",
                "organization_id": f"eq.{org}",
                "project_id": f"eq.{project_id}",
            },
        )
        by_id = {r["id"]: r for r in rows}
        indicators = [by_id[i] for i in ids if i in by_id]

    # Éléments : tableau de bord choisi, puis éléments ajoutés (assistant, « Ajouter au rapport »).
    items: list[dict[str, Any]] = []
    story: dict[str, Any] | None = None
    dashboard_id = _uuid(config.get("dashboard_id"))
    if dashboard_id and report["type"] != "audit":
        dash = supa.select_one(
            "dashboards",
            {"select": "id,layout", "id": f"eq.{dashboard_id}", "organization_id": f"eq.{org}", "project_id": f"eq.{project_id}"},
        )
        if dash:
            layout = dash.get("layout")
            story = layout.get("story") if isinstance(layout, dict) and isinstance(layout.get("story"), dict) else None
            widgets = supa.select(
                "dashboard_widgets",
                {
                    "select": "id,type,config,position",
                    "dashboard_id": f"eq.{dashboard_id}",
                    "organization_id": f"eq.{org}",
                },
            )
            widgets.sort(key=lambda w: ((w.get("position") or {}).get("y", 0), (w.get("position") or {}).get("x", 0)))
            for w in widgets:
                cfg = w.get("config") or {}
                if isinstance(cfg.get("plan"), dict):
                    items.append(
                        {
                            "id": f"w_{w['id'][:8]}",
                            "title": cfg.get("title") or "Élément du tableau de bord",
                            "plan": cfg["plan"],
                            "dataset_id": cfg.get("dataset_id") or dataset_id,
                            "chart": w.get("type"),
                        }
                    )
    if report["type"] != "audit":
        for i, it in enumerate(config.get("items") or []):
            if isinstance(it, dict) and isinstance(it.get("plan"), dict):
                ident = re.sub(r"[^a-zA-Z0-9_-]", "", str(it.get("id") or ""))[:40] or f"e{i + 1}"
                items.append({**it, "id": f"i_{ident}"})

    # Sources des éléments : uniquement des jeux de données du même projet et de la même organisation.
    paths: dict[str, Path | None] = {}
    names: dict[str, str] = {}
    if dataset and path is not None:
        paths[dataset["id"]] = path
        names[dataset["id"]] = dataset["name"]

    def resolve(ds_id: str) -> Path | None:
        if ds_id in paths:
            return paths[ds_id]
        found = _current_version(supa, org, ds_id, project_id) if _uuid(ds_id) else None
        paths[ds_id] = ensure_local(supa, found[1]["storage_path"]) if found else None
        if found:
            names[ds_id] = found[0]["name"]
        return paths[ds_id]

    original = _uuid(config.get("dataset_id"))
    for it in items:
        if dataset_id and (not it.get("dataset_id") or (original and it.get("dataset_id") == original)):
            # Regénération sur un autre fichier de même structure : les analyses suivent le nouveau fichier.
            it["dataset_id"] = dataset_id
        if it.get("dataset_id"):
            resolve(str(it["dataset_id"]))

    # Qualité : dernier audit de la version, anomalies, corrections appliquées.
    audit = None
    anomalies: list[dict[str, Any]] = []
    steps: list[dict[str, Any]] = []
    history: list[dict[str, Any]] = []
    include_quality = config.get("include_quality", True) is not False
    if version and (include_quality or report["type"] == "audit"):
        audit = supa.select_one(
            "audits",
            {
                "select": "id,status,quality_score,dimension_scores,summary,created_at,finished_at",
                "dataset_version_id": f"eq.{version['id']}",
                "organization_id": f"eq.{org}",
                "status": "eq.termine",
                "order": "created_at.desc",
            },
        )
        if audit:
            anomalies = supa.select(
                "anomalies",
                {
                    "select": "code,family,title,severity,column_names,affected_rows,status,suggested_steps",
                    "audit_id": f"eq.{audit['id']}",
                    "organization_id": f"eq.{org}",
                    "limit": "2000",
                },
            )
        steps = supa.select(
            "transform_steps",
            {
                "select": "operation,params,rows_affected,applied_at",
                "dataset_id": f"eq.{dataset_id}",
                "organization_id": f"eq.{org}",
                "undone": "is.false",
                "order": "applied_at.asc",
                "limit": "500",
            },
        )
        history = supa.select(
            "dataset_versions",
            {
                "select": "id,version_number,row_count,quality_score,created_at,note",
                "dataset_id": f"eq.{dataset_id}",
                "organization_id": f"eq.{org}",
                "order": "version_number.asc",
                "limit": "50",
            },
        )

    # État de départ : premier audit terminé parmi les versions du fichier (« ce qui n'allait pas »).
    first_state = None
    for h in history if report["type"] != "audit" else []:
        if not h.get("id"):
            continue
        started = supa.select_one(
            "audits",
            {
                "select": "id,quality_score",
                "dataset_version_id": f"eq.{h['id']}",
                "organization_id": f"eq.{org}",
                "status": "eq.termine",
                "order": "created_at.desc",
            },
        )
        if started:
            found_then = supa.select(
                "anomalies",
                {
                    "select": "code,family,severity,column_names,affected_rows,status",
                    "audit_id": f"eq.{started['id']}",
                    "organization_id": f"eq.{org}",
                    "limit": "2000",
                },
            )
            score = started.get("quality_score")
            first_state = {"score": float(score) if score is not None else None, "row_count": h.get("row_count"), "anomalies": found_then}
            break
    project = supa.select_one("projects", {"select": "name,description,domain", "id": f"eq.{project_id}", "organization_id": f"eq.{org}"})

    logo = _logo(supa, organization) if branding else None
    inputs = ReportInputs(
        kind=report["type"],
        title=report.get("name") or "",
        subtitle=config.get("subtitle"),
        organization=organization,
        dataset=dataset,
        path=path,
        columns=columns,
        indicators=indicators,
        items=items,
        period=period,
        compare_previous=config.get("compare_previous", True) is not False,
        audit=audit,
        anomalies=anomalies,
        steps=steps,
        history=history,
        project=project,
        first_state=first_state,
        story=story,
        commentary=config.get("commentary"),
        logo_data_uri=logo_data_uri(logo[0], LOGO_MIME[logo[1]]) if logo else None,
        resolve_path=resolve,
        dataset_names=names,
        today=today,
        include_quality=include_quality,
        include_dictionary=config.get("include_dictionary", True) is not False,
    )
    return LoadedReport(report=report, inputs=inputs, logo=logo if logo and logo[1] in ("png", "jpg", "jpeg") else None, data_storage_path=storage_path)
