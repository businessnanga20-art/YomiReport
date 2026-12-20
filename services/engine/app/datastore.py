# ruff: noqa: E501
"""Versions de données : Parquet dans Supabase Storage, cache local, pagination DuckDB."""

from __future__ import annotations

import datetime as dt
import decimal
import hashlib
import json
import math
import os
import tempfile
import threading
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from app.supa import Supa

BUCKET = "datasets"
CACHE_DIR = Path(
    os.environ.get("ENGINE_CACHE_DIR", Path(tempfile.gettempdir()) / "yomireport-cache")
)
_lock = threading.Lock()


def version_path(organization_id: str, dataset_id: str, version_number: int) -> str:
    return f"{organization_id}/{dataset_id}/versions/{version_number}.parquet"


def meta_path(organization_id: str, dataset_id: str) -> str:
    return f"{organization_id}/{dataset_id}/brut/meta.json"


def _cache_file(storage_path: str) -> Path:
    digest = hashlib.sha256(storage_path.encode()).hexdigest()[:32]
    return CACHE_DIR / f"{digest}.parquet"


def frame_to_table(df: pd.DataFrame) -> pa.Table:
    """Convertit un DataFrame (texte brut ou colonnes typées) en table Arrow stable."""
    arrays: dict[str, pa.Array] = {}
    for name in df.columns:
        s = df[name]
        key = str(name)
        if pd.api.types.is_bool_dtype(s.dtype):
            arrays[key] = pa.array(s.astype("boolean").tolist(), type=pa.bool_())
        elif pd.api.types.is_integer_dtype(s.dtype):
            arrays[key] = pa.array(s.astype("Int64").tolist(), type=pa.int64())
        elif pd.api.types.is_float_dtype(s.dtype):
            arrays[key] = pa.array(
                [
                    None if v is None or (isinstance(v, float) and math.isnan(v)) else float(v)
                    for v in s.astype("Float64").tolist()
                ],
                type=pa.float64(),
            )
        elif pd.api.types.is_datetime64_any_dtype(s.dtype):
            arrays[key] = pa.array(
                pd.to_datetime(s).dt.tz_localize(None) if getattr(s.dt, "tz", None) else s,
                type=pa.timestamp("ns"),
            )
        else:
            values = []
            for v in s.tolist():
                if (
                    v is None
                    or (isinstance(v, float) and math.isnan(v))
                    or v is pd.NA
                    or v is pd.NaT
                ):
                    values.append(None)
                else:
                    values.append(v if isinstance(v, str) else str(v))
            arrays[key] = pa.array(values, type=pa.string())
    return pa.table(arrays) if arrays else pa.table({})


