# ruff: noqa: E501
"""Plan d'analyse structuré (section 9.2) : ce que l'IA ou l'éditeur d'indicateurs produit.

Le plan ne contient JAMAIS de SQL : uniquement des noms de colonnes, des opérations
connues et des valeurs. Le moteur construit lui-même la requête DuckDB, avec des
identifiants générés et des paramètres liés (voir ``executor.py``).
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

Scalar = str | int | float | bool

AGGREGATIONS = (
    "count",
    "count_distinct",
    "sum",
    "mean",
    "median",
    "min",
    "max",
    "q1",
    "q3",
    "share",
    "percent_of_total",
    "ratio",
    "difference",
)
FILTER_OPS = (
    "eq",
    "neq",
    "in",
    "not_in",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "contains",
    "not_contains",
    "is_empty",
    "not_empty",
    "female",
    "male",
    "yes",
    "no",
)
BUCKETS = ("day", "week", "month", "quarter", "semester", "year")
RELATIVE_PERIODS = (
    "last_7_days",
    "last_30_days",
    "last_90_days",
    "last_12_months",
    "this_month",
    "last_month",
    "this_quarter",
    "last_quarter",
    "this_semester",
    "last_semester",
    "this_year",
    "last_year",
)
CHART_TYPES = (
    "kpi",
    "bar",
    "horizontal_bar",
    "stacked_bar",
    "line",
    "area",
    "pie",
    "donut",
    "table",
    "pivot",
    "gauge",
    "map",
    "boxplot",
    "scatter",
    "combo",
    "radar",
    "funnel",
    "treemap",
    "heatmap",
    "waterfall",
    "percent_bar",
    "horizontal_stacked_bar",
    "stacked_area",
    "histogram",
    "pareto",
    "bubble",
    "sunburst",
    "bump",
    "pyramid",
    "horizontal_percent_bar",
    "percent_area",
    "stock",
)
COMPARISON_TYPES = ("previous_period", "same_period_last_year", "periods", "versions")
DERIVED_TRANSFORMS = ("years_since", "days_since")

_ID_RE = r"^[a-z][a-z0-9_]{0,39}$"


class PlanError(ValueError):
    """Plan invalide : le message est en français et peut être affiché tel quel."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Filter(_Strict):
    """Condition sur une colonne. Plusieurs filtres se combinent avec ET ; ``in`` = OU sur une colonne."""

    column: Annotated[str, Field(min_length=1, max_length=200)]
    op: Literal[
        "eq",
        "neq",
        "in",
        "not_in",
        "gt",
        "gte",
        "lt",
        "lte",
        "between",
        "contains",
        "not_contains",
        "is_empty",
        "not_empty",
        "female",
        "male",
        "yes",
        "no",
    ]
    value: Scalar | list[Scalar] | None = Field(
        default=None,
        description=(
            "Valeur comparée. Liste pour in / not_in / contains, [min, max] pour between, "
            "date au format AAAA-MM-JJ pour une colonne de dates. Inutile pour is_empty, "
            "not_empty, female, male, yes, no."
        ),
    )

    @model_validator(mode="after")
    def _check_value(self) -> Filter:
        needs_none = {"is_empty", "not_empty", "female", "male", "yes", "no"}
        if self.op in needs_none:
            self.value = None
            return self
        if self.value is None:
            raise ValueError(f"Le filtre sur « {self.column} » demande une valeur.")
        if self.op in {"in", "not_in"}:
            if not isinstance(self.value, list):
                self.value = [self.value]
            if not 1 <= len(self.value) <= 500:
                raise ValueError("Une liste de valeurs doit contenir entre 1 et 500 éléments.")
        elif self.op == "between":
            if not isinstance(self.value, list) or len(self.value) != 2:
                raise ValueError("Le filtre « entre » attend deux bornes : [minimum, maximum].")
        elif self.op == "contains" or self.op == "not_contains":
            if not isinstance(self.value, list):
                self.value = [self.value]
            if not 1 <= len(self.value) <= 50:
                raise ValueError("Le filtre « contient » attend entre 1 et 50 textes.")
        elif isinstance(self.value, list):
            raise ValueError(f"Le filtre « {self.op} » attend une seule valeur, pas une liste.")
        return self


