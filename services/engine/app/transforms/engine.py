"""Exécution des étapes : application, aperçu avant / après, recettes, descriptions."""

from __future__ import annotations

import datetime
import logging
import math
import re
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from . import kernels as k
from .base import OPERATIONS, Operation, Params, TransformError, get_operation, validate_step

logger = logging.getLogger(__name__)


@dataclass
class StepResult:
    """Résultat d'une étape appliquée."""

    df: pd.DataFrame
    rows_affected: int
    cells_changed: int
    warnings: list[str] = field(default_factory=list)
    note: str = ""
    description: str = ""
    affected_positions: list[int] = field(default_factory=list, repr=False)
    removed_positions: list[int] = field(default_factory=list, repr=False)


@dataclass
class RecipeResult:
    """Résultat du rejeu d'une recette."""

    df: pd.DataFrame
    applied: list[dict[str, Any]] = field(default_factory=list)
    failed: list[dict[str, Any]] = field(default_factory=list)

    @property
    def warnings(self) -> list[str]:
        return [w for step in self.applied for w in step.get("warnings", [])]


def _check_columns(df: pd.DataFrame, operation: Operation, params: Params) -> None:
    missing = [c for c in dict.fromkeys(operation.columns(params)) if c not in df.columns]
    if not missing:
        return
    names = ", ".join(f"« {c} »" for c in missing)
    if len(missing) == 1:
        raise TransformError(f"La colonne {names} est introuvable.", op=operation.name)
    raise TransformError(f"Les colonnes {names} sont introuvables.", op=operation.name)


def _run_kernel(df: pd.DataFrame, operation: Operation, params: Params) -> pd.DataFrame:
    try:
        return operation.kernel(df, **operation.kwargs(params))
    except TransformError:
        raise
    except (ValueError, re.error) as exc:
        message = str(exc).strip() or "paramètres incompatibles avec les données"
        raise TransformError(message, op=operation.name) from exc
    except Exception as exc:  # pragma: no cover - filet de sécurité
        logger.exception("Échec de l'opération %s", operation.name)
        raise TransformError(
            f"L'opération « {operation.label} » n'a pas pu s'appliquer à ces données.",
            op=operation.name,
        ) from exc


def _changed_mask(before: pd.Series, after: pd.Series) -> np.ndarray:
    if before.dtype == after.dtype and before.equals(after):
        return np.zeros(len(before), dtype=bool)
    old = [None if k._isna(v) else v for v in before.tolist()]
    new = [None if k._isna(v) else v for v in after.tolist()]
    result = np.zeros(len(old), dtype=bool)
    for i, (a, b) in enumerate(zip(old, new, strict=True)):
        if a is None or b is None:
            result[i] = (a is None) != (b is None)
        elif type(a) is not type(b) and (isinstance(a, str) or isinstance(b, str)):
            result[i] = True
        else:
            try:
                result[i] = not bool(a == b)
            except (TypeError, ValueError):
                result[i] = True
    return result


def _update_stats(before: pd.DataFrame, after: pd.DataFrame) -> tuple[int, int, list[int]]:
    rows = np.zeros(len(before), dtype=bool)
    cells = 0
    for column in before.columns:
        if column in after.columns:
            mask = _changed_mask(before[column], after[column])
        else:
            mask = before[column].notna().to_numpy(dtype=bool)
        rows |= mask
        cells += int(mask.sum())
    for column in after.columns:
        if column not in before.columns:
            mask = after[column].notna().to_numpy(dtype=bool)
            rows |= mask
            cells += int(mask.sum())
    positions = np.flatnonzero(rows).tolist()
    return len(positions), cells, positions


def apply_step(df: pd.DataFrame, step: dict[str, Any]) -> StepResult:
    """Applique une étape JSON ; le DataFrame reçu n'est jamais modifié."""
    operation, params = validate_step(step)
    source = df.reset_index(drop=True)
    _check_columns(source, operation, params)
    output = _run_kernel(source, operation, params)

    affected: list[int] = []
    removed: list[int] = []
    if operation.kind == "filter":
        kept = set(output.index.tolist())
        removed = [i for i in range(len(source)) if i not in kept]
        rows_affected = len(removed)
        cells_changed = len(removed) * source.shape[1]
        affected = removed
    elif operation.kind == "rename":
        rows_affected, cells_changed = 0, 0
    elif operation.kind == "reshape" or len(output) != len(source):
        rows_affected, cells_changed = len(output), int(output.size)
    else:
        # Nombres lus comme du texte : la conversion à la volée ne compte pas.
        base = source
        if operation.name in ("impute", "cap_values"):
            base = k._with_numbers(source, params.column)
        rows_affected, cells_changed, affected = _update_stats(base, output)

    result_df = output.reset_index(drop=True)
    warnings: list[str] = []
    note = ""
    if operation.post is not None:
        warnings, note = operation.post(source, result_df, params)
    return StepResult(
        df=result_df,
        rows_affected=rows_affected,
        cells_changed=cells_changed,
        warnings=list(warnings),
        note=note,
        description=operation.describe(params),
        affected_positions=affected,
        removed_positions=removed,
    )


