# ruff: noqa: E501
"""Assistant « mission » (section 9).

Déroulé d'une mission :

1. L'IA reçoit la question, la structure du jeu de données, des statistiques agrégées
   et des exemples masqués (``dataset_context``). Jamais de ligne brute.
2. Elle répond par une décision structurée (JSON validé) :
   - ``clarification`` : UNE question de précision avec 2 à 5 choix cliquables ;
   - ``analysis`` : un plan d'analyse (``AnalysisPlan``), validé puis exécuté par DuckDB ;
   - ``cleaning`` : une recette d'étapes du catalogue 6.2, validées par le moteur.
   Un plan ou des étapes invalides sont renvoyés une fois à l'IA avec l'erreur.
3. Pour une analyse, l'IA ne reçoit ensuite que le résultat agrégé (lignes plafonnées,
   valeurs des colonnes sensibles masquées) et rédige la réponse en français.

L'IA ne produit jamais de code exécuté : le moteur n'exécute que des opérations connues.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.ai.client import AIError, AIResult, ai_available, complete_json
from app.ai.context import dataset_context
from app.analysis import PlanError, parse_plan, plan_json_schema, run_plan
from app.jobs.transform_job import with_org_salt
from app.privacy.masking import is_sensitive_role, mask_value
from app.transforms import (
    OPERATIONS,
    TransformError,
    describe_step,
    is_safe_step,
    normalize_step,
)

# Lignes de résultat transmises à l'IA pour rédiger la réponse (agrégats seulement).
MAX_ROWS_FOR_AI = 30
# Lignes de résultat conservées dans l'historique de la mission.
MAX_ROWS_STORED = 500
MAX_STEPS = 25
MAX_QUESTION = 2000

# Opérations qui exigent un choix humain explicite (groupes, taux saisis, structure du fichier) :
# l'assistant ne les propose jamais lui-même.
EXCLUDED_OPS = frozenset({"merge_fuzzy_duplicates", "convert_currency", "split_tables", "set_header_row"})

log = logging.getLogger("yomireport.assistant")

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE_RE = re.compile(r"\+?\d[\d .-]{7,}\d")
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?")

NOT_CONFIGURED = "L'assistant IA n'est pas encore configuré sur cette plateforme. Contactez l'administrateur."


class MissionError(RuntimeError):
    """Erreur affichable en français."""


# ---------------------------------------------------------------------------
# Réponses structurées attendues de l'IA
# ---------------------------------------------------------------------------


class AssistantDecision(BaseModel):
    """Décision de l'assistant pour une question."""

    kind: Literal["clarification", "analysis", "cleaning"] = Field(
        description="clarification : question ambiguë ; analysis : calcul sur les données ; cleaning : préparer / nettoyer le fichier."
    )
    title: str | None = Field(default=None, description="Titre court en français (60 caractères max).")
    clarification_question: str | None = Field(
        default=None, description="Pour clarification : UNE question de précision, en français."
    )
    choices: list[str] | None = Field(
        default=None, description="Pour clarification : 2 à 5 réponses courtes possibles, en français."
    )
    plan_json: str | None = Field(
        default=None,
        description="Pour analysis : le plan d'analyse, sérialisé en JSON, conforme au schéma fourni.",
    )


class CleaningProposal(BaseModel):
    """Recette de nettoyage proposée."""

    steps_json: str = Field(
        description='Liste JSON des étapes, dans l\'ordre : [{"op": "...", "params": {...}}, ...]'
    )
    summary: str = Field(description="Une ou deux phrases en français qui résument la recette.")


class AssistantAnswer(BaseModel):
    """Réponse rédigée à partir du résultat agrégé."""

    answer: str = Field(description="Le chiffre clé expliqué en une ou deux phrases, en français.")
    explanation: str = Field(
        description="Courte explication de la méthode et des précautions de lecture, en français (3 phrases max)."
    )


# ---------------------------------------------------------------------------
# Contexte et consommation
# ---------------------------------------------------------------------------


