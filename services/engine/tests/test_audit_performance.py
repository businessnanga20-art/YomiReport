"""Performance : audit complet de 100 000 lignes × 30 colonnes en moins de 60 secondes."""

import time

import pytest

from app.audit import run_audit
from tests.perf_data import make_large_frame


@pytest.mark.slow
def test_audit_100k_rows_under_60s():
    df = make_large_frame()
    start = time.perf_counter()
    result = run_audit(df)
    elapsed = time.perf_counter() - start
    assert result.failed_checks == []
    assert result.row_count == 100_000 and result.column_count == 30
    assert elapsed < 60, f"audit trop lent : {elapsed:.1f} s"
