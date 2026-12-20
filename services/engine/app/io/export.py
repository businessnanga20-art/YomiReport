"""Export des données propres (section 6.7) : Excel avec dictionnaire, et CSV."""

from __future__ import annotations

import datetime
import io
import math
from typing import Any

import numpy as np
import pandas as pd
import xlsxwriter

DATA_SHEET = "Données"
DICTIONARY_SHEET = "Dictionnaire des données"
DICTIONARY_HEADERS = ["Colonne", "Rôle", "Type", "Description", "Valeurs manquantes"]
ALLOWED_SEPARATORS = {";", ",", "\t"}
MAX_EXCEL_ROWS = 1_048_575


class ExportError(ValueError):
    """Erreur d'export (message en français)."""


def type_label(series: pd.Series) -> str:
    """Type de colonne en français."""
    if pd.api.types.is_bool_dtype(series):
        return "Oui / non"
    if pd.api.types.is_integer_dtype(series):
        return "Nombre entier"
    if pd.api.types.is_float_dtype(series):
        return "Nombre décimal"
    if pd.api.types.is_datetime64_any_dtype(series):
        return "Date"
    return "Texte"


def _is_missing(value: Any) -> bool:
    if value is None or value is pd.NA or value is pd.NaT:
        return True
    if isinstance(value, float) and math.isnan(value):
        return True
    return isinstance(value, str) and not value.strip()


def build_dictionary(
    df: pd.DataFrame, dictionary: list[dict[str, Any]] | None = None
) -> list[dict[str, Any]]:
    """Complète le dictionnaire fourni : une entrée par colonne, dans l'ordre du tableau."""
    given = {
        str(entry.get("column")): entry
        for entry in dictionary or []
        if entry.get("column") is not None
    }
    entries = []
    for column in df.columns:
        entry = given.get(str(column), {})
        missing = entry.get("missing")
        if missing is None:
            missing = int(sum(1 for v in df[column].tolist() if _is_missing(v)))
        entries.append(
            {
                "column": str(column),
                "role": entry.get("role") or "",
                "type": entry.get("type") or type_label(df[column]),
                "description": entry.get("description") or "",
                "missing": missing,
            }
        )
    return entries


def _cell_value(value: Any) -> Any:
    if _is_missing(value) and not isinstance(value, str):
        return None
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, (np.floating, float)):
        number = float(value)
        return None if math.isnan(number) or math.isinf(number) else number
    if isinstance(value, pd.Timestamp):
        return value.to_pydatetime()
    return value


