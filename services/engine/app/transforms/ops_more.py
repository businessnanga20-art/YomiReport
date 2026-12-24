# ruff: noqa: E501  (gabarits de code R et descriptions en français)
"""Opérations de doublons, règles, formats, unités, données personnelles et calcul."""

from __future__ import annotations

import re
from typing import Any, Literal

import pandas as pd
from pydantic import Field, field_validator, model_validator

from . import kernels as k
from .base import Condition, Operation, Params, format_value, plural, quote_columns, register
from .expressions import (
    describe_expression,
    expression_columns,
    expression_to_r,
    normalize_expression,
)
from .ops_core import ColumnParams, _rows_r, _rows_text, conversion_post, failed_conversions
from .rcode import r_col, r_str, r_value

# ---------------------------------------------------------------------------
# Doublons
# ---------------------------------------------------------------------------


class DropDuplicatesParams(Params):
    columns: list[str] | None = None


register(
    Operation(
        name="drop_exact_duplicates",
        family="duplicates",
        label="Supprimer les doublons exacts",
        params_model=DropDuplicatesParams,
        kernel=k.op_drop_exact_duplicates,
        kind="filter",
        columns=lambda p: list(p.columns or []),
        describe=lambda p: (
            "Suppression des lignes en double (identiques"
            + (f" sur {quote_columns(p.columns)})" if p.columns else ")")
        ),
        to_r=lambda p: (
            f"df <- df[!duplicated(df[, {r_value(p.columns)}, drop = FALSE]), ]"
            if p.columns
            else "df <- df %>% distinct()"
        ),
    )
)


class ResolveIdDuplicatesParams(Params):
    id_column: str
    strategy: Literal["most_recent", "most_complete", "first"] = "first"
    date_column: str | None = None

    @model_validator(mode="after")
    def _date_needed(self) -> ResolveIdDuplicatesParams:
        if self.strategy == "most_recent" and not self.date_column:
            raise ValueError(
                "la stratégie « la plus récente » demande une colonne de date (date_column)"
            )
        return self


_STRATEGY_LABELS = {
    "most_recent": "la plus récente",
    "most_complete": "la plus complète",
    "first": "la première",
}


def _resolve_ids_r(p: ResolveIdDuplicatesParams) -> str:
    key = f"str_trim(yr_texte({r_col(p.id_column)}))"
    lines = [f"cle_id <- {key}", "ordre <- seq_len(nrow(df))"]
    if p.strategy == "most_recent":
        lines.append(
            f"score <- as.numeric({r_col(p.date_column or '')}); score[is.na(score)] <- -Inf"
        )
    elif p.strategy == "most_complete":
        lines.append("score <- rowSums(!as.data.frame(lapply(df, yr_vide)))")
    else:
        lines.append("score <- rep(0, nrow(df))")
    lines += [
        "meilleur <- tapply(ordre, cle_id, function(i) i[order(-score[i], i)][1])",
        'garder <- is.na(cle_id) | cle_id == "" | ordre %in% unlist(meilleur)',
        "df <- df[garder, ]",
    ]
    return "\n".join(lines)


register(
    Operation(
        name="resolve_id_duplicates",
        family="duplicates",
        label="Résoudre les identifiants en double",
        params_model=ResolveIdDuplicatesParams,
        kernel=k.op_resolve_id_duplicates,
        kind="filter",
        columns=lambda p: [p.id_column] + ([p.date_column] if p.date_column else []),
        describe=lambda p: (
            f"Doublons de l'identifiant « {p.id_column} » : conservation de la ligne "
            f"{_STRATEGY_LABELS[p.strategy]}"
            + (f" (d'après « {p.date_column} »)" if p.strategy == "most_recent" else "")
        ),
        to_r=_resolve_ids_r,
    )
)


class FuzzyGroup(Params):
    target: str = Field(min_length=1)
    members: list[str] = Field(min_length=1)


class MergeFuzzyParams(Params):
    column: str
    groups: list[FuzzyGroup] = Field(min_length=1)


