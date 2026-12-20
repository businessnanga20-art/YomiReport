"""Contrôles STR (structure)."""

from app.io import build_table
from tests.audit_helpers import frame, run_check


def _table(rows, **kw):
    return build_table(rows, source_format="xlsx", **kw)


def test_str01_header_shifted():
    t = _table(
        [
            ["Rapport des ventes 2026", None, None],
            ["Ville", "Montant", "Date"],
            ["Conakry", "10", "2026-01-01"],
            ["Kindia", "12", "2026-01-02"],
        ]
    )
    assert t.meta.header_row == 1
    found = run_check("STR-01", t.df, raw_meta=t.meta)
    assert found and "décalée" in found[0].title


def test_str01_header_missing():
    t = _table([["1", "2", "2026-01-01"], ["3", "4", "2026-01-02"], ["5", "6", "2026-01-03"]])
    assert not t.meta.header_detected
    found = run_check("STR-01", t.df, raw_meta=t.meta)
    assert found and found[0].severity == "bloquante"


def test_str01_multirow_header():
    t = _table(
        [
            ["Ventes", None, "Achats", None],
            ["Qté", "Montant", "Qté", "Montant"],
            ["1", "100", "2", "200"],
            ["3", "300", "4", "400"],
            ["5", "500", "6", "600"],
        ]
    )
    assert t.meta.header_multirow
    found = run_check("STR-01", t.df, raw_meta=t.meta)
    step = found[0].suggested_steps[0]
    assert step["op"] == "rename_columns"
    assert "Ventes - Qté" in step["params"]["mapping"].values()


def test_str01_clean_header_ok():
    t = _table([["Ville", "Montant"], ["Conakry", "10"], ["Kindia", "12"]])
    assert run_check("STR-01", t.df, raw_meta=t.meta) == []


def test_str02_bad_names():
    t = _table([[" Ville ", None, "Montant", "montant", "Prix#@!"], ["a", "b", "1", "2", "3"]])
    found = run_check("STR-02", t.df, raw_meta=t.meta)
    assert found and found[0].severity == "importante"
    mapping = found[0].suggested_steps[0]["params"]["mapping"]
    assert mapping[" Ville "] == "Ville"
    assert run_check("STR-02", frame({"Ville": ["a"], "Montant": ["1"]})) == []


def test_str03_merged_cells():
    t = _table(
        [["Région", "Ville"], ["Kindia", "Coyah"], [None, "Dubréka"], ["Kankan", "Siguiri"]],
        merged=[(1, 0, 2, 0)],
    )
    found = run_check("STR-03", t.df, raw_meta=t.meta)
    assert found and found[0].row_indices == [0, 1]
    assert found[0].suggested_steps[0]["op"] == "fill_down_merged"
    assert run_check("STR-03", t.df) == []


def test_str04_empty_rows():
    df = frame({"A": ["1", None, "3"], "B": ["x", " ", "z"]})
    found = run_check("STR-04", df)
    assert found[0].row_indices == [1] and found[0].safe
    assert run_check("STR-04", frame({"A": ["1"], "B": ["x"]})) == []


def test_str05_empty_columns():
    found = run_check("STR-05", frame({"A": ["1", "2"], "Vide": [None, ""]}))
    assert found[0].column_names == ["Vide"]
    assert run_check("STR-05", frame({"A": ["1", "2"]})) == []


def test_str06_multiple_tables():
    rows = [
        ["Ville", "Montant"],
        ["Conakry", "10"],
        ["Kindia", "12"],
        [None, None],
        ["Ville", "Montant"],
        ["Labé", "5"],
    ]
    t = _table(rows)
    found = run_check("STR-06", t.df, raw_meta=t.meta)
    assert found and found[0].severity == "bloquante"


def test_str06_repeated_header_rows_without_meta():
    df = frame({"Ville": ["Conakry", "Ville", "Kindia"], "Montant": ["1", "Montant", "2"]})
    found = run_check("STR-06", df)
    assert any(a.row_indices == [1] for a in found)
    assert run_check("STR-06", frame({"Ville": ["Conakry", "Kindia"], "Montant": ["1", "2"]})) == []


def test_str07_total_rows():
    produits = [f"Produit {i}" for i in range(10)] + [
        "Total",
        "Sous-total Kindia",
        "Note : chiffres provisoires",
    ]
    df = frame({"Produit": produits, "Montant": [str(i) for i in range(10)] + ["45", "3", None]})
    found = run_check("STR-07", df)
    assert set(found[0].row_indices) == {10, 11, 12}
    assert found[0].suggested_steps[0]["op"] == "remove_total_rows"
    assert run_check("STR-07", frame({"Produit": ["Riz", "Sucre"], "Montant": ["1", "2"]})) == []


def test_str08_wide_format():
    df = frame(
        {"Région": ["Kindia", "Labé"], "Janv": ["1", "2"], "Févr": ["3", "4"], "Mars": ["5", "6"]}
    )
    found = run_check("STR-08", df)
    params = found[0].suggested_steps[0]["params"]
    assert found[0].suggested_steps[0]["op"] == "unpivot"
    assert params["value_columns"] == ["Janv", "Févr", "Mars"] and params["id_columns"] == [
        "Région"
    ]
    assert run_check("STR-08", frame({"Région": ["a"], "Montant": ["1"]})) == []


def test_str09_constant_column():
    found = run_check("STR-09", frame({"Pays": ["Guinée"] * 4, "Ville": ["a", "b", "c", "d"]}))
    assert [a.column_names for a in found] == [["Pays"]]


def test_str10_redundant_columns():
    n = 12
    df = frame(
        {
            "A": [str(i) for i in range(n)],
            "B": [str(i) for i in range(n)],
            "Prix": [str(1000 * (i + 1)) for i in range(n)],
            "Prix milliers": [str(i + 1) for i in range(n)],
        }
    )
    found = run_check("STR-10", df)
    kinds = {a.details["kind"] for a in found}
    assert kinds == {"identiques", "proportionnelles"}
    assert run_check("STR-10", frame({"A": ["1", "2", "3"], "B": ["3", "1", "2"]})) == []
