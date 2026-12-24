"""Route interne de l'assistant « mission » (section 9).

Traitement synchrone : une mission (2 à 3 appels à l'IA + une requête DuckDB) dure
généralement moins d'une minute ; l'utilisateur attend la réponse dans la conversation.
Le serveur Next.js crée la ligne ``missions`` (droits de l'utilisateur, RLS) puis appelle
cette route, qui met la ligne à jour avec la clé service_role (pas de droit UPDATE côté
utilisateur sur ``missions``).
"""

from __future__ import annotations

import datetime as dt
import logging
from typing import Annotated, Any

import pyarrow.parquet as pq
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.ai.assistant import MissionInput, load_ai_context, run_mission
from app.datastore import dumps, ensure_local
from app.supa import Supa, SupabaseError, assert_org_path

router = APIRouter(tags=["assistant"])
log = logging.getLogger("yomireport.assistant")

_UUID = r"^[0-9a-fA-F-]{36}$"


class PreviousIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mission_id: str | None = Field(default=None, pattern=_UUID)
    question: str = Field(max_length=4000)
    clarification: str = Field(max_length=1000)


class MissionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization_id: str = Field(pattern=_UUID)
    user_id: str | None = Field(default=None, pattern=_UUID)
    mission_id: str = Field(pattern=_UUID)
    dataset_id: str = Field(pattern=_UUID)
    version_id: str = Field(pattern=_UUID)
    storage_path: str
    question: str = Field(min_length=1, max_length=4000)
    dataset_name: str | None = Field(default=None, max_length=300)
    domain: str | None = Field(default=None, max_length=60)
    previous: PreviousIn | None = None
    project_id: str | None = Field(default=None, pattern=_UUID)
    agent_id: str | None = Field(default=None, pattern=_UUID)
    specialist_ids: list[Annotated[str, Field(pattern=_UUID)]] = Field(
        default_factory=list, max_length=4
    )
    today: dt.date | None = None


def _load_columns(supa: Supa, org: str, version_id: str) -> list[dict[str, Any]]:
    return supa.select(
        "columns",
        {
            "select": "name,detected_type,semantic_role,is_sensitive,profile,position",
            "dataset_version_id": f"eq.{version_id}",
            "organization_id": f"eq.{org}",
            "order": "position.asc",
        },
    )


def _load_anomalies(supa: Supa, org: str, version_id: str) -> list[dict[str, Any]]:
    audit = supa.select_one(
        "audits",
        {
            "select": "id",
            "dataset_version_id": f"eq.{version_id}",
            "organization_id": f"eq.{org}",
            "status": "eq.termine",
            "order": "created_at.desc",
        },
    )
    if not audit:
        return []
    return supa.select(
        "anomalies",
        {
            "select": "code,title,severity,column_names,affected_rows,suggested_steps",
            "audit_id": f"eq.{audit['id']}",
            "organization_id": f"eq.{org}",
            "status": "eq.ouverte",
            "limit": "60",
        },
    )


def _json_safe(obj: Any) -> Any:
    import json

    return json.loads(dumps(obj))


@router.post("/assistant/mission")
def mission(body: MissionIn) -> dict[str, Any]:
    try:
        assert_org_path(body.organization_id, body.storage_path)
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    try:
        supa = Supa()
    except SupabaseError as exc:
        raise HTTPException(503, "Le moteur n'est pas relié à la base de données.") from exc
    org = body.organization_id
    match = {"id": body.mission_id, "organization_id": org}
    try:
        try:
            supa.update("missions", match, {"status": "en_cours"})
            path = ensure_local(supa, body.storage_path)
            columns = _load_columns(supa, org, body.version_id)
            anomalies = _load_anomalies(supa, org, body.version_id)
            ids = [body.agent_id, *body.specialist_ids] if body.agent_id else []
            context, agents = (
                load_ai_context(supa, org, body.project_id, ids) if body.project_id else ([], [])
            )
        except SupabaseError as exc:
            log.error("Mission %s : chargement impossible : %s", body.mission_id, exc)
            message = "La version de données n'a pas pu être chargée. Réessayez dans un instant."
            supa.update("missions", match, {"status": "echoue", "answer_text": message})
            raise HTTPException(502, message) from exc
        inp = MissionInput(
            question=body.question,
            columns=columns,
            path=path,
            organization_id=org,
            user_id=body.user_id,
            row_count=pq.ParquetFile(path).metadata.num_rows,
            domain=body.domain,
            dataset_name=body.dataset_name,
            anomalies=anomalies,
            previous=body.previous.model_dump() if body.previous else None,
            today=body.today,
            business_context=context,
            agent=agents[0] if agents else None,
            specialists=agents[1:],
        )
        outcome = run_mission(inp, supa=supa).to_dict()
        outcome["result_summary"] = {
            **outcome["result_summary"],
            "dataset_id": body.dataset_id,
            "version_id": body.version_id,
        }
        outcome = _json_safe(outcome)
        try:
            supa.update(
                "missions",
                match,
                {
                    "status": outcome["status"],
                    "plan": outcome["plan"],
                    "result_summary": outcome["result_summary"],
                    "answer_text": outcome["answer_text"],
                    "tokens_in": outcome["tokens_in"],
                    "tokens_out": outcome["tokens_out"],
                    "cost_usd": outcome["cost_usd"],
                },
            )
        except SupabaseError as exc:  # pragma: no cover - la réponse reste renvoyée
            log.error("Mission %s non enregistrée : %s", body.mission_id, exc)
        return outcome
    finally:
        supa.close()
