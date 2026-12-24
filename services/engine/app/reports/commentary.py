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

from app.analysis.charting import spoken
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


def _plural(n: int) -> str:
    return "s" if n > 1 else ""


def _trend(k: Any) -> str:
    if not isinstance(k.pct, (int, float)) or abs(k.pct) < 0.005:
        return ""
    return f", {'en hausse' if k.pct > 0 else 'en baisse'} de {fmt_number(abs(k.pct), 'percent')} par rapport à la période précédente"


def auto_commentary(doc: ReportDocument) -> Commentary:
    """Résumé rédigé par règles : d'abord le résultat, ensuite sa portée. Sans IA."""
    q = doc.quality
    src = f"« {doc.dataset_name} »" if doc.dataset_name else ""
    size = f" ({fmt_number(doc.row_count)} lignes)" if doc.row_count else ""
    strengths: list[str] = []
    attention: list[str] = []

    if doc.kind == "audit" and q:
        score = f"Le fichier {src}{size} obtient {fmt_number(round(q.score))} sur 100." if q.score is not None else f"Le fichier {src}{size} a été contrôlé."
        verdict = ""
        if q.score is not None:
            verdict = (
                " Il peut servir de base à des décisions." if q.score >= 85
                else " Il est utilisable, à condition de garder ses limites en tête." if q.score >= 70
                else " Il doit être corrigé avant toute décision."
            )
        left = sum(q.open_by_severity.values())
        rest = f" {left} défaut{_plural(left)} sur {q.anomaly_count} reste{'nt' if left > 1 else ''} à traiter." if left else " Tous les défauts relevés ont été traités."
        parts = [score + verdict + rest]
    else:
        valid = [k for k in doc.kpis if not k.error and k.value is not None]
        analyses = [s for s in doc.sections if not s.error and s.summary]
        messages = (doc.brief or {}).get("messages") or []
        parts = [f"{k.name} : {k.value_text}{_trend(k)}." for k in valid[:3]]
        if not parts and messages:
            parts.append(f"{messages[0]['title']}. {messages[0]['text']}")
        elif not parts and analyses:
            parts.append(analyses[0].summary or "")
        when = f", {doc.period_label}" if doc.period_label else ""
        if src:
            tail = f"Ces chiffres sont tirés du fichier {src}{size}{when}"
            if q and q.score is not None:
                tail += f", dont la fiabilité est évaluée à {fmt_number(round(q.score))} sur 100"
            parts.append(tail + ".")
        said = {spoken(k.value) for k in valid[:3]}
        for m in messages:
            # Le chiffre déjà donné dans le résumé n'est pas répété.
            if m["title"] not in parts[0] and not any(v in m["title"] for v in said):
                strengths.append(f"{m['title']}. {m['text']}")
        for k in valid:
            target = f" pour une cible de {k.target_text}" if k.target_text else ""
            if k.status == "vert":
                strengths.append(f"{k.name} : objectif atteint, avec {k.value_text}{target}.")
            elif k.status == "rouge":
                attention.append(f"{k.name} : {k.value_text}{target}. L'objectif est loin d'être atteint.")
            elif k.status == "orange":
                attention.append(f"{k.name} : {k.value_text}{target}. L'objectif est proche, mais pas atteint.")
            elif isinstance(k.pct, (int, float)) and abs(k.pct) >= 0.05:
                (strengths if k.pct > 0 else attention).append(f"{k.name} : {k.previous_text} sur la période précédente, {k.value_text} aujourd'hui.")
        # Une analyse n'est reprise ici que s'il manque des faits marquants : elle est déjà lue plus loin.
        for s in analyses:
            if len(strengths) < 3 and s.summary:
                strengths.append(f"{s.title} : {s.summary[0].lower() + s.summary[1:]}")

    if q and q.score is not None:
        if q.score >= 85 and doc.kind == "audit":
            strengths.append("Les contrôles essentiels sont passés : complétude, cohérence et unicité des lignes.")
        elif q.score < 70 and doc.kind != "audit":
            attention.append(f"La fiabilité des données est de {fmt_number(round(q.score))} sur 100 : ces résultats donnent une direction, pas une certitude.")
        blocking = q.open_by_severity.get("bloquante", 0)
        if blocking:
            attention.append(f"{blocking} anomalie{_plural(blocking)} grave{_plural(blocking)} reste{'nt' if blocking > 1 else ''} à corriger dans le fichier. Tant que ce n'est pas fait, les totaux peuvent être faussés.")
        if doc.kind == "audit" and q.corrections:
            n = len(q.corrections)
            strengths.append(f"{n} correction{_plural(n)} {'ont' if n > 1 else 'a'} déjà été appliquée{_plural(n)}. Le fichier d'origine reste disponible.")
        if doc.kind == "audit":
            attention += [f"{r['title']}{' dans ' + r['columns'] if r['columns'] else ''} : {fmt_number(r['rows'])} ligne{_plural(r['rows'])}." for r in q.remaining[:3] if r["severity"] != "bloquante"]
    failed = len([k for k in doc.kpis if k.error] + [s for s in doc.sections if s.error])
    if failed:
        attention.append(f"{failed} élément{_plural(failed)} du rapport n'{'ont' if failed > 1 else 'a'} pas pu être calculé{_plural(failed)}. Une colonne a sans doute été renommée ou supprimée.")
    return Commentary(summary=" ".join(p for p in parts if p), strengths=strengths[:MAX_LINES], attention=attention[:MAX_LINES], source="automatique")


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
    "Écris comme un bon directeur financier parle à son PDG : phrases courtes, le résultat d'abord, puis ce qu'il implique. "
    "Bannis les formules creuses (« il est important de noter », « dans un monde où », « en conclusion », « force est de constater »), "
    "les superlatifs, les listes de trois adjectifs et les tirets longs. Ne décris pas le rapport : dis ce qu'il montre. "
    "Signale quand la qualité des données limite l'interprétation."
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
