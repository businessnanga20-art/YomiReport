# ruff: noqa: E501
"""Exécution d'une tâche programmée ou d'un flux de données (traitement ``automation_run``).

Charge utile : ``{"automation_id", "run_id", "max_rows", "branding", "ai"}``. Les étapes sont
des opérations connues, validées par un schéma ; chaque élément cité est relu avec
l'organisation ET le projet de la tâche.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from app.datastore import ensure_local, load_version
from app.jobs.context import JobContext, JobError
from app.jobs.notify import notify
from app.sources import SourceError

log = logging.getLogger("yomireport.automations")
Uuid = Annotated[str, Field(pattern=r"^[0-9a-fA-F-]{36}$")]


class _Step(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Refresh(_Step):
    type: Literal["refresh"]
    dataset_id: Uuid


class Recipe(_Step):
    type: Literal["recipe"]
    dataset_id: Uuid
    recipe_id: Uuid


class Alerts(_Step):
    type: Literal["alerts"]


class Discoveries(_Step):
    type: Literal["discoveries"]
    dataset_id: Uuid


class Indicators(_Step):
    type: Literal["indicators"]


class Report(_Step):
    type: Literal["report"]
    report_id: Uuid


class Question(_Step):
    type: Literal["question"]
    dataset_id: Uuid
    question: str = Field(min_length=3, max_length=2000)
    agent_id: Uuid | None = None
    specialist_ids: list[Uuid] = Field(default_factory=list, max_length=4)


class Notify(_Step):
    type: Literal["notify"]
    to: Literal["equipe", "moi"] = "equipe"
    connection_id: Uuid | None = None
    message: str = Field(default="", max_length=1000)


class Export(_Step):
    type: Literal["export"]
    dataset_id: Uuid
    connection_id: Uuid
    table: str = Field(pattern=r"^yomireport_[a-z0-9_]{1,40}$")


Step = Annotated[
    Refresh | Recipe | Alerts | Discoveries | Indicators | Report | Question | Notify | Export,
    Field(discriminator="type"),
]
STEPS = TypeAdapter(Annotated[list[Step], Field(min_length=1, max_length=12)])
LABELS = {
    "refresh": "Actualiser une source",
    "recipe": "Appliquer une recette",
    "alerts": "Contrôler les alertes",
    "discoveries": "Chercher des découvertes",
    "indicators": "Calculer les indicateurs",
    "report": "Générer un rapport",
    "question": "Interroger l'assistant",
    "notify": "Prévenir l'équipe",
    "export": "Envoyer vers une base",
}


class _Run:
    """État d'une exécution : la tâche, son projet et les phrases de résultat à transmettre."""

    def __init__(self, ctx: JobContext, automation: dict[str, Any]) -> None:
        self.ctx = ctx
        self.automation = automation
        self.project_id = automation["project_id"]
        self.findings: list[str] = []

    @property
    def href(self) -> str:
        return f"/projets/{self.project_id}/taches"

    def row(self, table: str, row_id: str, missing: str) -> dict[str, Any]:
        found = self.ctx.supa.select_one(
            table,
            {"id": f"eq.{row_id}", "organization_id": f"eq.{self.ctx.organization_id}", "project_id": f"eq.{self.project_id}"},
        )
        if not found:
            raise JobError(missing)
        return found

    def dataset(self, dataset_id: str) -> dict[str, Any]:
        return self.row("datasets", dataset_id, "Le jeu de données de cette étape n'existe plus.")

    def version(self, dataset: dict[str, Any]) -> dict[str, Any]:
        version = dataset.get("current_version_id") and self.ctx.supa.select_one(
            "dataset_versions", {"id": f"eq.{dataset['current_version_id']}", "organization_id": f"eq.{self.ctx.organization_id}"}
        )
        if not version or not version.get("storage_path"):
            raise JobError(f"« {dataset['name']} » n'a pas encore de données prêtes.")
        return version

    def columns(self, version: dict[str, Any]) -> list[dict[str, Any]]:
        return self.ctx.supa.select(
            "columns",
            {
                "select": "name,detected_type,semantic_role,is_sensitive,profile,position",
                "dataset_version_id": f"eq.{version['id']}",
                "organization_id": f"eq.{self.ctx.organization_id}",
                "order": "position.asc",
            },
        )

    def call(self, handler: Callable[[JobContext], dict[str, Any]], payload: dict[str, Any]) -> dict[str, Any]:
        """Lance un autre traitement dans celui-ci, sans passer par la file."""
        return handler(JobContext(supa=self.ctx.supa, job={**self.ctx.job, "payload": payload}))


