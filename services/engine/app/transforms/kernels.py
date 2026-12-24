"""Noyaux de transformation : fonctions pandas pures.

Chaque opération du plan de correction est implémentée ici par une fonction
``op_<nom>(df, **params) -> DataFrame``. Ces fonctions :

- ne modifient jamais le DataFrame reçu (elles renvoient une copie) ;
- travaillent par position de ligne (jamais par étiquette d'index) ;
- ne dépendent que des modules importés en tête de ce fichier (et, pour
  certaines, de ftfy / phonenumbers / email_validator importés localement).

Le code source de ces fonctions est recopié tel quel dans le script Python
exporté (section 6.6 du cahier des charges) : le script exporté et la
plateforme exécutent donc exactement le même code. Les messages d'erreur sont
en français car ils sont affichés à l'utilisateur.
"""

import collections
import datetime
import decimal
import hashlib
import math
import re
import unicodedata

import numpy as np
import pandas as pd

# ---------------------------------------------------------------------------
# Utilitaires communs
# ---------------------------------------------------------------------------


def _isna(value):
    """Vrai si la valeur est vide (None, NaN, NA, NaT)."""
    if value is None or value is pd.NA or value is pd.NaT:
        return True
    if isinstance(value, float) and math.isnan(value):
        return True
    return isinstance(value, np.datetime64) and np.isnat(value)


def _values(series):
    """Liste des valeurs Python d'une colonne, les vides étant remplacés par None."""
    return [None if _isna(v) else v for v in series.tolist()]


def _is_blank(value):
    """Vrai si la valeur est vide ou ne contient que des espaces."""
    return value is None or _isna(value) or (isinstance(value, str) and not value.strip())


def _is_number_dtype(series):
    return pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series)


def _is_textual(series):
    """Vrai si la colonne contient du texte (et non des nombres, dates ou booléens)."""
    return not (
        pd.api.types.is_numeric_dtype(series)
        or pd.api.types.is_bool_dtype(series)
        or pd.api.types.is_datetime64_any_dtype(series)
    )


def _require_columns(df, columns):
    missing = [c for c in columns if c not in df.columns]
    if missing:
        names = ", ".join(f"« {c} »" for c in missing)
        if len(missing) == 1:
            raise ValueError(f"La colonne {names} est introuvable.")
        raise ValueError(f"Les colonnes {names} sont introuvables.")


def _require_numeric(df, column):
    if not _is_number_dtype(df[column]):
        raise ValueError(
            f"La colonne « {column} » n'est pas numérique : convertissez-la d'abord en nombre."
        )


def _with_numbers(df, column):
    """Colonne de nombres stockée en texte (cas courant à l'import) : convertie à la volée.

    Aucune valeur n'est perdue : si une seule cellule n'est pas un nombre simple, rien ne change
    et le message « convertissez-la d'abord » s'affiche.
    """
    series = df[column]
    if not _is_textual(series):
        return df
    texts = [None if _is_blank(v) else v for v in _values(series)]
    parsed = [None if v is None else _parse_number(v, ",", " ", False) for v in texts]
    known = sum(v is not None for v in texts)
    if not known or known != sum(n is not None for n in parsed):
        return df
    out = df.copy()
    out[column] = _number_series(parsed, series.index)
    return out


def _require_datetime(df, column):
    if not pd.api.types.is_datetime64_any_dtype(df[column]):
        raise ValueError(
            f"La colonne « {column} » n'est pas une date : convertissez-la d'abord en date."
        )


def _scalar_text(value):
    """Représentation texte stable d'une valeur (None si vide)."""
    if _isna(value):
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, (bool, np.bool_)):
        return "VRAI" if value else "FAUX"
    if isinstance(value, (float, np.floating)):
        value = float(value)
        if value.is_integer() and abs(value) < 2**53:
            return str(int(value))
        return repr(value)
    if isinstance(value, (pd.Timestamp, datetime.datetime)):
        ts = pd.Timestamp(value)
        if ts.hour == 0 and ts.minute == 0 and ts.second == 0 and ts.microsecond == 0:
            return ts.strftime("%Y-%m-%d")
        return ts.strftime("%Y-%m-%d %H:%M:%S")
    return str(value)


def _text_series(values, index):
    return pd.Series(values, index=index, dtype="string")


def _number_series(values, index):
    """Colonne numérique : Int64 si toutes les valeurs sont entières, sinon Float64."""
    clean = []
    for v in values:
        if v is None or _isna(v):
            clean.append(None)
        elif isinstance(v, float) and math.isinf(v):
            clean.append(None)
        else:
            clean.append(v)
    present = [v for v in clean if v is not None]
    if present and all(float(v).is_integer() and abs(float(v)) < 2**53 for v in present):
        return pd.Series([None if v is None else int(v) for v in clean], index=index, dtype="Int64")
    return pd.Series([None if v is None else float(v) for v in clean], index=index, dtype="Float64")


def _datetime_series(values, index):
    obj = pd.Series([None if _isna(v) else v for v in values], index=index, dtype=object)
    return pd.to_datetime(obj).astype("datetime64[ns]")


def _finalize(series):
    """Convertit une colonne vers un type compatible Parquet (types pandas « nullables »)."""
    if pd.api.types.is_bool_dtype(series):
        return series.astype("boolean")
    if pd.api.types.is_integer_dtype(series):
        return series.astype("Int64")
    if pd.api.types.is_float_dtype(series):
        return series.astype("Float64")
    if pd.api.types.is_datetime64_any_dtype(series):
        if getattr(series.dt, "tz", None) is not None:
            series = series.dt.tz_localize(None)
        return series.astype("datetime64[ns]")
    values = _values(series)
    present = [v for v in values if v is not None]
    if present and all(isinstance(v, (bool, np.bool_)) for v in present):
        return pd.Series(values, index=series.index, dtype="boolean")
    if present and all(
        isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_))
        for v in present
    ):
        return _number_series([None if v is None else float(v) for v in values], series.index)
    if present and all(isinstance(v, (pd.Timestamp, datetime.datetime)) for v in present):
        return _datetime_series(values, series.index)
    return _text_series([_scalar_text(v) for v in values], series.index)


def _map_text(series, fn):
    """Applique ``fn`` à chaque texte non vide ; les colonnes non textuelles sont inchangées."""
    if not _is_textual(series):
        return series
    out = []
    for v in _values(series):
        out.append(None if v is None else fn(v if isinstance(v, str) else _scalar_text(v)))
    return _text_series(out, series.index)


def _text_columns(df, columns):
    if columns:
        _require_columns(df, columns)
        return list(columns)
    return [c for c in df.columns if _is_textual(df[c])]


def _unique_names(names):
    """Noms de colonnes non vides et uniques (« Colonne 3 », « Nom (2) »…)."""
    result = []
    seen = set()
    for i, name in enumerate(names):
        base = "" if _isna(name) else str(_scalar_text(name)).strip()
        if not base:
            base = f"Colonne {i + 1}"
        candidate = base
        k = 2
        while candidate in seen:
            candidate = f"{base} ({k})"
            k += 1
        seen.add(candidate)
        result.append(candidate)
    return result


def _insert_after(df, anchor, name, series):
    """Insère (ou remplace) la colonne ``name`` juste après ``anchor``."""
    out = df.copy()
    if name in out.columns:
        out[name] = series
        return out
    position = list(out.columns).index(anchor) + 1 if anchor in out.columns else len(out.columns)
    out.insert(position, name, series)
    return out


def _empty_row_mask(df):
    if df.shape[1] == 0:
        return np.ones(len(df), dtype=bool)
    mask = np.ones(len(df), dtype=bool)
    for column in df.columns:
        mask &= np.array([_is_blank(v) for v in _values(df[column])], dtype=bool)
    return mask


def _row_positions_mask(df, rows):
    mask = np.zeros(len(df), dtype=bool)
    for r in rows or []:
        if r < 0 or r >= len(df):
            raise ValueError(f"La ligne {r} n'existe pas (le tableau compte {len(df)} lignes).")
        mask[r] = True
    return mask