class Measure(_Strict):
    """Mesure calculée pour chaque groupe (ou sur l'ensemble si aucun regroupement)."""

    id: Annotated[str, Field(pattern=_ID_RE, description="Identifiant court, ex. « ca_total ».")]
    label: Annotated[str | None, Field(max_length=200)] = None
    agg: Literal[
        "count",
        "count_distinct",
        "sum",
        "mean",
        "median",
        "min",
        "max",
        "q1",
        "q3",
        "share",
        "percent_of_total",
        "ratio",
        "difference",
    ] = Field(
        description=(
            "count : nombre de lignes ; count_distinct : nombre de valeurs différentes ; "
            "sum / mean / median / min / max / q1 / q3 (quartiles) sur une colonne numérique ; share : part des lignes "
            "(ou de la somme de « column ») qui respectent « where », entre 0 et 1 ; "
            "percent_of_total : part de chaque groupe dans le total, entre 0 et 1 ; "
            "ratio : of[0] / of[1] ; difference : of[0] - of[1] (identifiants d'autres mesures)."
        )
    )
    column: Annotated[str | None, Field(max_length=200)] = None
    transform: Literal["years_since", "days_since"] | None = Field(
        default=None,
        description="Sur une colonne de dates : durée écoulée (ancienneté, âge) en années ou jours.",
    )
    where: list[Filter] = Field(default_factory=list, max_length=10)
    of: list[Annotated[str, Field(pattern=_ID_RE)]] | None = None
    hidden: bool = Field(default=False, description="Mesure intermédiaire non affichée.")

    @model_validator(mode="after")
    def _check(self) -> Measure:
        if self.agg in {"ratio", "difference"}:
            if not self.of or len(self.of) != 2:
                raise ValueError(
                    f"La mesure « {self.id} » ({self.agg}) doit référencer exactement deux mesures."
                )
            if self.column or self.where:
                raise ValueError(
                    f"La mesure « {self.id} » combine deux mesures : pas de colonne ni de filtre."
                )
        elif self.of:
            raise ValueError(f"« of » n'est utilisé que pour ratio et difference ({self.id}).")
        if (
            self.agg in {"count_distinct", "sum", "mean", "median", "min", "max", "q1", "q3"}
            and not self.column
        ):
            raise ValueError(f"La mesure « {self.id} » ({self.agg}) demande une colonne.")
        if self.agg == "share" and not self.where:
            raise ValueError(
                f"La mesure « {self.id} » (part) demande au moins une condition dans « where »."
            )
        if self.transform and self.agg in {"count", "count_distinct"}:
            self.transform = None
        return self


class Dimension(_Strict):
    """Regroupement : catégorie, tranche numérique ou période (jour … année)."""

    column: Annotated[str, Field(min_length=1, max_length=200)]
    bucket: Literal["day", "week", "month", "quarter", "semester", "year"] | None = None
    bins: list[float] | None = Field(
        default=None,
        description="Bornes de tranches croissantes, ex. [25, 35, 45] → « < 25 », « 25 – 34 »…",
    )
    auto_bins: bool = Field(
        default=False,
        description="Tranches rondes choisies d'après les données (histogramme d'une colonne numérique).",
    )
    transform: Literal["years_since", "days_since"] | None = None
    label: Annotated[str | None, Field(max_length=200)] = None

    @model_validator(mode="after")
    def _check(self) -> Dimension:
        if self.auto_bins and (self.bucket or self.bins or self.transform):
            raise ValueError("Les tranches automatiques ne se combinent pas avec un autre découpage.")
        if self.bucket and (self.bins or self.transform):
            raise ValueError("Une dimension temporelle ne peut pas avoir de tranches.")
        if self.bins is not None:
            if not 1 <= len(self.bins) <= 30 or sorted(set(self.bins)) != self.bins:
                raise ValueError(
                    "Les bornes des tranches doivent être croissantes (1 à 30 bornes)."
                )
        return self


class Period(_Strict):
    """Période sur une colonne de dates : bornes absolues (incluses) ou période relative."""

    column: Annotated[str, Field(min_length=1, max_length=200)]
    start: dt.date | None = None
    end: dt.date | None = None
    relative: (
        Literal[
            "last_7_days",
            "last_30_days",
            "last_90_days",
            "last_12_months",
            "this_month",
            "last_month",
            "this_quarter",
            "last_quarter",
            "this_semester",
            "last_semester",
            "this_year",
            "last_year",
        ]
        | None
    ) = None
    anchor: Literal["data", "today"] = Field(
        default="data",
        description="Référence d'une période relative : dernière date des données ou aujourd'hui.",
    )

    @model_validator(mode="after")
    def _check(self) -> Period:
        if self.relative and (self.start or self.end):
            raise ValueError(
                "Choisissez soit une période relative, soit des dates de début et fin."
            )
        if self.start and self.end and self.start > self.end:
            raise ValueError("La date de début de la période est après la date de fin.")
        return self


class Comparison(_Strict):
    """Comparaison A (référence) / B (période ou version analysée)."""

    type: Literal["previous_period", "same_period_last_year", "periods", "versions"]
    period: Period | None = Field(
        default=None, description="Pour « periods » : la période de référence A."
    )


class Sort(_Strict):
    by: Annotated[str, Field(min_length=1, max_length=200)] = Field(
        description="Identifiant d'une mesure ou colonne d'une dimension."
    )
    direction: Literal["asc", "desc"] = "desc"


class HavingFilter(_Strict):
    """Condition sur une mesure après regroupement (ex. stock net ≤ 0)."""

    measure: Annotated[str, Field(pattern=_ID_RE)]
    op: Literal["eq", "neq", "gt", "gte", "lt", "lte"]
    value: float