register(
    Operation(
        name="merge_fuzzy_duplicates",
        family="duplicates",
        label="Regrouper les variantes validées",
        params_model=MergeFuzzyParams,
        kernel=k.op_merge_fuzzy_duplicates,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Regroupement de {len(p.groups)} {plural(len(p.groups), 'groupe')} de variantes "
            f"dans {p.column} (ex. → « {p.groups[0].target} »)"
        ),
        to_r=lambda p: (
            f"correspondance <- {r_value({m.strip(): g.target for g in p.groups for m in g.members})}\n"
            f"cle <- str_trim(yr_texte({r_col(p.column)}))\n"
            f"{r_col(p.column)} <- ifelse(!is.na(cle) & cle %in% names(correspondance), "
            f"unlist(correspondance[cle]), yr_texte({r_col(p.column)}))"
        ),
    )
)

# ---------------------------------------------------------------------------
# Valeurs aberrantes et règles logiques
# ---------------------------------------------------------------------------


class FlagRowsParams(Params):
    rows: list[int] | None = None
    condition: Condition | None = None
    label: str = Field(default="à vérifier", min_length=1)
    flag_column: str = Field(default="a_verifier", min_length=1)

    @model_validator(mode="after")
    def _one_of(self) -> FlagRowsParams:
        if not self.rows and self.condition is None:
            raise ValueError("indiquez des lignes (rows) ou une condition")
        return self


register(
    Operation(
        name="flag_rows",
        family="rules",
        label="Marquer des lignes « à vérifier »",
        params_model=FlagRowsParams,
        kernel=k.op_flag_rows,
        columns=lambda p: p.condition.columns() if p.condition else [],
        kernel_kwargs=lambda p: {
            "rows": p.rows,
            "condition": p.condition.to_kernel() if p.condition else None,
            "label": p.label,
            "flag_column": p.flag_column,
        },
        describe=lambda p: f"Marquage « {p.label} » de {_rows_text(p.rows, p.condition)}",
        to_r=lambda p: (
            f"marque <- {_rows_r(p.rows, p.condition)}\n"
            f"if (!{r_str(p.flag_column)} %in% names(df)) df[[{r_str(p.flag_column)}]] <- NA_character_\n"
            f"actuel <- df[[{r_str(p.flag_column)}]]\n"
            f"df[[{r_str(p.flag_column)}]] <- ifelse(!marque, actuel, ifelse(yr_vide(actuel), {r_str(p.label)}, "
            f'ifelse(str_detect(actuel, fixed({r_str(p.label)})), actuel, paste(actuel, {r_str(p.label)}, sep = " ; "))))'
        ),
    )
)


class SimpleCondition(Params):
    op: Literal[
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
    value: Any = None


class SetNullIfParams(Params):
    column: str
    condition: SimpleCondition


register(
    Operation(
        name="set_null_if",
        family="rules",
        label="Vider les valeurs impossibles",
        params_model=SetNullIfParams,
        kernel=k.op_set_null_if,
        columns=lambda p: [p.column],
        kernel_kwargs=lambda p: {"column": p.column, "condition": p.condition.model_dump()},
        describe=lambda p: (
            "Mise à vide des valeurs où "
            + Condition(column=p.column, op=p.condition.op, value=p.condition.value).describe()
        ),
        to_r=lambda p: (
            f"cond <- yr_condition(df, {r_value({'column': p.column, 'op': p.condition.op, 'value': p.condition.value})})\n"
            f"{r_col(p.column)}[cond] <- NA"
        ),
    )
)


class CapValuesParams(Params):
    column: str
    min: float | None = None
    max: float | None = None

    @model_validator(mode="after")
    def _bounds(self) -> CapValuesParams:
        if self.min is None and self.max is None:
            raise ValueError("indiquez au moins une borne (min ou max)")
        if self.min is not None and self.max is not None and self.min > self.max:
            raise ValueError("la borne minimale doit être inférieure à la borne maximale")
        return self


register(
    Operation(
        name="cap_values",
        family="rules",
        label="Borner les valeurs",
        params_model=CapValuesParams,
        kernel=k.op_cap_values,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Limitation des valeurs de {p.column}"
            + (f" à au moins {format_value(p.min)}" if p.min is not None else "")
            + (" et" if p.min is not None and p.max is not None else "")
            + (f" à au plus {format_value(p.max)}" if p.max is not None else "")
        ),
        to_r=lambda p: "\n".join(
            line
            for line in (
                f"{r_col(p.column)} <- yr_nombre({r_col(p.column)})",
                f"{r_col(p.column)} <- pmax({r_col(p.column)}, {p.min!r})"
                if p.min is not None
                else "",
                f"{r_col(p.column)} <- pmin({r_col(p.column)}, {p.max!r})"
                if p.max is not None
                else "",
            )
            if line
        ),
    )
)