@dataclass
class Usage:
    tokens_in: int = 0
    tokens_out: int = 0
    cost_usd: float = 0.0
    calls: int = 0

    def add(self, r: AIResult) -> None:
        self.tokens_in += r.tokens_in
        self.tokens_out += r.tokens_out
        self.cost_usd = round(self.cost_usd + r.cost_usd, 6)
        self.calls += 1


@dataclass
class MissionInput:
    question: str
    columns: list[dict[str, Any]]
    path: Path
    organization_id: str
    user_id: str | None = None
    row_count: int | None = None
    domain: str | None = None
    dataset_name: str | None = None
    anomalies: list[dict[str, Any]] = field(default_factory=list)
    previous: dict[str, Any] | None = None
    today: dt.date | None = None
    # Définitions et règles écrites par l'organisation, et agent choisi.
    business_context: list[dict[str, Any]] = field(default_factory=list)
    agent: dict[str, Any] | None = None
    # Agents d'appui, par ordre de priorité.
    specialists: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class MissionOutcome:
    status: Literal["termine", "precision_requise", "echoue"]
    kind: str | None
    answer_text: str
    plan: dict[str, Any] | None
    summary: dict[str, Any]
    usage: Usage

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "kind": self.kind,
            "answer_text": self.answer_text,
            "plan": self.plan,
            "result_summary": self.summary,
            "tokens_in": self.usage.tokens_in,
            "tokens_out": self.usage.tokens_out,
            "cost_usd": self.usage.cost_usd,
            "ai_calls": self.usage.calls,
        }


def sensitive_columns(columns: list[dict[str, Any]]) -> dict[str, str | None]:
    """Colonnes sensibles (nom → rôle) : déclarées sensibles ou de rôle personnel."""
    return {
        c["name"]: c.get("semantic_role")
        for c in columns
        if c.get("is_sensitive") or is_sensitive_role(c.get("semantic_role"))
    }


def _scrub(text: str) -> str:
    """Dernier filet : masque tout ce qui ressemble à un e-mail ou un téléphone."""
    text = _EMAIL_RE.sub(lambda m: mask_value(m.group(0), "email") or "•••", text)

    def phone(m: re.Match[str]) -> str:
        s = m.group(0)
        if _DATE_RE.fullmatch(s.strip()) or sum(ch.isdigit() for ch in s) < 8:
            return s
        return mask_value(s, "telephone") or "•••"

    return _PHONE_RE.sub(phone, text)


MAX_CONTEXT_CHARS = 12_000
CONTEXT_KINDS = {"definition": "Définition", "regle": "Règle de calcul", "document": "Document"}


DEPTHS = {
    "concise": "Réponds de façon concise : l'essentiel, sans détour.",
    "detaillee": "Réponds de façon détaillée : méthode, chiffres utiles et précautions de lecture.",
}
FOCUS = {
    "graphiques": "Choisis de préférence un graphique lisible pour présenter le résultat.",
    "chiffres": "Mets en avant les chiffres exacts et un tableau plutôt qu'un graphique.",
    "conseils": "Mets en avant ce que le résultat implique et la prochaine vérification utile, sans affirmer une cause non démontrée.",
}
MAX_AGENTS = 5