# ---------------------------------------------------------------------------
# Conditions (utilisées par drop_rows, flag_rows, set_null_if)
# ---------------------------------------------------------------------------


def _compare(a, op, b):
    try:
        if op == "eq":
            return a == b
        if op == "ne":
            return a != b
        if op == "lt":
            return a < b
        if op == "le":
            return a <= b
        if op == "gt":
            return a > b
        if op == "ge":
            return a >= b
    except TypeError:
        return False
    raise ValueError(f"Opérateur de comparaison inconnu : « {op} ».")


def _condition_mask(df, condition):
    """Masque booléen (numpy) des lignes qui vérifient la condition."""
    if condition.get("all"):
        mask = np.ones(len(df), dtype=bool)
        for sub in condition["all"]:
            mask &= _condition_mask(df, sub)
        return mask
    if condition.get("any"):
        mask = np.zeros(len(df), dtype=bool)
        for sub in condition["any"]:
            mask |= _condition_mask(df, sub)
        return mask
    if condition.get("not"):
        return ~_condition_mask(df, condition["not"])
    column = condition.get("column")
    op = condition.get("op")
    value = condition.get("value")
    _require_columns(df, [column])
    series = df[column]
    values = _values(series)
    if op == "is_null":
        return np.array([_is_blank(v) for v in values], dtype=bool)
    if op == "not_null":
        return np.array([not _is_blank(v) for v in values], dtype=bool)
    if op in ("contains", "starts_with", "regex"):
        needle = "" if value is None else str(value)
        if op == "regex":
            pattern = re.compile(needle)
        result = []
        for v in values:
            text = _scalar_text(v)
            if text is None:
                result.append(False)
            elif op == "contains":
                result.append(needle.casefold() in text.casefold())
            elif op == "starts_with":
                result.append(text.strip().casefold().startswith(needle.strip().casefold()))
            else:
                result.append(pattern.search(text) is not None)
        return np.array(result, dtype=bool)
    if op in ("in", "not_in"):
        options = value if isinstance(value, (list, tuple)) else [value]
        keys = {str(_scalar_text(o)).strip().casefold() for o in options if not _isna(o)}
        hits = []
        for v in values:
            text = _scalar_text(v)
            hits.append(text is not None and text.strip().casefold() in keys)
        hits = np.array(hits, dtype=bool)
        return hits if op == "in" else ~hits
    if _is_number_dtype(series):
        target = _parse_number(value, ".", "", True) if isinstance(value, str) else value
        if target is None:
            raise ValueError(f"La valeur « {value} » n'est pas un nombre.")
        return np.array(
            [v is not None and bool(_compare(v, op, target)) for v in values], dtype=bool
        )
    if pd.api.types.is_datetime64_any_dtype(series):
        target = pd.Timestamp(value)
        return np.array(
            [v is not None and bool(_compare(pd.Timestamp(v), op, target)) for v in values],
            dtype=bool,
        )
    if op in ("eq", "ne"):
        target = "" if value is None else str(_scalar_text(value)).strip()
        result = []
        for v in values:
            text = _scalar_text(v)
            if text is None:
                result.append(op == "ne")
            else:
                result.append(bool(_compare(text.strip(), op, target)))
        return np.array(result, dtype=bool)
    target = _parse_number(value, ",", " ", True) if isinstance(value, str) else value
    if target is None:
        raise ValueError(f"La valeur « {value} » n'est pas un nombre.")
    result = []
    for v in values:
        number = _parse_number(v, ",", " ", True)
        result.append(number is not None and bool(_compare(number, op, target)))
    return np.array(result, dtype=bool)


# ---------------------------------------------------------------------------
# Lecture du fichier brut (identique sur la plateforme et dans le script)
# ---------------------------------------------------------------------------


def read_raw_file(path, format="csv", sheet=None, header_row=0, encoding="utf-8", delimiter=","):
    """Lit le fichier brut en gardant toutes les cellules comme du texte."""
    if format == "csv":
        raw = pd.read_csv(
            path,
            sep=delimiter,
            encoding=encoding,
            header=None,
            dtype=str,
            keep_default_na=False,
            na_filter=False,
            skip_blank_lines=False,
        )
    elif format in ("xlsx", "xls"):
        raw = pd.read_excel(
            path,
            sheet_name=0 if sheet is None else sheet,
            header=None,
            dtype=str,
            keep_default_na=False,
            na_filter=False,
        )
    else:
        raise ValueError(f"Format de fichier non pris en charge : « {format} ».")
    rows = [[None if _isna(v) or v == "" else str(v) for v in row] for row in raw.values.tolist()]
    if header_row is None:
        names = [f"Colonne {i + 1}" for i in range(raw.shape[1])]
        data = rows
    else:
        if header_row >= len(rows):
            raise ValueError("La ligne d'en-tête indiquée dépasse la fin du fichier.")
        names = _unique_names(rows[header_row])
        data = rows[header_row + 1 :]
    return pd.DataFrame(data, columns=names, dtype=object)


# ---------------------------------------------------------------------------
# Structure
# ---------------------------------------------------------------------------


def op_set_header_row(df, row):
    if row < 0 or row >= len(df):
        raise ValueError(f"La ligne {row} n'existe pas (le tableau compte {len(df)} lignes).")
    names = _unique_names(df.iloc[row].tolist())
    out = df.iloc[row + 1 :].copy()
    out.columns = names
    return out


def op_rename_columns(df, mapping):
    _require_columns(df, list(mapping))
    new_names = [mapping.get(c, c) for c in df.columns]
    duplicates = sorted({n for n in new_names if new_names.count(n) > 1})
    if duplicates:
        names = ", ".join(f"« {n} »" for n in duplicates)
        raise ValueError(f"Le renommage créerait des colonnes en double : {names}.")
    out = df.copy()
    out.columns = new_names
    return out


def op_drop_rows(df, rows=None, condition=None):
    mask = _row_positions_mask(df, rows)
    if condition:
        mask |= _condition_mask(df, condition)
    return df[~mask].copy()


def op_drop_empty_rows(df):
    return df[~_empty_row_mask(df)].copy()


def op_drop_columns(df, columns):
    _require_columns(df, columns)
    return df.drop(columns=list(columns))


def op_fill_down_merged(df, columns):
    _require_columns(df, columns)
    out = df.copy()
    for column in columns:
        series = df[column]
        if not _is_textual(series):
            out[column] = _finalize(series.ffill())
            continue
        last = None
        filled = []
        for v in _values(series):
            if _is_blank(v):
                filled.append(last)
            else:
                last = v if isinstance(v, str) else _scalar_text(v)
                filled.append(last)
        out[column] = _text_series(filled, series.index)
    return out


def _table_blocks(df):
    """Blocs de lignes consécutives non vides (chaque bloc est un tableau)."""
    blocks = []
    current = []
    for position, empty in enumerate(_empty_row_mask(df)):
        if empty:
            if current:
                blocks.append(current)
                current = []
        else:
            current.append(position)
    if current:
        blocks.append(current)
    return blocks


def op_split_tables(df, keep=0, header=True):
    blocks = _table_blocks(df)
    if not blocks:
        return df.iloc[0:0].copy()
    if keep < 0 or keep >= len(blocks):
        raise ValueError(
            f"Le tableau n°{keep + 1} n'existe pas : {len(blocks)} tableau(x) détecté(s)."
        )
    part = df.iloc[blocks[keep]]
    if keep == 0 or not header:
        return part.copy()
    out = part.iloc[1:].copy()
    out.columns = _unique_names(part.iloc[0].tolist())
    return out


def op_remove_total_rows(df, column=None, keywords=None):
    words = keywords or ["Total", "Sous-total", "TOTAL"]
    pattern = re.compile(
        r"^\s*(?:" + "|".join(re.escape(w.strip()) for w in words) + r")(?!\w)", re.IGNORECASE
    )
    columns = [column] if column else [c for c in df.columns if _is_textual(df[c])]
    _require_columns(df, columns)
    mask = np.zeros(len(df), dtype=bool)
    for name in columns:
        mask |= np.array(
            [isinstance(v, str) and pattern.search(v) is not None for v in _values(df[name])],
            dtype=bool,
        )
    return df[~mask].copy()


