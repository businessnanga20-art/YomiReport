"""run_audit : orchestration, progression, masquage, score, catalogue complet."""

import json

from app.audit import CATALOG, AuditContext, run_audit
from app.audit.score import compute_score
from tests.audit_helpers import frame


def test_catalog_is_complete():
    expected = (
        [f"STR-{i:02d}" for i in range(1, 11)]
        + [f"TYP-{i:02d}" for i in range(1, 10)]
        + [f"MAN-{i:02d}" for i in range(1, 7)]
        + [f"DOU-{i:02d}" for i in range(1, 5)]
        + [f"INC-{i:02d}" for i in range(1, 7)]
        + [f"ABE-{i:02d}" for i in range(1, 6)]
        + [f"FMT-{i:02d}" for i in range(1, 6)]
        + [f"LOG-{i:02d}" for i in range(1, 7)]
        + [f"REL-{i:02d}" for i in range(1, 4)]
        + [f"UNI-{i:02d}" for i in range(1, 4)]
        + [f"PER-{i:02d}" for i in range(1, 4)]
    )
    assert sorted(CATALOG) == sorted(expected)


def test_run_audit_end_to_end():
    df = frame(
        {
            "Nom": ["Mamadou Diallo", "DIALLO Mamadou", "Awa Camara", "Awa Camara"],
            "Ville": ["Conakry", "conakry", "Kindia", "Kindia"],
            "Montant": ["100", "200 GNF", "NA", "NA"],
        }
    )
    steps = []
    result = run_audit(df, progress=lambda pct, label: steps.append((pct, label)))
    assert result.failed_checks == []
    assert steps[0][0] <= steps[-1][0] == 100
    assert any("doublons" in label for _, label in steps)
    codes = {a.code for a in result.anomalies}
    assert {"DOU-01", "DOU-03", "TYP-06", "MAN-02", "PER-01"} <= codes
    dou3 = next(a for a in result.anomalies if a.code == "DOU-03")
    assert all("Diallo" not in str(ex) for ex in dou3.examples)  # exemples masqués
    severities = [a.severity for a in result.anomalies]
    assert severities == sorted(severities, key=["bloquante", "importante", "mineure"].index)
    assert 0 <= result.score.total <= 100 and set(result.score.dimensions) == set(
        result.score.weights
    )
    json.dumps(result.model_dump(mode="json"))  # sérialisable


def test_user_roles_override_and_rules():
    df = frame({"X": ["1", "2", "500"]})
    result = run_audit(
        df,
        roles={"X": "age"},
        context=AuditContext(
            custom_rules=[
                {"name": "X positif", "type": "range", "column": "X", "min": 0, "max": 100}
            ]
        ),
    )
    assert result.roles["X"] == "age"
    assert any(a.code == "LOG-06" for a in result.anomalies)


def test_sampling_note():
    df = frame({"A": [str(i) for i in range(50)]})
    result = run_audit(df, context=AuditContext(sample_threshold=10))
    assert result.sampled and "échantillon" in result.sampling_note


def test_score_clean_vs_dirty():
    clean = run_audit(frame({"Ville": ["Conakry", "Kindia", "Labé"], "N": ["1", "2", "3"]}))
    assert clean.score.total == 100
    assert compute_score([], []).total == 100
    dirty = run_audit(frame({"Ville": ["Conakry", "conakry ", None], "N": ["1", "NA", "x"]}))
    assert dirty.score.total < clean.score.total
