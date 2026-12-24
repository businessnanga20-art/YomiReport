"""Point d'entrée de l'audit exhaustif : ``run_audit``."""

from __future__ import annotations

import logging
from collections.abc import Callable
from time import perf_counter

import pandas as pd

from app.audit.checks import FAMILY_STEPS, REGISTRY
from app.audit.models import SEVERITIES, Anomaly, AuditContext, AuditResult
from app.audit.score import compute_score
from app.audit.table import AuditTable
from app.privacy import is_sensitive_role, mask_value
from app.profiling.roles import guess_roles_from_columns
from app.profiling.values import format_count

logger = logging.getLogger(__name__)

ProgressFn = Callable[[int, str], None]
_SEVERITY_RANK = {s: i for i, s in enumerate(SEVERITIES)}
_CODE_RANK = {code: i for i, (code, _) in enumerate(REGISTRY)}


def _sensitive_columns(t: AuditTable, anomalies: list[Anomaly]) -> dict[str, str | None]:
    """Colonnes dont les exemples doivent être masqués, avec le rôle utilisé pour le masquage."""
    out: dict[str, str | None] = {}
    for name, role in t.roles.items():
        if is_sensitive_role(role):
            out[name] = role
    for a in anomalies:
        if a.code in ("PER-01", "PER-03"):
            for c in a.column_names:
                role = t.roles.get(c)
                out.setdefault(c, role if is_sensitive_role(role) else None)
        elif a.code == "PER-02":
            for c in a.column_names:
                out[c] = "autre"
    return out


def _mask_examples(anomalies: list[Anomaly], sensitive: dict[str, str | None]) -> None:
    for a in anomalies:
        cols = [c for c in a.column_names if c in sensitive]
        if not cols and not any(set(ex.get("values", {})) & set(sensitive) for ex in a.examples):
            continue
        single = cols[0] if len(a.column_names) == 1 and cols else None
        for ex in a.examples:
            values = ex.get("values", {})
            for col in list(values):
                if col in sensitive:
                    values[col] = mask_value(values[col], sensitive[col])
            if single is not None and ex.get("suggestion") is not None:
                ex["suggestion"] = mask_value(str(ex["suggestion"]), sensitive[single])
        a.details["examples_masked"] = True


FLAG_COLUMN = "a_verifier"


def run_audit(
    df: pd.DataFrame,
    roles: dict[str, str] | None = None,
    context: AuditContext | None = None,
    progress: ProgressFn | None = None,
) -> AuditResult:
    """Exécute tout le catalogue 5.3 sur ``df``
    (cellules texte, telles que lues par ``read_table``).

    Les indices de lignes des anomalies sont des positions 0-based dans ``df``.
    """
    started = perf_counter()
    context = context or AuditContext()

    def report(pct: int, label: str) -> None:
        if progress is not None:
            progress(int(max(0, min(100, pct))), label)

    report(1, "Préparation des données…")
    # Colonne de marquage ajoutée par YomiReport : presque vide par nature, ce n'est pas un défaut.
    own = [c for c in df.columns if str(c) == FLAG_COLUMN]
    n_columns = df.shape[1]
    t = AuditTable(df.drop(columns=own) if n_columns > len(own) else df, {}, context)
    report(5, "Profilage des colonnes…")
    for c in t.columns:
        _ = c.detected_type
    report(10, "Détection du rôle des colonnes…")
    guessed = guess_roles_from_columns(t.columns)
    final_roles = {name: (roles or {}).get(name) or guessed.get(name, "autre") for name in guessed}
    t.roles = final_roles

    anomalies: list[Anomaly] = []
    failed: list[str] = []
    current_family = None
    total = len(REGISTRY)
    for i, (code, fn) in enumerate(REGISTRY):
        family = code[:3]
        if family != current_family:
            current_family = family
            report(12 + int(80 * i / total), FAMILY_STEPS[family])
        try:
            anomalies.extend(fn(t))
        except Exception:  # un contrôle défaillant ne doit jamais bloquer tout l'audit
            logger.exception("Échec du contrôle %s", code)
            failed.append(code)
    report(93, "Masquage des exemples sensibles…")
    _mask_examples(anomalies, _sensitive_columns(t, anomalies))
    anomalies.sort(key=lambda a: (_SEVERITY_RANK.get(a.severity, 9), _CODE_RANK.get(a.code, 999)))
    report(96, "Calcul du score de qualité…")
    score = compute_score(anomalies, [c.name for c in t.columns])
    sampled = t.sampled or t.n > context.sample_threshold
    note = None
    if sampled:
        note = (
            f"Le jeu de données compte {format_count(t.n)} lignes : les contrôles les plus coûteux "
            "(quasi-doublons, lignes atypiques) ont été réalisés sur un échantillon de "
            f"{format_count(min(t.n, context.sample_threshold))} lignes ou sur les valeurs les "
            "plus "
            "fréquentes. Les autres contrôles portent sur toutes les lignes."
        )
    result = AuditResult(
        anomalies=anomalies,
        score=score,
        sampled=sampled,
        sampling_note=note,
        roles={**final_roles, **{str(c): "autre" for c in own if str(c) not in final_roles}},
        row_count=t.n,
        column_count=n_columns,
        duration_ms=int((perf_counter() - started) * 1000),
        failed_checks=failed,
    )
    report(100, "Audit terminé")
    return result