def op_unpivot(df, id_columns, value_columns=None, var_name="Variable", value_name="Valeur"):
    _require_columns(df, list(id_columns) + list(value_columns or []))
    if var_name in id_columns or value_name in id_columns or var_name == value_name:
        raise ValueError(
            "Les noms des nouvelles colonnes doivent être différents des colonnes existantes."
        )
    values = (
        list(value_columns) if value_columns else [c for c in df.columns if c not in id_columns]
    )
    out = df.melt(
        id_vars=list(id_columns), value_vars=values, var_name=var_name, value_name=value_name
    )
    out[var_name] = _text_series([_scalar_text(v) for v in out[var_name].tolist()], out.index)
    out[value_name] = _finalize(out[value_name].astype(object))
    return out


def op_pivot(df, index, columns, values, aggfunc="first"):
    _require_columns(df, list(index) + [columns, values])
    if aggfunc in ("sum", "mean", "min", "max") and not _is_number_dtype(df[values]):
        _require_numeric(df, values)
    data = df[list(index) + [columns, values]].copy()
    data[columns] = [
        "(vide)" if _scalar_text(v) is None else _scalar_text(v) for v in data[columns].tolist()
    ]
    grouped = data.groupby(list(index) + [columns], dropna=False, sort=True)[values]
    if aggfunc == "count":
        table = grouped.count()
    elif aggfunc == "first":
        table = grouped.first()
    else:
        table = grouped.agg(aggfunc)
    wide = table.unstack(columns)
    wide.columns = [str(c) for c in wide.columns]
    wide = wide.reset_index()
    wide.columns = _unique_names(list(wide.columns))
    for name in wide.columns:
        wide[name] = _finalize(wide[name].astype(object))
    return wide


# ---------------------------------------------------------------------------
# Types
# ---------------------------------------------------------------------------


def _parse_number(value, decimal=",", thousands=" ", strip_symbols=True):
    """Convertit un texte en nombre (float) ; None si impossible.

    Gère « 1.250,50 », « 1,250.50 », « 1 250,50 », « 45 000 GNF », « 12 % »,
    « 3,5 kg », « (1 250) » (négatif) et la notation scientifique « 6.22E+08 ».
    """
    if _isna(value) or isinstance(value, (bool, np.bool_)):
        return None
    if isinstance(value, (int, float, np.integer, np.floating)):
        value = float(value)
        return None if math.isnan(value) or math.isinf(value) else value
    text = str(value).strip()
    for space in (" ", " ", " ", " "):
        text = text.replace(space, " ")
    text = text.replace("−", "-")
    if not text:
        return None
    negative = False
    if text.startswith("(") and text.endswith(")"):
        negative = True
        text = text[1:-1].strip()
    compact = text.replace(" ", "")
    scientific = re.fullmatch(r"([-+]?\d+(?:[.,]\d+)?)[eE]([-+]?\d+)", compact)
    if scientific:
        number = float(scientific.group(1).replace(",", ".") + "e" + scientific.group(2))
        if math.isinf(number):
            return None
        return -number if negative else number
    if strip_symbols:
        match = re.search(r"[-+]?\s*\d[\d\s.,']*", text)
        if not match:
            return None
        rest = text[: match.start()] + text[match.end() :]
        if re.search(r"\d", rest):
            return None
        text = match.group(0)
    text = re.sub(r"^([-+])\s+", r"\1", text.strip())
    groups = re.split(r"[\s']+", text)
    if len(groups) > 1:
        head = re.search(r"\d+$", groups[0])
        if not head or len(head.group(0)) > 3:
            return None
        for group in groups[1:]:
            lead = re.match(r"\d+", group)
            if not lead or len(lead.group(0)) != 3:
                return None
    text = text.replace(" ", "").replace("'", "")
    match = re.fullmatch(r"([-+]?)(\d[\d.,]*?)[.,]?", text)
    if not match:
        return None
    sign, body = match.group(1), match.group(2)
    dots, commas = body.count("."), body.count(",")
    if dots and commas:
        dec = "." if body.rfind(".") > body.rfind(",") else ","
        sep = "," if dec == "." else "."
        if body.count(dec) > 1:
            return None
        integer_part = body.split(dec)[0]
        groups = integer_part.split(sep)
        if any(len(g) != 3 for g in groups[1:]) or not groups[0]:
            return None
        body = integer_part.replace(sep, "") + "." + body.split(dec)[1]
    elif dots or commas:
        char = "." if dots else ","
        count = dots or commas
        groups = body.split(char)
        valid_thousands = all(len(g) == 3 for g in groups[1:]) and len(groups[0]) <= 3
        if count > 1:
            if not valid_thousands:
                return None
            is_decimal = False
        elif char == decimal:
            is_decimal = True
        elif char == thousands:
            is_decimal = not valid_thousands
        else:
            is_decimal = len(groups[1]) != 3
        body = body.replace(char, ".") if is_decimal else body.replace(char, "")
    number = float(body)
    if sign == "-":
        number = -number
    return -number if negative else number


def op_to_number(df, column, decimal=",", thousands=" ", strip_symbols=True):
    _require_columns(df, [column])
    out = df.copy()
    series = df[column]
    if _is_number_dtype(series):
        out[column] = _finalize(series)
        return out
    parsed = _cached(_values(series), lambda v: _parse_number(v, decimal, thousands, strip_symbols))
    out[column] = _number_series(parsed, series.index)
    return out


def _default_date_formats(dayfirst):
    iso = ["%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y/%m/%d"]
    if dayfirst:
        local = [
            "%d/%m/%Y",
            "%d-%m-%Y",
            "%d.%m.%Y",
            "%d/%m/%Y %H:%M",
            "%d/%m/%Y %H:%M:%S",
            "%d/%m/%y",
            "%d-%m-%y",
            "%d %m %Y",
            "%d %m %y",
            "%m %Y",
        ]
    else:
        local = [
            "%m/%d/%Y",
            "%m-%d-%Y",
            "%m.%d.%Y",
            "%m/%d/%Y %H:%M",
            "%m/%d/%Y %H:%M:%S",
            "%m/%d/%y",
            "%m-%d-%y",
            "%m %d %Y",
            "%m %d %y",
            "%m %Y",
        ]
    return iso + local


def _normalize_french_date(text):
    """« 1er janvier 2024 » -> « 1 01 2024 » (mois français en chiffres)."""
    months = {
        "janvier": "01",
        "janv": "01",
        "jan": "01",
        "février": "02",
        "fevrier": "02",
        "févr": "02",
        "fevr": "02",
        "fév": "02",
        "fev": "02",
        "mars": "03",
        "mar": "03",
        "avril": "04",
        "avr": "04",
        "mai": "05",
        "juin": "06",
        "juillet": "07",
        "juil": "07",
        "août": "08",
        "aout": "08",
        "aoû": "08",
        "septembre": "09",
        "sept": "09",
        "sep": "09",
        "octobre": "10",
        "oct": "10",
        "novembre": "11",
        "nov": "11",
        "décembre": "12",
        "decembre": "12",
        "déc": "12",
        "dec": "12",
    }
    lowered = text.strip().lower()
    lowered = re.sub(r"\b1er\b", "1", lowered)
    names = sorted(months, key=len, reverse=True)
    lowered = re.sub(
        r"\b(" + "|".join(names) + r")\b\.?", lambda m: " " + months[m.group(1)] + " ", lowered
    )
    lowered = re.sub(r"[,]", " ", lowered)
    return re.sub(r"\s+", " ", lowered).strip()


def _text_shape(text):
    """Forme d'un texte de date : « 12/03/2024 » -> « 9/9/9 »."""
    return re.sub(r"\d+", "9", text)


