"""Socle des opérations de correction : registre, validation des paramètres, erreurs."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator


class TransformError(Exception):
    """Erreur affichable à l'utilisateur (message en français)."""

    def __init__(self, message: str, op: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.op = op


class Params(BaseModel):
    """Paramètres d'une opération : aucun champ inconnu accepté."""

    model_config = ConfigDict(extra="forbid")


CompareOp = Literal[
    "eq",
    "ne",
    "lt",
    "le",
    "gt",
    "ge",
    "in",
    "not_in",
    "is_null",
    "not_null",
    "contains",
    "starts_with",
    "regex",
]

COMPARE_LABELS = {
    "eq": "est égal à",
    "ne": "est différent de",
    "lt": "est inférieur à",
    "le": "est inférieur ou égal à",
    "gt": "est supérieur à",
    "ge": "est supérieur ou égal à",
    "in": "fait partie de",
    "not_in": "ne fait pas partie de",
    "is_null": "est vide",
    "not_null": "n'est pas vide",
    "contains": "contient",
    "starts_with": "commence par",
    "regex": "correspond au motif",
}


class Condition(Params):
    """Condition sur une colonne, ou combinaison (all / any / not)."""

    column: str | None = None
    op: CompareOp | None = None
    value: Any = None
    all: list[Condition] | None = None
    any: list[Condition] | None = None
    not_: Condition | None = Field(default=None, alias="not")

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    @model_validator(mode="after")
    def _check(self) -> Condition:
        if self.all or self.any or self.not_:
            return self
        if not self.column or not self.op:
            raise ValueError("une condition doit préciser une colonne et un opérateur")
        if self.op not in ("is_null", "not_null") and self.value is None:
            raise ValueError("une valeur de comparaison est obligatoire")
        if self.op == "regex":
            _check_regex(str(self.value))
        return self

    def to_kernel(self) -> dict[str, Any]:
        if self.all:
            return {"all": [c.to_kernel() for c in self.all]}
        if self.any:
            return {"any": [c.to_kernel() for c in self.any]}
        if self.not_:
            return {"not": self.not_.to_kernel()}
        return {"column": self.column, "op": self.op, "value": self.value}

    def columns(self) -> list[str]:
        if self.all or self.any:
            return [c for sub in (self.all or self.any or []) for c in sub.columns()]
        if self.not_:
            return self.not_.columns()
        return [self.column] if self.column else []

    def describe(self) -> str:
        if self.all:
            return " et ".join(c.describe() for c in self.all)
        if self.any:
            return " ou ".join(c.describe() for c in self.any)
        if self.not_:
            return f"non ({self.not_.describe()})"
        label = COMPARE_LABELS.get(self.op or "", self.op or "")
        if self.op in ("is_null", "not_null"):
            return f"« {self.column} » {label}"
        return f"« {self.column} » {label} {format_value(self.value)}"


Condition.model_rebuild()


def _check_regex(pattern: str) -> None:
    import re

    try:
        re.compile(pattern)
    except re.error as exc:
        raise ValueError(
            f"le motif « {pattern} » n'est pas une expression régulière valide"
        ) from exc


def format_value(value: Any) -> str:
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(format_value(v) for v in value) + "]"
    if isinstance(value, str):
        return f"« {value} »"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).replace(".", ",") if isinstance(value, float) else str(value)


def quote_columns(columns: list[str] | None, limit: int = 4) -> str:
    if not columns:
        return "toutes les colonnes texte"
    shown = ", ".join(f"« {c} »" for c in columns[:limit])
    if len(columns) > limit:
        shown += f" et {len(columns) - limit} autre(s)"
    return shown


def plural(count: int, singular: str, plural_form: str | None = None) -> str:
    return singular if count <= 1 else (plural_form or singular + "s")


# ---------------------------------------------------------------------------
# Registre
# ---------------------------------------------------------------------------

StepKind = Literal["update", "filter", "reshape", "rename"]
PostHook = Callable[[pd.DataFrame, pd.DataFrame, Any], tuple[list[str], str]]


@dataclass(frozen=True)
class Operation:
    """Description complète d'une opération du catalogue (section 6.2)."""

    name: str
    family: str
    label: str
    params_model: type[Params]
    kernel: Callable[..., pd.DataFrame]
    describe: Callable[[Any], str]
    to_r: Callable[[Any], str]
    columns: Callable[[Any], list[str]] = field(default=lambda p: [])
    kind: StepKind = "update"
    safe: bool = False
    post: PostHook | None = None
    prepare: Callable[[Any], Any] | None = None
    kernel_kwargs: Callable[[Any], dict[str, Any]] | None = None

    def kwargs(self, params: Any) -> dict[str, Any]:
        if self.kernel_kwargs is not None:
            return self.kernel_kwargs(params)
        return params.model_dump(mode="python")


