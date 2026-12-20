"""Profilage des colonnes (étape 1 de l'audit)."""

from __future__ import annotations

import re

import numpy as np
import pandas as pd
from pydantic import BaseModel, Field

from app.privacy import is_sensitive_role
from app.profiling.column import ColumnData
from app.profiling.roles import guess_role
from app.profiling.values import normalize_name

_SENSITIVE_NAME = re.compile(
    r"(?:^|\s)(?:nom|prenom|prenoms|name|telephone|tel|phone|email|mail|courriel|adresse|cni|"
    r"passeport|nin|identite|carte d identite|naissance|vih|hiv|sante|maladie|religion|ethnie|"
    r"ethnique|handicap|diagnostic|enceinte|grossesse|serologie|beneficiaire)(?:\s|$)"
)


class ValueCount(BaseModel):
    value: str
    count: int


class NumericStats(BaseModel):
    min: float
    max: float
    mean: float
    median: float
    std: float
    q1: float
    q3: float


class Histogram(BaseModel):
    bins: list[float] = Field(description="Bornes des classes (n + 1 valeurs)")
    counts: list[int]


class ColumnProfile(BaseModel):
    name: str
    position: int
    detected_type: str
    row_count: int
    missing_count: int
    missing_rate: float = Field(
        description="Taux de manquants (vrais vides + faux vides), entre 0 et 1"
    )
    empty_count: int
    fake_empty_count: int
    distinct_count: int
    top_values: list[ValueCount]
    numeric_stats: NumericStats | None = None
    histogram: Histogram | None = None
    examples: list[str]
    is_sensitive: bool = False


def numeric_stats(values: np.ndarray) -> NumericStats | None:
    vals = values[~np.isnan(values)]
    if len(vals) == 0:
        return None
    q1, med, q3 = np.percentile(vals, [25, 50, 75])
    return NumericStats(
        min=float(vals.min()),
        max=float(vals.max()),
        mean=float(vals.mean()),
        median=float(med),
        std=float(vals.std(ddof=1)) if len(vals) > 1 else 0.0,
        q1=float(q1),
        q3=float(q3),
    )


def histogram(values: np.ndarray, max_bins: int = 20) -> Histogram | None:
    vals = values[~np.isnan(values)]
    if len(vals) == 0:
        return None
    n_bins = int(min(max_bins, max(1, np.ceil(np.sqrt(len(vals))))))
    lo, hi = float(vals.min()), float(vals.max())
    if lo == hi:
        return Histogram(bins=[lo, hi], counts=[int(len(vals))])
    counts, edges = np.histogram(vals, bins=n_bins, range=(lo, hi))
    return Histogram(bins=[float(e) for e in edges], counts=[int(c) for c in counts])


def profile_column(c: ColumnData, role: str | None = None) -> ColumnProfile:
    order = np.argsort(-c.counts, kind="stable")
    top = [ValueCount(value=c.uniques[i], count=int(c.counts[i])) for i in order if c.u_valid[i]][
        :10
    ]
    examples = [c.uniques[i] for i in np.nonzero(c.u_valid)[0][:5]]
    dtype = c.detected_type
    stats = hist = None
    if dtype in ("entier", "decimal") or (dtype == "mixte" and c.numeric_share >= 0.5):
        stats = numeric_stats(c.numbers)
        hist = histogram(c.numbers)
    null_count = int(c.null_mask.sum())
    fake_count = int(c.fake_mask.sum())
    missing = null_count + fake_count
    if role is None:
        role = guess_role(c)
    sensitive = is_sensitive_role(role) or bool(_SENSITIVE_NAME.search(normalize_name(c.name)))
    return ColumnProfile(
        name=c.name,
        position=c.position,
        detected_type=dtype,
        row_count=c.n,
        missing_count=missing,
        missing_rate=missing / c.n if c.n else 0.0,
        empty_count=null_count,
        fake_empty_count=fake_count,
        distinct_count=c.distinct_count,
        top_values=top,
        numeric_stats=stats,
        histogram=hist,
        examples=examples,
        is_sensitive=sensitive,
    )


def build_columns(df: pd.DataFrame) -> list[ColumnData]:
    return [
        ColumnData.from_series(df.iloc[:, i].rename(str(name)), i)
        for i, name in enumerate(df.columns)
    ]


def profile_dataframe(df: pd.DataFrame, roles: dict[str, str] | None = None) -> list[ColumnProfile]:
    """Profil de chaque colonne : type, manquants, valeurs fréquentes, statistiques, histogramme."""
    return profile_columns(build_columns(df), roles)


def profile_columns(
    columns: list[ColumnData], roles: dict[str, str] | None = None
) -> list[ColumnProfile]:
    roles = roles or {}
    return [profile_column(c, roles.get(c.name)) for c in columns]