def _format_shape(fmt):
    """Forme d'un format numérique (« %d/%m/%Y » -> « 9/9/9 ») ; None s'il contient du texte."""
    shape = re.sub(r"9+", "9", re.sub(r"%[dmYyHMS]", "9", fmt))
    return None if "%" in shape else shape


def _cached(values, fn):
    """Applique ``fn`` une seule fois par valeur distincte (accélère les colonnes répétitives)."""
    cache = {}
    result = []
    for v in values:
        try:
            key = (type(v), v)
            if key not in cache:
                cache[key] = fn(v)
            result.append(cache[key])
        except TypeError:
            result.append(fn(v))
    return result


def _parse_date(value, formats, dayfirst):
    if _isna(value):
        return None
    if isinstance(value, (pd.Timestamp, datetime.datetime)):
        return pd.Timestamp(value)
    if isinstance(value, datetime.date):
        return pd.Timestamp(value)
    text = str(_scalar_text(value)).strip()
    if not text:
        return None
    candidates = [text]
    if re.search(r"[^\W\d_]", text):
        normalized = _normalize_french_date(text)
        if normalized != text:
            candidates.append(normalized)
    # Mois en toutes lettres : le texte est passé en chiffres (« 6 janv. » -> « 6 01 »),
    # le format doit l'être aussi.
    known = [
        re.sub(r"%[bB]", "%m", f) if re.search(r"%[bB]", f) else f
        for f in formats or _default_date_formats(dayfirst)
    ]
    for fmt in known:
        expected = _format_shape(fmt)
        for candidate in candidates:
            if expected is not None and _text_shape(candidate) != expected:
                continue
            try:
                parsed = datetime.datetime.strptime(candidate, fmt)
            except ValueError:
                continue
            if 1678 <= parsed.year <= 2261:
                return pd.Timestamp(parsed)
    return None


def op_to_date(df, column, formats=None, dayfirst=True):
    _require_columns(df, [column])
    out = df.copy()
    series = df[column]
    if pd.api.types.is_datetime64_any_dtype(series):
        out[column] = _finalize(series)
        return out
    parsed = _cached(_values(series), lambda v: _parse_date(v, formats, dayfirst))
    out[column] = _datetime_series(parsed, series.index)
    return out


def _excel_serial(value):
    if _isna(value):
        return None
    if isinstance(value, (pd.Timestamp, datetime.datetime)):
        return pd.Timestamp(value)
    number = _parse_number(value, ".", "", False)
    if number is None or number < 1 or number >= 2958466:
        return None
    moment = datetime.datetime(1899, 12, 30) + datetime.timedelta(days=number)
    return pd.Timestamp(moment).round("s")


def op_excel_serial_to_date(df, column):
    _require_columns(df, [column])
    out = df.copy()
    series = df[column]
    if pd.api.types.is_datetime64_any_dtype(series):
        out[column] = _finalize(series)
        return out
    out[column] = _datetime_series(_cached(_values(series), _excel_serial), series.index)
    return out


def op_to_boolean(df, column, true_values=None, false_values=None):
    _require_columns(df, [column])
    out = df.copy()
    series = df[column]
    if pd.api.types.is_bool_dtype(series):
        out[column] = _finalize(series)
        return out
    yes = true_values or ["oui", "o", "yes", "y", "vrai", "true", "1", "x"]
    no = false_values or ["non", "n", "no", "faux", "false", "0"]
    yes_keys = {str(_scalar_text(v)).strip().casefold() for v in yes}
    no_keys = {str(_scalar_text(v)).strip().casefold() for v in no}
    result = []
    for v in _values(series):
        key = None if v is None else str(_scalar_text(v)).strip().casefold()
        if key in yes_keys:
            result.append(True)
        elif key in no_keys:
            result.append(False)
        else:
            result.append(None)
    out[column] = pd.Series(result, index=series.index, dtype="boolean")
    return out


def op_to_text_keep_zeros(df, column, width=None):
    _require_columns(df, [column])
    out = df.copy()
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None:
            result.append(None)
            continue
        if re.fullmatch(r"\d+\.0+", text.strip()):
            text = text.strip().split(".")[0]
        if width and text.strip().isdigit():
            text = text.strip().zfill(width)
        result.append(text)
    out[column] = _text_series(result, df.index)
    return out


def _expand_scientific(text):
    match = re.fullmatch(r"\s*([-+]?\d+(?:[.,]\d+)?[eE][-+]?\d+)\s*", text)
    if not match:
        return text
    number = decimal.Decimal(match.group(1).replace(",", "."))
    plain = format(number, "f")
    if "." in plain:
        plain = plain.rstrip("0").rstrip(".")
    return plain


def op_fix_scientific_notation(df, column):
    _require_columns(df, [column])
    out = df.copy()
    result = []
    for v in _values(df[column]):
        if v is None:
            result.append(None)
        else:
            result.append(_expand_scientific(str(_scalar_text(v))))
    out[column] = _text_series(result, df.index)
    return out


# ---------------------------------------------------------------------------
# Valeurs manquantes
# ---------------------------------------------------------------------------