def save_version(supa: Supa, df: pd.DataFrame, storage_path: str) -> int:
    """Écrit la version en Parquet (zstd) dans le stockage ; renvoie la taille en octets."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    local = _cache_file(storage_path)
    pq.write_table(frame_to_table(df), str(local), compression="zstd")
    data = local.read_bytes()
    supa.upload(BUCKET, storage_path, data, "application/vnd.apache.parquet")
    return len(data)


def ensure_local(supa: Supa, storage_path: str) -> Path:
    """Télécharge la version dans le cache local si nécessaire (les versions sont immuables)."""
    local = _cache_file(storage_path)
    if local.exists():
        return local
    with _lock:
        if not local.exists():
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            tmp = local.with_suffix(".tmp")
            tmp.write_bytes(supa.download(BUCKET, storage_path))
            tmp.replace(local)
    return local


def load_version(supa: Supa, storage_path: str) -> pd.DataFrame:
    table = pq.read_table(str(ensure_local(supa, storage_path)))
    df = table.to_pandas(
        types_mapper={
            pa.string(): pd.StringDtype(),
            pa.int64(): pd.Int64Dtype(),
            pa.float64(): pd.Float64Dtype(),
            pa.bool_(): pd.BooleanDtype(),
        }.get
    )
    # Colonnes texte : valeurs str / None (format attendu par l'audit et les corrections).
    for name in df.columns:
        if isinstance(df[name].dtype, pd.StringDtype):
            df[name] = df[name].astype(object).where(df[name].notna(), None)
    return df


def column_types(supa: Supa, storage_path: str) -> dict[str, str]:
    schema = pq.read_schema(str(ensure_local(supa, storage_path)))
    out: dict[str, str] = {}
    for f in schema:
        t = f.type
        if pa.types.is_integer(t):
            out[f.name] = "entier"
        elif pa.types.is_floating(t):
            out[f.name] = "decimal"
        elif pa.types.is_boolean(t):
            out[f.name] = "booleen"
        elif pa.types.is_timestamp(t) or pa.types.is_date(t):
            out[f.name] = "date"
        else:
            out[f.name] = "texte"
    return out


def json_value(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, float):
        return None if math.isnan(v) or math.isinf(v) else v
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        f = float(v)
        return None if math.isnan(f) or math.isinf(f) else f
    if isinstance(v, (np.bool_,)):
        return bool(v)
    if isinstance(v, decimal.Decimal):
        return float(v)
    if isinstance(v, (dt.datetime, pd.Timestamp)):
        if pd.isna(v):
            return None
        return v.isoformat() if (v.hour or v.minute or v.second) else v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    return v


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


FILTER_OPS = {"contains", "equals", "not_equals", "empty", "not_empty", "gt", "gte", "lt", "lte"}


def page(
    supa: Supa,
    storage_path: str,
    offset: int = 0,
    limit: int = 200,
    sort: str | None = None,
    direction: str = "asc",
    search: str | None = None,
    filters: list[dict[str, Any]] | None = None,
    row_indices: list[int] | None = None,
) -> dict[str, Any]:
    """Page de lignes pour la grille (tri, filtres, recherche), calculée par DuckDB sur le Parquet."""
    local = ensure_local(supa, storage_path)
    types = column_types(supa, storage_path)
    columns = list(types.keys())
    limit = max(1, min(int(limit), 1000))
    offset = max(0, int(offset))

    where: list[str] = []
    params: list[Any] = []
    if search:
        parts = [f"coalesce(cast({_q(c)} as varchar), '')" for c in columns]
        if parts:
            where.append(f"({' || chr(31) || '.join(parts)}) ilike ?")
            params.append(f"%{search}%")
    for f in filters or []:
        col, op, value = f.get("column"), f.get("op"), f.get("value")
        if col not in types or op not in FILTER_OPS:
            continue
        expr = _q(col)
        if op == "empty":
            where.append(f"({expr} is null or trim(cast({expr} as varchar)) = '')")
        elif op == "not_empty":
            where.append(f"({expr} is not null and trim(cast({expr} as varchar)) <> '')")
        elif op == "contains":
            where.append(f"cast({expr} as varchar) ilike ?")
            params.append(f"%{value}%")
        elif op in {"equals", "not_equals"}:
            where.append(f"cast({expr} as varchar) {'=' if op == 'equals' else '<>'} ?")
            params.append(str(value))
        else:
            sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
            where.append(f"try_cast(cast({expr} as varchar) as double) {sym} ?")
            params.append(float(value))
    if row_indices is not None:
        ids = [int(i) for i in row_indices[:10000]]
        where.append(f"file_row_number in ({','.join(str(i) for i in ids) or '-1'})")

    clause = f"where {' and '.join(where)}" if where else ""
    order = "order by file_row_number"
    if sort in types:
        order = f"order by {_q(sort)} {'desc' if direction == 'desc' else 'asc'} nulls last, file_row_number"

    con = duckdb.connect()
    try:
        src = f"read_parquet('{str(local).replace(chr(39), chr(39) * 2)}', file_row_number = true)"
        total = con.execute(f"select count(*) from {src} {clause}", params).fetchone()[0]
        cols_sql = ", ".join(_q(c) for c in columns)
        rows = con.execute(
            f"select file_row_number, {cols_sql} from {src} {clause} {order} limit {limit} offset {offset}",
            params,
        ).fetchall()
    finally:
        con.close()

    return {
        "columns": [{"name": c, "type": types[c]} for c in columns],
        "rows": [[int(r[0])] + [json_value(v) for v in r[1:]] for r in rows],
        "total": int(total),
        "offset": offset,
        "limit": limit,
    }


def dumps(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, default=str)