class SwappedDatesParams(Params):
    start: str
    end: str


register(
    Operation(
        name="fix_swapped_dates",
        family="rules",
        label="Corriger les dates inversées",
        params_model=SwappedDatesParams,
        kernel=k.op_fix_swapped_dates,
        columns=lambda p: [p.start, p.end],
        describe=lambda p: (
            f"Inversion de « {p.start} » et « {p.end} » quand la date de début est après la date de fin"
        ),
        to_r=lambda p: (
            f"inverse <- !is.na({r_col(p.start)}) & !is.na({r_col(p.end)}) & {r_col(p.start)} > {r_col(p.end)}\n"
            f"debut <- {r_col(p.start)}\n"
            f"{r_col(p.start)}[inverse] <- {r_col(p.end)}[inverse]\n"
            f"{r_col(p.end)}[inverse] <- debut[inverse]"
        ),
    )
)


class RecomputeParams(Params):
    target: str = Field(min_length=1)
    left: str | float
    op: Literal["+", "-", "*", "/"]
    right: str | float


_OP_SYMBOLS = {"+": "+", "-": "−", "*": "×", "/": "÷"}


def _operand_text(value: str | float) -> str:
    return f"« {value} »" if isinstance(value, str) else format_value(value)


def _operand_r(value: str | float) -> str:
    return r_col(value) if isinstance(value, str) else repr(value)


register(
    Operation(
        name="recompute_column",
        family="rules",
        label="Recalculer une colonne",
        params_model=RecomputeParams,
        kernel=k.op_recompute_column,
        columns=lambda p: [v for v in (p.left, p.right) if isinstance(v, str)],
        describe=lambda p: (
            f"Recalcul de « {p.target} » = {_operand_text(p.left)} {_OP_SYMBOLS[p.op]} "
            f"{_operand_text(p.right)}"
        ),
        to_r=lambda p: (
            f"resultat <- {_operand_r(p.left)} {p.op} {_operand_r(p.right)}\n"
            f"df[[{r_str(p.target)}]] <- ifelse(is.finite(resultat), resultat, NA)"
        ),
    )
)

# ---------------------------------------------------------------------------
# Formats
# ---------------------------------------------------------------------------


class NormalizePhoneParams(Params):
    column: str
    region: str = Field(default="GN", min_length=2, max_length=2)
    on_invalid: Literal["keep", "null"] = "keep"

    @field_validator("region")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()


def _phone_post(before: pd.DataFrame, after: pd.DataFrame, p: Any) -> tuple[list[str], str]:
    # Un numéro valide sort toujours au format E.164 (« + » suivi de 7 à 15 chiffres).
    e164 = re.compile(r"\+[1-9]\d{6,14}")
    invalid = sum(
        1
        for old, new in zip(before[p.column].tolist(), after[p.column].tolist(), strict=True)
        if not k._is_blank(old) and (k._isna(new) or not e164.fullmatch(str(new)))
    )
    if not invalid:
        return [], ""
    action = "laissés tels quels" if p.on_invalid == "keep" else "vidés"
    return [
        f"{invalid} {plural(invalid, 'numéro invalide', 'numéros invalides')} dans « {p.column} » "
        f"({action}) : vérifiez-les manuellement."
    ], ""