OPERATIONS: dict[str, Operation] = {}


def register(operation: Operation) -> Operation:
    if operation.name in OPERATIONS:
        raise RuntimeError(f"Opération déjà enregistrée : {operation.name}")
    OPERATIONS[operation.name] = operation
    return operation


# ---------------------------------------------------------------------------
# Validation des étapes
# ---------------------------------------------------------------------------

_PYDANTIC_MESSAGES = {
    "missing": "le paramètre {loc} est obligatoire",
    "extra_forbidden": "le paramètre {loc} n'est pas reconnu",
    "too_short": "le paramètre {loc} ne peut pas être vide",
    "string_type": "le paramètre {loc} doit être un texte",
    "int_type": "le paramètre {loc} doit être un nombre entier",
    "int_parsing": "le paramètre {loc} doit être un nombre entier",
    "int_from_float": "le paramètre {loc} doit être un nombre entier",
    "float_type": "le paramètre {loc} doit être un nombre",
    "float_parsing": "le paramètre {loc} doit être un nombre",
    "bool_type": "le paramètre {loc} doit valoir vrai ou faux",
    "bool_parsing": "le paramètre {loc} doit valoir vrai ou faux",
    "list_type": "le paramètre {loc} doit être une liste",
    "dict_type": "le paramètre {loc} doit être une table de correspondance",
    "greater_than_equal": "le paramètre {loc} doit être supérieur ou égal à {ge}",
    "greater_than": "le paramètre {loc} doit être supérieur à {gt}",
    "less_than_equal": "le paramètre {loc} doit être inférieur ou égal à {le}",
    "date_from_datetime_parsing": "le paramètre {loc} doit être une date (AAAA-MM-JJ)",
    "date_parsing": "le paramètre {loc} doit être une date (AAAA-MM-JJ)",
}


def _loc(error: dict[str, Any]) -> str:
    parts = [str(p) for p in error.get("loc", ()) if not isinstance(p, int)]
    parts = [p for p in parts if p not in ("function-after", "function-before")]
    return f"« {parts[-1] if parts else 'params'} »" if parts else "« params »"


def french_validation_message(exc: ValidationError) -> str:
    messages = []
    for error in exc.errors():
        kind = error.get("type", "")
        ctx = error.get("ctx") or {}
        loc = _loc(error)
        if kind == "value_error":
            raw = str(ctx.get("error", error.get("msg", "")))
            messages.append(raw[:1].lower() + raw[1:] if raw else f"valeur invalide pour {loc}")
        elif kind == "literal_error":
            expected = str(ctx.get("expected", "")).replace("'", "")
            messages.append(f"le paramètre {loc} doit valoir : {expected.replace(' or ', ', ')}")
        elif kind in _PYDANTIC_MESSAGES:
            try:
                messages.append(_PYDANTIC_MESSAGES[kind].format(loc=loc, **ctx))
            except (KeyError, IndexError):
                messages.append(f"la valeur du paramètre {loc} est invalide")
        else:
            messages.append(f"la valeur du paramètre {loc} est invalide")
    unique = list(dict.fromkeys(messages))
    return " ; ".join(unique)


def get_operation(step: Any) -> Operation:
    if not isinstance(step, dict):
        raise TransformError('Étape invalide : un objet {"op": …, "params": …} est attendu.')
    name = step.get("op")
    if not isinstance(name, str) or name not in OPERATIONS:
        raise TransformError(f"Opération inconnue : « {name} ».", op=str(name))
    return OPERATIONS[name]


def validate_step(step: Any) -> tuple[Operation, Params]:
    """Valide une étape JSON ; lève TransformError (en français) si elle est invalide."""
    operation = get_operation(step)
    raw = step.get("params") or {}
    if not isinstance(raw, dict):
        raise TransformError(
            f"Paramètres invalides pour « {operation.label} » : un objet est attendu.",
            op=operation.name,
        )
    try:
        params = operation.params_model.model_validate(raw)
    except ValidationError as exc:
        raise TransformError(
            f"Paramètres invalides pour « {operation.label} » : {french_validation_message(exc)}.",
            op=operation.name,
        ) from None
    if operation.prepare is not None:
        params = operation.prepare(params)
    return operation, params


def normalize_step(step: dict[str, Any]) -> dict[str, Any]:
    """Étape validée et complétée (valeurs par défaut explicites), sérialisable en JSON."""
    operation, params = validate_step(step)
    dumped = params.model_dump(mode="json", exclude_none=True, by_alias=True)
    return {"op": operation.name, "params": json.loads(json.dumps(dumped))}
