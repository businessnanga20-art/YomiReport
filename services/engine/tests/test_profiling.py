"""Profilage, rôles sémantiques, domaine."""

from app.profiling import guess_domain, guess_roles, profile_dataframe
from app.profiling.values import parse_date_token, parse_number
from tests.audit_helpers import frame


def test_parse_number_variants():
    assert parse_number("1 250 000 GNF").value == 1_250_000
    assert parse_number("1.250,50").value == 1250.5
    assert parse_number("1,250.50").value == 1250.5
    assert parse_number("12,5 %").unit[1] == "%"
    assert parse_number("6.22E+08").scientific
    assert parse_number("00123").leading_zero
    assert parse_number("abc") is None and parse_number("T1") is None


def test_parse_date_variants():
    assert parse_date_token("12 janv. 2026").resolve().isoformat() == "2026-01-12"
    assert parse_date_token("2026-01-12T10:00:00").kind == "iso"
    assert parse_date_token("13/01/2026").dayfirst_only
    assert parse_date_token("03/04/2026").ambiguous


def test_profile_dataframe():
    df = frame(
        {
            "Montant": ["10", "20", "NA", None, "30"],
            "Ville": ["Conakry", "Kindia", "Conakry", "Labé", None],
            "Date": ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"],
            "Actif": ["Oui", "Non", "Oui", "Non", "Oui"],
            "Nom": ["A B", "C D", "E F", "G H", "I J"],
            "Vide": [None] * 5,
            "Mix": ["1", "2", "x", "y", "z"],
        }
    )
    profiles = {p.name: p for p in profile_dataframe(df)}
    m = profiles["Montant"]
    assert m.detected_type == "entier" and m.missing_count == 2 and m.fake_empty_count == 1
    assert m.numeric_stats.median == 20 and m.histogram is not None
    assert (
        profiles["Ville"].top_values[0].value == "Conakry"
        and profiles["Ville"].top_values[0].count == 2
    )
    assert profiles["Date"].detected_type == "date"
    assert profiles["Actif"].detected_type == "booleen"
    assert profiles["Vide"].detected_type == "vide"
    assert profiles["Mix"].detected_type == "mixte"
    assert profiles["Nom"].is_sensitive and not profiles["Ville"].is_sensitive
    assert m.model_dump()["examples"] == ["10", "20", "30"]


def test_guess_roles_and_domain():
    df = frame(
        {
            "N° Facture": [f"F{i}" for i in range(20)],
            "Date de vente": ["2026-01-01"] * 20,
            "Client": ["Diallo"] * 20,
            "Quantité": ["2"] * 20,
            "Prix unitaire": ["100"] * 20,
            "Montant": ["200"] * 20,
            "Région": ["Kindia"] * 20,
            "Téléphone": ["+224622123456"] * 20,
            "Email": ["a@b.gn"] * 20,
            "Sexe": ["M", "F"] * 10,
            "Âge": ["30"] * 20,
            "Latitude": ["9.5"] * 20,
            "Longitude": ["-13.6"] * 20,
            "Date de naissance": ["1990-01-01"] * 20,
            "Salaire": ["1000"] * 20,
            "Commentaire": ["ok"] * 20,
        }
    )
    roles = guess_roles(df)
    expected = {
        "N° Facture": "identifiant",
        "Date de vente": "date",
        "Client": "client",
        "Quantité": "quantite",
        "Prix unitaire": "prix_unitaire",
        "Montant": "montant",
        "Région": "region",
        "Téléphone": "telephone",
        "Email": "email",
        "Sexe": "sexe",
        "Âge": "age",
        "Latitude": "latitude",
        "Longitude": "longitude",
        "Date de naissance": "date_naissance",
        "Salaire": "salaire",
        "Commentaire": "texte_libre",
    }
    assert roles == expected
    assert guess_domain(list(df.columns), roles) == "ventes"
    assert guess_domain(["Matricule", "Poste", "Salaire", "Date d'embauche"], {}) == "rh"
    assert guess_domain(["menage", "enqueteur", "village"], {}) == "suivi_evaluation"
    assert guess_domain(["x", "y"], {}) == "autre"