def export_xlsx(df: pd.DataFrame, dictionary: list[dict[str, Any]] | None = None) -> bytes:
    """Classeur Excel : feuille « Données » + feuille « Dictionnaire des données »."""
    if len(df) > MAX_EXCEL_ROWS:
        raise ExportError(
            f"Le tableau compte {len(df)} lignes : Excel est limité à {MAX_EXCEL_ROWS} lignes. "
            "Exportez plutôt en CSV."
        )
    buffer = io.BytesIO()
    workbook = xlsxwriter.Workbook(
        buffer,
        {
            "in_memory": True,
            "strings_to_formulas": False,
            "strings_to_urls": False,
            "strings_to_numbers": False,
        },
    )
    header = workbook.add_format(
        {
            "bold": True,
            "font_color": "#FFFFFF",
            "bg_color": "#1E293B",
            "border": 1,
            "border_color": "#CBD5E1",
            "valign": "vcenter",
            "text_wrap": True,
        }
    )
    date_format = workbook.add_format({"num_format": "dd/mm/yyyy"})
    datetime_format = workbook.add_format({"num_format": "dd/mm/yyyy hh:mm"})
    integer_format = workbook.add_format({"num_format": "#,##0"})
    decimal_format = workbook.add_format({"num_format": "#,##0.00"})
    wrap = workbook.add_format({"text_wrap": True, "valign": "top"})

    sheet = workbook.add_worksheet(DATA_SHEET)
    columns = list(df.columns)
    for col_index, column in enumerate(columns):
        sheet.write_string(0, col_index, str(column), header)
    for col_index, column in enumerate(columns):
        series = df[column]
        is_datetime = pd.api.types.is_datetime64_any_dtype(series)
        has_time = False
        if is_datetime:
            present = series.dropna()
            has_time = bool(len(present)) and bool(
                ((present.dt.hour != 0) | (present.dt.minute != 0) | (present.dt.second != 0)).any()
            )
        number_format = None
        if pd.api.types.is_integer_dtype(series):
            number_format = integer_format
        elif pd.api.types.is_float_dtype(series):
            number_format = decimal_format
        for row_index, raw in enumerate(series.tolist(), start=1):
            value = _cell_value(raw)
            if value is None:
                continue
            if isinstance(value, bool):
                sheet.write_boolean(row_index, col_index, value)
            elif isinstance(value, (int, float)):
                sheet.write_number(row_index, col_index, value, number_format)
            elif isinstance(value, (datetime.datetime, datetime.date)):
                sheet.write_datetime(
                    row_index, col_index, value, datetime_format if has_time else date_format
                )
            else:
                sheet.write_string(row_index, col_index, str(value))
        sample = [str(v) for v in series.head(500).tolist() if not _is_missing(v)]
        width = max([len(str(column))] + [len(s) for s in sample]) + 2
        if is_datetime:
            width = max(width if has_time else 12, len(str(column)) + 2)
        sheet.set_column(col_index, col_index, min(max(width, 8), 50))
    sheet.set_row(0, 22)
    sheet.freeze_panes(1, 0)
    if columns:
        sheet.autofilter(0, 0, max(len(df), 1), len(columns) - 1)

    dict_sheet = workbook.add_worksheet(DICTIONARY_SHEET)
    for col_index, title in enumerate(DICTIONARY_HEADERS):
        dict_sheet.write_string(0, col_index, title, header)
    for row_index, entry in enumerate(build_dictionary(df, dictionary), start=1):
        dict_sheet.write_string(row_index, 0, entry["column"])
        dict_sheet.write_string(row_index, 1, str(entry["role"]))
        dict_sheet.write_string(row_index, 2, str(entry["type"]))
        dict_sheet.write_string(row_index, 3, str(entry["description"]), wrap)
        dict_sheet.write_number(row_index, 4, float(entry["missing"]), integer_format)
    for col_index, width in enumerate([30, 18, 16, 60, 20]):
        dict_sheet.set_column(col_index, col_index, width)
    dict_sheet.set_row(0, 22)
    dict_sheet.freeze_panes(1, 0)

    workbook.close()
    return buffer.getvalue()


def _csv_text(value: Any, decimal: str, has_time: bool) -> str:
    if _is_missing(value) and not isinstance(value, str):
        return ""
    if isinstance(value, (np.bool_, bool)):
        return "Oui" if value else "Non"
    if isinstance(value, (pd.Timestamp, datetime.datetime)):
        return value.strftime("%Y-%m-%d %H:%M:%S" if has_time else "%Y-%m-%d")
    if isinstance(value, (np.integer, int)):
        return str(int(value))
    if isinstance(value, (np.floating, float)):
        number = float(value)
        if math.isnan(number) or math.isinf(number):
            return ""
        text = str(int(number)) if number.is_integer() and abs(number) < 2**53 else repr(number)
        return text.replace(".", decimal) if decimal != "." else text
    return str(value)


def export_csv(
    df: pd.DataFrame, sep: str = ";", bom: bool = True, decimal: str | None = None
) -> bytes:
    """CSV en UTF-8 (avec BOM par défaut, pour qu'Excel affiche bien les accents).

    Le séparateur décimal vaut « , » avec le séparateur « ; » (usage français), « . » sinon.
    """
    if sep not in ALLOWED_SEPARATORS:
        raise ExportError(
            "Séparateur non pris en charge : choisissez « ; », « , » ou une tabulation."
        )
    decimal = decimal or ("," if sep == ";" else ".")
    if decimal == sep:
        raise ExportError("Le séparateur décimal doit être différent du séparateur de colonnes.")
    text = pd.DataFrame(index=df.index)
    for column in df.columns:
        series = df[column]
        has_time = False
        if pd.api.types.is_datetime64_any_dtype(series):
            present = series.dropna()
            has_time = bool(len(present)) and bool(
                ((present.dt.hour != 0) | (present.dt.minute != 0) | (present.dt.second != 0)).any()
            )
        text[column] = [_csv_text(v, decimal, has_time) for v in series.tolist()]
    output = text.to_csv(sep=sep, index=False, lineterminator="\r\n")
    return output.encode("utf-8-sig" if bom else "utf-8")
