# ruff: noqa: E501  (gabarits de code R et descriptions en français)
"""Opérations de structure, de types, de valeurs manquantes et d'écriture."""

from __future__ import annotations

import re
from typing import Any, Literal

import pandas as pd
from pydantic import Field, field_validator, model_validator

from . import kernels as k
from .base import Condition, Operation, Params, format_value, plural, quote_columns, register
from .rcode import r_col, r_str, r_value

# ---------------------------------------------------------------------------
# Aides communes aux avertissements
# ---------------------------------------------------------------------------


def failed_conversions(before: pd.DataFrame, after: pd.DataFrame, column: str) -> list[str]:
    """Avertissement si des valeurs non vides sont devenues vides pendant une conversion."""
    if column not in before.columns or column not in after.columns or len(before) != len(after):
        return []
    count = 0
    examples: list[str] = []
    for old, new in zip(before[column].tolist(), after[column].tolist(), strict=True):
        if not k._is_blank(old) and k._isna(new):
            count += 1
            text = str(k._scalar_text(old))
            if text not in examples and len(examples) < 3:
                examples.append(text)
    if not count:
        return []
    shown = ", ".join(f"« {e} »" for e in examples)
    return [
        f"{count} {plural(count, 'valeur')} de « {column} » n'{plural(count, 'a', 'ont')} pas pu "
        f"être {plural(count, 'convertie', 'converties')} et {plural(count, 'a', 'ont')} été "
        f"{plural(count, 'vidée', 'vidées')} (exemples : {shown})."
    ]


def conversion_post(
    before: pd.DataFrame, after: pd.DataFrame, params: Any
) -> tuple[list[str], str]:
    return failed_conversions(before, after, params.column), ""


def _columns_or_all(params: Any) -> list[str]:
    return list(params.columns or [])


def _r_columns(columns: list[str] | None) -> str:
    if columns:
        return r_value(list(columns))
    return "names(df)[vapply(df, function(x) is.character(x), logical(1))]"


# ---------------------------------------------------------------------------
# Structure
# ---------------------------------------------------------------------------


class SetHeaderRowParams(Params):
    row: int = Field(ge=0)


register(
    Operation(
        name="set_header_row",
        family="structure",
        label="Choisir la ligne d'en-tête",
        params_model=SetHeaderRowParams,
        kernel=k.op_set_header_row,
        kind="filter",
        describe=lambda p: f"Utilisation de la ligne {p.row + 1} comme ligne d'en-tête",
        to_r=lambda p: (
            f"entetes <- unlist(df[{p.row + 1}, ], use.names = FALSE)\n"
            f"df <- df[-seq_len({p.row + 1}), ]\n"
            "names(df) <- yr_noms_uniques(entetes)"
        ),
    )
)


class RenameColumnsParams(Params):
    mapping: dict[str, str] = Field(min_length=1)

    @field_validator("mapping")
    @classmethod
    def _non_empty_names(cls, value: dict[str, str]) -> dict[str, str]:
        if any(not str(v).strip() for v in value.values()):
            raise ValueError("un nouveau nom de colonne ne peut pas être vide")
        return value


register(
    Operation(
        name="rename_columns",
        family="structure",
        label="Renommer des colonnes",
        params_model=RenameColumnsParams,
        kernel=k.op_rename_columns,
        kind="rename",
        columns=lambda p: list(p.mapping),
        describe=lambda p: (
            "Renommage de "
            + ", ".join(f"« {a} » en « {b} »" for a, b in list(p.mapping.items())[:3])
            + (f" et {len(p.mapping) - 3} autre(s)" if len(p.mapping) > 3 else "")
        ),
        to_r=lambda p: "\n".join(
            f"names(df)[names(df) == {r_str(a)}] <- {r_str(b)}" for a, b in p.mapping.items()
        ),
    )
)


class DropRowsParams(Params):
    rows: list[int] | None = None
    condition: Condition | None = None

    @model_validator(mode="after")
    def _one_of(self) -> DropRowsParams:
        if not self.rows and self.condition is None:
            raise ValueError("indiquez des lignes (rows) ou une condition")
        return self


def _rows_r(rows: list[int] | None, condition: Condition | None) -> str:
    parts = []
    if rows:
        parts.append(f"seq_len(nrow(df)) %in% {r_value([r + 1 for r in rows])}")
    if condition is not None:
        parts.append(f"yr_condition(df, {r_value(condition.to_kernel())})")
    return " | ".join(parts) if parts else "rep(FALSE, nrow(df))"


