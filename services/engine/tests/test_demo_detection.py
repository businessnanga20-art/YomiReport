"""L'audit doit retrouver au moins 95 % des anomalies injectées dans chaque jeu de démonstration."""

import json

import pytest

from app.audit import AuditContext, run_audit
from app.io import read_table
from demo.generate import REFERENCE_DATE, generate_all


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    out = tmp_path_factory.mktemp("demo")
    return out, generate_all(out)


def _found(entry, anomalies) -> bool:
    cands = [
        a
        for a in anomalies
        if a.code == entry["code"]
        and (entry["column"] is None or entry["column"] in a.column_names)
    ]
    if not cands:
        return False
    if not entry["rows"]:
        return True
    rows = set().union(*[set(a.row_indices) for a in cands])
    return len(set(entry["rows"]) & rows) / len(entry["rows"]) >= 0.95


@pytest.mark.parametrize(
    "key,sheet", [("ventes", "Ventes"), ("rh", None), ("suivi", None), ("stocks", None)]
)
def test_demo_detection(demo, key, sheet):
    out, paths = demo
    manifest = json.loads((out / f"{key}_manifest.json").read_text(encoding="utf-8"))
    table = read_table(paths[key].read_bytes(), paths[key].name, sheet=sheet)
    related = {}
    if key == "stocks":
        ref = read_table(paths["articles_reference"].read_bytes(), paths["articles_reference"].name)
        related = {"articles_reference": (ref.df, {})}
    result = run_audit(
        table.df,
        context=AuditContext(
            raw_meta=table.meta, reference_date=REFERENCE_DATE, related_tables=related
        ),
    )
    assert result.failed_checks == []
    entries = manifest["anomalies"]
    found = [e for e in entries if _found(e, result.anomalies)]
    missing = [(e["code"], e["column"]) for e in entries if e not in found]
    assert len(found) / len(entries) >= 0.95, missing


def test_demo_files_and_clean_variant(demo):
    out, paths = demo
    suivi = paths["suivi"].read_bytes()
    table = read_table(suivi, paths["suivi"].name)
    assert table.meta.encoding == "windows-1252" and table.meta.delimiter == ";"
    assert len(table.df) == 2000
    ventes = read_table(paths["ventes"].read_bytes(), paths["ventes"].name, sheet="Ventes")
    clean = read_table(
        paths["ventes_clean"].read_bytes(), paths["ventes_clean"].name, sheet="Ventes"
    )
    assert list(clean.df.columns) == list(ventes.df.columns) and len(ventes.df) == 5000
    result = run_audit(
        clean.df, context=AuditContext(raw_meta=clean.meta, reference_date=REFERENCE_DATE)
    )
    assert not {"TYP-03", "TYP-06", "DOU-01", "DOU-02", "LOG-04", "INC-01"} & {
        a.code for a in result.anomalies
    }
    objectifs = read_table(paths["ventes"].read_bytes(), paths["ventes"].name, sheet="Objectifs")
    assert any(a.code == "STR-08" for a in run_audit(objectifs.df).anomalies)
