"""Contrôles MAN (valeurs manquantes)."""

from tests.audit_helpers import frame, run_check


def test_man01_empty_cells():
    found = run_check("MAN-01", frame({"Ville": ["a", None, "c", "d"], "B": ["1", "2", "3", "4"]}))
    assert found[0].row_indices == [1] and found[0].column_names == ["Ville"]
    assert found[0].suggested_steps[0]["params"]["value"] == "Non renseigné"
    # Une date manquante ne s'invente pas.
    days = [f"{d:02d}/01/2026" for d in range(1, 13)]
    found = run_check("MAN-01", frame({"Date": [*days, None], "B": [str(i) for i in range(13)]}))
    assert found[0].column_names == ["Date"] and found[0].suggested_steps == []


def test_man02_fake_empties():
    found = run_check("MAN-02", frame({"Revenu": ["100", "NA", "N/A", "-", "néant", "  ", "200"]}))
    assert set(found[0].row_indices) == {1, 2, 3, 4, 5} and found[0].safe
    assert run_check("MAN-02", frame({"Revenu": ["100", "200"]})) == []


def test_man03_sentinels():
    ages = [str(20 + i) for i in range(30)] + ["99", "99"]
    found = run_check("MAN-03", frame({"Âge": ages}))
    assert set(found[0].row_indices) == {30, 31}
    assert found[0].suggested_steps[0] == {
        "op": "replace_sentinel",
        "params": {"column": "Âge", "values": [99]},
        "effect": found[0].suggested_steps[0]["effect"],
    }
    assert run_check("MAN-03", frame({"Âge": [str(20 + i) for i in range(30)]})) == []


def test_man03_date_1900():
    dates = [f"{d:02d}/03/2025" for d in range(1, 15)] + ["01/01/1900"]
    found = run_check("MAN-03", frame({"Date de visite": dates}))
    assert found[0].row_indices == [14]


def test_man04_mostly_empty_column():
    found = run_check("MAN-04", frame({"Note": ["x", None, None, "NA"], "B": ["1", "2", "3", "4"]}))
    assert found[0].column_names == ["Note"]
    assert run_check("MAN-04", frame({"Note": ["x", "y", None, "z"]})) == []


def test_man05_mostly_empty_rows():
    df = frame(
        {"A": ["1", "2", None], "B": ["1", "2", None], "C": ["1", "2", "NA"], "D": ["1", "2", "x"]}
    )
    found = run_check("MAN-05", df)
    assert found[0].row_indices == [2]


def test_man06_missing_pattern():
    sexe = ["Homme"] * 20 + ["Femme"] * 20
    enceinte = [None] * 20 + ["Non", "Oui"] * 10
    found = run_check("MAN-06", frame({"Sexe": sexe, "Enceinte": enceinte}))
    assert found and found[0].details["condition_value"] == "Homme"
    assert run_check("MAN-06", frame({"Sexe": sexe, "Enceinte": ["Non"] * 40})) == []