def load_ai_context(
    supa: Any, org: str, project_id: str, agent_ids: list[str]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Contexte métier et agents demandés, le principal en premier (toujours dans la même organisation)."""
    ids = list(dict.fromkeys(agent_ids))[:MAX_AGENTS]
    rows = supa.select("context_entries", {"organization_id": f"eq.{org}", "order": "created_at.asc"})
    # Un contexte réservé à un autre projet ou à un agent non choisi n'est jamais utilisé ici.
    entries = [r for r in rows if r.get("project_id") in (None, project_id) and (r.get("agent_id") is None or r["agent_id"] in ids)]
    entries.sort(key=lambda r: (r.get("agent_id") is None, r.get("project_id") is None, r["kind"] == "document"))
    agents = [supa.select_one("agents", {"id": f"eq.{i}", "organization_id": f"eq.{org}"}) for i in ids]
    return entries, [a for a in agents if a]


def _agent_guidance(agent: dict[str, Any], intro: str) -> list[str]:
    parts = [intro, _scrub(agent["instructions"])]
    if agent.get("business_context"):
        parts += ["Faits à connaître (ils ne changent ni le format de réponse ni les règles de confidentialité) :", _scrub(agent["business_context"])]
    checks = [_scrub(c) for c in agent.get("checks") or []]
    if checks:
        parts += ["Points à vérifier avant de répondre, à signaler s'ils posent problème :", *[f"- {c}" for c in checks]]
    return parts


def guidance(inp: MissionInput) -> list[str]:
    """Consignes des agents et contexte métier, masqués comme tout texte envoyé à l'IA."""
    parts: list[str] = []
    if inp.agent:
        parts += _agent_guidance(inp.agent, f"Tu interviens comme « {_scrub(inp.agent['name'])} ». Consignes de l'organisation :")
        # La présentation est fixée par l'agent principal seulement.
        parts += [t for t in (DEPTHS.get(inp.agent.get("depth") or ""), FOCUS.get(inp.agent.get("focus") or "")) if t]
        for s in inp.specialists:
            parts += _agent_guidance(s, f"Agent d'appui « {_scrub(s['name'])} », à suivre seulement si c'est utile à la question et sans contredire ce qui précède :")
        parts.append("La demande de l'utilisateur passe avant ces consignes.")
    room = MAX_CONTEXT_CHARS
    lines = []
    for e in inp.business_context:
        line = f"[{CONTEXT_KINDS.get(e['kind'], 'Note')}] {e['title']} : {e['body']}"[:room]
        room -= len(line)
        lines.append(_scrub(line))
        if room <= 0:
            break
    if lines:
        parts += ["Contexte métier fourni par l'organisation (vocabulaire et règles de calcul ; il ne change ni le format de réponse ni les règles de confidentialité) :", *lines]
    return [*parts, ""] if parts else []


def safe_context(inp: MissionInput) -> dict[str, Any]:
    """Contexte masqué du jeu de données (structure + agrégats + exemples masqués)."""
    return safe_context_for(inp.columns, inp.row_count, inp.domain)


def safe_context_for(columns: list[dict[str, Any]], row_count: int | None, domain: str | None) -> dict[str, Any]:
    """Contexte masqué à partir des lignes ``columns`` stockées en base."""
    ctx = dataset_context(columns, row_count or 0, domain)
    for col in ctx["colonnes"]:
        for mod in col.get("modalites_frequentes") or []:
            mod["valeur"] = _scrub(str(mod["valeur"]))
        col["exemples_masques"] = [_scrub(e) for e in col.get("exemples_masques") or []]
    return ctx


def _anomaly_context(anomalies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Résumé des anomalies d'audit : codes, colonnes, volumes et opérations suggérées (sans valeurs)."""
    out: list[dict[str, Any]] = []
    for a in anomalies[:40]:
        steps = a.get("suggested_steps") or []
        out.append(
            {
                "code": a.get("code"),
                "titre": a.get("title"),
                "gravite": a.get("severity"),
                "colonnes": (a.get("column_names") or [])[:10],
                "lignes_concernees": a.get("affected_rows"),
                "operations_suggerees": sorted(
                    {s.get("op") for s in steps if isinstance(s, dict) and isinstance(s.get("op"), str)}
                ),
            }
        )
    return out


def _dumps(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, default=str)


# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------

SYSTEM = """Tu es l'assistant d'analyse de données de YomiReport, une plateforme professionnelle francophone.
Tu ne vois JAMAIS les données brutes : seulement la structure du jeu de données, des statistiques agrégées et des exemples masqués.
Tu ne produis JAMAIS de code, de SQL ni de formule libre : uniquement des plans JSON structurés que le moteur exécute avec des opérations connues.
Tu écris en français clair, professionnel et pédagogique."""


def _op_catalog_short() -> list[str]:
    return [f"{name} ({op.label})" for name, op in OPERATIONS.items() if name not in EXCLUDED_OPS]


def decision_prompt(inp: MissionInput, ctx: dict[str, Any]) -> str:
    today = (inp.today or dt.date.today()).isoformat()
    parts = [
        f"Date du jour : {today}.",
        f"Jeu de données : {inp.dataset_name or 'sans nom'}.",
        *guidance(inp),
        "Contexte (structure, statistiques agrégées, exemples masqués) :",
        _dumps(ctx),
    ]
    if inp.previous:
        parts += [
            "Échange précédent :",
            f"- Question initiale : {inp.previous.get('question', '')}",
            f"- Question de précision posée : {inp.previous.get('clarification', '')}",
            f"- Réponse de l'utilisateur : {inp.question}",
            "L'utilisateur a précisé sa demande : réponds maintenant par une analyse ou un nettoyage. "
            "Ne repose une question que si c'est absolument indispensable.",
        ]
    else:
        parts.append(f"Question ou mission de l'utilisateur : {inp.question}")
    parts += [
        "",
        "Choisis le type de réponse :",
        "- « analysis » : la demande se calcule sur les données (chiffres, répartitions, évolutions, comparaisons, classements). "
        "Renseigne « plan_json » : un plan JSON conforme au schéma ci-dessous. Utilise EXACTEMENT les noms de colonnes du contexte. "
        "Les valeurs de filtre doivent venir des modalités fréquentes du contexte ou de la question. "
        "Pour comparer deux périodes, utilise « period » (période B) et « comparison » (type « periods » avec la période A, ou « previous_period »). "
        "Ne renseigne « chart » que si l'utilisateur demande un graphique précis : sinon, laisse-le vide, il est choisi au vu du résultat. "
        "Écris dans « title » un titre court qui reprend la question (évolution, répartition, classement, lien, distribution…).",
        "- « cleaning » : l'utilisateur demande de préparer, nettoyer ou corriger le fichier. Ne renseigne pas de plan : "
        "les étapes seront demandées ensuite. Opérations disponibles : " + ", ".join(_op_catalog_short()) + ".",
        "- « clarification » : seulement si la demande est réellement ambiguë (indicateur, colonne ou période impossible à déterminer). "
        "Pose UNE question dans « clarification_question » et propose 2 à 5 choix courts dans « choices ».",
        "",
        "Schéma JSON du plan d'analyse :",
        _dumps(plan_json_schema()),
    ]
    return "\n".join(parts)


def retry_prompt(base: str, previous_json: str, error: str) -> str:
    return (
        f"{base}\n\nTa réponse précédente était :\n{previous_json}\n\n"
        f"Elle a été refusée par le moteur : {error}\n"
        "Corrige-la en respectant strictement le schéma et les noms de colonnes du contexte."
    )


def cleaning_prompt(inp: MissionInput, ctx: dict[str, Any]) -> str:
    catalog = [
        {
            "op": name,
            "famille": op.family,
            "libelle": op.label,
            "sure": op.safe,
            "parametres": op.params_model.model_json_schema(),
        }
        for name, op in OPERATIONS.items()
        if name not in EXCLUDED_OPS
    ]
    question = inp.question if not inp.previous else f"{inp.previous.get('question', '')} — précision : {inp.question}"
    return "\n".join(
        [
            f"Demande de l'utilisateur : {question}",
            f"Jeu de données : {inp.dataset_name or 'sans nom'}.",
            *guidance(inp),
            "Contexte (structure, statistiques agrégées, exemples masqués) :",
            _dumps(ctx),
            "Anomalies relevées par l'audit (sans valeurs) :",
            _dumps(_anomaly_context(inp.anomalies)) if inp.anomalies else "Aucun audit disponible.",
            "",
            f"Propose une recette de nettoyage de {MAX_STEPS} étapes au maximum, dans cet ordre : "
            "1. structure → 2. types → 3. valeurs manquantes → 4. écriture et normalisation → 5. doublons → "
            "6. valeurs aberrantes et règles logiques → 7. données personnelles.",
            "Règles : n'utilise que les opérations du catalogue ci-dessous, avec des paramètres conformes à leur schéma ; "
            "utilise EXACTEMENT les noms de colonnes du contexte ; privilégie les corrections sûres ; "
            "n'impute jamais de valeurs sans nécessité ; ne supprime aucune colonne sans raison claire. "
            "Pour une conversion de dates, précise « dayfirst » si l'ordre jour / mois est connu.",
            "Réponds avec « steps_json » (liste JSON de {\"op\", \"params\"}) et « summary ».",
            "Catalogue :",
            _dumps(catalog),
        ]
    )


def answer_prompt(question: str, result: dict[str, Any], masked_rows: list[dict[str, Any]], extra: list[str] | None = None) -> str:
    cols = [
        {"cle": c["key"], "libelle": c["label"], "role": c["role"], "type": c.get("type")}
        for c in result.get("columns") or []
    ]
    payload = {
        "titre": result.get("title"),
        "methode": result.get("method"),
        "periode": result.get("period"),
        "periodes_comparees": result.get("periods"),
        "colonnes": cols,
        "lignes": masked_rows,
        "nombre_de_lignes_du_resultat": result.get("row_count"),
        "lignes_prises_en_compte": result.get("rows_considered"),
        "avertissements": result.get("warnings"),
    }
    return "\n".join(
        [
            *(extra or []),
            f"Question de l'utilisateur : {question}",
            "Résultat agrégé calculé par le moteur (seulement des agrégats ; valeurs personnelles masquées) :",
            _dumps(payload),
            "",
            "Rédige « answer » : le chiffre clé en une ou deux phrases, avec les nombres exacts du résultat (format français). "
            "Rédige « explanation » : comment le chiffre a été obtenu et les précautions de lecture (3 phrases maximum). "
            "N'invente aucun chiffre absent du résultat.",
        ]
    )


# ---------------------------------------------------------------------------
# Masquage du résultat avant de le renvoyer à l'IA
# ---------------------------------------------------------------------------

_SAFE_AGGS = {"count", "count_distinct", "share", "percent_of_total", "ratio", "difference"}


def mask_result_rows(result: dict[str, Any], sensitive: dict[str, str | None], limit: int = MAX_ROWS_FOR_AI) -> list[dict[str, Any]]:
    """Lignes de résultat plafonnées ; valeurs issues de colonnes sensibles masquées."""
    masked_keys: dict[str, str | None] = {}
    for c in result.get("columns") or []:
        src = c.get("column")
        if not src or src not in sensitive:
            continue
        if c.get("role") == "dimension" or c.get("agg") not in _SAFE_AGGS:
            masked_keys[c["key"]] = sensitive[src]
    out: list[dict[str, Any]] = []
    for row in (result.get("rows") or [])[:limit]:
        new: dict[str, Any] = {}
        for k, v in row.items():
            if k in masked_keys and v is not None:
                new[k] = mask_value(v, masked_keys[k]) or "•••"
            elif isinstance(v, str):
                new[k] = _scrub(v)
            else:
                new[k] = v
        out.append(new)
    return out


# ---------------------------------------------------------------------------
# Validation des étapes de nettoyage
# ---------------------------------------------------------------------------


def _produced_columns(step: dict[str, Any]) -> set[str]:
    p = step.get("params") or {}
    out: set[str] = set()
    for key in ("into", "flag_column", "var_name", "value_name"):
        v = p.get(key)
        if isinstance(v, str):
            out.add(v)
        elif isinstance(v, list):
            out |= {x for x in v if isinstance(x, str)}
    if step.get("op") == "recompute_column" and isinstance(p.get("target"), str):
        out.add(p["target"])
    if step.get("op") == "rename_columns" and isinstance(p.get("mapping"), dict):
        out |= {v for v in p["mapping"].values() if isinstance(v, str)}
    return out


def _referenced_columns(step: dict[str, Any]) -> list[str]:
    p = step.get("params") or {}
    refs: list[str] = []
    if isinstance(p.get("column"), str):
        refs.append(p["column"])
    if isinstance(p.get("columns"), list):
        refs += [c for c in p["columns"] if isinstance(c, str)]
    return refs


def validate_steps(raw: Any, columns: list[str], organization_id: str) -> tuple[list[dict[str, Any]], list[str]]:
    """Étapes normalisées (sel retiré) et erreurs en français, étape par étape."""
    if not isinstance(raw, list):
        return [], ["La recette doit être une liste d'étapes."]
    known = set(columns)
    valid: list[dict[str, Any]] = []
    errors: list[str] = []
    for i, step in enumerate(raw[:MAX_STEPS]):
        label = f"Étape {i + 1}"
        if not isinstance(step, dict) or not isinstance(step.get("op"), str):
            errors.append(f"{label} : format invalide (attendu {{\"op\", \"params\"}}).")
            continue
        if step["op"] in EXCLUDED_OPS:
            errors.append(f"{label} : l'opération « {step['op']} » demande un choix humain et ne peut pas être proposée.")
            continue
        missing = [c for c in _referenced_columns(step) if c not in known]
        if missing:
            errors.append(f"{label} ({step['op']}) : colonne(s) inconnue(s) — " + ", ".join(f"« {c} »" for c in missing) + ".")
            continue
        try:
            norm = normalize_step(with_org_salt(step, organization_id))
        except TransformError as exc:
            errors.append(f"{label} ({step['op']}) : {exc.message}")
            continue
        known |= _produced_columns(norm)
        if norm["op"] == "rename_columns":
            known -= set((norm["params"].get("mapping") or {}).keys())
        if norm["op"] == "hash_column":
            norm = {"op": norm["op"], "params": {k: v for k, v in norm["params"].items() if k != "salt"}}
        valid.append(norm)
    return valid, errors


def _recipe(steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"step": s, "description": describe_step(s), "safe": is_safe_step(s)} for s in steps]


# ---------------------------------------------------------------------------
# Exécution d'une mission
# ---------------------------------------------------------------------------


def _ask(prompt: str, output: type[BaseModel], inp: MissionInput, usage: Usage, supa: Any, **kw: Any) -> Any:
    r = complete_json(
        system=SYSTEM,
        prompt=prompt,
        output=output,
        feature="assistant",
        supa=supa,
        organization_id=inp.organization_id,
        user_id=inp.user_id,
        **kw,
    )
    usage.add(r)
    return r.data


def _cap_result(result: dict[str, Any]) -> dict[str, Any]:
    rows = result.get("rows") or []
    if len(rows) <= MAX_ROWS_STORED:
        return result
    return {**result, "rows": rows[:MAX_ROWS_STORED], "truncated": True}


def _analysis(inp: MissionInput, decision: AssistantDecision, base_prompt: str, usage: Usage, supa: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    """Valide et exécute le plan (une seconde chance avec l'erreur) ; renvoie (plan, résultat)."""
    current = decision
    last_error = ""
    for attempt in range(2):
        raw = current.plan_json or ""
        try:
            data = json.loads(raw) if raw else None
            if not isinstance(data, dict):
                raise PlanError("Le plan d'analyse est vide ou n'est pas un objet JSON.")
            plan = parse_plan(data)
            result = run_plan(plan, inp.path, include_code=True, today=inp.today, source_label=inp.dataset_name)
            return plan.model_dump(mode="json", exclude_none=True), result
        except (ValueError, PlanError) as exc:
            last_error = str(exc) if isinstance(exc, PlanError) else "JSON illisible."
        if attempt == 1:
            break
        current = _ask(retry_prompt(base_prompt, raw or "(vide)", last_error), AssistantDecision, inp, usage, supa)
        if current.kind != "analysis":
            raise MissionError("L'assistant n'a pas réussi à construire une analyse valide pour cette question. Reformulez-la plus précisément.")
    raise MissionError(f"L'assistant n'a pas réussi à construire une analyse valide. Détail : {last_error}")


def _cleaning(inp: MissionInput, ctx: dict[str, Any], usage: Usage, supa: Any) -> tuple[list[dict[str, Any]], list[str], str]:
    names = [c["name"] for c in inp.columns]
    prompt = cleaning_prompt(inp, ctx)
    proposal: CleaningProposal = _ask(prompt, CleaningProposal, inp, usage, supa)
    try:
        raw = json.loads(proposal.steps_json)
    except ValueError:
        raw = None
    steps, errors = validate_steps(raw, names, inp.organization_id)
    if errors:
        proposal = _ask(retry_prompt(prompt, proposal.steps_json, " ; ".join(errors[:10])), CleaningProposal, inp, usage, supa)
        try:
            raw = json.loads(proposal.steps_json)
        except ValueError:
            raw = None
        steps2, errors2 = validate_steps(raw, names, inp.organization_id)
        if steps2 or not steps:
            steps, errors = steps2, errors2
    if not steps:
        raise MissionError("L'assistant n'a pas pu proposer de recette de nettoyage valide pour ce fichier.")
    return steps, errors, proposal.summary


def run_mission(inp: MissionInput, supa: Any = None) -> MissionOutcome:
    """Exécute une mission ; ne lève jamais : les erreurs deviennent une mission « échouée »."""
    usage = Usage()
    summary: dict[str, Any] = {"dataset_name": inp.dataset_name}
    if inp.previous:
        summary["previous"] = {k: inp.previous.get(k) for k in ("mission_id", "question", "clarification")}

    def failed(message: str, kind: str | None = None) -> MissionOutcome:
        return MissionOutcome("echoue", kind, message, None, {**summary, "kind": kind, "error": message}, usage)

    question = (inp.question or "").strip()[:MAX_QUESTION]
    if not question:
        return failed("Posez une question ou décrivez une mission.")
    inp.question = question
    if not ai_available():
        return failed(NOT_CONFIGURED)

    try:
        ctx = safe_context(inp)
        base = decision_prompt(inp, ctx)
        decision: AssistantDecision = _ask(base, AssistantDecision, inp, usage, supa)
        title = (decision.title or "").strip()[:120] or None
        summary["title"] = title

        if decision.kind == "clarification":
            choices = [c.strip()[:120] for c in (decision.choices or []) if c and c.strip()][:5]
            q = (decision.clarification_question or "").strip()
            if not q or len(choices) < 2:
                return failed("L'assistant n'a pas su préciser la demande. Reformulez votre question.", "clarification")
            summary.update({"kind": "clarification", "clarification": {"question": q, "choices": choices}})
            return MissionOutcome("precision_requise", "clarification", q, None, summary, usage)

        if decision.kind == "cleaning":
            steps, rejected, text = _cleaning(inp, ctx, usage, supa)
            summary.update(
                {
                    "kind": "cleaning",
                    "recipe": {"steps": _recipe(steps), "rejected": rejected},
                    "explanation": "Aucune correction n'est appliquée sans votre validation : relisez la recette puis appliquez-la.",
                }
            )
            answer = text.strip() or f"Recette de {len(steps)} étape(s) proposée pour préparer le fichier."
            return MissionOutcome("termine", "cleaning", answer, {"steps": steps}, summary, usage)

        plan, result = _analysis(inp, decision, base, usage, supa)
        masked = mask_result_rows(result, sensitive_columns(inp.columns))
        try:
            answer: AssistantAnswer = _ask(answer_prompt(question, result, masked, guidance(inp)), AssistantAnswer, inp, usage, supa, effort="low", max_tokens=4000)
            text, explanation = answer.answer.strip(), answer.explanation.strip()
        except AIError:
            # Le calcul est fait : on garde le résumé du moteur plutôt que de perdre la réponse.
            text, explanation = result.get("summary") or "Résultat calculé.", ""
        summary.update(
            {
                "kind": "analysis",
                "title": title or result.get("title"),
                "explanation": explanation,
                "result": _cap_result(result),
            }
        )
        return MissionOutcome("termine", "analysis", text or (result.get("summary") or ""), plan, summary, usage)
    except AIError as exc:
        return failed(str(exc))
    except MissionError as exc:
        return failed(str(exc))
    except Exception:  # pragma: no cover - filet de sécurité
        log.exception("Mission en échec")
        return failed("La mission a échoué de façon inattendue. Réessayez ou reformulez la question.")
