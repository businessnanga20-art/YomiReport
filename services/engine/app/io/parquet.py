"""Écriture et relecture Parquet (colonnes texte, cellules vides = null)."""

from __future__ import annotations

from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq


def _to_text(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, float) and value != value:  # NaN
        return None
    return value if isinstance(value, str) else str(value)


def write_parquet(df: pd.DataFrame, path: str | Path) -> None:
    """Écrit un DataFrame dont toutes les colonnes sont stockées en texte."""
    arrays = {}
    for name in df.columns:
        values = [_to_text(v) for v in df[name].to_numpy(dtype=object)]
        arrays[str(name)] = pa.array(values, type=pa.string())
    table = pa.table(arrays) if arrays else pa.table({})
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, str(path), compression="zstd")


def read_parquet(path: str | Path) -> pd.DataFrame:
    """Relit un fichier Parquet en DataFrame de ``str`` / ``None`` (dtype objet)."""
    table = pq.read_table(str(path))
    data = {name: table.column(name).to_pylist() for name in table.column_names}
    return pd.DataFrame(data, columns=table.column_names, dtype=object)
