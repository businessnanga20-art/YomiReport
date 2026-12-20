"""Contrôles TYP (types de données)."""

from tests.audit_helpers import frame, run_check


def test_typ01_numbers_as_text():
    found = run_check("TYP-01", frame({"Montant": ["1250", "1 250", "3000", "12,5", "400"]}))
    assert set(found[0].row_indices) == {1, 3}
    assert found[0].suggested_steps[0]["op"] == "to_number"
    assert run_check("TYP-01", frame({"Montant": ["1250", "3000", "400"]})) == []


def test_typ02_mixed_column():
    values = [str(i * 37) for i in range(30)] + ["abc", "voir note"]
    found = run_check("TYP-02", frame({"Poids": values}))
    assert set(found[0].row_indices) == {30, 31}
    assert run_check("TYP-02", frame({"Poids": [str(i * 37) for i in range(30)]})) == []


def test_typ03_multiple_formats_and_ambiguity():
    df = frame({"Date": ["13/01/2026", "14/01/2026", "2026-01-15", "16 janv. 2026", "17/01/2026"]})
    found = run_check("TYP-03", df)
    assert set(found[0].row_indices) == {2, 3}
    step = found[0].suggested_steps[0]
    assert step["op"] == "to_date" and step["params"]["dayfirst"] is True
    assert found[0].safe is True


def test_typ03_ambiguous_dates():
    df = frame({"Date": ["03/04/2026", "05/06/2026", "07/08/2026"]})
    found = run_check("TYP-03", df)
    assert found and found[0].details["ambiguous_count"] == 3 and not found[0].safe
    assert run_check("TYP-03", frame({"Date": ["2026-01-01", "2026-02-01"]})) == []


def test_typ04_excel_serial():
    found = run_check("TYP-04", frame({"Date de livraison": ["2026-01-01", "45321", "2026-01-03"]}))
    assert found[0].row_indices == [1]
    assert found[0].examples[0]["suggestion"] == "2024-01-30"
    assert run_check("TYP-04", frame({"Montant": ["45321", "45000"]})) == []


def test_typ05_inconsistent_separators():
    found = run_check("TYP-05", frame({"Montant": ["1.250,50", "2.300,00", "1,250.50", "12,5"]}))
    assert found[0].row_indices == [2]
    assert run_check("TYP-05", frame({"Montant": ["1.250,50", "12,5"]})) == []


def test_typ06_symbols():
    found = run_check("TYP-06", frame({"Montant": ["1000", "2 500 GNF", "15 %", "$40", "300"]}))
    assert set(found[0].row_indices) == {1, 2, 3}
    assert run_check("TYP-06", frame({"Montant": ["1000", "300"]})) == []


def test_typ07_booleans():
    found = run_check("TYP-07", frame({"Actif": ["Oui", "Non", "oui", "O", "1", "Non"]}))
    params = found[0].suggested_steps[0]["params"]
    assert set(params["true_values"]) == {"Oui", "oui", "O", "1"}
    assert run_check("TYP-07", frame({"Actif": ["Oui", "Non", "Oui"]})) == []


def test_typ08_lost_leading_zeros():
    df = frame({"Code postal": ["00123", "04567", "123", "07890", "45"]})
    found = run_check("TYP-08", df)
    assert set(found[0].row_indices) == {2, 4}
    assert found[0].suggested_steps[0]["params"]["width"] == 5
    assert run_check("TYP-08", frame({"Code": ["00123", "04567", "07890", "01234", "05678"]})) == []


def test_typ09_scientific():
    found = run_check("TYP-09", frame({"Téléphone": ["622123456", "6.22E+08"]}))
    assert found[0].row_indices == [1]
    assert run_check("TYP-09", frame({"Téléphone": ["622123456"]})) == []