def _rows_text(rows: list[int] | None, condition: Condition | None) -> str:
    parts = []
    if rows:
        shown = ", ".join(str(r + 1) for r in rows[:5]) + ("…" if len(rows) > 5 else "")
        parts.append(f"{plural(len(rows), 'la ligne', 'les lignes')} {shown}")
    if condition is not None:
        parts.append(f"les lignes où {condition.describe()}")
    return " et ".join(parts)


register(
    Operation(
        name="drop_rows",
        family="structure",
        label="Supprimer des lignes",
        params_model=DropRowsParams,
        kernel=k.op_drop_rows,
        kind="filter",
        columns=lambda p: p.condition.columns() if p.condition else [],
        kernel_kwargs=lambda p: {
            "rows": p.rows,
            "condition": p.condition.to_kernel() if p.condition else None,
        },
        describe=lambda p: f"Suppression de {_rows_text(p.rows, p.condition)}",
        to_r=lambda p: f"df <- df[!({_rows_r(p.rows, p.condition)}), ]",
    )
)


class EmptyParams(Params):
    pass


register(
    Operation(
        name="drop_empty_rows",
        family="structure",
        label="Supprimer les lignes vides",
        params_model=EmptyParams,
        kernel=k.op_drop_empty_rows,
        kind="filter",
        describe=lambda p: "Suppression des lignes entièrement vides",
        to_r=lambda p: "df <- df %>% filter(!if_all(everything(), yr_vide))",
    )
)


class ColumnsParams(Params):
    columns: list[str] = Field(min_length=1)


register(
    Operation(
        name="drop_columns",
        family="structure",
        label="Supprimer des colonnes",
        params_model=ColumnsParams,
        kernel=k.op_drop_columns,
        columns=_columns_or_all,
        describe=lambda p: (
            f"Suppression {plural(len(p.columns), 'de la colonne', 'des colonnes')} "
            f"{quote_columns(p.columns)}"
        ),
        to_r=lambda p: f"df <- df %>% select(-all_of({r_value(p.columns)}))",
    )
)

register(
    Operation(
        name="fill_down_merged",
        family="structure",
        label="Recopier les cellules fusionnées",
        params_model=ColumnsParams,
        kernel=k.op_fill_down_merged,
        columns=_columns_or_all,
        describe=lambda p: (
            f"Recopie vers le bas des cellules fusionnées de {quote_columns(p.columns)}"
        ),
        to_r=lambda p: (
            f"df <- df %>% mutate(across(all_of({r_value(p.columns)}), "
            "~ ifelse(yr_vide(.x), NA, .x))) %>%\n"
            f'  fill(all_of({r_value(p.columns)}), .direction = "down")'
        ),
    )
)


class SplitTablesParams(Params):
    keep: int = Field(default=0, ge=0)
    header: bool = True


def _split_tables_post(before: pd.DataFrame, after: pd.DataFrame, p: Any) -> tuple[list[str], str]:
    count = len(k._table_blocks(before))
    note = (
        f"{count} {plural(count, 'tableau détecté', 'tableaux détectés')} dans la feuille ; "
        f"le tableau n°{p.keep + 1} a été conservé ({len(after)} lignes)."
    )
    warnings = []
    if count > 1:
        warnings.append(
            "Les autres tableaux de la feuille ont été écartés : importez-les séparément si besoin."
        )
    return warnings, note


register(
    Operation(
        name="split_tables",
        family="structure",
        label="Séparer les tableaux d'une feuille",
        params_model=SplitTablesParams,
        kernel=k.op_split_tables,
        kind="filter",
        post=_split_tables_post,
        describe=lambda p: (
            f"Conservation du tableau n°{p.keep + 1} de la feuille (séparation des tableaux)"
        ),
        to_r=lambda p: (
            "vides <- apply(df, 1, function(l) all(yr_vide(l)))\n"
            "blocs <- cumsum(!vides & c(TRUE, head(vides, -1)))\n"
            f"df <- df[!vides & blocs == {p.keep + 1}, ]"
            + (
                "\nentetes <- unlist(df[1, ], use.names = FALSE)\ndf <- df[-1, ]\n"
                "names(df) <- yr_noms_uniques(entetes)"
                if p.keep > 0 and p.header
                else ""
            )
        ),
    )
)


class RemoveTotalRowsParams(Params):
    column: str | None = None
    keywords: list[str] = Field(
        default_factory=lambda: ["Total", "Sous-total", "TOTAL"], min_length=1
    )


