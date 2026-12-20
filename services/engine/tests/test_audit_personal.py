"""Contrôles PER (données personnelles et sensibles)."""

from tests.audit_helpers import frame, run_check


def test_per01_identifying_columns():
    df = frame(
        {
            "Nom": ["Mamadou Diallo", "Awa Camara"],
            "Email": ["a@x.gn", "b@x.gn"],
            "Ville": ["a", "b"],
        }
    )
    found = run_check("PER-01", df)
    cols = {a.column_names[0] for a in found}
    assert cols == {"Nom", "Email"}
    email = next(a for a in found if a.column_names == ["Email"])
    assert email.suggested_steps[0]["op"] == "hash_column"
    assert "RGPD" in email.explanation
    assert run_check("PER-01", frame({"Ville": ["a", "b"]})) == []


def test_per02_sensitive_data():
    found = run_check("PER-02", frame({"Statut VIH": ["Positif", "Négatif"], "Ville": ["a", "b"]}))
    assert found[0].column_names == ["Statut VIH"]
    found = run_check("PER-02", frame({"Col_x": ["Musulman", "Chrétien", "Musulman"]}))
    assert found and "religions" in found[0].details["reason"]
    assert run_check("PER-02", frame({"Ville": ["a"]})) == []


def test_per03_free_text():
    obs = [
        "Le client souhaite être rappelé au +224 622 12 34 56 demain matin",
        "Livraison effectuée sans problème particulier à signaler",
        "Contacter Mme Diallo pour la facture du mois prochain svp",
    ]
    found = run_check("PER-03", frame({"Observations": obs}))
    assert set(found[0].row_indices) == {0, 2} and found[0].severity == "importante"
    assert run_check("PER-03", frame({"Ville": ["Conakry", "Kindia", "Labé"]})) == []