def _refresh(run: _Run, s: Refresh) -> str:
    from app.jobs.sheet_job import run_sheet_job
    from app.jobs.source_job import run_source_job

    d = run.dataset(s.dataset_id)
    handler = {"google_sheets": run_sheet_job, "connection": run_source_job, "public": run_source_job}.get(d.get("source") or "")
    if not handler:
        raise JobError(f"« {d['name']} » est un fichier importé : seule une source connectée peut être relue.")
    res = run.call(handler, {"dataset_id": d["id"], "max_rows": run.ctx.payload.get("max_rows")})
    if res.get("unchanged"):
        return f"« {d['name']} » n'a pas changé."
    text = f"« {d['name']} » actualisé : {res['rows']} lignes."
    failed = len((res.get("corrections") or {}).get("failed") or [])
    if failed:
        text += f" {failed} correction(s) n'ont pas pu être réappliquées."
    run.findings.append(text)
    return text


def _recipe(run: _Run, s: Recipe) -> str:
    from app.jobs.transform_job import run_transform_job, with_org_salt
    from app.transforms import apply_recipe

    d = run.dataset(s.dataset_id)
    recipe = run.row("recipes", s.recipe_id, "La recette de cette étape n'existe plus.")
    steps = recipe.get("steps") or []
    version = run.version(d)
    # Une recette déjà appliquée ne crée pas une version identique à chaque passage.
    df = load_version(run.ctx.supa, version["storage_path"])
    trial = apply_recipe(df, [with_org_salt(x, run.ctx.organization_id) for x in steps])
    if not trial.failed and trial.df.equals(df):
        return f"Recette « {recipe['name']} » : rien à corriger dans « {d['name']} »."
    res = run.call(
        run_transform_job,
        {"dataset_id": d["id"], "from_version_id": version["id"], "steps": steps, "note": f"Recette « {recipe['name']} » (tâche « {run.automation['name']} »)"},
    )
    text = f"Recette « {recipe['name']} » appliquée à « {d['name']} » : {len(res['applied'])} étape(s)."
    if res["failed"]:
        text += f" {len(res['failed'])} étape(s) impossible(s) : {res['failed'][0].get('reason', '')}"
    return text


def _alerts(run: _Run, _: Alerts) -> str:
    from app.jobs.alert_job import run_alert_job

    checked = fired = 0
    for d in run.ctx.supa.select("datasets", {"project_id": f"eq.{run.project_id}", "organization_id": f"eq.{run.ctx.organization_id}"}):
        res = run.call(run_alert_job, {"dataset_id": d["id"]})
        checked, fired = checked + res["checked"], fired + res["fired"]
    text = f"{checked} alerte(s) contrôlée(s), {fired} nouvelle(s) alerte(s) déclenchée(s)." if checked else "Aucune alerte active dans ce projet."
    if fired:
        run.findings.append(f"{fired} nouvelle(s) alerte(s) déclenchée(s).")
    return text


def _discoveries(run: _Run, s: Discoveries) -> str:
    from app.insights import discover

    d = run.dataset(s.dataset_id)
    version = run.version(d)
    found = discover(ensure_local(run.ctx.supa, version["storage_path"]), run.columns(version))["insights"][:5]
    if not found:
        return f"Aucune découverte nette dans « {d['name']} »."
    run.findings += [f"{i['title']} — {i['text']}" for i in found[:3]]
    return " · ".join(i["title"] for i in found)


