"""Contrôles ABE (valeurs aberrantes)."""

from datetime import date

import numpy as np

from tests.audit_helpers import frame, run_check


def test_abe01_role_bounds():
    found = run_check("ABE-01", frame({"Âge": ["25", "-3", "130", "40"]}), roles={"Âge": "age"})
    assert set(found[0].row_indices) == {1, 2}
    ops = [s["op"] for s in found[0].suggested_steps]
    assert ops == ["set_null_if", "set_null_if", "flag_rows"]
    assert run_check("ABE-01", frame({"Âge": ["25", "40"]}), roles={"Âge": "age"}) == []


def test_abe02_statistical_extremes():
    rng = np.random.default_rng(1)
    values = [f"{v:.1f}" for v in rng.normal(50, 5, 100)] + ["5000"]
    found = run_check("ABE-02", frame({"Poids": values}))
    assert 100 in found[0].row_indices
    assert "chart" in found[0].details
    assert run_check("ABE-02", frame({"Poids": values[:100]})) == []


def test_abe03_isolation_forest():
    rng = np.random.default_rng(2)
    a = rng.normal(100, 5, 300)
    b = a * 2 + rng.normal(0, 1, 300)
    a[10], b[10] = 100, 400  # combinaison atypique
    found = run_check(
        "ABE-03", frame({"Taille": [f"{x:.2f}" for x in a], "Poids": [f"{x:.2f}" for x in b]})
    )
    assert 10 in found[0].row_indices
    assert found[0].suggested_steps[0]["params"]["label"] == "à vérifier"


def test_abe04_future_and_old_dates():
    df = frame({"Date de naissance": ["1990-05-01", "2030-01-01", "1850-01-01", "1985-02-02"]})
    found = run_check("ABE-04", df, reference_date=date(2026, 6, 30))
    assert set(found[0].row_indices) == {1, 2}
    ok = frame({"Date de naissance": ["1990-05-01", "1985-02-02"]})
    assert run_check("ABE-04", ok, reference_date=date(2026, 6, 30)) == []


def test_abe05_time_series_gaps_and_spikes():
    days = [f"2026-01-{d:02d}" for d in range(1, 31) for _ in range(5) if not 10 <= d <= 13]
    days += ["2026-01-20"] * 80
    found = run_check("ABE-05", frame({"Date": days}))
    details = found[0].details
    assert "2026-01-12" in details["gaps"] and "2026-01-20" in details["spikes"]
    regular = [f"2026-01-{d:02d}" for d in range(1, 31) for _ in range(5)]
    assert run_check("ABE-05", frame({"Date": regular})) == []
