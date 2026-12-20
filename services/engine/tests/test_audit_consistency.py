"""Contrôles INC (incohérences d'écriture)."""

from tests.audit_helpers import frame, run_check


def test_inc01_variants():
    villes = ["Conakry"] * 30 + ["Kindia"] * 20 + ["conakry", "Conakri", "CKY"] + ["Kankan"] * 10
    found = run_check("INC-01", frame({"Ville": villes}), roles={"Ville": "ville"})
    mapping = found[0].suggested_steps[0]["params"]["mapping"]
    assert mapping == {"conakry": "Conakry", "Conakri": "Conakry", "CKY": "Conakry"}
    assert set(found[0].row_indices) == {50, 51, 52}


def test_inc01_no_false_merge_on_numbers():
    produits = ["Riz 25 kg"] * 5 + ["Riz 50 kg"] * 5
    assert run_check("INC-01", frame({"Produit": produits}), roles={"Produit": "produit"}) == []


def test_inc02_spaces():
    found = run_check("INC-02", frame({"Ville": ["Conakry", " Kindia", "Labé  Centre", "Boké "]}))
    assert set(found[0].row_indices) == {1, 2, 3} and found[0].safe
    assert run_check("INC-02", frame({"Ville": ["Conakry"]})) == []


def test_inc03_case():
    villes = ["Conakry", "Kindia", "Labé", "Mamou", "KANKAN", "boké", "Conakry", "Kindia"]
    found = run_check("INC-03", frame({"Ville": villes}))
    assert set(found[0].row_indices) == {4, 5}
    assert found[0].suggested_steps[0]["params"]["mode"] == "title"
    assert run_check("INC-03", frame({"Ville": ["Conakry", "Kindia", "Labé"]})) == []


def test_inc04_mojibake():
    found = run_check("INC-04", frame({"Ville": ["NzÃ©rÃ©korÃ©", "Labé"]}))
    assert found[0].row_indices == [0]
    assert found[0].examples[0]["suggestion"] == "Nzérékoré"
    assert run_check("INC-04", frame({"Ville": ["Nzérékoré"]})) == []


def test_inc05_invisible():
    found = run_check("INC-05", frame({"Code": ["A1​", "A2", "A3\x07"]}))
    assert set(found[0].row_indices) == {0, 2}
    assert run_check("INC-05", frame({"Code": ["A1"]})) == []


def test_inc06_codes_and_labels():
    sexe = ["Masculin"] * 6 + ["Féminin"] * 6 + ["1", "2"]
    found = run_check("INC-06", frame({"Sexe": sexe}))
    assert set(found[0].row_indices) == {12, 13}
    assert run_check("INC-06", frame({"Sexe": ["Masculin", "Féminin"] * 4})) == []
