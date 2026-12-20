"""Score de qualité sur 100 (section 5.5).

Six dimensions pondérées :

| Dimension      | Poids | Familles prises en compte                           |
|----------------|-------|-----------------------------------------------------|
| completude     | 0,20  | MAN-01, MAN-02, MAN-04, MAN-05, MAN-06, STR-05       |
| validite       | 0,20  | TYP-*, FMT-*, UNI-01, UNI-02                        |
| unicite        | 0,15  | DOU-*                                               |
| coherence      | 0,15  | INC-*, LOG-*, REL-*                                 |
| exactitude     | 0,15  | ABE-*, UNI-03, MAN-03 (exactitude plausible)        |
| conformite     | 0,15  | STR-* (conformité structurelle, hors STR-05)        |

Les anomalies PER (données personnelles) ne pénalisent pas la qualité : elles
relèvent de la conformité RGPD, signalée à part.

Calcul :
- impact d'une anomalie = poids de gravité (bloquante 1,0 ; importante 0,6 ; mineure 0,25)
  × racine carrée de la part des lignes touchées
  (une anomalie de colonne sans lignes compte pour 1) ;
- score d'une colonne pour une dimension = 100 × (1 − min(1, Σ impacts)) ;
- score d'une dimension = 0,5 × moyenne des colonnes + 0,5 × pire colonne
  (une colonne inutilisable doit se voir dans la note) ;
- anomalies sans colonne (lignes vides, doublons de lignes) : pénalité directe
  = 100 × Σ impacts sur la dimension ;
- conformité structurelle : 100 − Σ pénalités (bloquante 25, importante 10, mineure 3) ;
- score global = moyenne pondérée des dimensions ; score par colonne = 100 × (1 − min(1, Σ impacts
  de toutes ses anomalies hors PER)).
"""

from __future__ import annotations

from collections import defaultdict

from app.audit.models import Anomaly, QualityScore

WEIGHTS: dict[str, float] = {
    "completude": 0.20,
    "validite": 0.20,
    "unicite": 0.15,
    "coherence": 0.15,
    "exactitude": 0.15,
    "conformite": 0.15,
}
SEVERITY_WEIGHT = {"bloquante": 1.0, "importante": 0.6, "mineure": 0.25}
STRUCTURE_PENALTY = {"bloquante": 25.0, "importante": 10.0, "mineure": 3.0}


def dimension_of(code: str) -> str | None:
    family = code[:3]
    if code == "STR-05":
        return "completude"
    if code == "MAN-03":
        return "exactitude"
    if family == "MAN":
        return "completude"
    if family in ("TYP", "FMT") or code in ("UNI-01", "UNI-02"):
        return "validite"
    if family == "DOU":
        return "unicite"
    if family in ("INC", "LOG", "REL"):
        return "coherence"
    if family == "ABE" or code == "UNI-03":
        return "exactitude"
    if family == "STR":
        return "conformite"
    return None


def _impact(a: Anomaly) -> float:
    share = a.affected_pct / 100.0 if a.affected_rows else 1.0
    # racine carrée : quelques pourcents de lignes touchées doivent déjà se voir dans la note
    return SEVERITY_WEIGHT.get(a.severity, 0.25) * min(1.0, share) ** 0.5


def compute_score(anomalies: list[Anomaly], columns: list[str]) -> QualityScore:
    per_col: dict[str, dict[str, float]] = {c: defaultdict(float) for c in columns}
    table_level: dict[str, float] = defaultdict(float)
    structure_penalty = 0.0
    col_total: dict[str, float] = defaultdict(float)
    for a in anomalies:
        dim = dimension_of(a.code)
        if dim is None:
            continue
        impact = _impact(a)
        if dim == "conformite":
            structure_penalty += STRUCTURE_PENALTY.get(a.severity, 3.0)
            for c in a.column_names:
                if c in per_col:
                    col_total[c] += impact
            continue
        cols = [c for c in a.column_names if c in per_col]
        if not cols:
            table_level[dim] += impact
            continue
        for c in cols:
            per_col[c][dim] += impact
            col_total[c] += impact
    dims: dict[str, float] = {}
    for dim in WEIGHTS:
        if dim == "conformite":
            dims[dim] = max(0.0, 100.0 - structure_penalty)
            continue
        if columns:
            scores = [100.0 * (1.0 - min(1.0, per_col[c][dim])) for c in columns]
            value = 0.5 * (sum(scores) / len(scores)) + 0.5 * min(scores)
        else:
            value = 100.0
        value -= 100.0 * table_level[dim]
        dims[dim] = max(0.0, min(100.0, value))
    total = sum(WEIGHTS[d] * dims[d] for d in WEIGHTS)
    col_scores = {c: round(100.0 * (1.0 - min(1.0, col_total[c])), 1) for c in columns}
    return QualityScore(
        total=round(total, 1),
        dimensions={k: round(v, 1) for k, v in dims.items()},
        weights=WEIGHTS,
        columns=col_scores,
    )