def apply_recipe(df: pd.DataFrame, steps: list[dict[str, Any]]) -> RecipeResult:
    """Rejoue une recette ; les étapes impossibles sont signalées et ignorées."""
    current = df.reset_index(drop=True)
    result = RecipeResult(df=current)
    for index, step in enumerate(steps):
        op_name = step.get("op") if isinstance(step, dict) else None
        try:
            outcome = apply_step(current, step)
        except TransformError as exc:
            result.failed.append({"index": index, "op": op_name, "reason": exc.message})
            continue
        current = outcome.df
        result.applied.append(
            {
                "index": index,
                "op": op_name,
                "description": outcome.description,
                "rows_affected": outcome.rows_affected,
                "cells_changed": outcome.cells_changed,
                "warnings": outcome.warnings,
                "note": outcome.note,
            }
        )
    result.df = current
    return result


# ---------------------------------------------------------------------------
# Aperçu avant / après
# ---------------------------------------------------------------------------


def json_value(value: Any) -> Any:
    """Valeur sérialisable en JSON (pour l'aperçu dans l'interface)."""
    if k._isna(value):
        return None
    if isinstance(value, (pd.Timestamp, datetime.datetime)):
        return k._scalar_text(value)
    if isinstance(value, datetime.date):
        return value.isoformat()
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, (np.floating, float)):
        number = float(value)
        return None if math.isnan(number) or math.isinf(number) else number
    if isinstance(value, (str, int)):
        return value
    return str(value)


def _rows(df: pd.DataFrame, positions: list[int]) -> list[dict[str, Any]]:
    columns = list(df.columns)
    rows = []
    for position in positions:
        values = df.iloc[position].tolist()
        rows.append({str(c): json_value(v) for c, v in zip(columns, values, strict=True)})
    return rows


def preview_step(df: pd.DataFrame, step: dict[str, Any], sample_size: int = 20) -> dict[str, Any]:
    """Aperçu avant / après centré sur les lignes touchées par l'étape."""
    operation, _ = validate_step(step)
    source = df.reset_index(drop=True)
    outcome = apply_step(source, step)
    after = outcome.df
    if operation.kind == "filter":
        positions = outcome.removed_positions[:sample_size]
        before_rows = _rows(source, positions)
        after_rows: list[dict[str, Any]] = []
        kind = "remove"
    elif operation.kind in ("reshape", "rename") or len(after) != len(source):
        positions = list(range(min(sample_size, len(source))))
        before_rows = _rows(source, positions)
        after_rows = _rows(after, list(range(min(sample_size, len(after)))))
        kind = "reshape" if operation.kind != "rename" else "rename"
    else:
        positions = outcome.affected_positions[:sample_size]
        before_rows = _rows(source, positions)
        after_rows = _rows(after, positions)
        kind = "update"
    changed_columns = [
        str(c)
        for c in after.columns
        if c not in source.columns
        or (kind == "update" and _changed_mask(source[c], after[c]).any())
    ]
    return {
        "before": before_rows,
        "after": after_rows,
        "rows_affected": outcome.rows_affected,
        "cells_changed": outcome.cells_changed,
        "columns": [str(c) for c in after.columns],
        "before_columns": [str(c) for c in source.columns],
        "changed_columns": changed_columns,
        "row_positions": positions,
        "kind": kind,
        "warnings": outcome.warnings,
        "note": outcome.note,
        "description": outcome.description,
    }


# ---------------------------------------------------------------------------
# Descriptions et corrections sûres
# ---------------------------------------------------------------------------


def describe_step(step: dict[str, Any]) -> str:
    """Description en français d'une étape, pour l'historique."""
    try:
        operation, params = validate_step(step)
    except TransformError:
        try:
            operation = get_operation(step)
        except TransformError:
            return f"Opération inconnue « {step.get('op') if isinstance(step, dict) else step} »"
        return f"{operation.label} (paramètres à vérifier)"
    return operation.describe(params)


SAFE_OPS: frozenset[str] = frozenset(name for name, op in OPERATIONS.items() if op.safe)


def is_safe_step(step: dict[str, Any]) -> bool:
    """Vrai si l'étape fait partie des corrections sûres applicables en un clic.

    Une conversion de date n'est sûre que si son format est explicite et unique
    (pas d'ambiguïté jour / mois).
    """
    if not isinstance(step, dict) or step.get("op") not in SAFE_OPS:
        return False
    try:
        _, params = validate_step(step)
    except TransformError:
        return False
    if step["op"] == "to_date":
        return len(getattr(params, "formats", []) or []) == 1
    return True


def list_operations() -> list[dict[str, Any]]:
    """Catalogue des opérations (nom, famille, libellé, sûre, schéma des paramètres)."""
    return [
        {
            "op": op.name,
            "family": op.family,
            "label": op.label,
            "safe": op.safe,
            "params_schema": op.params_model.model_json_schema(),
        }
        for op in OPERATIONS.values()
    ]
