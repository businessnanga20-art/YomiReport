"""Contrôles REL (liens entre tables)."""

from tests.audit_helpers import frame, run_check

REF = frame(
    {
        "Code article": ["ART-001", "ART-002", "ART-003", "ART-004"],
        "Désignation": ["Riz", "Sucre", "Huile", "Farine"],
    }
)


def test_rel01_orphans():
    df = frame(
        {"Code article": ["ART-001", "ART-002", "ART-999", "ART-003"], "Qté": ["1", "2", "3", "4"]}
    )
    found = run_check("REL-01", df, related_tables={"articles": (REF, {})})
    assert found[0].row_indices == [2]
    assert found[0].details["orphan_values"] == ["ART-999"]
    ok = frame({"Code article": ["ART-001", "ART-002"], "Qté": ["1", "2"]})
    assert run_check("REL-01", ok, related_tables={"articles": (REF, {})}) == []
    assert run_check("REL-01", df) == []


def test_rel02_reference_key_not_unique():
    ref = frame(
        {
            "Code article": [
                "ART-001",
                "ART-002",
                "ART-002",
                "ART-003",
                "ART-004",
                "ART-005",
                "ART-006",
                "ART-007",
                "ART-008",
                "ART-009",
            ]
        }
    )
    df = frame({"Code article": ["ART-001", "ART-002", "ART-003"]})
    found = run_check("REL-02", df, related_tables={"articles": (ref, {})})
    assert found[0].row_indices == [1] and found[0].severity == "bloquante"
    assert run_check("REL-02", df, related_tables={"articles": (REF, {})}) == []


def test_rel03_key_types_differ():
    ref = frame({"Code région": ["001", "002", "003", "004"], "Nom": ["a", "b", "c", "d"]})
    df = frame({"Code région": ["1", "2", "3"], "Valeur": ["10", "20", "30"]})
    found = run_check("REL-03", df, related_tables={"regions": (ref, {})})
    assert found[0].details["type"] == "nombre"
    assert found[0].suggested_steps[0]["params"] == {"column": "Code région", "width": 3}
    same = frame({"Code région": ["001", "002"], "Valeur": ["1", "2"]})
    assert run_check("REL-03", same, related_tables={"regions": (ref, {})}) == []
