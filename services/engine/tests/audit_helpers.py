"""Outils de test : exécuter un contrôle isolé du catalogue sur un petit DataFrame."""

from __future__ import annotations

from typing import Any

import pandas as pd

from app.audit.checks import REGISTRY
from app.audit.models import Anomaly, AuditContext
from app.audit.table import AuditTable
from app.profiling.roles import guess_roles_from_columns

CHECKS = dict(REGISTRY)


def frame(data: dict[str, list[Any]]) -> pd.DataFrame:
    df = pd.DataFrame(data, dtype=object)
    return df.astype(object).where(pd.notna(df), None)


def run_check(
    code: str, data: pd.DataFrame | dict, roles: dict[str, str] | None = None, **context: Any
) -> list[Anomaly]:
    df = data if isinstance(data, pd.DataFrame) else frame(data)
    t = AuditTable(df, {}, AuditContext(**context))
    guessed = guess_roles_from_columns(t.columns)
    guessed.update(roles or {})
    t.roles = guessed
    return [a for a in CHECKS[code](t) if a.code == code]


def rows_of(anomalies: list[Anomaly]) -> set[int]:
    return set().union(*[set(a.row_indices) for a in anomalies]) if anomalies else set()
