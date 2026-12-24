# ruff: noqa: E501
"""Commentaires du rapport : rédaction par l'IA (résultats agrégés uniquement) ou automatique.

L'IA ne reçoit JAMAIS de lignes de données : seulement les valeurs des indicateurs,
les tableaux agrégés (libellés de groupes masqués pour les colonnes personnelles)
et la synthèse de qualité. Un nettoyage final masque tout ce qui ressemble à une
adresse e-mail ou à un numéro de téléphone.
"""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.analysis.executor import fmt_number
from app.reports.builder import Commentary, ReportDocument

MAX_CONTEXT_ROWS = 8
MAX_LINES = 6

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE_RE = re.compile(r"(?<![\w])\+?\d[\d .\-]{7,}\d(?![\w])")


def _lines(value: Any) -> list[str]:
    if isinstance(value, list):
        items = [str(v) for v in value]
    elif isinstance(value, str):
        items = value.splitlines()
    else:
        return []
    out = []
    for item in items:
        text = item.strip().lstrip("-•*").strip()
        if text:
            out.append(text[:600])
    return out[:12]


def commentary_from_config(raw: Any) -> Commentary | None:
    """Commentaire enregistré dans ``reports.config.commentary`` (relu ou rédigé par l'utilisateur)."""
    if isinstance(raw, str):
        raw = {"summary": raw}
    if not isinstance(raw, dict):
        return None
    summary = str(raw.get("summary") or "").strip()[:4000]
    strengths = _lines(raw.get("strengths"))
    attention = _lines(raw.get("attention"))
    if not (summary or strengths or attention):
        return None
    source = raw.get("source") if raw.get("source") in ("ia", "automatique", "utilisateur") else "utilisateur"
    return Commentary(summary=summary, strengths=strengths, attention=attention, source=source)


# --------------------------------------------------------------------------- automatique


def auto_commentary(doc: ReportDocument) -> Commentary:
    """Synthèse déterministe en français, utilisée quand l'IA n'est pas disponible."""
    parts: list[str] = []
    what = "Ce rapport d'audit" if doc.kind == "audit" else "Ce rapport"
    src = f"u jeu de données « {doc.dataset_name} »" if doc.dataset_name else "e vos données"
    when = f" sur la période {doc.period_label}" if doc.period_label else ""
    parts.append(f"{what} présente l'analyse d{src}{when}.")
    valid = [k for k in doc.kpis if not k.error and k.value is not None]
    if valid:
        parts.append(
            f"{len(valid)} indicateur{'s' if len(valid) > 1 else ''} clé{'s' if len(valid) > 1 else ''} "
            f"{'ont' if len(valid) > 1 else 'a'} été calculé{'s' if len(valid) > 1 else ''}"
            + (f", dont {valid[0].name.lower() if valid[0].name else 'le premier'} : {valid[0].value_text}." if valid else ".")
        )
    analyses = [s for s in doc.sections if not s.error]
    if analyses:
        parts.append(f"{len(analyses)} analyse{'s' if len(analyses) > 1 else ''} détaillée{'s' if len(analyses) > 1 else ''} complète{'nt' if len(analyses) > 1 else ''} ces indicateurs.")
    if doc.quality and doc.quality.score is not None:
        parts.append(f"Le score de qualité des données est de {fmt_number(round(doc.quality.score))} sur 100.")

    strengths: list[str] = []
    attention: list[str] = []
    for k in valid:
        if k.status == "vert":
            strengths.append(f"{k.name} : {k.value_text}, objectif atteint" + (f" (cible {k.target_text})." if k.target_text else "."))
        elif k.status == "rouge":
            attention.append(f"{k.name} : {k.value_text}, nettement en dessous de l'objectif" + (f" (cible {k.target_text})." if k.target_text else "."))
        elif k.status == "orange":
            attention.append(f"{k.name} : {k.value_text}, proche de l'objectif sans l'atteindre" + (f" (cible {k.target_text})." if k.target_text else "."))
        if isinstance(k.pct, (int, float)) and k.status is None:
            if k.pct >= 0.05:
                strengths.append(f"{k.name} en hausse de {fmt_number(k.pct, 'percent')} par rapport à la période précédente ({k.previous_text} → {k.value_text}).")
            elif k.pct <= -0.05:
                attention.append(f"{k.name} en baisse de {fmt_number(-k.pct, 'percent')} par rapport à la période précédente ({k.previous_text} → {k.value_text}).")
    for s in analyses:
        if s.summary and s.summary not in strengths and len(strengths) < MAX_LINES:
            strengths.append(s.summary)
    q = doc.quality
    if q and q.score is not None:
        if q.score >= 85:
            strengths.append(f"Données fiables : score de qualité de {fmt_number(round(q.score))}/100.")
        elif q.score < 70:
            attention.append(f"Qualité des données à améliorer : score de {fmt_number(round(q.score))}/100, les résultats sont à interpréter avec prudence.")
        blocking = q.open_by_severity.get("bloquante", 0)
        if blocking:
            attention.append(f"{blocking} anomalie{'s' if blocking > 1 else ''} bloquante{'s' if blocking > 1 else ''} reste{'nt' if blocking > 1 else ''} à corriger.")
        if q.corrections:
            strengths.append(f"{len(q.corrections)} correction{'s' if len(q.corrections) > 1 else ''} appliquée{'s' if len(q.corrections) > 1 else ''} aux données avant analyse.")
    failed = [k for k in doc.kpis if k.error] + [s for s in doc.sections if s.error]
    if failed:
        attention.append(f"{len(failed)} élément{'s' if len(failed) > 1 else ''} n'{'ont' if len(failed) > 1 else 'a'} pas pu être calculé{'s' if len(failed) > 1 else ''} : vérifiez la structure du fichier.")
    if not attention:
        attention.append("Aucun point d'alerte majeur n'a été détecté dans les résultats.")
    return Commentary(summary=" ".join(parts), strengths=strengths[:MAX_LINES], attention=attention[:MAX_LINES], source="automatique")


