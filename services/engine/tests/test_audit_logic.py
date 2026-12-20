"""Contrôles LOG (règles logiques)."""

from datetime import date

from tests.audit_helpers import frame, run_check


def test_log01_end_before_start():
    df = frame(
        {
            "Date d'embauche": ["2020-01-01", "2021-05-01"],
            "Date de sortie": ["2022-01-01", "2020-01-01"],
        }
    )
    found = run_check("LOG-01", df)
    assert found[0].row_indices == [1]
    assert found[0].suggested_steps[0]["op"] == "fix_swapped_dates"
    df_ok = frame({"Date début": ["2020-01-01"], "Date fin": ["2020-02-01"]})
    assert run_check("LOG-01", df_ok) == []


def test_log02_total_vs_parts():
    a = [str(i) for i in range(10)]
    b = [str(2 * i) for i in range(10)]
    total = [str(3 * i) for i in range(10)]
    total[4] = "999"
    found = run_check("LOG-02", frame({"Hommes": a, "Femmes": b, "Total": total}))
    assert found[0].row_indices == [4]
    params = found[0].suggested_steps[0]["params"]
    assert params["target"] == "Total" and params["op"] == "+"
    total[4] = "12"
    assert run_check("LOG-02", frame({"Hommes": a, "Femmes": b, "Total": total})) == []


def test_log03_linked_columns():
    df = frame({"Sexe": ["Homme", "Femme", "Homme"], "Enceinte": ["Oui", "Oui", "Non"]})
    found = run_check("LOG-03", df)
    assert found[0].row_indices == [0]
    df = frame({"Âge": ["8", "30", "10"], "Statut matrimonial": ["Marié", "Marié", "Célibataire"]})
    found = run_check("LOG-03", df, roles={"Âge": "age"})
    assert found[0].row_indices == [0]
    assert run_check("LOG-03", frame({"Sexe": ["Homme"], "Enceinte": ["Non"]})) == []


def test_log04_amount_vs_qty_price():
    df = frame(
        {
            "Quantité": ["2", "3", "4", "5"],
            "Prix unitaire": ["100", "100", "100", "100"],
            "Montant": ["200", "300", "999", "500"],
        }
    )
    found = run_check("LOG-04", df)
    assert found[0].row_indices == [2]
    assert found[0].suggested_steps[0]["params"] == {
        "target": "Montant",
        "left": "Quantité",
        "op": "*",
        "right": "Prix unitaire",
    }
    df["Montant"] = ["200", "300", "400", "500"]
    assert run_check("LOG-04", df) == []


def test_log05_age_vs_birth_date():
    df = frame(
        {
            "Date de naissance": [
                "1990-01-01",
                "2000-01-01",
                "1980-06-01",
                "1970-01-01",
                "1995-01-01",
            ],
            "Âge": ["36", "26", "20", "56", "31"],
        }
    )
    found = run_check("LOG-05", df, reference_date=date(2026, 6, 30))
    assert found[0].row_indices == [2]


def test_log06_custom_rules():
    df = frame(
        {
            "Âge": ["25", "130", "40"],
            "Sexe": ["Homme", "Homme", "Femme"],
            "Enceinte": ["Non", "Oui", "Oui"],
            "Qté": ["2", "3", "4"],
            "PU": ["10", "10", "10"],
            "Montant": ["20", "31", "40"],
            "Code": ["ABC1234", "AB12", "XYZ0001"],
            "Début": ["2026-01-01", "2026-02-01", "2026-03-01"],
            "Fin": ["2026-01-05", "2026-01-15", "2026-03-02"],
        }
    )
    rules = [
        {"name": "Âge plausible", "type": "range", "column": "Âge", "min": 0, "max": 120},
        {
            "name": "Hommes non enceintes",
            "type": "implies",
            "if": {"column": "Sexe", "equals": "Homme"},
            "then": {"column": "Enceinte", "equals": "Non"},
        },
        {
            "name": "Montant",
            "type": "equation",
            "target": "Montant",
            "left": "Qté",
            "op": "*",
            "right": "PU",
            "tolerance": 0.01,
        },
        {"name": "Format code", "type": "pattern", "column": "Code", "regex": "[A-Z]{3}[0-9]{4}"},
        {"name": "Fin après début", "type": "compare", "left": "Fin", "op": ">=", "right": "Début"},
        {"name": "Colonne absente", "type": "range", "column": "Inexistante", "min": 0},
    ]
    found = run_check("LOG-06", df, custom_rules=rules)
    by_name = {a.details["rule"]["name"]: a for a in found}
    assert by_name["Âge plausible"].row_indices == [1]
    assert by_name["Hommes non enceintes"].row_indices == [1]
    assert by_name["Montant"].row_indices == [1]
    assert by_name["Format code"].row_indices == [1]
    assert by_name["Fin après début"].row_indices == [1]
    assert by_name["Colonne absente"].severity == "mineure"
    assert run_check("LOG-06", df) == []