def _indicators(run: _Run, _: Indicators) -> str:
    from app.indicators import IndicatorDefinition, compute_indicators
    from app.reports.builder import fmt_pct, fmt_value

    by_dataset: dict[str, list[dict[str, Any]]] = {}
    scope = {"project_id": f"eq.{run.project_id}", "organization_id": f"eq.{run.ctx.organization_id}", "order": "created_at.asc"}
    for i in run.ctx.supa.select("indicators", scope):
        by_dataset.setdefault(str((i.get("definition") or {}).get("dataset_id")), []).append(i)
    lines: list[str] = []
    for dataset_id, rows in by_dataset.items():
        try:
            path = ensure_local(run.ctx.supa, run.version(run.dataset(dataset_id))["storage_path"])
        except JobError:
            continue
        definitions = []
        for i in rows:
            try:
                definitions.append(
                    IndicatorDefinition.model_validate(
                        {"id": i["id"], "name": i["name"], "plan": i["definition"]["plan"], "format": i.get("format") or "nombre", "unit": i.get("unit"), "target": i.get("target")}
                    )
                )
            except (ValidationError, KeyError):
                continue
        for r in compute_indicators(definitions, path):
            if r.get("ok") and r.get("kind") == "value" and isinstance(r.get("value"), (int, float)):
                line = f"{r['name']} : {fmt_value(r['value'], r['format'], r['unit'])}"
                if isinstance(r.get("pct"), (int, float)):
                    line += f" ({fmt_pct(r['pct'])} par rapport à la période précédente)"
                lines.append(line)
    if not lines:
        return "Aucun indicateur chiffré à calculer dans ce projet."
    run.findings += lines[:12]
    return " · ".join(lines[:12])


def _report(run: _Run, s: Report) -> str:
    from app.jobs.report_job import run_report_job

    report = run.row("reports", s.report_id, "Le rapport de cette étape n'existe plus.")
    run.call(run_report_job, {"report_id": report["id"], "branding": bool(run.ctx.payload.get("branding"))})
    name = report.get("name") or report.get("title") or "Rapport"
    run.findings.append(f"Le rapport « {name} » est prêt.")
    return f"Rapport « {name} » généré."


def _question(run: _Run, s: Question) -> str:
    from app.ai.assistant import MissionInput, load_ai_context, run_mission
    from app.datastore import dumps

    if not run.ctx.payload.get("ai"):
        raise JobError("Le nombre de questions à l'assistant prévu par votre formule est atteint ce mois-ci.")
    import json

    d = run.dataset(s.dataset_id)
    version = run.version(d)
    ids = [s.agent_id, *s.specialist_ids] if s.agent_id else []
    context, agents = load_ai_context(run.ctx.supa, run.ctx.organization_id, run.project_id, ids)
    outcome = run_mission(
        MissionInput(
            question=s.question,
            columns=run.columns(version),
            path=ensure_local(run.ctx.supa, version["storage_path"]),
            organization_id=run.ctx.organization_id,
            user_id=run.automation.get("created_by"),
            row_count=version.get("row_count"),
            dataset_name=d["name"],
            business_context=context,
            agent=agents[0] if agents else None,
            specialists=agents[1:],
        ),
        supa=run.ctx.supa,
    ).to_dict()
    if outcome["status"] != "termine":
        raise JobError(outcome["answer_text"] or "L'assistant n'a pas pu répondre.")
    summary = {**outcome["result_summary"], "dataset_id": d["id"], "version_id": version["id"]}
    run.ctx.supa.insert(
        "missions",
        {
            "organization_id": run.ctx.organization_id,
            "project_id": run.project_id,
            "user_id": run.automation.get("created_by"),
            "agent_id": s.agent_id,
            "question": s.question,
            "status": "termine",
            "plan": outcome["plan"],
            "result_summary": json.loads(dumps(summary)),
            "answer_text": outcome["answer_text"],
            "tokens_in": outcome["tokens_in"],
            "tokens_out": outcome["tokens_out"],
            "cost_usd": outcome["cost_usd"],
        },
        returning=False,
    )
    run.findings.append(outcome["answer_text"])
    return outcome["answer_text"]


