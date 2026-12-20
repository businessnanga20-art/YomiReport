# ruff: noqa: E501
"""Modèles des indicateurs : modèles de bibliothèque (7.1, 7.2) et indicateurs personnalisés (7.3)."""

from __future__ import annotations

import copy
import re
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.analysis.plan import AnalysisPlan
from app.profiling.values import normalize_name

IndicatorFormat = Literal["nombre", "pourcentage", "monnaie"]


class Thresholds(BaseModel):
    """Seuils d'alerte : vert / orange / rouge selon le sens de l'indicateur."""

    model_config = ConfigDict(extra="forbid")

    direction: Literal["higher_is_better", "lower_is_better"] = "higher_is_better"
    green: float | None = Field(default=None, description="Seuil du vert.")
    orange: float | None = Field(default=None, description="Seuil de l'orange (sinon rouge).")

    @model_validator(mode="after")
    def _check(self) -> Thresholds:
        if self.green is not None and self.orange is not None:
            if self.direction == "higher_is_better" and self.orange > self.green:
                raise ValueError("Le seuil orange doit être inférieur au seuil vert.")
            if self.direction == "lower_is_better" and self.orange < self.green:
                raise ValueError("Le seuil orange doit être supérieur au seuil vert.")
        return self


class IndicatorDefinition(BaseModel):
    """Indicateur à calculer (enregistré dans la table ``indicators``)."""

    model_config = ConfigDict(extra="forbid")

    id: Annotated[str, Field(min_length=1, max_length=80)]
    name: Annotated[str, Field(min_length=1, max_length=200)]
    plan: AnalysisPlan
    format: IndicatorFormat = "nombre"
    unit: Annotated[str | None, Field(max_length=40)] = None
    target: float | None = None
    thresholds: Thresholds | None = None


def status_for(
    value: float | None, target: float | None, thresholds: Thresholds | None
) -> str | None:
    """« vert », « orange », « rouge » ou None. Sans seuils : comparaison à la cible."""
    if value is None:
        return None
    if thresholds and (thresholds.green is not None or thresholds.orange is not None):
        higher = thresholds.direction == "higher_is_better"
        green, orange = thresholds.green, thresholds.orange
        if green is not None and (value >= green if higher else value <= green):
            return "vert"
        if orange is not None and (value >= orange if higher else value <= orange):
            return "orange"
        return "rouge"
    if target is not None and target != 0:
        ratio = value / target
        if ratio >= 1:
            return "vert"
        if ratio >= 0.8:
            return "orange"
        return "rouge"
    return None


# --------------------------------------------------------------------------- bibliothèque


@dataclass(frozen=True)
class Binding:
    """Colonne exigée : un des rôles listés (ou « * ») et, éventuellement, un motif de nom."""

    roles: tuple[str, ...]
    name_pattern: re.Pattern[str] | None = None

    @classmethod
    def parse(cls, spec: str) -> Binding:
        roles, _, pattern = spec.partition("~")
        return cls(
            tuple(r.strip() for r in roles.split(",") if r.strip()),
            re.compile(pattern) if pattern else None,
        )

    def matches(self, name: str, role: str | None) -> bool:
        if "*" not in self.roles and (role or "") not in self.roles:
            return False
        if self.name_pattern is not None:
            return bool(self.name_pattern.search(" " + normalize_name(name) + " "))
        return True


@dataclass
class IndicatorTemplate:
    key: str
    name: str
    description: str
    domain: str
    theme: str
    bindings: dict[str, str]
    plan: dict[str, Any]
    format: IndicatorFormat = "nombre"
    unit: str | None = None
    direction: Literal["higher_is_better", "lower_is_better"] = "higher_is_better"
    tags: list[str] = field(default_factory=list)

    def resolve(self, columns: list[tuple[str, str | None]]) -> dict[str, str] | None:
        """Associe chaque besoin à une colonne différente ; None si un besoin manque."""
        used: set[str] = set()
        out: dict[str, str] = {}
        for key, spec in self.bindings.items():
            binding = Binding.parse(spec)
            hit = next((n for n, r in columns if n not in used and binding.matches(n, r)), None)
            if hit is None:
                return None
            used.add(hit)
            out[key] = hit
        return out

    def instantiate(self, binding: dict[str, str]) -> dict[str, Any]:
        def sub(value: Any) -> Any:
            if isinstance(value, str) and value.startswith("@") and value[1:] in binding:
                return binding[value[1:]]
            if isinstance(value, str) and "{" in value:
                try:
                    return value.format(**binding)
                except (KeyError, IndexError, ValueError):
                    return value
            if isinstance(value, list):
                return [sub(v) for v in value]
            if isinstance(value, dict):
                return {k: sub(v) for k, v in value.items()}
            return value

        plan = sub(copy.deepcopy(self.plan))
        plan.setdefault("title", self.name.format(**binding))
        visible = [m for m in plan["measures"] if not m.get("hidden")]
        if visible and not visible[0].get("label"):
            visible[0]["label"] = plan["title"]
        return plan
