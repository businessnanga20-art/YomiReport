# ruff: noqa: E501
"""Indicateur décrit en français → définition structurée proposée par l'IA (section 7.3).

L'IA reçoit uniquement la description, la structure et les statistiques agrégées masquées
du jeu de données. Elle renvoie un plan d'analyse JSON que le moteur valide et exécute
une fois (contrôle) ; l'utilisateur valide ensuite la proposition dans l'éditeur.
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.ai.assistant import SYSTEM, safe_context_for
from app.ai.client import AIError, ai_available, complete_json
from app.analysis import PlanError, plan_json_schema, run_plan
from app.analysis.plan import parse_plan

NOT_CONFIGURED = "L'IA n'est pas encore configurée sur cette plateforme. Utilisez l'éditeur guidé."


class DescribeError(RuntimeError):
    """Erreur affichable en français."""


class IndicatorProposal(BaseModel):
    name: str = Field(description="Nom court de l'indicateur, en français (60 caractères max).")
    format: Literal["nombre", "pourcentage", "monnaie"] = Field(description="Format d'affichage.")
    unit: str | None = Field(default=None, description="Unité éventuelle (ex. « GNF », « personnes »).")
    plan_json: str = Field(description="Plan d'analyse sérialisé en JSON, conforme au schéma fourni.")
    explanation: str = Field(description="Une phrase en français expliquant la définition retenue.")


def _prompt(description: str, ctx: dict[str, Any], today: dt.date, error: str | None = None, previous: str | None = None) -> str:
    parts = [
        f"Date du jour : {today.isoformat()}.",
        "Contexte du jeu de données (structure, statistiques agrégées, exemples masqués) :",
        json.dumps(ctx, ensure_ascii=False, default=str),
        f"Indicateur décrit par l'utilisateur : {description}",
        "",
        "Propose la définition structurée de cet indicateur : un plan d'analyse JSON (« plan_json ») conforme au schéma "
        "ci-dessous, avec EXACTEMENT les noms de colonnes du contexte. Une mesure principale ; un regroupement seulement "
        "si la description le demande (par région, par mois…). Choisis le format (nombre, pourcentage, monnaie).",
        "",
        "Schéma JSON du plan d'analyse :",
        json.dumps(plan_json_schema(), ensure_ascii=False),
    ]
    if error:
        parts += ["", f"Ta proposition précédente était invalide : {error}", f"Proposition précédente : {previous}", "Corrige-la."]
    return "\n".join(parts)


def describe_indicator(
    description: str,
    columns: list[dict[str, Any]],
    path: Path,
    *,
    organization_id: str,
    user_id: str | None = None,
    row_count: int | None = None,
    domain: str | None = None,
    supa: Any = None,
    today: dt.date | None = None,
) -> dict[str, Any]:
    if not ai_available():
        raise DescribeError(NOT_CONFIGURED)
    day = today or dt.date.today()
    ctx = safe_context_for(columns, row_count, domain)
    error: str | None = None
    previous: str | None = None
    for _ in range(2):
        try:
            r = complete_json(
                system=SYSTEM,
                prompt=_prompt(description, ctx, day, error, previous),
                output=IndicatorProposal,
                feature="indicateur",
                supa=supa,
                organization_id=organization_id,
                user_id=user_id,
                effort="low",
            )
        except AIError as exc:
            raise DescribeError(str(exc)) from exc
        proposal: IndicatorProposal = r.data
        previous = proposal.plan_json
        try:
            data = json.loads(proposal.plan_json)
            if not isinstance(data, dict):
                raise PlanError("Le plan n'est pas un objet JSON.")
            plan = parse_plan(data)
            result = run_plan(plan, path, today=day)
        except PlanError as exc:
            error = str(exc)
            continue
        except ValueError:
            error = "JSON illisible."
            continue
        return {
            "name": proposal.name[:200],
            "format": proposal.format,
            "unit": (proposal.unit or None) and proposal.unit[:40],
            "explanation": proposal.explanation,
            "plan": plan.model_dump(mode="json", exclude_none=True),
            "preview": {"summary": result.get("summary"), "row_count": result.get("row_count")},
        }
    raise DescribeError(f"L'IA n'a pas réussi à proposer une définition valide. Détail : {error}")