register(
    Operation(
        name="remove_total_rows",
        family="structure",
        label="Retirer les lignes de total",
        params_model=RemoveTotalRowsParams,
        kernel=k.op_remove_total_rows,
        kind="filter",
        columns=lambda p: [p.column] if p.column else [],
        describe=lambda p: (
            "Suppression des lignes de total ou de sous-total"
            + (f" (colonne « {p.column} »)" if p.column else "")
        ),
        to_r=lambda p: (
            f'motif_total <- paste0("(?i)^\\\\s*(", paste({r_value(p.keywords)}, collapse = "|"), ")(?!\\\\w)")\n'
            + (
                f"df <- df[!(!is.na({r_col(p.column)}) & str_detect({r_col(p.column)}, motif_total)), ]"
                if p.column
                else "lignes_total <- apply(df, 1, function(l) any(!is.na(l) & str_detect(l, motif_total)))\n"
                "df <- df[!lignes_total, ]"
            )
        ),
    )
)


class UnpivotParams(Params):
    id_columns: list[str] = Field(min_length=1)
    value_columns: list[str] | None = None
    var_name: str = "Variable"
    value_name: str = "Valeur"


register(
    Operation(
        name="unpivot",
        family="structure",
        label="Passer du format large au format long",
        params_model=UnpivotParams,
        kernel=k.op_unpivot,
        kind="reshape",
        columns=lambda p: list(p.id_columns) + list(p.value_columns or []),
        describe=lambda p: f"Passage au format long (identifiants : {quote_columns(p.id_columns)})",
        to_r=lambda p: (
            "df <- df %>% pivot_longer(cols = "
            + (
                f"all_of({r_value(p.value_columns)})"
                if p.value_columns
                else f"-all_of({r_value(p.id_columns)})"
            )
            + f", names_to = {r_str(p.var_name)}, values_to = {r_str(p.value_name)})"
        ),
    )
)


class PivotParams(Params):
    index: list[str] = Field(min_length=1)
    columns: str
    values: str
    aggfunc: Literal["first", "sum", "mean", "count", "min", "max"] = "first"

    @field_validator("index", mode="before")
    @classmethod
    def _as_list(cls, value: Any) -> Any:
        return [value] if isinstance(value, str) else value


_AGG_LABELS = {
    "first": "première valeur",
    "sum": "somme",
    "mean": "moyenne",
    "count": "nombre",
    "min": "minimum",
    "max": "maximum",
}
_AGG_R = {
    "first": "~ dplyr::first(na.omit(.x))",
    "sum": "sum",
    "mean": "mean",
    "count": "length",
    "min": "min",
    "max": "max",
}

register(
    Operation(
        name="pivot",
        family="structure",
        label="Passer du format long au format large",
        params_model=PivotParams,
        kernel=k.op_pivot,
        kind="reshape",
        columns=lambda p: list(p.index) + [p.columns, p.values],
        describe=lambda p: (
            f"Passage au format large : une colonne par valeur de « {p.columns} » "
            f"({_AGG_LABELS[p.aggfunc]} de « {p.values} »)"
        ),
        to_r=lambda p: (
            f"df <- df %>% pivot_wider(id_cols = all_of({r_value(p.index)}), names_from = {r_str(p.columns)}, "
            f"values_from = {r_str(p.values)}, values_fn = {_AGG_R[p.aggfunc]}, names_sort = TRUE)"
        ),
    )
)

# ---------------------------------------------------------------------------
# Types
# ---------------------------------------------------------------------------


class ToNumberParams(Params):
    column: str
    decimal: Literal[",", "."] = ","
    thousands: Literal[" ", ".", ",", "'", ""] = " "
    strip_symbols: bool = True

    @model_validator(mode="after")
    def _distinct(self) -> ToNumberParams:
        if self.decimal == self.thousands:
            raise ValueError(
                "le séparateur décimal et le séparateur de milliers doivent être différents"
            )
        return self


register(
    Operation(
        name="to_number",
        family="types",
        label="Convertir en nombre",
        params_model=ToNumberParams,
        kernel=k.op_to_number,
        columns=lambda p: [p.column],
        post=conversion_post,
        describe=lambda p: f"Conversion de la colonne {p.column} en nombre",
        to_r=lambda p: (
            f"{r_col(p.column)} <- yr_nombre({r_col(p.column)}, decimal = {r_str(p.decimal)}, "
            f"milliers = {r_str(p.thousands)}, retirer_symboles = {r_value(p.strip_symbols)})"
        ),
    )
)