# --------------------------------------------------------------------------- IA


def scrub(text: str) -> str:
    """Masque e-mails et numéros de téléphone restants (filet de sécurité)."""
    text = _EMAIL_RE.sub("[e-mail masqué]", text)
    return _PHONE_RE.sub("[numéro masqué]", text)


def ai_context(doc: ReportDocument) -> dict[str, Any]:
    """Contexte agrégé et masqué envoyé à l'IA. Jamais de ligne de données brute."""
    ctx: dict[str, Any] = {
        "type_de_rapport": {"pdf": "rapport d'activité", "excel": "rapport Excel", "audit": "rapport d'audit de qualité"}.get(doc.kind, doc.kind),
        "titre": doc.title,
        "periode": doc.period_label,
        "taille_du_jeu": {"lignes": doc.row_count, "colonnes": doc.column_count},
        "indicateurs": [
            {
                "nom": k.name,
                "valeur": k.value_text,
                "periode_precedente": k.previous_text,
                "evolution": k.pct_text,
                "statut_objectif": k.status,
                "cible": k.target_text,
            }
            for k in doc.kpis
            if not k.error
        ],
        "analyses": [
            {
                "titre": s.title,
                "colonnes": s.headers,
                "lignes_agregees": s.rows[:MAX_CONTEXT_ROWS],
                "nombre_de_groupes": s.total_rows,
            }
            for s in doc.sections
            if not s.error
        ],
    }
    q = doc.quality
    if q:
        ctx["qualite"] = {
            "score_sur_100": round(q.score) if q.score is not None else None,
            "dimensions": {label: (round(v) if v is not None else None) for label, v in q.dimensions},
            "anomalies_par_gravite": q.by_severity,
            "anomalies_restantes_par_gravite": q.open_by_severity,
            "familles": [{"famille": f["label"], "anomalies": f["total"]} for f in q.by_family[:8]],
            "corrections_appliquees": len(q.corrections),
        }
    return json.loads(scrub(json.dumps(ctx, ensure_ascii=False, default=str)))


SYSTEM = (
    "Tu es analyste de données senior pour YomiReport. Tu rédiges, en français professionnel, clair et "
    "pédagogique, le commentaire d'un rapport destiné à un directeur ou à un bailleur de fonds. "
    "Tu t'appuies UNIQUEMENT sur les chiffres fournis (résultats agrégés) : n'invente aucun chiffre, "
    "aucune cause non étayée, aucune donnée personnelle. Cite les chiffres tels qu'ils sont formatés. "
    "Sois factuel et nuancé ; signale quand la qualité des données limite l'interprétation."
)


class CommentaryOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(description="Résumé exécutif : 3 à 6 phrases, tendances principales.")
    strengths: list[str] = Field(default_factory=list, max_length=MAX_LINES, description="Points forts (1 phrase chacun).")
    attention: list[str] = Field(default_factory=list, max_length=MAX_LINES, description="Points d'attention (1 phrase chacun).")


def build_prompt(doc: ReportDocument) -> str:
    return (
        "Voici les résultats agrégés du rapport (JSON). Rédige : un résumé exécutif (tendances), "
        "jusqu'à 5 points forts et jusqu'à 5 points d'attention.\n\n"
        + json.dumps(ai_context(doc), ensure_ascii=False, indent=1)
    )


def draft_commentary(
    doc: ReportDocument,
    *,
    supa: Any = None,
    organization_id: str | None = None,
    user_id: str | None = None,
) -> Commentary:
    """Commentaire rédigé par l'IA si elle est configurée, sinon synthèse automatique."""
    from app.ai.client import AIError, ai_available, complete_json

    if not ai_available():
        return auto_commentary(doc)
    try:
        result = complete_json(
            system=SYSTEM,
            prompt=build_prompt(doc),
            output=CommentaryOut,
            feature="rapport",
            supa=supa,
            organization_id=organization_id,
            user_id=user_id,
            max_tokens=4000,
            effort="low",
        )
    except AIError:
        return auto_commentary(doc)
    out: CommentaryOut = result.data
    return Commentary(
        summary=scrub(out.summary.strip())[:4000],
        strengths=[scrub(s.strip()) for s in out.strengths if s.strip()][:MAX_LINES],
        attention=[scrub(s.strip()) for s in out.attention if s.strip()][:MAX_LINES],
        source="ia",
    )
