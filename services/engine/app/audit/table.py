"""Table auditée : colonnes factorisées, rôles, contexte et fabrique d'anomalies."""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from functools import cached_property
from typing import Any

import numpy as np
import pandas as pd

from app.audit.models import FAMILIES, Anomaly, AuditContext
from app.profiling.column import ColumnData
from app.profiling.profile import build_columns
from app.profiling.values import format_count, normalize_name

MAX_ROW_INDICES = 10_000
MAX_EXAMPLES = 10

DATE_ROLES = frozenset({"date", "date_naissance", "date_embauche", "date_sortie"})
NOT_MEASURE_ROLES = (
    frozenset(
        {
            "identifiant",
            "telephone",
            "latitude",
            "longitude",
            "email",
            "nom_personne",
            "texte_libre",
        }
    )
    | DATE_ROLES
)
CODE_NAME = re.compile(
    r"(?:^|\s)(?:id|identifiant|matricule|code|ref|reference|uuid|cle|n|no|num|numero|"
    r"cp|code postal|postal|zip|nin|cni|sku|facture)(?:\s|$)"
)


class AuditTable:
    def __init__(self, df: pd.DataFrame, roles: dict[str, str], context: AuditContext):
        self.df = df.reset_index(drop=True)
        self.columns: list[ColumnData] = build_columns(self.df)
        self.by_name: dict[str, ColumnData] = {c.name: c for c in self.columns}
        self.roles = {c.name: roles.get(c.name, "autre") for c in self.columns}
        self.context = context
        self.meta = context.meta()
        self.n = len(self.df)
        self.sampled = False
        self.rng = np.random.default_rng(context.random_seed)

    # -- rôles et types ---------------------------------------------------------
    def role(self, name: str) -> str:
        return self.roles.get(name, "autre")

    def with_role(self, *roles: str) -> list[ColumnData]:
        return [c for c in self.columns if self.roles.get(c.name) in roles]

    def name_key(self, c: ColumnData) -> str:
        return normalize_name(c.name)

    def is_date_col(self, c: ColumnData) -> bool:
        return self.role(c.name) in DATE_ROLES or c.date_share >= 0.6

    def is_code_col(self, c: ColumnData) -> bool:
        return self.role(c.name) == "identifiant" or bool(CODE_NAME.search(self.name_key(c)))

    def is_measure(self, c: ColumnData, min_share: float = 0.8) -> bool:
        """Colonne de mesure numérique (montant, quantité, âge…),
        hors codes, dates et téléphones."""
        if self.role(c.name) in NOT_MEASURE_ROLES or c.present_count == 0:
            return False
        if self.is_code_col(c) and self.role(c.name) not in (
            "montant",
            "quantite",
            "prix_unitaire",
            "salaire",
            "age",
            "pourcentage",
        ):
            return False
        if c.date_share >= 0.5:
            return False
        return c.numeric_share >= min_share

    def is_text_col(self, c: ColumnData) -> bool:
        return c.present_count > 0 and c.numeric_share < 0.5 and c.date_share < 0.5

    def measure_values(self, c: ColumnData) -> np.ndarray:
        """Valeurs numériques converties dans l'unité de base (g, l, m) si une unité est écrite."""
        key = ("_measure", c.name)
        cache = self.__dict__.setdefault("_measure_cache", {})
        if key not in cache:
            factors = np.array(
                [
                    p.unit[2]
                    if p is not None
                    and p.unit is not None
                    and p.unit[0] in ("masse", "volume", "longueur")
                    else 1.0
                    for p in c.u_numbers
                ],
                dtype=float,
            )
            cache[key] = c.numbers * c.per_row(factors, fill=1.0)
        return cache[key]

    @cached_property
    def blank_masks(self) -> dict[str, np.ndarray]:
        out = {}
        for c in self.columns:
            u_blank = np.array([s == "" for s in c.stripped], dtype=bool)
            out[c.name] = (c.codes < 0) | c.mask_from_uniques(u_blank)
        return out

    # -- fabrique d'anomalies -------------------------------------------------
    def pct(self, count: int) -> float:
        return round(100.0 * count / self.n, 2) if self.n else 0.0

    def examples(
        self, rows: Sequence[int], columns: Sequence[str], suggestions: dict[int, Any] | None = None
    ) -> list[dict[str, Any]]:
        out = []
        for r in list(rows)[:MAX_EXAMPLES]:
            r = int(r)
            item: dict[str, Any] = {
                "row": r,
                "values": {
                    col: self.by_name[col].value_at(r) for col in columns if col in self.by_name
                },
            }
            if suggestions and r in suggestions:
                item["suggestion"] = to_python(suggestions[r])
            out.append(item)
        return out

    def anomaly(
        self,
        code: str,
        title: str,
        severity: str,
        columns: Iterable[str],
        rows: Iterable[int] | np.ndarray | None,
        explanation: str,
        steps: list[dict[str, Any]] | None = None,
        *,
        safe: bool = False,
        details: dict[str, Any] | None = None,
        examples: list[dict[str, Any]] | None = None,
        suggestions: dict[int, Any] | None = None,
        affected: int | None = None,
    ) -> Anomaly:
        columns = list(columns)
        if rows is None:
            row_arr = np.empty(0, dtype=np.int64)
        else:
            raw = rows if isinstance(rows, np.ndarray) else list(rows)
            row_arr = np.unique(np.asarray(raw, dtype=np.int64))
        count = int(affected if affected is not None else len(row_arr))
        if examples is None:
            examples = self.examples(row_arr[:MAX_EXAMPLES], columns, suggestions)
        return Anomaly(
            code=code,
            family=FAMILIES[code[:3]],
            title=title,
            severity=severity,
            column_names=columns,
            affected_rows=count,
            affected_pct=self.pct(count),
            row_indices=[int(r) for r in row_arr[:MAX_ROW_INDICES]],
            examples=examples,
            explanation=explanation,
            suggested_steps=to_python(steps or []),
            safe=safe,
            details=to_python(details or {}),
        )


def n_lines(count: int, singular: str = "ligne", plural: str = "lignes") -> str:
    return f"{format_count(count)} {singular if count <= 1 else plural}"


def step(op: str, /, **params: Any) -> dict[str, Any]:
    """Étape de correction au format JSON attendu par le moteur de transformations."""
    return {"op": op, "params": to_python(params)}


def to_python(value: Any) -> Any:
    """Convertit récursivement les types numpy en types Python (sérialisation JSON)."""
    if isinstance(value, dict):
        return {k: to_python(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_python(v) for v in value]
    if isinstance(value, np.bool_):
        return bool(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        f = float(value)
        return None if f != f else f
    if isinstance(value, float) and value != value:
        return None
    return value


def with_effect(step_dict: dict[str, Any], effect: str) -> dict[str, Any]:
    step_dict["effect"] = effect
    return step_dict


def value_counts_dict(c: ColumnData, flags: np.ndarray, limit: int = 20) -> list[dict[str, Any]]:
    idx = np.nonzero(flags)[0]
    idx = idx[np.argsort(-c.counts[idx], kind="stable")][:limit]
    return [{"value": c.uniques[i], "count": int(c.counts[i])} for i in idx]
