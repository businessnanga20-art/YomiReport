"""Parquet : aller-retour sans perte des valeurs texte."""

from app.io import read_parquet, write_parquet
from tests.audit_helpers import frame


def test_parquet_roundtrip(tmp_path):
    df = frame({"Code": ["00123", None], "Montant": ["1.250,50", "6.22E+08"]})
    path = tmp_path / "x" / "data.parquet"
    write_parquet(df, path)
    back = read_parquet(path)
    assert back.equals(df)
    assert back.iloc[1, 0] is None
