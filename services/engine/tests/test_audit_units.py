"""Contrôles UNI (unités et monnaies)."""

from tests.audit_helpers import frame, run_check


def test_uni01_mixed_units_in_values():
    found = run_check("UNI-01", frame({"Poids": ["25 kg", "30 kg", "500 g", "1.2 t", "12 kg"]}))
    assert set(found[0].row_indices) == {2, 3}
    assert found[0].suggested_steps[0]["params"] == {"column": "Poids", "target_unit": "kg"}
    assert run_check("UNI-01", frame({"Poids": ["25 kg", "30 kg"]})) == []


def test_uni01_unit_column():
    df = frame({"Quantité": ["10", "20", "500", "30"], "Unité": ["kg", "kg", "g", "kg"]})
    found = run_check("UNI-01", df)
    assert found[0].row_indices == [2]
    assert found[0].suggested_steps[0]["params"]["unit_column"] == "Unité"


def test_uni02_mixed_currencies():
    found = run_check(
        "UNI-02", frame({"Montant": ["10000 GNF", "20000 GNF", "50 USD", "5000 FCFA", "300 GNF"]})
    )
    assert set(found[0].row_indices) == {2, 3}
    params = found[0].suggested_steps[0]["params"]
    assert params["target"] == "GNF" and set(params["rates"]) == {"USD", "XOF"}
    assert run_check("UNI-02", frame({"Montant": ["10000 GNF", "300 GNF"]})) == []


def test_uni03_orders_of_magnitude():
    values = [str(1000 + 10 * i) for i in range(40)] + ["1050000"]
    found = run_check("UNI-03", frame({"Montant": values}))
    assert found[0].row_indices == [40]
    assert run_check("UNI-03", frame({"Montant": values[:40]})) == []