def _date_format(fmt: str) -> str:
    """« %d/%m/%Y » → « JJ/MM/AAAA »."""
    names = {"%d": "JJ", "%m": "MM", "%Y": "AAAA", "%y": "AA", "%b": "mois", "%B": "mois", "%H": "HH", "%M": "MM", "%S": "SS"}
    for code, text in names.items():
        fmt = fmt.replace(code, text)
    return fmt


class ToDateParams(Params):
    column: str
    formats: list[str] = Field(default_factory=list)
    dayfirst: bool = True

    @field_validator("formats")
    @classmethod
    def _check_formats(cls, value: list[str]) -> list[str]:
        for fmt in value:
            if "%" not in fmt:
                raise ValueError(f"le format « {fmt} » doit utiliser les codes %d, %m, %Y…")
        return value


register(
    Operation(
        name="to_date",
        family="types",
        label="Convertir en date",
        params_model=ToDateParams,
        kernel=k.op_to_date,
        columns=lambda p: [p.column],
        post=conversion_post,
        safe=True,
        describe=lambda p: (
            f"Conversion de la colonne {p.column} en date"
            + (
                f" (format {', '.join(_date_format(f) for f in p.formats)})"
                if p.formats
                else (" (jour avant le mois)" if p.dayfirst else " (mois avant le jour)")
            )
        ),
        to_r=lambda p: (
            f"{r_col(p.column)} <- yr_date({r_col(p.column)}, formats = {r_value(p.formats) if p.formats else 'NULL'}, "
            f"jour_en_premier = {r_value(p.dayfirst)})"
        ),
    )
)


class ColumnParams(Params):
    column: str


register(
    Operation(
        name="excel_serial_to_date",
        family="types",
        label="Convertir un numéro de série Excel en date",
        params_model=ColumnParams,
        kernel=k.op_excel_serial_to_date,
        columns=lambda p: [p.column],
        post=conversion_post,
        describe=lambda p: f"Conversion des numéros de série Excel de {p.column} en dates",
        to_r=lambda p: f"{r_col(p.column)} <- yr_date_excel({r_col(p.column)})",
    )
)


class ToBooleanParams(Params):
    column: str
    true_values: list[str] | None = None
    false_values: list[str] | None = None

    @model_validator(mode="after")
    def _disjoint(self) -> ToBooleanParams:
        yes = {v.strip().casefold() for v in self.true_values or []}
        no = {v.strip().casefold() for v in self.false_values or []}
        if yes & no:
            raise ValueError("une même valeur ne peut pas signifier à la fois oui et non")
        return self


_DEFAULT_TRUE = ["oui", "o", "yes", "y", "vrai", "true", "1", "x"]
_DEFAULT_FALSE = ["non", "n", "no", "faux", "false", "0"]

register(
    Operation(
        name="to_boolean",
        family="types",
        label="Convertir en oui / non",
        params_model=ToBooleanParams,
        kernel=k.op_to_boolean,
        columns=lambda p: [p.column],
        post=conversion_post,
        describe=lambda p: f"Conversion de la colonne {p.column} en oui / non",
        to_r=lambda p: (
            f"cle <- yr_cle({r_col(p.column)})\n"
            f"{r_col(p.column)} <- case_when(cle %in% {r_value([v.strip().casefold() for v in p.true_values or _DEFAULT_TRUE])} ~ TRUE, "
            f"cle %in% {r_value([v.strip().casefold() for v in p.false_values or _DEFAULT_FALSE])} ~ FALSE, "
            "TRUE ~ NA)"
        ),
    )
)


class TextKeepZerosParams(Params):
    column: str
    width: int | None = Field(default=None, ge=1, le=64)


register(
    Operation(
        name="to_text_keep_zeros",
        family="types",
        label="Garder en texte (zéros en tête)",
        params_model=TextKeepZerosParams,
        kernel=k.op_to_text_keep_zeros,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Conservation de la colonne {p.column} en texte (zéros en tête préservés"
            + (f", {p.width} caractères)" if p.width else ")")
        ),
        to_r=lambda p: (
            f'{r_col(p.column)} <- str_replace(yr_texte({r_col(p.column)}), "^(\\\\d+)\\\\.0+$", "\\\\1")'
            + (
                f'\n{r_col(p.column)} <- ifelse(str_detect({r_col(p.column)}, "^\\\\d+$"), '
                f'str_pad({r_col(p.column)}, {p.width}, pad = "0"), {r_col(p.column)})'
                if p.width
                else ""
            )
        ),
    )
)