register(
    Operation(
        name="normalize_phone",
        family="formats",
        label="Normaliser les numéros de téléphone",
        params_model=NormalizePhoneParams,
        kernel=k.op_normalize_phone,
        columns=lambda p: [p.column],
        post=_phone_post,
        describe=lambda p: (
            f"Mise au format international des téléphones de {p.column} (pays par défaut : {p.region})"
        ),
        to_r=lambda p: (
            "# Équivalent approché de la bibliothèque phonenumbers (format international E.164).\n"
            f'indicatifs <- c(GN = "224", SN = "221", ML = "223", CI = "225", FR = "33", RO = "40")\n'
            f'chiffres <- str_remove_all(str_replace(str_trim(yr_texte({r_col(p.column)})), "\\\\.0+$", ""), "[^0-9+]")\n'
            'chiffres <- str_replace(chiffres, "^00", "+")\n'
            f'chiffres <- ifelse(str_starts(chiffres, fixed("+")), chiffres, paste0("+", indicatifs[[{r_str(p.region)}]], '
            'str_remove(chiffres, "^0")))\n'
            'valide <- str_detect(chiffres, "^\\\\+[1-9]\\\\d{7,14}$")\n'
            f"{r_col(p.column)} <- ifelse(is.na({r_col(p.column)}), NA, ifelse(valide, chiffres, "
            + ("yr_texte(" + r_col(p.column) + ")" if p.on_invalid == "keep" else "NA")
            + "))"
        ),
    )
)


class NormalizeEmailParams(Params):
    column: str
    on_invalid: Literal["keep", "null", "flag"] = "flag"
    flag_column: str | None = None


def _email_post(before: pd.DataFrame, after: pd.DataFrame, p: Any) -> tuple[list[str], str]:
    invalid = 0
    for v in before[p.column].tolist():
        text = k._scalar_text(v)
        if text and text.strip() and not k._email_is_valid(text.strip().lower().replace(" ", "")):
            invalid += 1
    if not invalid:
        return [], ""
    action = {
        "keep": "laissées telles quelles",
        "null": "vidées",
        "flag": f"signalées dans « {p.flag_column or p.column + ' invalide'} »",
    }[p.on_invalid]
    return [
        f"{invalid} {plural(invalid, 'adresse e-mail invalide', 'adresses e-mail invalides')} dans "
        f"« {p.column} » ({action})."
    ], ""


register(
    Operation(
        name="normalize_email",
        family="formats",
        label="Normaliser les adresses e-mail",
        params_model=NormalizeEmailParams,
        kernel=k.op_normalize_email,
        columns=lambda p: [p.column],
        post=_email_post,
        describe=lambda p: (
            f"Normalisation des adresses e-mail de {p.column} (minuscules, sans espaces)"
        ),
        to_r=lambda p: (
            f'courriel <- str_to_lower(str_remove_all(yr_texte({r_col(p.column)}), "\\\\s"))\n'
            'courriel[!is.na(courriel) & courriel == ""] <- NA\n'
            'valide <- str_detect(courriel, "^[^@\\\\s]+@[^@\\\\s]+\\\\.[a-z]{2,}$")\n'
            + (
                f"{r_col(p.column)} <- ifelse(valide, courriel, NA)"
                if p.on_invalid == "null"
                else f"{r_col(p.column)} <- courriel"
            )
            + (
                f"\ndf <- yr_inserer_apres(df, {r_str(p.column)}, "
                f"{r_str(p.flag_column or p.column + ' invalide')}, ifelse(is.na(courriel), NA, !valide))"
                if p.on_invalid == "flag"
                else ""
            )
        ),
    )
)


class PadCodesParams(Params):
    column: str
    width: int = Field(ge=1, le=64)
    fill: str = Field(default="0", min_length=1, max_length=1)


register(
    Operation(
        name="pad_codes",
        family="formats",
        label="Compléter les codes",
        params_model=PadCodesParams,
        kernel=k.op_pad_codes,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Complétion des codes de {p.column} à {p.width} caractères (avec « {p.fill} »)"
        ),
        to_r=lambda p: (
            f'code <- str_replace(str_trim(yr_texte({r_col(p.column)})), "^(\\\\d+)\\\\.0+$", "\\\\1")\n'
            f'{r_col(p.column)} <- ifelse(is.na(code) | code == "", NA, str_pad(code, {p.width}, pad = {r_str(p.fill)}))'
        ),
    )
)

# ---------------------------------------------------------------------------
# Unités et monnaies
# ---------------------------------------------------------------------------


