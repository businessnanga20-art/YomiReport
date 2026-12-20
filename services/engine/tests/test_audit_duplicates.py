"""Contrôles DOU (doublons)."""

from tests.audit_helpers import frame, run_check


def test_dou01_exact_duplicates():
    found = run_check("DOU-01", frame({"A": ["1", "2", "1"], "B": ["x", "y", "x"]}))
    assert found[0].row_indices == [2]
    assert run_check("DOU-01", frame({"A": ["1", "2"], "B": ["x", "y"]})) == []


def test_dou02_id_duplicates():
    ids = [f"EMP{i:03d}" for i in range(10)] + ["EMP001"]
    names = [f"Nom {i}" for i in range(10)] + ["Autre nom"]
    found = run_check("DOU-02", frame({"Matricule": ids, "Nom": names}))
    assert set(found[0].row_indices) == {1, 10}
    assert found[0].suggested_steps[0]["params"] == {
        "id_column": "Matricule",
        "strategy": "most_complete",
    }
    # doublon exact : relevé par DOU-01, pas par DOU-02
    assert run_check("DOU-02", frame({"Matricule": ids, "Nom": names[:10] + ["Nom 1"]})) == []


def test_dou03_fuzzy_names():
    names = [
        "Mamadou Diallo",
        "DIALLO Mamadou",
        "Fatoumata Camara",
        "Ibrahima Sow",
        "Kadiatou Barry",
    ]
    found = run_check("DOU-03", frame({"Client": names}), roles={"Client": "client"})
    group = found[0].suggested_steps[0]["params"]["groups"][0]
    assert {group["target"], *group["members"]} == {"Mamadou Diallo", "DIALLO Mamadou"}
    assert run_check("DOU-03", frame({"Client": names[2:]}), roles={"Client": "client"}) == []


def test_dou04_duplicates_after_normalization():
    found = run_check(
        "DOU-04", frame({"Ville": ["Conakry", "CONAKRY  ", "Kindia"], "N": ["1", "1", "2"]})
    )
    assert found[0].row_indices == [1]
    assert run_check("DOU-04", frame({"Ville": ["Conakry", "Kindia"], "N": ["1", "1"]})) == []