register(
    Operation(
        name="fix_scientific_notation",
        family="types",
        label="Corriger la notation scientifique",
        params_model=ColumnParams,
        kernel=k.op_fix_scientific_notation,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Correction de la notation scientifique dans {p.column} (6.22E+08 → 622000000)"
        ),
        to_r=lambda p: (
            f'sci <- !is.na({r_col(p.column)}) & str_detect({r_col(p.column)}, "^\\\\s*[-+]?\\\\d+([.,]\\\\d+)?[eE][-+]?\\\\d+\\\\s*$")\n'
            f'{r_col(p.column)}[sci] <- format(as.numeric(str_replace({r_col(p.column)}[sci], ",", ".")), '
            "scientific = FALSE, trim = TRUE, drop0trailing = TRUE)"
        ),
    )
)

# ---------------------------------------------------------------------------
# Valeurs manquantes
# ---------------------------------------------------------------------------


class StandardizeMissingParams(Params):
    columns: list[str] | None = None
    values: list[str] | None = None


register(
    Operation(
        name="standardize_missing",
        family="missing",
        label="Uniformiser les faux vides",
        params_model=StandardizeMissingParams,
        kernel=k.op_standardize_missing,
        columns=_columns_or_all,
        safe=True,
        describe=lambda p: (
            f"Remplacement des faux vides (N/A, -, néant…) par des vides dans {quote_columns(p.columns)}"
        ),
        to_r=lambda p: (
            "faux_vides <- str_to_lower(str_trim("
            + r_value(
                p.values
                if p.values is not None
                else [
                    "NA",
                    "N/A",
                    "N.A.",
                    "n/a",
                    "na",
                    "NaN",
                    "nan",
                    "null",
                    "NULL",
                    "None",
                    "-",
                    "--",
                    "?",
                    "#N/A",
                    "N.D.",
                    "nd",
                    "ND",
                    "néant",
                    "Néant",
                    "vide",
                    "non renseigné",
                ]
            )
            + "))\n"
            f"df <- df %>% mutate(across(all_of({_r_columns(p.columns)}), "
            "~ ifelse(yr_vide(.x) | str_to_lower(str_trim(.x)) %in% faux_vides, NA_character_, .x)))"
        ),
    )
)


class ReplaceSentinelParams(Params):
    column: str
    values: list[str | float] = Field(min_length=1)


register(
    Operation(
        name="replace_sentinel",
        family="missing",
        label="Remplacer les codes de valeur manquante",
        params_model=ReplaceSentinelParams,
        kernel=k.op_replace_sentinel,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Mise à vide de {', '.join(f'« {v} »' for v in p.values)} dans {p.column}"
        ),
        to_r=lambda p: (
            f"codes <- {r_value([str(k._scalar_text(v)) for v in p.values])}\n"
            f"sentinelle <- !is.na({r_col(p.column)}) & (yr_cle({r_col(p.column)}) %in% str_to_lower(codes) | "
            f'yr_nombre(yr_texte({r_col(p.column)}), decimal = ".", milliers = "", retirer_symboles = FALSE) %in% '
            "suppressWarnings(as.numeric(codes)))\n"
            f"{r_col(p.column)}[sentinelle] <- NA"
        ),
    )
)


class ImputeParams(Params):
    column: str
    method: Literal[
        "mean",
        "median",
        "mode",
        "constant",
        "ffill",
        "bfill",
        "interpolate",
        "group_mean",
        "group_median",
    ]
    value: str | float | int | bool | None = None
    group_column: str | None = None

    @model_validator(mode="after")
    def _constant_value(self) -> ImputeParams:
        if self.method == "constant" and self.value is None:
            raise ValueError("la méthode « valeur fixe » demande une valeur (value)")
        if self.method in ("group_mean", "group_median") and not self.group_column:
            raise ValueError("cette méthode demande la colonne qui définit les groupes")
        return self


_IMPUTE_LABELS = {
    "mean": "la moyenne",
    "median": "la médiane",
    "mode": "la valeur la plus fréquente",
    "constant": "une valeur fixe",
    "ffill": "la valeur précédente",
    "bfill": "la valeur suivante",
    "interpolate": "une valeur intermédiaire entre la précédente et la suivante",
    "group_mean": "la moyenne de leur groupe",
    "group_median": "la médiane de leur groupe",
}