def op_standardize_missing(df, columns=None, values=None):
    tokens = (
        values
        if values is not None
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
    keys = {str(t).strip().casefold() for t in tokens}
    out = df.copy()
    for column in _text_columns(df, columns):
        if not _is_textual(df[column]):
            continue
        result = []
        for v in _values(df[column]):
            text = None if v is None else (v if isinstance(v, str) else _scalar_text(v))
            if text is None or not text.strip() or text.strip().casefold() in keys:
                result.append(None)
            else:
                result.append(text)
        out[column] = _text_series(result, df.index)
    return out


def op_replace_sentinel(df, column, values):
    _require_columns(df, [column])
    out = df.copy()
    text_keys = {str(_scalar_text(v)).strip().casefold() for v in values}
    number_keys = set()
    for v in values:
        number = _parse_number(v, ".", "", False)
        if number is not None:
            number_keys.add(number)
    series = df[column]
    hits = []
    for v in _values(series):
        if v is None:
            hits.append(False)
        elif _is_number_dtype(series):
            hits.append(float(v) in number_keys)
        else:
            text = str(_scalar_text(v)).strip()
            number = _parse_number(text.replace(",", "."), ".", "", False)
            hits.append(
                text.casefold() in text_keys or (number is not None and number in number_keys)
            )
    if _is_textual(series):
        values = [
            None if hit else _scalar_text(v) for v, hit in zip(_values(series), hits, strict=True)
        ]
        out[column] = _text_series(values, series.index)
    else:
        out[column] = _finalize(series.mask(pd.Series(hits, index=series.index, dtype=bool)))
    return out


def op_impute(df, column, method, value=None, group_column=None):
    _require_columns(df, [column] + ([group_column] if group_column else []))
    if method in ("mean", "median", "group_mean", "group_median", "interpolate"):
        df = _with_numbers(df, column)
    out = df.copy()
    series = df[column]
    if method in ("group_mean", "group_median"):
        # Chaque vide prend la valeur de son groupe ; à défaut, celle de toute la colonne.
        _require_numeric(df, column)
        if not group_column:
            raise ValueError("Indiquez la colonne qui définit les groupes.")
        if series.notna().sum() == 0:
            raise ValueError(
                f"La colonne « {column} » ne contient aucune valeur : imputation impossible."
            )
        how = "mean" if method == "group_mean" else "median"
        numbers = series.astype("Float64").astype("float64")
        keys = pd.Series(
            ["" if _is_blank(v) else _scalar_text(v) for v in _values(df[group_column])],
            index=series.index,
        )
        by_group = numbers.groupby(keys).transform(how)
        overall = numbers.mean() if how == "mean" else numbers.median()
        out[column] = _finalize(numbers.fillna(by_group).fillna(overall).astype("Float64"))
        return out
    if method == "interpolate":
        _require_numeric(df, column)
        numbers = series.astype("Float64").astype("float64").reset_index(drop=True)
        filled = numbers.interpolate(method="linear", limit_area="inside")
        filled.index = series.index
        out[column] = _finalize(filled.astype("Float64"))
        return out
    if method == "bfill":
        reverse = op_impute(df.iloc[::-1], column, "ffill")
        out[column] = reverse[column].iloc[::-1]
        return out
    if method in ("mean", "median"):
        _require_numeric(df, column)
        if series.notna().sum() == 0:
            raise ValueError(
                f"La colonne « {column} » ne contient aucune valeur : imputation impossible."
            )
        fill = series.mean() if method == "mean" else series.median()
        fill = float(fill)
        if pd.api.types.is_integer_dtype(series) and not fill.is_integer():
            series = series.astype("Float64")
        elif pd.api.types.is_integer_dtype(series):
            fill = int(fill)
        out[column] = _finalize(series.fillna(fill))
        return out
    if method == "mode":
        present = [v for v in _values(series) if not _is_blank(v)]
        if not present:
            raise ValueError(
                f"La colonne « {column} » ne contient aucune valeur : imputation impossible."
            )
        fill = collections.Counter(present).most_common(1)[0][0]
    elif method == "constant":
        if value is None:
            raise ValueError("Indiquez la valeur à utiliser pour remplacer les vides.")
        if _is_number_dtype(series):
            fill = _parse_number(value, ",", " ", True)
            if fill is None:
                raise ValueError(f"La valeur « {value} » n'est pas un nombre.")
            if pd.api.types.is_integer_dtype(series) and not float(fill).is_integer():
                series = series.astype("Float64")
            elif pd.api.types.is_integer_dtype(series):
                fill = int(fill)
        elif pd.api.types.is_datetime64_any_dtype(series):
            fill = _parse_date(value, None, True)
            if fill is None:
                raise ValueError(f"La valeur « {value} » n'est pas une date.")
        elif pd.api.types.is_bool_dtype(series):
            fill = str(value).strip().casefold() in ("oui", "vrai", "true", "1", "yes")
        else:
            fill = str(value)
    elif method == "ffill":
        if _is_textual(series):
            last = None
            result = []
            for v in _values(series):
                if _is_blank(v):
                    result.append(last)
                else:
                    last = _scalar_text(v)
                    result.append(last)
            out[column] = _text_series(result, series.index)
        else:
            out[column] = _finalize(series.ffill())
        return out
    else:
        raise ValueError(f"Méthode d'imputation inconnue : « {method} ».")
    if _is_textual(series):
        result = [_scalar_text(fill) if _is_blank(v) else _scalar_text(v) for v in _values(series)]
        out[column] = _text_series(result, series.index)
    else:
        out[column] = _finalize(series.fillna(fill))
    return out


def op_drop_missing_rows(df, columns, how="any"):
    _require_columns(df, columns)
    blank = pd.DataFrame(
        {i: [_is_blank(v) for v in _values(df[c])] for i, c in enumerate(columns)}, index=df.index
    )
    drop = blank.any(axis=1) if how == "any" else blank.all(axis=1)
    return df[~drop.to_numpy(dtype=bool)].copy()


def op_flag_missing(df, column, flag_column=None):
    _require_columns(df, [column])
    name = flag_column or f"{column} manquant"
    flags = pd.Series([_is_blank(v) for v in _values(df[column])], index=df.index, dtype="boolean")
    return _insert_after(df, column, name, flags)


# ---------------------------------------------------------------------------
# Écriture et normalisation du texte
# ---------------------------------------------------------------------------


def op_trim(df, columns=None):
    out = df.copy()
    for column in _text_columns(df, columns):
        out[column] = _map_text(df[column], lambda t: t.strip())
    return out


def op_collapse_spaces(df, columns=None):
    out = df.copy()
    for column in _text_columns(df, columns):
        out[column] = _map_text(df[column], lambda t: re.sub(r"\s+", " ", t))
    return out


def _change_case_text(text, mode):
    if mode == "lower":
        return text.lower()
    if mode == "upper":
        return text.upper()
    if mode == "title":
        return re.sub(
            r"(^|[\s\-'’(/])(\w)", lambda m: m.group(1) + m.group(2).upper(), text.lower()
        )
    lowered = text.lower()
    for i, ch in enumerate(lowered):
        if ch.isalpha():
            return lowered[:i] + ch.upper() + lowered[i + 1 :]
    return lowered


def op_change_case(df, columns=None, mode="lower"):
    out = df.copy()
    for column in _text_columns(df, columns):
        out[column] = _map_text(df[column], lambda t: _change_case_text(t, mode))
    return out


def op_fix_encoding(df, columns=None):
    import ftfy

    out = df.copy()
    for column in _text_columns(df, columns):
        out[column] = _map_text(
            df[column], lambda t: unicodedata.normalize("NFC", ftfy.fix_encoding(t))
        )
    return out


def _remove_invisible_text(text):
    kept = []
    for ch in text:
        if ch in "    ":
            kept.append(" ")
        elif ch in "\t\n\r":
            kept.append(ch)
        elif unicodedata.category(ch) in ("Cf", "Cc"):
            continue
        else:
            kept.append(ch)
    return "".join(kept)


def op_remove_invisible_chars(df, columns=None):
    out = df.copy()
    for column in _text_columns(df, columns):
        out[column] = _map_text(df[column], _remove_invisible_text)
    return out


def _match_key(text, case_insensitive):
    key = re.sub(r"\s+", " ", str(text)).strip()
    return key.casefold() if case_insensitive else key


def op_map_values(df, column, mapping, case_insensitive=True):
    _require_columns(df, [column])
    table = {_match_key(k, case_insensitive): v for k, v in mapping.items()}
    out = df.copy()
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None:
            result.append(None)
            continue
        key = _match_key(text, case_insensitive)
        result.append(table[key] if key in table else text)
    out[column] = _text_series([_scalar_text(v) for v in result], df.index)
    return out


def op_split_column(df, column, separator, into, keep_original=True):
    _require_columns(df, [column])
    for name in into:
        if name in df.columns and not (name == column and not keep_original):
            raise ValueError(f"La colonne « {name} » existe déjà.")
    parts_by_column = [[] for _ in into]
    for v in _values(df[column]):
        text = _scalar_text(v)
        pieces = [] if text is None else text.split(separator, len(into) - 1)
        for i in range(len(into)):
            piece = pieces[i].strip() if i < len(pieces) else ""
            parts_by_column[i].append(piece or None)
    out = df.copy()
    anchor = column
    for name, parts in zip(into, parts_by_column, strict=True):
        if name == column:
            continue
        out = _insert_after(out, anchor, name, _text_series(parts, df.index))
        anchor = name
    if column in into and not keep_original:
        out[column] = _text_series(parts_by_column[list(into).index(column)], df.index)
    elif not keep_original:
        out = out.drop(columns=[column])
    return out


def op_merge_columns(df, columns, into, separator=" ", drop_originals=False):
    _require_columns(df, columns)
    if into in df.columns and into not in columns:
        raise ValueError(f"La colonne « {into} » existe déjà.")
    texts = [[_scalar_text(v) for v in _values(df[c])] for c in columns]
    merged = []
    for row in zip(*texts, strict=True):
        pieces = [p.strip() for p in row if p is not None and p.strip()]
        merged.append(separator.join(pieces) if pieces else None)
    series = _text_series(merged, df.index)
    out = df.copy()
    if drop_originals:
        position = list(df.columns).index(columns[0])
        out = out.drop(columns=list(columns))
        out.insert(min(position, len(out.columns)), into, series)
        return out
    return _insert_after(out, columns[-1], into, series)


def op_extract_pattern(df, column, regex, into, ignore_case=False):
    _require_columns(df, [column])
    if into in df.columns and into != column:
        raise ValueError(f"La colonne « {into} » existe déjà.")
    pattern = re.compile(regex, re.IGNORECASE if ignore_case else 0)
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        match = pattern.search(text) if text is not None else None
        if match is None:
            result.append(None)
        else:
            result.append(match.group(1) if pattern.groups else match.group(0))
    return _insert_after(df, column, into, _text_series(result, df.index))


# ---------------------------------------------------------------------------
# Doublons
# ---------------------------------------------------------------------------


def op_drop_exact_duplicates(df, columns=None):
    if columns:
        _require_columns(df, columns)
    keys = df[list(columns)] if columns else df
    as_text = pd.DataFrame(
        {i: [_scalar_text(v) for v in _values(keys[c])] for i, c in enumerate(keys.columns)},
        index=df.index,
    )
    return df[~as_text.duplicated(keep="first").to_numpy()].copy()


def op_resolve_id_duplicates(df, id_column, strategy="first", date_column=None):
    _require_columns(df, [id_column] + ([date_column] if date_column else []))
    if strategy == "most_recent":
        if not date_column:
            raise ValueError("Indiquez la colonne de date pour garder la ligne la plus récente.")
        _require_datetime(df, date_column)
        dates = _values(df[date_column])
    completeness = [
        sum(0 if _is_blank(v) else 1 for v in row) for row in df.itertuples(index=False)
    ]
    groups = collections.OrderedDict()
    for position, v in enumerate(_values(df[id_column])):
        text = _scalar_text(v)
        if text is None or not text.strip():
            continue
        groups.setdefault(text.strip(), []).append(position)
    keep = np.ones(len(df), dtype=bool)
    for positions in groups.values():
        if len(positions) < 2:
            continue
        best = positions[0]
        for position in positions[1:]:
            if strategy == "most_recent":
                current, candidate = dates[best], dates[position]
                if candidate is not None and (current is None or candidate > current):
                    best = position
            elif strategy == "most_complete":
                if completeness[position] > completeness[best]:
                    best = position
        for position in positions:
            keep[position] = position == best
    return df[keep].copy()


def op_merge_fuzzy_duplicates(df, column, groups):
    _require_columns(df, [column])
    table = {}
    for group in groups:
        for member in group["members"]:
            table[str(member).strip()] = group["target"]
    out = df.copy()
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None:
            result.append(None)
        else:
            result.append(table.get(text.strip(), text))
    out[column] = _text_series(result, df.index)
    return out


# ---------------------------------------------------------------------------
# Valeurs aberrantes et règles logiques
# ---------------------------------------------------------------------------


def op_flag_rows(df, rows=None, condition=None, label="à vérifier", flag_column="a_verifier"):
    mask = _row_positions_mask(df, rows)
    if condition:
        mask |= _condition_mask(df, condition)
    existing = (
        [_scalar_text(v) for v in _values(df[flag_column])]
        if flag_column in df.columns
        else [None] * len(df)
    )
    result = []
    for flagged, current in zip(mask, existing, strict=True):
        if not flagged:
            result.append(current)
        elif current is None or not current.strip():
            result.append(label)
        elif label in [p.strip() for p in current.split(";")]:
            result.append(current)
        else:
            result.append(f"{current} ; {label}")
    out = df.copy()
    out[flag_column] = _text_series(result, df.index)
    return out


def op_set_null_if(df, column, condition):
    _require_columns(df, [column])
    mask = _condition_mask(df, dict(condition, column=column))
    out = df.copy()
    series = df[column]
    if _is_textual(series):
        values = [
            None if hit else _scalar_text(v) for v, hit in zip(_values(series), mask, strict=True)
        ]
        out[column] = _text_series(values, series.index)
    else:
        out[column] = _finalize(series.mask(pd.Series(mask, index=series.index)))
    return out


def op_cap_values(df, column, min=None, max=None):
    _require_columns(df, [column])
    df = _with_numbers(df, column)
    _require_numeric(df, column)
    series = df[column]
    bounds = [b for b in (min, max) if b is not None]
    if pd.api.types.is_integer_dtype(series) and any(not float(b).is_integer() for b in bounds):
        series = series.astype("Float64")
    if pd.api.types.is_integer_dtype(series):
        min = None if min is None else int(min)
        max = None if max is None else int(max)
    out = df.copy()
    out[column] = _finalize(series.clip(lower=min, upper=max))
    return out


def op_fix_swapped_dates(df, start, end):
    _require_columns(df, [start, end])
    _require_datetime(df, start)
    _require_datetime(df, end)
    swap = (df[start] > df[end]).fillna(False).to_numpy(dtype=bool)
    out = df.copy()
    starts = df[start].copy()
    ends = df[end].copy()
    out[start] = starts.where(~swap, ends)
    out[end] = ends.where(~swap, starts)
    out[start] = _finalize(out[start])
    out[end] = _finalize(out[end])
    return out


def _operand(df, operand):
    """Colonne numérique (Float64) ou constante, et indicateur « entier »."""
    if isinstance(operand, str):
        _require_columns(df, [operand])
        df = _with_numbers(df, operand)
        _require_numeric(df, operand)
        series = df[operand]
        return series.astype("Float64"), pd.api.types.is_integer_dtype(series)
    number = float(operand)
    return number, number.is_integer()


def _arith(left, op, right, index, integer):
    if isinstance(left, float) and isinstance(right, float):
        left = pd.Series([left] * len(index), index=index, dtype="Float64")
    if op == "+":
        result = left + right
    elif op == "-":
        result = left - right
    elif op == "*":
        result = left * right
    elif op == "/":
        result = left / right
    else:
        raise ValueError(f"Opération inconnue : « {op} ».")
    result = pd.Series(result, index=index).astype("Float64")
    finite = np.isfinite(result.to_numpy(dtype=float, na_value=np.nan))
    result = result.where(pd.Series(finite, index=index))
    if integer and op != "/":
        return _finalize(result.round().astype("Int64"))
    return result


def op_recompute_column(df, target, left, op, right):
    left_value, left_int = _operand(df, left)
    right_value, right_int = _operand(df, right)
    result = _arith(left_value, op, right_value, df.index, left_int and right_int)
    out = df.copy()
    out[target] = result
    return out


# ---------------------------------------------------------------------------
# Formats
# ---------------------------------------------------------------------------


def _phone_e164(value, region):
    """Numéro au format international E.164, ou None s'il est invalide."""
    import phonenumbers

    text = _scalar_text(value)
    if text is None:
        return None
    text = re.sub(r"\.0+$", "", text.strip())
    if not text:
        return None
    try:
        number = phonenumbers.parse(text, region)
    except phonenumbers.NumberParseException:
        return None
    if not phonenumbers.is_valid_number(number):
        return None
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)