class ConvertUnitsParams(Params):
    column: str
    target_unit: str
    source_unit: str | None = None
    decimal: Literal[",", "."] = ","

    @field_validator("target_unit", "source_unit")
    @classmethod
    def _known(cls, value: str | None) -> str | None:
        if value is not None and value.strip().lower() not in k._unit_table():
            raise ValueError(
                f"unité inconnue « {value} » (unités possibles : g, kg, t, m, km, cm, l, ml…)"
            )
        return value

    @model_validator(mode="after")
    def _same_family(self) -> ConvertUnitsParams:
        table = k._unit_table()
        if (
            self.source_unit
            and table[self.source_unit.strip().lower()][0]
            != table[self.target_unit.strip().lower()][0]
        ):
            raise ValueError("l'unité d'origine et l'unité cible ne mesurent pas la même grandeur")
        return self


def _units_r(p: ConvertUnitsParams) -> str:
    table = k._unit_table()
    family = table[p.target_unit.strip().lower()][0]
    factors = {u: f for u, (fam, f) in table.items() if fam == family}
    return (
        f"facteurs <- {r_value(factors)}\n"
        f"brut <- str_trim(yr_texte({r_col(p.column)}))\n"
        'unite <- str_to_lower(str_remove(str_trim(str_remove(brut, "^[-+]?\\\\s*\\\\d[\\\\d\\\\s.,\']*")), "\\\\.$"))\n'
        + (
            f'unite[is.na(unite) | unite == ""] <- {r_str(p.source_unit.strip().lower())}\n'
            if p.source_unit
            else ""
        )
        + f'valeur <- yr_nombre(str_extract(brut, "[-+]?\\\\s*\\\\d[\\\\d\\\\s.,\']*"), decimal = {r_str(p.decimal)}, '
        "retirer_symboles = FALSE)\n"
        "facteur <- unlist(facteurs[ifelse(unite %in% names(facteurs), unite, NA)])\n"
        f"{r_col(p.column)} <- round(valeur * facteur / {table[p.target_unit.strip().lower()][1]!r}, 10)"
    )


register(
    Operation(
        name="convert_units",
        family="units",
        label="Convertir les unités",
        params_model=ConvertUnitsParams,
        kernel=k.op_convert_units,
        columns=lambda p: [p.column],
        post=conversion_post,
        describe=lambda p: f"Conversion des valeurs de {p.column} en {p.target_unit}",
        to_r=_units_r,
    )
)


class ConvertCurrencyParams(Params):
    column: str
    target: str = Field(min_length=3, max_length=3)
    rates: dict[str, float]
    source_currency: str | None = Field(default=None, min_length=3, max_length=3)
    decimal: Literal[",", "."] = ","

    @field_validator("rates")
    @classmethod
    def _positive(cls, value: dict[str, float]) -> dict[str, float]:
        if any(rate <= 0 for rate in value.values()):
            raise ValueError("les taux de change doivent être strictement positifs")
        return {key.strip().upper(): rate for key, rate in value.items()}

    @field_validator("target", "source_currency")
    @classmethod
    def _upper(cls, value: str | None) -> str | None:
        return value.strip().upper() if value else value


def _currency_post(before: pd.DataFrame, after: pd.DataFrame, p: Any) -> tuple[list[str], str]:
    rates = ", ".join(
        f"1 {code} = {format_value(rate)} {p.target}" for code, rate in p.rates.items()
    )
    note = f"Taux utilisés (saisis par l'utilisateur) : {rates}." if rates else ""
    return failed_conversions(before, after, p.column), note