def _impute_label(p: ImputeParams) -> str:
    label = _IMPUTE_LABELS[p.method]
    return f"{label} (« {p.group_column} »)" if p.method.startswith("group_") else label


def _impute_post(before: pd.DataFrame, after: pd.DataFrame, p: Any) -> tuple[list[str], str]:
    filled = 0
    used = None
    for old, new in zip(before[p.column].tolist(), after[p.column].tolist(), strict=True):
        if k._is_blank(old) and not k._isna(new):
            filled += 1
            used = new if used is None else used
    shown = ""
    if p.method in ("mean", "median", "mode", "constant") and used is not None:
        shown = f" ({format_value(k._scalar_text(used) if not isinstance(used, float) else used)})"
    warning = (
        f"Attention : {filled} {plural(filled, 'valeur manquante', 'valeurs manquantes')} de "
        f"« {p.column} » {plural(filled, 'a été remplacée', 'ont été remplacées')} par "
        f"{_impute_label(p)}{shown}. Il s'agit d'une hypothèse : ces valeurs sont "
        "estimées, pas observées. Signalez-le dans vos rapports."
    )
    return [warning], ""


NUMERIC_IMPUTE = ("mean", "median", "group_mean", "group_median", "interpolate")


def _impute_r(p: ImputeParams) -> str:
    col = r_col(p.column)
    if p.method == "mean":
        return f"{col}[is.na({col})] <- mean({col}, na.rm = TRUE)"
    if p.method == "median":
        return f"{col}[is.na({col})] <- median({col}, na.rm = TRUE)"
    if p.method == "mode":
        return (
            f"presentes <- {col}[!yr_vide({col})]\n"
            "valeur_mode <- names(sort(table(factor(presentes, levels = unique(presentes))), decreasing = TRUE))[1]\n"
            f"{col}[yr_vide({col})] <- valeur_mode"
        )
    if p.method == "constant":
        return f"{col}[yr_vide({col})] <- {r_value(p.value)}"
    if p.method.startswith("group_"):
        how = "mean" if p.method == "group_mean" else "median"
        group = r_col(p.group_column or "")
        return (
            f"groupes <- ifelse(yr_vide({group}), \"\", yr_texte({group}))\n"
            f"par_groupe <- ave({col}, groupes, FUN = function(x) {how}(x, na.rm = TRUE))\n"
            f"generale <- {how}({col}, na.rm = TRUE)\n"
            f"{col} <- ifelse(is.na({col}), ifelse(is.na(par_groupe), generale, par_groupe), {col})"
        )
    if p.method == "interpolate":
        return (
            f"rangs <- which(!is.na({col}))\n"
            f"if (length(rangs) > 1) {col} <- "
            f"approx(rangs, {col}[rangs], xout = seq_along({col}))$y"
        )
    way = "up" if p.method == "bfill" else "down"
    return (
        f"{col}[yr_vide({col})] <- NA\n"
        f'df <- df %>% fill(all_of({r_str(p.column)}), .direction = "{way}")'
    )


register(
    Operation(
        name="impute",
        family="missing",
        label="Compléter les valeurs manquantes",
        params_model=ImputeParams,
        kernel=k.op_impute,
        columns=lambda p: [p.column] + ([p.group_column] if p.group_column else []),
        post=_impute_post,
        describe=lambda p: (
            f"Vides de {p.column} remplacés par {_impute_label(p)}"
            + (f" ({format_value(p.value)})" if p.method == "constant" else "")
            + ", à titre d'estimation"
        ),
        to_r=lambda p: (
            "# Attention : l'imputation est une hypothèse (valeurs estimées, pas observées).\n"
            + (f"{r_col(p.column)} <- yr_nombre({r_col(p.column)})\n" if p.method in NUMERIC_IMPUTE else "")
            + _impute_r(p)
        ),
    )
)


class DropMissingRowsParams(Params):
    columns: list[str] = Field(min_length=1)
    how: Literal["any", "all"] = "any"


register(
    Operation(
        name="drop_missing_rows",
        family="missing",
        label="Supprimer les lignes incomplètes",
        params_model=DropMissingRowsParams,
        kernel=k.op_drop_missing_rows,
        kind="filter",
        columns=lambda p: list(p.columns),
        describe=lambda p: (
            "Suppression des lignes sans valeur pour "
            + ("tout ou partie de " if p.how == "any" and len(p.columns) > 1 else "")
            + quote_columns(p.columns)
        ),
        to_r=lambda p: (
            f"df <- df %>% filter(!if_{p.how}(all_of({r_value(p.columns)}), yr_vide))"
        ),
    )
)