def op_normalize_phone(df, column, region="GN", on_invalid="keep"):
    _require_columns(df, [column])
    out = df.copy()
    result = []
    values = _values(df[column])
    formatted_values = _cached(values, lambda v: _phone_e164(v, region))
    for v, formatted in zip(values, formatted_values, strict=True):
        if formatted is not None or v is None:
            result.append(formatted)
        else:
            result.append(_scalar_text(v) if on_invalid == "keep" else None)
    out[column] = _text_series(result, df.index)
    return out


def _email_is_valid(text):
    from email_validator import EmailNotValidError, validate_email

    try:
        validate_email(text, check_deliverability=False)
    except EmailNotValidError:
        return False
    return True


def op_normalize_email(df, column, on_invalid="flag", flag_column=None):
    _require_columns(df, [column])
    normalized = []
    flags = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None or not text.strip():
            normalized.append(None)
            flags.append(None)
            continue
        email = re.sub(r"\s+", "", text).lower()
        valid = _email_is_valid(email)
        flags.append(not valid)
        if valid or on_invalid in ("keep", "flag"):
            normalized.append(email)
        else:
            normalized.append(None)
    out = df.copy()
    out[column] = _text_series(normalized, df.index)
    if on_invalid == "flag":
        name = flag_column or f"{column} invalide"
        out = _insert_after(out, column, name, pd.Series(flags, index=df.index, dtype="boolean"))
    return out