class AnalysisPlan(_Strict):
    """Plan d'analyse complet. Toutes les colonnes doivent exister dans le jeu de données."""

    title: Annotated[str | None, Field(max_length=200)] = None
    measures: list[Measure] = Field(min_length=1, max_length=12)
    dimensions: list[Dimension] = Field(default_factory=list, max_length=3)
    filters: list[Filter] = Field(default_factory=list, max_length=30)
    period: Period | None = None
    comparison: Comparison | None = None
    having: list[HavingFilter] = Field(default_factory=list, max_length=5)
    count_groups: bool = Field(
        default=False,
        description="Renvoie seulement le nombre de groupes (ex. nombre de clients récurrents).",
    )
    sort: list[Sort] = Field(default_factory=list, max_length=3)
    limit: int | None = Field(default=None, ge=1, le=10000, description="Top N.")
    chart: (
        Literal[
            "kpi",
            "bar",
            "horizontal_bar",
            "stacked_bar",
            "line",
            "area",
            "pie",
            "donut",
            "table",
            "pivot",
            "gauge",
            "map",
            "boxplot",
            "scatter",
            "combo",
            "radar",
            "funnel",
            "treemap",
            "heatmap",
            "waterfall",
            "percent_bar",
            "horizontal_stacked_bar",
            "stacked_area",
            "histogram",
            "pareto",
            "bubble",
            "sunburst",
            "bump",
            "pyramid",
            "horizontal_percent_bar",
            "percent_area",
            "stock",
        ]
        | None
    ) = None
    reference_date: dt.date | None = Field(
        default=None, description="Date de calcul des anciennetés (par défaut : aujourd'hui)."
    )

    @model_validator(mode="after")
    def _check(self) -> AnalysisPlan:
        ids: list[str] = []
        for m in self.measures:
            if m.id in ids:
                raise ValueError(f"L'identifiant de mesure « {m.id} » est utilisé deux fois.")
            if m.of:
                for ref in m.of:
                    if ref not in ids:
                        raise ValueError(
                            f"La mesure « {m.id} » référence « {ref} », qui doit être définie avant."
                        )
            ids.append(m.id)
        if all(m.hidden for m in self.measures):
            raise ValueError("Au moins une mesure doit être visible.")
        for h in self.having:
            if h.measure not in ids:
                raise ValueError(
                    f"La condition après regroupement cite une mesure inconnue : {h.measure}."
                )
        if self.count_groups and not self.dimensions:
            raise ValueError("« count_groups » demande au moins un regroupement.")
        if self.comparison and self.comparison.type in {"previous_period", "same_period_last_year"}:
            if not self.period:
                raise ValueError("Une comparaison avec la période précédente demande une période.")
        if self.comparison and self.comparison.type == "periods" and not self.comparison.period:
            raise ValueError("Indiquez la période de référence A pour comparer deux périodes.")
        if self.comparison and self.comparison.type != "versions":
            if any(d.bucket for d in self.dimensions):
                raise ValueError(
                    "Pour comparer deux périodes, retirez le découpage par jour, mois ou année : "
                    "les valeurs sont comparées catégorie par catégorie."
                )
        return self


_FIELD_FR = {
    "measures": "mesures",
    "dimensions": "regroupements",
    "filters": "filtres",
    "period": "période",
    "comparison": "comparaison",
    "sort": "tri",
    "limit": "limite",
    "chart": "graphique",
    "column": "colonne",
    "agg": "calcul",
    "op": "opérateur",
    "value": "valeur",
    "bucket": "découpage temporel",
    "relative": "période relative",
    "having": "condition après regroupement",
}


def _translate(err: dict[str, Any]) -> str:
    loc = " › ".join(
        _FIELD_FR.get(str(p), f"n°{p + 1}" if isinstance(p, int) else str(p)) for p in err["loc"]
    )
    typ = err.get("type", "")
    msg = str(err.get("msg", ""))
    if typ == "value_error":
        text = msg.removeprefix("Value error, ")
    elif typ == "extra_forbidden":
        text = "champ non autorisé"
    elif typ == "missing":
        text = "champ obligatoire manquant"
    elif typ == "literal_error":
        text = (
            "valeur non autorisée ("
            + msg.split("Input should be ")[-1].replace(" or ", " ou ")
            + ")"
        )
    elif typ == "string_pattern_mismatch":
        text = "identifiant invalide (lettres minuscules, chiffres et _)"
    elif typ in {"too_short", "too_long"}:
        text = "nombre d'éléments hors des limites autorisées"
    elif typ.startswith("date"):
        text = "date invalide (format attendu AAAA-MM-JJ)"
    elif typ in {"greater_than_equal", "less_than_equal"}:
        text = "valeur hors des limites autorisées"
    else:
        text = "valeur invalide"
    return f"{loc} : {text}" if loc else text


def parse_plan(data: Any) -> AnalysisPlan:
    """Valide un plan venu de l'extérieur ; lève PlanError avec un message français."""
    if isinstance(data, AnalysisPlan):
        return data
    try:
        return AnalysisPlan.model_validate(data)
    except ValidationError as exc:
        messages = [_translate(e) for e in exc.errors()[:5]]
        raise PlanError("Plan d'analyse invalide — " + " ; ".join(messages)) from exc


def plan_json_schema() -> dict[str, Any]:
    """Schéma JSON du plan (pour guider la génération par l'IA en phase 9)."""
    return AnalysisPlan.model_json_schema()


def safe_label(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()[:200]