register(
    Operation(
        name="convert_currency",
        family="units",
        label="Convertir les montants dans une autre monnaie",
        params_model=ConvertCurrencyParams,
        kernel=k.op_convert_currency,
        columns=lambda p: [p.column],
        post=_currency_post,
        describe=lambda p: (
            f"Conversion des montants de {p.column} en {p.target} (taux saisis : "
            + ", ".join(f"{code} {format_value(rate)}" for code, rate in p.rates.items())
            + ")"
        ),
        to_r=lambda p: (
            f"taux <- {r_value(dict(p.rates, **{p.target: 1.0}))}\n"
            f"alias <- {r_value(k._currency_aliases())}\n"
            f"brut <- str_trim(yr_texte({r_col(p.column)}))\n"
            'libelle <- str_to_upper(str_squish(str_remove(brut, "[-+]?\\\\s*\\\\d[\\\\d\\\\s.,\']*")))\n'
            "code <- ifelse(libelle %in% names(alias), unlist(alias[libelle]), "
            'ifelse(str_detect(libelle, "^[A-Z]{3}$"), libelle, NA))\n'
            + (
                f'code[is.na(libelle) | libelle == ""] <- {r_str(p.source_currency)}\n'
                if p.source_currency
                else ""
            )
            + f'montant <- yr_nombre(str_extract(brut, "[-+]?\\\\s*\\\\d[\\\\d\\\\s.,\']*"), decimal = {r_str(p.decimal)}, '
            "retirer_symboles = FALSE)\n"
            f"{r_col(p.column)} <- round(montant * unlist(taux[ifelse(code %in% names(taux), code, NA)]), 6)"
        ),
    )
)

# ---------------------------------------------------------------------------
# Données personnelles
# ---------------------------------------------------------------------------


class MaskColumnParams(Params):
    column: str
    keep_last: int = Field(default=0, ge=0, le=4)
    mask: str = Field(default="****", min_length=1)


register(
    Operation(
        name="mask_column",
        family="personal",
        label="Masquer une colonne",
        params_model=MaskColumnParams,
        kernel=k.op_mask_column,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Masquage de la colonne {p.column}"
            + (f" (les {p.keep_last} derniers caractères restent visibles)" if p.keep_last else "")
        ),
        to_r=lambda p: (
            f"{r_col(p.column)} <- ifelse(is.na({r_col(p.column)}), NA, paste0({r_str(p.mask)}, "
            + (
                f"str_sub(str_trim(yr_texte({r_col(p.column)})), -{p.keep_last}, -1)"
                if p.keep_last
                else '""'
            )
            + "))"
        ),
    )
)


class HashColumnParams(Params):
    column: str
    salt: str = Field(min_length=8)


register(
    Operation(
        name="hash_column",
        family="personal",
        label="Pseudonymiser une colonne",
        params_model=HashColumnParams,
        kernel=k.op_hash_column,
        columns=lambda p: [p.column],
        post=lambda before, after, p: (
            [],
            "Pseudonymisation SHA-256 avec le sel de l'organisation : la valeur d'origine "
            "ne peut pas être retrouvée à partir de l'empreinte.",
        ),
        describe=lambda p: f"Pseudonymisation de la colonne {p.column} (empreinte SHA-256 salée)",
        to_r=lambda p: (
            "# Le sel est confidentiel : ne diffusez pas ce script en dehors de votre organisation.\n"
            f"sel <- {r_str(p.salt)}\n"
            f"{r_col(p.column)} <- ifelse(is.na({r_col(p.column)}), NA, vapply(paste0(sel, yr_texte({r_col(p.column)})), "
            'function(v) digest::digest(enc2utf8(v), algo = "sha256", serialize = FALSE), character(1), '
            "USE.NAMES = FALSE))"
        ),
    )
)

register(
    Operation(
        name="drop_column",
        family="personal",
        label="Supprimer une colonne",
        params_model=ColumnParams,
        kernel=k.op_drop_column,
        columns=lambda p: [p.column],
        describe=lambda p: f"Suppression de la colonne {p.column}",
        to_r=lambda p: f"df[[{r_str(p.column)}]] <- NULL",
    )
)

# ---------------------------------------------------------------------------
# Calcul
# ---------------------------------------------------------------------------


class DeriveColumnParams(Params):
    into: str = Field(min_length=1)
    expression: dict[str, Any]

    @field_validator("expression")
    @classmethod
    def _valid(cls, value: dict[str, Any]) -> dict[str, Any]:
        return normalize_expression(value)


register(
    Operation(
        name="derive_column",
        family="compute",
        label="Créer une colonne calculée",
        params_model=DeriveColumnParams,
        kernel=k.op_derive_column,
        columns=lambda p: expression_columns(p.expression),
        describe=lambda p: (
            f"Création de la colonne « {p.into} » = {describe_expression(p.expression)}"
        ),
        to_r=lambda p: f"df[[{r_str(p.into)}]] <- {expression_to_r(p.expression)}",
    )
)