def op_pad_codes(df, column, width, fill="0"):
    _require_columns(df, [column])
    out = df.copy()
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None:
            result.append(None)
            continue
        text = text.strip()
        if re.fullmatch(r"\d+\.0+", text):
            text = text.split(".")[0]
        result.append(text.rjust(width, fill) if text else None)
    out[column] = _text_series(result, df.index)
    return out


# ---------------------------------------------------------------------------
# Unités et monnaies
# ---------------------------------------------------------------------------


def _unit_table():
    return {
        "mg": ("masse", 0.001),
        "g": ("masse", 1.0),
        "gr": ("masse", 1.0),
        "gramme": ("masse", 1.0),
        "grammes": ("masse", 1.0),
        "kg": ("masse", 1000.0),
        "kgs": ("masse", 1000.0),
        "kilo": ("masse", 1000.0),
        "kilos": ("masse", 1000.0),
        "kilogramme": ("masse", 1000.0),
        "kilogrammes": ("masse", 1000.0),
        "t": ("masse", 1_000_000.0),
        "tonne": ("masse", 1_000_000.0),
        "tonnes": ("masse", 1_000_000.0),
        "mm": ("longueur", 0.001),
        "cm": ("longueur", 0.01),
        "m": ("longueur", 1.0),
        "mètre": ("longueur", 1.0),
        "mètres": ("longueur", 1.0),
        "metre": ("longueur", 1.0),
        "metres": ("longueur", 1.0),
        "km": ("longueur", 1000.0),
        "kilomètre": ("longueur", 1000.0),
        "kilomètres": ("longueur", 1000.0),
        "kilometre": ("longueur", 1000.0),
        "kilometres": ("longueur", 1000.0),
        "ml": ("volume", 0.001),
        "cl": ("volume", 0.01),
        "dl": ("volume", 0.1),
        "l": ("volume", 1.0),
        "litre": ("volume", 1.0),
        "litres": ("volume", 1.0),
    }


def _split_amount(text):
    """« 3,5 kg » -> (« 3,5 », « kg ») ; « $ 12 » -> (« 12 », « $ »)."""
    match = re.search(r"[-+]?\s*\d[\d\s.,'  ]*", text)
    if not match:
        return None, text.strip()
    unit = (text[: match.start()] + " " + text[match.end() :]).strip()
    return match.group(0).strip(), unit


def op_convert_units(df, column, target_unit, source_unit=None, decimal=","):
    _require_columns(df, [column])
    table = _unit_table()
    target_key = target_unit.strip().lower()
    if target_key not in table:
        raise ValueError(f"Unité cible inconnue : « {target_unit} ».")
    family, target_factor = table[target_key]
    default_unit = source_unit.strip().lower() if source_unit else None
    series = df[column]
    result = []
    for v in _values(series):
        if v is None:
            result.append(None)
            continue
        if isinstance(v, str):
            number_text, unit = _split_amount(v)
            number = _parse_number(number_text, decimal, " ", False) if number_text else None
            unit = unit.lower().rstrip(".").strip() or default_unit
        else:
            number, unit = _parse_number(v), default_unit
        if number is None or unit not in table or table[unit][0] != family:
            result.append(None)
            continue
        result.append(round(number * table[unit][1] / target_factor, 10))
    out = df.copy()
    out[column] = pd.Series(
        [None if r is None else float(r) for r in result], index=df.index, dtype="Float64"
    )
    return out


def _currency_aliases():
    return {
        "$": "USD",
        "US$": "USD",
        "USD": "USD",
        "DOLLAR": "USD",
        "DOLLARS": "USD",
        "€": "EUR",
        "EUR": "EUR",
        "EURO": "EUR",
        "EUROS": "EUR",
        "£": "GBP",
        "GBP": "GBP",
        "GNF": "GNF",
        "FG": "GNF",
        "FGN": "GNF",
        "XOF": "XOF",
        "FCFA": "XOF",
        "CFA": "XOF",
        "F CFA": "XOF",
        "XAF": "XAF",
        "CHF": "CHF",
        "CAD": "CAD",
        "MAD": "MAD",
        "CNY": "CNY",
    }


def _currency_code(label, default):
    if not label:
        return default
    key = re.sub(r"\s+", " ", label).strip().upper()
    aliases = _currency_aliases()
    if key in aliases:
        return aliases[key]
    compact = key.replace(" ", "").replace(".", "")
    if compact in aliases:
        return aliases[compact]
    return compact if re.fullmatch(r"[A-Z]{3}", compact) else None


def op_convert_currency(df, column, target, rates, source_currency=None, decimal=","):
    _require_columns(df, [column])
    target_code = target.strip().upper()
    table = {str(k).strip().upper(): float(r) for k, r in rates.items()}
    table[target_code] = 1.0
    default = source_currency.strip().upper() if source_currency else None
    result = []
    for v in _values(df[column]):
        if v is None:
            result.append(None)
            continue
        if isinstance(v, str):
            number_text, label = _split_amount(v)
            amount = _parse_number(number_text, decimal, " ", False) if number_text else None
            code = _currency_code(label, default)
        else:
            amount, code = _parse_number(v), default
        if amount is None or code not in table:
            result.append(None)
            continue
        result.append(round(amount * table[code], 6))
    out = df.copy()
    out[column] = pd.Series(
        [None if r is None else float(r) for r in result], index=df.index, dtype="Float64"
    )
    return out


# ---------------------------------------------------------------------------
# Données personnelles
# ---------------------------------------------------------------------------


def op_mask_column(df, column, keep_last=0, mask="****"):
    _require_columns(df, [column])
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None:
            result.append(None)
        else:
            tail = text.strip()[-keep_last:] if keep_last else ""
            result.append(mask + tail)
    out = df.copy()
    out[column] = _text_series(result, df.index)
    return out


def op_hash_column(df, column, salt):
    _require_columns(df, [column])
    result = []
    for v in _values(df[column]):
        text = _scalar_text(v)
        if text is None:
            result.append(None)
        else:
            result.append(hashlib.sha256((salt + text).encode("utf-8")).hexdigest())
    out = df.copy()
    out[column] = _text_series(result, df.index)
    return out


def op_drop_column(df, column):
    _require_columns(df, [column])
    return df.drop(columns=[column])


# ---------------------------------------------------------------------------
# Calcul : formule guidée (aucune évaluation de texte, uniquement un arbre JSON)
# ---------------------------------------------------------------------------


def _broadcast(value, index):
    if isinstance(value, pd.Series):
        return value
    return pd.Series([value] * len(index), index=index, dtype=object)


def _eval_condition(df, cond):
    if cond.get("all"):
        mask = np.ones(len(df), dtype=bool)
        for sub in cond["all"]:
            mask &= _eval_condition(df, sub)
        return mask
    if cond.get("any"):
        mask = np.zeros(len(df), dtype=bool)
        for sub in cond["any"]:
            mask |= _eval_condition(df, sub)
        return mask
    if cond.get("not"):
        return ~_eval_condition(df, cond["not"])
    op = cond["op"]
    left = _values(_broadcast(_eval_expr(df, cond["left"]), df.index))
    if op == "is_null":
        return np.array([_is_blank(v) for v in left], dtype=bool)
    if op == "not_null":
        return np.array([not _is_blank(v) for v in left], dtype=bool)
    right = _values(_broadcast(_eval_expr(df, cond["right"]), df.index))
    result = []
    for a, b in zip(left, right, strict=True):
        if a is None or b is None:
            result.append(False)
            continue
        if isinstance(a, str) and not isinstance(b, str):
            a = _parse_number(a) if not isinstance(b, pd.Timestamp) else _parse_date(a, None, True)
        elif isinstance(b, str) and not isinstance(a, str):
            b = _parse_number(b) if not isinstance(a, pd.Timestamp) else _parse_date(b, None, True)
        elif isinstance(a, str) and isinstance(b, str):
            a, b = a.strip(), b.strip()
        result.append(a is not None and b is not None and bool(_compare(a, op, b)))
    return np.array(result, dtype=bool)


