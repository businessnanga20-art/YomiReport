"""Lecture typée des colonnes d'une version Parquet.

Les versions importées conservent souvent le texte brut (« 1 250 000 GNF »,
« 24/01/2026 »). Pour calculer, chaque colonne utilisée par un plan est convertie
dans le type demandé (nombre, date, texte) avec les mêmes règles d'interprétation
que le profilage, valeur unique par valeur unique, puis mise en cache.
"""

from __future__ import annotations

import datetime as dt
import math
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Literal

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from app.profiling.values import (
    bool_token,
    excel_serial_to_date,
    parse_date_token,
    parse_number,
)

Kind = Literal["text", "number", "date"]

_CACHE: OrderedDict[tuple, pa.Array] = OrderedDict()
_CACHE_MAX = 96
_lock = threading.Lock()


def schema_columns(path: Path) -> dict[str, str]:
    """Colonnes de la version et leur type « naturel » (number / date / text / bool)."""
    out: dict[str, str] = {}
    for f in pq.read_schema(str(path)):
        t = f.type
        if pa.types.is_integer(t) or pa.types.is_floating(t) or pa.types.is_decimal(t):
            out[f.name] = "number"
        elif pa.types.is_timestamp(t) or pa.types.is_date(t):
            out[f.name] = "date"
        elif pa.types.is_boolean(t):
            out[f.name] = "bool"
        else:
            out[f.name] = "text"
    return out


def _raw(path: Path, column: str) -> pa.Array:
    table = pq.read_table(str(path), columns=[column])
    return table.column(0).combine_chunks()


def _map_unique(arr: pa.Array, fn, out_type: pa.DataType) -> pa.Array:
    """Applique ``fn`` à chaque valeur distincte (texte) puis reconstruit la colonne."""
    encoded = pc.dictionary_encode(arr.cast(pa.string()))
    dictionary = encoded.dictionary.to_pylist()
    mapped = pa.array([fn(v) for v in dictionary], type=out_type)
    indices = encoded.indices
    return pc.take(mapped, indices)


def _to_number(arr: pa.Array) -> pa.Array:
    t = arr.type
    if pa.types.is_integer(t) or pa.types.is_floating(t) or pa.types.is_decimal(t):
        return pc.cast(arr, pa.float64())
    if pa.types.is_boolean(t):
        return pc.cast(pc.cast(arr, pa.int8()), pa.float64())
    if pa.types.is_timestamp(t) or pa.types.is_date(t):
        return pa.nulls(len(arr), pa.float64())

    def fn(v: str | None) -> float | None:
        if v is None:
            return None
        p = parse_number(v)
        if p is None or math.isnan(p.value) or math.isinf(p.value):
            return None
        return float(p.value)

    return _map_unique(arr, fn, pa.float64())


def _to_date(arr: pa.Array) -> pa.Array:
    t = arr.type
    if pa.types.is_timestamp(t):
        return pc.cast(pc.cast(arr, pa.timestamp("us")), pa.date32())
    if pa.types.is_date(t):
        return pc.cast(arr, pa.date32())
    if pa.types.is_integer(t) or pa.types.is_floating(t):
        values = arr.to_numpy(zero_copy_only=False)
        out = []
        for v in values:
            ok = v is not None and not (isinstance(v, float) and math.isnan(v))
            out.append(excel_serial_to_date(float(v)) if ok and 10_000 <= v <= 80_000 else None)
        return pa.array(out, type=pa.date32())
    if not pa.types.is_string(t) and not pa.types.is_large_string(t):
        return pa.nulls(len(arr), pa.date32())

    encoded = pc.dictionary_encode(arr.cast(pa.string()))
    dictionary = encoded.dictionary.to_pylist()
    tokens = [parse_date_token(v) if v is not None else None for v in dictionary]
    # Ordre jour/mois décidé pour la colonne entière (comme le profilage) : jour d'abord
    # sauf si seules des valeurs « mois d'abord » sont sans ambiguïté.
    day_first = sum(1 for tk in tokens if tk and tk.dayfirst_only)
    month_first = sum(1 for tk in tokens if tk and tk.monthfirst_only)
    dayfirst = not (month_first > day_first)
    mapped: list[dt.date | None] = []
    for v, tk in zip(dictionary, tokens, strict=True):
        if tk is not None:
            mapped.append(tk.resolve(dayfirst))
            continue
        if v is not None:
            p = parse_number(v)
            if p is not None and p.symbol is None and 10_000 <= p.value <= 80_000:
                mapped.append(excel_serial_to_date(p.value))
                continue
        mapped.append(None)
    return pc.take(pa.array(mapped, type=pa.date32()), encoded.indices)


def _fmt_number(v: float) -> str:
    if float(v).is_integer() and abs(v) < 1e15:
        return str(int(v))
    return repr(float(v))


def _to_text(arr: pa.Array) -> pa.Array:
    t = arr.type
    if pa.types.is_string(t) or pa.types.is_large_string(t):

        def fn(v: str | None) -> str | None:
            if v is None:
                return None
            s = " ".join(v.split())
            return s or None

        return _map_unique(arr, fn, pa.string())
    if pa.types.is_boolean(t):
        return pa.array(
            [None if v is None else ("Oui" if v else "Non") for v in arr.to_pylist()], pa.string()
        )
    if pa.types.is_integer(t) or pa.types.is_floating(t) or pa.types.is_decimal(t):
        return pa.array(
            [
                None if v is None or (isinstance(v, float) and math.isnan(v)) else _fmt_number(v)
                for v in arr.to_pylist()
            ],
            pa.string(),
        )
    if pa.types.is_timestamp(t) or pa.types.is_date(t):
        return pc.cast(_to_date(arr), pa.string())
    return pc.cast(arr, pa.string())


def typed_column(path: Path, column: str, kind: Kind) -> pa.Array:
    """Colonne convertie (mise en cache : les versions Parquet sont immuables)."""
    try:
        stamp = path.stat().st_mtime_ns
    except OSError:
        stamp = 0
    key = (str(path), stamp, column, kind)
    with _lock:
        hit = _CACHE.get(key)
        if hit is not None:
            _CACHE.move_to_end(key)
            return hit
    raw = _raw(path, column)
    if kind == "number":
        out = _to_number(raw)
    elif kind == "date":
        out = _to_date(raw)
    else:
        out = _to_text(raw)
    with _lock:
        _CACHE[key] = out
        while len(_CACHE) > _CACHE_MAX:
            _CACHE.popitem(last=False)
    return out


def parse_scalar_number(value: object) -> float | None:
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        f = float(value)
        return None if math.isnan(f) or math.isinf(f) else f
    if isinstance(value, str):
        p = parse_number(value)
        return float(p.value) if p else None
    return None


def parse_scalar_date(value: object) -> dt.date | None:
    if isinstance(value, dt.date):
        return value
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value.strip()[:10])
        except ValueError:
            tk = parse_date_token(value)
            return tk.resolve(True) if tk else None
    return None


def is_yes(value: str) -> bool | None:
    return bool_token(value)


def number_share(arr: pa.Array) -> float:
    """Part des valeurs non vides interprétables comme nombres."""
    nums = _to_number(arr)
    present = len(arr) - arr.null_count
    if not present:
        return 0.0
    return float(np.count_nonzero(~np.isnan(nums.to_numpy(zero_copy_only=False)))) / present
