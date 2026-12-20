# ruff: noqa: E501
"""Contexte envoyé à l'IA : structure, statistiques agrégées, exemples masqués. Jamais de lignes brutes."""

from __future__ import annotations

from typing import Any

from app.privacy.masking import is_sensitive_role, mask_value

MAX_EXAMPLES = 3


def mask_examples(values: list[Any], role: str | None, sensitive: bool) -> list[str]:
    """Exemples courts ; masqués dès que la colonne est sensible ou de rôle personnel."""
    out: list[str] = []
    for v in values[:MAX_EXAMPLES]:
        if v is None:
            continue
        s = str(v)[:60]
        if sensitive or is_sensitive_role(role):
            masked = mask_value(s, role)
            out.append(masked if masked is not None else "•••")
        else:
            out.append(s)
    return out


def dataset_context(columns: list[dict[str, Any]], row_count: int, domain: str | None = None) -> dict[str, Any]:
    """Construit le contexte à partir des lignes ``columns`` (profil déjà agrégé).

    ``columns`` : [{name, detected_type, semantic_role, is_sensitive, profile}] tels que stockés en base.
    """
    cols = []
    for c in columns:
        prof = c.get("profile") or {}
        role = c.get("semantic_role")
        sensitive = bool(c.get("is_sensitive")) or is_sensitive_role(role)
        entry: dict[str, Any] = {
            "nom": c["name"],
            "type": c.get("detected_type"),
            "role": role,
            "sensible": sensitive,
            "taux_manquants": round(float(prof.get("missing_rate") or 0), 3),
            "valeurs_distinctes": prof.get("distinct_count"),
        }
        stats = prof.get("numeric_stats")
        if stats and not sensitive:
            entry["statistiques"] = {k: stats.get(k) for k in ("min", "max", "mean", "median")}
        top = prof.get("top_values") or []
        if top and not sensitive:
            # Catégories fréquentes (agrégées) — uniquement pour les colonnes non sensibles
            # et peu cardinales (pas d'identifiants).
            distinct = prof.get("distinct_count") or 0
            if distinct and distinct <= 50:
                entry["modalites_frequentes"] = [{"valeur": str(t.get("value"))[:40], "effectif": t.get("count")} for t in top[:10]]
        entry["exemples_masques"] = mask_examples(prof.get("examples") or [], role, sensitive)
        cols.append(entry)
    return {"nombre_de_lignes": row_count, "domaine": domain, "colonnes": cols}