def _eval_expr(df, expr):
    """Évalue un nœud de formule guidée ; renvoie une Series ou une constante."""
    fn = expr.get("fn")
    if fn is None and "col" in expr:
        _require_columns(df, [expr["col"]])
        return df[expr["col"]]
    if fn is None and "value" in expr:
        return expr["value"]
    if fn == "arith":
        left = _eval_expr(df, expr["left"])
        right = _eval_expr(df, expr["right"])
        operands = []
        integer = True
        for side in (left, right):
            if isinstance(side, pd.Series):
                if not _is_number_dtype(side):
                    raise ValueError(
                        f"La colonne « {side.name} » n'est pas numérique : "
                        "convertissez-la d'abord en nombre."
                    )
                operands.append(side.astype("Float64"))
                integer = integer and pd.api.types.is_integer_dtype(side)
            else:
                number = float(side)
                operands.append(number)
                integer = integer and number.is_integer()
        return _arith(operands[0], expr["op"], operands[1], df.index, integer)
    if fn == "if":
        mask = _eval_condition(df, expr["cond"])
        then_values = _values(_broadcast(_eval_expr(df, expr["then"]), df.index))
        else_values = _values(
            _broadcast(_eval_expr(df, expr.get("else", {"value": None})), df.index)
        )
        chosen = [t if m else e for m, t, e in zip(mask, then_values, else_values, strict=True)]
        return _finalize(pd.Series(chosen, index=df.index, dtype=object))
    if fn in ("age", "year", "month", "quarter"):
        series = _eval_expr(df, {"col": expr["column"]})
        if not pd.api.types.is_datetime64_any_dtype(series):
            raise ValueError(
                f"La colonne « {expr['column']} » n'est pas une date : "
                "convertissez-la d'abord en date."
            )
        if fn == "year":
            return series.dt.year.astype("Int64")
        if fn == "month":
            return series.dt.month.astype("Int64")
        if fn == "quarter":
            return series.dt.quarter.astype("Int64")
        reference = pd.Timestamp(expr["reference_date"])
        ages = []
        for born in _values(series):
            if born is None:
                ages.append(None)
                continue
            before_birthday = (reference.month, reference.day) < (born.month, born.day)
            ages.append(reference.year - born.year - (1 if before_birthday else 0))
        return pd.Series(ages, index=df.index, dtype="Int64")
    if fn == "bins":
        source = (
            _eval_expr(df, expr["value"])
            if "value" in expr
            else _eval_expr(df, {"col": expr["column"]})
        )
        if not isinstance(source, pd.Series) or not _is_number_dtype(source):
            raise ValueError("Les tranches s'appliquent à une colonne numérique.")
        numbers = source.astype("Float64").to_numpy(dtype=float, na_value=np.nan)
        edges = [float(e) for e in expr["edges"]]
        labels = expr["labels"]
        result = []
        for number in numbers:
            label = None
            if not math.isnan(number):
                for i in range(len(edges) - 1):
                    if edges[i] <= number < edges[i + 1]:
                        label = labels[i]
                        break
            result.append(label)
        return _text_series(result, df.index)
    if fn == "round":
        value = _eval_expr(df, expr["value"])
        digits = int(expr.get("digits", 0))
        if isinstance(value, pd.Series):
            if not _is_number_dtype(value):
                raise ValueError(f"La colonne « {value.name} » n'est pas numérique.")
            rounded = value.astype("Float64").round(digits)
            return rounded.astype("Int64") if digits == 0 else rounded
        return round(float(value), digits)
    raise ValueError(f"Fonction de formule inconnue : « {fn} ».")


def op_derive_column(df, into, expression):
    result = _eval_expr(df, expression)
    series = _broadcast(result, df.index)
    out = df.copy()
    out[into] = _finalize(series)
    return out


# ---------------------------------------------------------------------------
# Textes libres : avis, extraction et classement par mots-clés
# ---------------------------------------------------------------------------

def _sentiment_words():
    """Mots positifs, mots négatifs et négations (minuscules, sans accents)."""
    positive = (
        "bon bonne bons bonnes bien excellent excellente excellents excellentes super parfait "
        "parfaite parfaitement satisfait satisfaite satisfaits satisfaites satisfaisant "
        "satisfaisante content contente contents contentes heureux heureuse ravi ravie "
        "agreable genial geniale formidable magnifique merci bravo rapide rapides rapidement "
        "efficace efficaces accueillant accueillante gentil gentille gentils professionnel "
        "professionnelle recommande recommander adore aime apprecie apprecions qualite utile "
        "utiles pratique facile propre top impeccable meilleur meilleure good great excellent "
        "perfect happy satisfied love nice helpful fast easy clean best friendly amazing "
        "awesome thanks recommend useful "
    )
    negative = (
        "mauvais mauvaise mauvaises nul nulle nuls nulles horrible terrible decu decue decus "
        "decevant decevante deception mecontent mecontente mecontents insatisfait insatisfaite "
        "insatisfaits lent lente lents lentement lenteur retard retards probleme problemes "
        "panne pannes casse cassee defectueux defectueuse sale cher chere trop arnaque voleur "
        "vol erreur erreurs difficile complique compliquee plainte reclamation rembourser "
        "remboursement perdu perdue abime abimee impoli impolie incompetent desagreable "
        "deteste pire inacceptable manque absent insuffisant insuffisante douleur coupure "
        "coupures fuite danger dangereux bad poor terrible horrible awful slow broken late "
        "dirty expensive rude worst hate problem problems issue issues disappointed "
        "disappointing difficult refund error useless unhappy "
    )
    negations = "pas ne n jamais aucun aucune sans ni not no never without"
    return tuple(frozenset(words.split()) for words in (positive, negative, negations))


def _extract_patterns():
    return {
        "email": r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+",
        "phone": r"\+?\d(?:[ .-]?\d){7,14}(?!\d)",
        "url": r"https?://[^\s<>\"']+",
        "date": r"\b(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})\b",
        "number": r"-?\d+(?: \d{3})*(?:[.,]\d+)?",
        "hashtag": r"#\w+",
    }


def _plain_words(value):
    """Mots du texte, en minuscules et sans accents."""
    text = unicodedata.normalize("NFD", str(value).lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.findall(r"[a-z]+", text)


def _sentiment(value, positive, negative, negations):
    """Positif, Négatif ou Neutre d'après les mots ; une négation proche inverse le sens."""
    if _is_blank(value):
        return None
    words = _plain_words(value)
    score = 0
    for i, word in enumerate(words):
        sign = (word in positive) - (word in negative)
        if sign and any(w in negations for w in words[max(0, i - 3) : i]):
            sign = -sign
        score += sign
    return "Positif" if score > 0 else "Négatif" if score < 0 else "Neutre"


def op_classify_sentiment(df, column, into):
    lists = _sentiment_words()
    found = [_sentiment(v, *lists) for v in _values(df[column])]
    out = df.copy()
    out[into] = pd.Series(found, index=df.index, dtype=object)
    return out


def op_extract_known(df, column, kind, into):
    pattern = re.compile(_extract_patterns()[kind])
    found = []
    for value in _values(df[column]):
        match = None if value is None else pattern.search(str(value))
        found.append(match.group(0).rstrip(".,;:!?)") if match else None)
    out = df.copy()
    out[into] = pd.Series(found, index=df.index, dtype=object)
    return out


def op_classify_keywords(df, column, rules, into, other):
    """Première catégorie dont un mot-clé apparaît dans le texte (mots entiers, sans accents)."""
    parsed = []
    for rule in rules:
        name, words = rule.split(":", 1)
        keys = [" ".join(_plain_words(w)) for w in words.split(",")]
        parsed.append((name.strip(), [f" {k} " for k in keys if k]))
    found = []
    for value in _values(df[column]):
        if _is_blank(value):
            found.append(None)
            continue
        text = f" {' '.join(_plain_words(value))} "
        found.append(next((n for n, keys in parsed if any(k in text for k in keys)), other))
    out = df.copy()
    out[into] = pd.Series(found, index=df.index, dtype=object)
    return out