class FlagMissingParams(Params):
    column: str
    flag_column: str | None = None


register(
    Operation(
        name="flag_missing",
        family="missing",
        label="Signaler les valeurs manquantes",
        params_model=FlagMissingParams,
        kernel=k.op_flag_missing,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Ajout de la colonne indicatrice « {p.flag_column or p.column + ' manquant'} »"
        ),
        to_r=lambda p: (
            f"df <- yr_inserer_apres(df, {r_str(p.column)}, {r_str(p.flag_column or p.column + ' manquant')}, "
            f"yr_vide({r_col(p.column)}))"
        ),
    )
)

# ---------------------------------------------------------------------------
# Écriture et normalisation
# ---------------------------------------------------------------------------


class OptionalColumnsParams(Params):
    columns: list[str] | None = None


def _text_r(columns: list[str] | None, expression: str) -> str:
    return f"df <- df %>% mutate(across(all_of({_r_columns(columns)}), ~ {expression}))"


register(
    Operation(
        name="trim",
        family="text",
        label="Retirer les espaces en début et fin",
        params_model=OptionalColumnsParams,
        kernel=k.op_trim,
        columns=_columns_or_all,
        safe=True,
        describe=lambda p: (
            f"Suppression des espaces en début et fin de texte dans {quote_columns(p.columns)}"
        ),
        to_r=lambda p: _text_r(p.columns, "str_trim(.x)"),
    )
)

register(
    Operation(
        name="collapse_spaces",
        family="text",
        label="Réduire les espaces multiples",
        params_model=OptionalColumnsParams,
        kernel=k.op_collapse_spaces,
        columns=_columns_or_all,
        safe=True,
        describe=lambda p: (
            f"Remplacement des espaces multiples par un seul espace dans {quote_columns(p.columns)}"
        ),
        to_r=lambda p: _text_r(p.columns, 'str_replace_all(.x, "\\\\s+", " ")'),
    )
)


class ChangeCaseParams(Params):
    columns: list[str] | None = None
    mode: Literal["lower", "upper", "title", "sentence"] = "title"


_CASE_LABELS = {
    "lower": "minuscules",
    "upper": "majuscules",
    "title": "majuscule à chaque mot",
    "sentence": "majuscule en début de phrase",
}
_CASE_R = {
    "lower": "str_to_lower(.x)",
    "upper": "str_to_upper(.x)",
    "title": "yr_titre(.x)",
    "sentence": "yr_phrase(.x)",
}

register(
    Operation(
        name="change_case",
        family="text",
        label="Changer la casse",
        params_model=ChangeCaseParams,
        kernel=k.op_change_case,
        columns=_columns_or_all,
        safe=True,
        describe=lambda p: f"Mise en forme ({_CASE_LABELS[p.mode]}) de {quote_columns(p.columns)}",
        to_r=lambda p: _text_r(p.columns, _CASE_R[p.mode]),
    )
)

register(
    Operation(
        name="fix_encoding",
        family="text",
        label="Réparer les accents mal encodés",
        params_model=OptionalColumnsParams,
        kernel=k.op_fix_encoding,
        columns=_columns_or_all,
        safe=True,
        describe=lambda p: (
            f"Réparation des caractères mal encodés (Ã© → é) dans {quote_columns(p.columns)}"
        ),
        to_r=lambda p: (
            "# Équivalent approché de ftfy : on retente un décodage latin-1 -> UTF-8.\n"
            'reparer <- function(x) { y <- iconv(x, from = "UTF-8", to = "latin1"); '
            'Encoding(y) <- "UTF-8"; ifelse(!is.na(y) & validUTF8(y) & str_detect(x, "[\\u00c2\\u00c3]"), y, x) }\n'
            + _text_r(p.columns, "reparer(.x)")
        ),
    )
)

register(
    Operation(
        name="remove_invisible_chars",
        family="text",
        label="Retirer les caractères invisibles",
        params_model=OptionalColumnsParams,
        kernel=k.op_remove_invisible_chars,
        columns=_columns_or_all,
        safe=True,
        describe=lambda p: f"Suppression des caractères invisibles dans {quote_columns(p.columns)}",
        to_r=lambda p: _text_r(
            p.columns,
            'str_remove_all(str_replace_all(.x, "[\\u00a0\\u202f\\u2007\\u2009]", " "), '
            '"[\\\\p{Cf}\\\\x{0000}-\\\\x{0008}\\\\x{000B}\\\\x{000C}\\\\x{000E}-\\\\x{001F}\\\\x{007F}-\\\\x{009F}]")',
        ),
    )
)


