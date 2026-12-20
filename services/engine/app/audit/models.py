"""Modèles de l'audit : anomalie, contexte, score, résultat."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any

import pandas as pd
from pydantic import BaseModel, Field

from app.io.models import RawMeta

SEVERITIES = ("bloquante", "importante", "mineure")

FAMILIES: dict[str, str] = {
    "STR": "structure",
    "TYP": "types",
    "MAN": "manquants",
    "DOU": "doublons",
    "INC": "incoherences",
    "ABE": "aberrantes",
    "FMT": "formats",
    "LOG": "logique",
    "REL": "relations",
    "UNI": "unites",
    "PER": "personnelles",
}

FAMILY_LABELS: dict[str, str] = {
    "structure": "Structure",
    "types": "Types de données",
    "manquants": "Valeurs manquantes",
    "doublons": "Doublons",
    "incoherences": "Incohérences d'écriture",
    "aberrantes": "Valeurs aberrantes",
    "formats": "Formats invalides",
    "logique": "Règles logiques",
    "relations": "Liens entre tables",
    "unites": "Unités et monnaies",
    "personnelles": "Données personnelles et sensibles",
}


class Anomaly(BaseModel):
    """Une anomalie détectée (correspond à la table ``anomalies``)."""

    code: str = Field(pattern=r"^[A-Z]{3}-[0-9]{2}$")
    family: str
    title: str
    severity: str = Field(pattern=r"^(bloquante|importante|mineure)$")
    column_names: list[str] = Field(default_factory=list)
    affected_rows: int = 0
    affected_pct: float = 0.0
    row_indices: list[int] = Field(default_factory=list)
    examples: list[dict[str, Any]] = Field(default_factory=list)
    explanation: str
    suggested_steps: list[dict[str, Any]] = Field(default_factory=list)
    safe: bool = False
    details: dict[str, Any] = Field(default_factory=dict)


class QualityScore(BaseModel):
    """Score de qualité sur 100 (section 5.5)."""

    total: float
    dimensions: dict[str, float]
    weights: dict[str, float]
    columns: dict[str, float]


class AuditResult(BaseModel):
    anomalies: list[Anomaly]
    score: QualityScore
    sampled: bool = False
    sampling_note: str | None = None
    roles: dict[str, str]
    row_count: int
    column_count: int
    duration_ms: int
    failed_checks: list[str] = Field(
        default_factory=list, description="Contrôles en erreur (à surveiller)"
    )


@dataclass
class AuditContext:
    """Paramètres de l'audit.

    - ``raw_meta`` : métadonnées de lecture (``RawTable.meta``) pour les contrôles STR ;
    - ``related_tables`` : autres jeux du projet ``{nom: (DataFrame, rôles)}``
      pour les contrôles REL ;
    - ``custom_rules`` : règles personnalisées (LOG-06) ;
    - ``sample_threshold`` : au-delà, les contrôles coûteux travaillent sur un échantillon.
    """

    raw_meta: RawMeta | dict | None = None
    related_tables: dict[str, tuple[pd.DataFrame, dict[str, str]]] = field(default_factory=dict)
    custom_rules: list[dict[str, Any]] = field(default_factory=list)
    default_phone_region: str = "GN"
    reference_date: date = field(default_factory=date.today)
    sample_threshold: int = 100_000
    random_seed: int = 42

    def meta(self) -> RawMeta | None:
        if self.raw_meta is None:
            return None
        if isinstance(self.raw_meta, RawMeta):
            return self.raw_meta
        return RawMeta.model_validate(self.raw_meta)