def _notify(run: _Run, s: Notify) -> str:
    from app.jobs.source_job import connection_secret
    from app.sources.web import send_slack

    body = "\n".join(x for x in [s.message.strip(), *run.findings] if x) or "La tâche s'est déroulée normalement."
    title = run.automation["name"]
    if s.connection_id:
        row, url = connection_secret(run.ctx, s.connection_id)
        if row["kind"] != "slack":
            raise JobError("Cette connexion n'est pas un canal Slack.")
        send_slack(url, f"{title}\n{body}")
        return f"Message envoyé dans Slack (« {row['name']} »)."
    sent = notify(run.ctx, run.project_id, "automatisation", title, body, run.href, run.automation.get("created_by") if s.to == "moi" else None)
    return f"{sent} personne(s) prévenue(s) dans YomiReport."


def _export(run: _Run, s: Export) -> str:
    from app.jobs.source_job import connection_secret
    from app.sources.databases import write_table

    d = run.dataset(s.dataset_id)
    df = load_version(run.ctx.supa, run.version(d)["storage_path"])
    row, secret = connection_secret(run.ctx, s.connection_id)
    n = write_table(row["kind"], row.get("config") or {}, secret, s.table, df)
    text = f"{n} lignes de « {d['name']} » envoyées dans la table « {s.table} » de « {row['name']} »."
    run.findings.append(text)
    return text


HANDLERS: dict[str, Callable[[_Run, Any], str]] = {
    "refresh": _refresh,
    "recipe": _recipe,
    "alerts": _alerts,
    "discoveries": _discoveries,
    "indicators": _indicators,
    "report": _report,
    "question": _question,
    "notify": _notify,
    "export": _export,
}


def run_automation_job(ctx: JobContext) -> dict[str, Any]:
    org = ctx.organization_id
    match = {"id": str(ctx.payload["automation_id"]), "organization_id": org}
    run_match = {"id": str(ctx.payload["run_id"]), "organization_id": org, "automation_id": match["id"]}
    automation = ctx.supa.select_one("automations", {k: f"eq.{v}" for k, v in match.items()})
    if not automation:
        raise JobError("Cette tâche a été supprimée.")
    entries: list[dict[str, Any]] = []
    ctx.supa.update("automation_runs", run_match, {"status": "en_cours", "log": entries})
    run = _Run(ctx, automation)
    error: str | None = None
    try:
        steps = STEPS.validate_python(automation["steps"])
    except ValidationError:
        steps, error = [], "Les étapes de cette tâche ne sont plus valides : modifiez-la puis enregistrez."
    for n, step in enumerate(steps):
        ctx.progress(int(100 * n / len(steps)), LABELS[step.type] + "…", force=True)
        try:
            message = HANDLERS[step.type](run, step)
            entries.append({"type": step.type, "ok": True, "message": message[:1000]})
        except Exception as exc:
            if isinstance(exc, (JobError, SourceError)) or type(exc).__name__ == "CryptoError":
                error = str(exc)
            else:
                log.exception("Étape %s en échec", step.type)
                error = "Cette étape a échoué pour une raison technique."
            entries.append({"type": step.type, "ok": False, "message": error[:1000]})
            # Les étapes suivantes partiraient de données incomplètes.
            entries += [{"type": s.type, "ok": None, "message": "Non exécutée."} for s in steps[n + 1 :]]
            break
        ctx.supa.update("automation_runs", run_match, {"log": entries})
    done = sum(e["ok"] is True for e in entries)
    status = "termine" if error is None else "partiel" if done else "echoue"
    now = datetime.now(UTC).isoformat()
    ctx.supa.update("automation_runs", run_match, {"status": status, "log": entries, "finished_at": now})
    ctx.supa.update("automations", match, {"last_run_at": now, "last_status": status})
    if error:
        notify(ctx, run.project_id, "automatisation", f"La tâche « {automation['name']} » s'est arrêtée", error, run.href, automation.get("created_by"))
    return {"status": status, "done": done, "steps": len(steps), "error": error}