class MapValuesParams(Params):
    column: str
    mapping: dict[str, str] = Field(min_length=1)
    case_insensitive: bool = True


register(
    Operation(
        name="map_values",
        family="text",
        label="Remplacer des valeurs (table de correspondance)",
        params_model=MapValuesParams,
        kernel=k.op_map_values,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Harmonisation de {len(p.mapping)} {plural(len(p.mapping), 'valeur')} de {p.column}"
            + (
                f" (ex. « {next(iter(p.mapping))} » → « {next(iter(p.mapping.values()))} »)"
                if p.mapping
                else ""
            )
        ),
        to_r=lambda p: (
            f"correspondance <- {r_value({k._match_key(a, p.case_insensitive): b for a, b in p.mapping.items()})}\n"
            f"cle <- yr_cle_correspondance(yr_texte({r_col(p.column)}), {r_value(p.case_insensitive)})\n"
            f"{r_col(p.column)} <- ifelse(!is.na(cle) & cle %in% names(correspondance), "
            f"unlist(correspondance[cle]), yr_texte({r_col(p.column)}))"
        ),
    )
)


class SplitColumnParams(Params):
    column: str
    separator: str = Field(min_length=1)
    into: list[str] = Field(min_length=2)
    keep_original: bool = True

    @field_validator("into")
    @classmethod
    def _unique(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("les noms des nouvelles colonnes doivent être différents")
        return value


register(
    Operation(
        name="split_column",
        family="text",
        label="Découper une colonne",
        params_model=SplitColumnParams,
        kernel=k.op_split_column,
        columns=lambda p: [p.column],
        describe=lambda p: (
            f"Découpage de {p.column} en {quote_columns(p.into)} (séparateur « {p.separator} »)"
        ),
        to_r=lambda p: (
            f"df <- df %>% separate_wider_delim({r_str(p.column)}, delim = {r_str(p.separator)}, "
            f'names = {r_value(p.into)}, too_few = "align_start", too_many = "merge", '
            f"cols_remove = {r_value(not p.keep_original)})\n"
            f'df <- df %>% mutate(across(all_of({r_value(p.into)}), ~ na_if(str_trim(.x), "")))'
        ),
    )
)


class MergeColumnsParams(Params):
    columns: list[str] = Field(min_length=2)
    into: str = Field(min_length=1)
    separator: str = " "
    drop_originals: bool = False


register(
    Operation(
        name="merge_columns",
        family="text",
        label="Fusionner des colonnes",
        params_model=MergeColumnsParams,
        kernel=k.op_merge_columns,
        columns=lambda p: list(p.columns),
        describe=lambda p: f"Fusion de {quote_columns(p.columns)} dans « {p.into} »",
        to_r=lambda p: (
            f"df <- df %>% unite({r_str(p.into)}, all_of({r_value(p.columns)}), sep = {r_str(p.separator)}, "
            f"remove = {r_value(p.drop_originals)}, na.rm = TRUE)\n"
            f'{r_col(p.into)} <- na_if({r_col(p.into)}, "")'
        ),
    )
)


class ExtractPatternParams(Params):
    column: str
    regex: str = Field(min_length=1)
    into: str = Field(min_length=1)
    ignore_case: bool = False

    @field_validator("regex")
    @classmethod
    def _valid_regex(cls, value: str) -> str:
        try:
            re.compile(value)
        except re.error as exc:
            raise ValueError(
                f"le motif « {value} » n'est pas une expression régulière valide"
            ) from exc
        return value


register(
    Operation(
        name="extract_pattern",
        family="text",
        label="Extraire un motif",
        params_model=ExtractPatternParams,
        kernel=k.op_extract_pattern,
        columns=lambda p: [p.column],
        describe=lambda p: f"Extraction du motif « {p.regex} » de {p.column} vers « {p.into} »",
        to_r=lambda p: (
            f"motif <- regex({r_str(p.regex)}, ignore_case = {r_value(p.ignore_case)})\n"
            f"extrait <- str_match(yr_texte({r_col(p.column)}), motif)\n"
            f"df <- yr_inserer_apres(df, {r_str(p.column)}, {r_str(p.into)}, "
            "if (ncol(extrait) > 1) extrait[, 2] else extrait[, 1])"
        ),
    )
)
