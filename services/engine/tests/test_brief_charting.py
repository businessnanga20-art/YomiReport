# ruff: noqa: E501
"""Présentation pour la direction et choix automatique du graphique."""

from __future__ import annotations

import datetime as dt
import json
import re

import pandas as pd
import pyarrow.parquet as pq
import pytest

from app.analysis.charting import suggest_chart
from app.analysis.executor import run_plan
from app.analysis.plan import parse_plan
from app.datastore import frame_to_table
from app.insights.brief import build_brief, label, noun

TODAY = dt.date(2026, 12, 1)
REGIONS = ["Conakry"] * 6 + ["Kindia"] * 3 + ["Labé", "Boké", "Mamou"]
COLUMNS = [
    {"name": "Date", "detected_type": "date", "semantic_role": "date", "is_sensitive": False, "distinct": 280},
    {"name": "Région", "detected_type": "texte", "semantic_role": "region", "is_sensitive": False, "distinct": 5},
    {"name": "Client", "detected_type": "texte", "semantic_role": "nom_personne", "is_sensitive": True, "distinct": 12},
    {"name": "Montant", "detected_type": "entier", "semantic_role": "montant", "is_sensitive": False, "distinct": 90},
    {"name": "Quantité", "detected_type": "entier", "semantic_role": "quantite", "is_sensitive": False, "distinct": 12},
]


@pytest.fixture()
def sales(tmp_path):
    n = 600
    df = pd.DataFrame(
        {
            "Date": [(dt.date(2026, 1, 1) + dt.timedelta(days=i % 280)).isoformat() for i in range(n)],
            "Région": [REGIONS[i % 12] for i in range(n)],
            "Client": [f"Fatou Camara {i % 12}" for i in range(n)],
            "Montant": [str(1000 + (i % 90) * 100 + (9000 if i % 12 < 6 else 0)) for i in range(n)],
            "Quantité": [str(i % 12 + 1) for i in range(n)],
        }
    )
    p = tmp_path / "ventes.parquet"
    pq.write_table(frame_to_table(df), p)
    return p


def anomaly(code, family, rows, cols=(), severity="importante", status="ouverte"):
    return {"code": code, "family": family, "severity": severity, "status": status, "affected_rows": rows, "column_names": list(cols)}


def brief(path, **kw):
    base = dict(
        organization="Boutique Kaloum", project={"domain": "ventes", "description": "La direction prépare 2027"},
        dataset={"name": "Ventes 2026", "row_count": 600, "column_count": 5}, columns=COLUMNS, currency="GNF", today=TODAY,
        first={"score": 61.0, "row_count": 640, "anomalies": [anomaly("DOU-01", "doublons", 40), anomaly("LOG-04", "logique", 1, ["Montant"])]},
        current={"score": 92.0, "row_count": 600, "anomalies": []},
        steps=[{"operation": "drop_exact_duplicates", "params": {}, "rows_affected": 40}, {"operation": "impute", "params": {"column": "Montant"}, "rows_affected": 1}],
    )
    return build_brief(path, **(base | kw))


def test_brief_tells_the_story_in_order(sales):
    b = brief(sales)
    assert b["context"].startswith("La direction prépare 2027. ") and "l'activité commerciale" in b["context"]
    assert "600 lignes" in re.sub(r"\s", " ", b["data"]) and "5 régions" in re.sub(r"\s", " ", b["data"])
    assert [p["title"] for p in b["problems"]][:1] == ["Des lignes en double"]
    assert "1 ligne ne respectait pas" in re.sub(r"\s", " ", b["problems"][1]["text"])  # accord au singulier
    assert "40 lignes ont été retirées" in re.sub(r"\s", " ", b["solutions_intro"])
    assert {s["title"] for s in b["solutions"]} == {"Les doublons ont été écartés", "Les vides ont été complétés avec prudence"}
    assert "estimée" in b["limits"]
    assert (b["score_before"], b["score_after"]) == (61.0, 92.0)
    assert b["messages"][0]["title"].startswith("Montant : ") and "GNF" in b["messages"][0]["title"]


def test_brief_never_names_people(sales):
    text = json.dumps(brief(sales), ensure_ascii=False)
    assert "Fatou" not in text


def test_brief_is_honest_without_audit_or_correction(sales):
    b = brief(sales, first=None, current=None, steps=[])
    assert "pas encore été contrôlé" in b["problems_intro"] and not b["problems"] and not b["solutions"]
    b = brief(sales, steps=[], current=None)
    assert "Aucune correction" in b["solutions_intro"]
    assert brief(sales, with_quality=False)["problems_intro"] == ""
    assert brief(sales, with_messages=False)["messages"] == []


def test_words():
    assert noun("Mode de paiement") == "modes de paiement"
    assert noun("statut_matrimonial") == "statuts matrimoniaux"
    assert noun("source_eau") == "sources eau"
    assert noun("Q1.b") == "valeurs de « Q1.b »"
    assert label("revenu_mensuel_gnf") == "Revenu mensuel GNF"


@pytest.mark.parametrize(
    ("title", "plan", "expected"),
    [
        ("Total", {}, {"kpi"}),
        ("Évolution du montant par mois", {"dimensions": [{"column": "Date", "bucket": "month"}]}, {"line", "area"}),
        ("Répartition du montant par région", {"dimensions": [{"column": "Région"}]}, {"donut", "pie"}),
        ("Classement des régions", {"dimensions": [{"column": "Région"}], "sort": [{"by": "m"}]}, {"horizontal_bar", "bar"}),
        ("Distribution des montants", {"dimensions": [{"column": "Montant", "auto_bins": True}], "measures": [{"id": "m", "agg": "count"}]}, {"histogram"}),
        ("Montant par mois et région", {"dimensions": [{"column": "Date", "bucket": "month"}, {"column": "Région"}]}, {"line", "stacked_area", "stacked_bar", "heatmap", "multi_line"}),
    ],
)
def test_chart_follows_the_question(sales, title, plan, expected):
    full = {"title": title, "measures": [{"id": "m", "agg": "sum", "column": "Montant"}], **plan}
    assert run_plan(full, sales, today=TODAY)["chart"] in expected
    assert parse_plan(full) and callable(suggest_chart)


def test_explicit_chart_is_respected(sales):
    r = run_plan({"measures": [{"id": "m", "agg": "sum", "column": "Montant"}], "dimensions": [{"column": "Région"}], "chart": "treemap"}, sales, today=TODAY)
    assert r["chart"] == "treemap"


def test_default_dashboard_is_varied_and_without_people():
    from app.indicators.propose import adapt_rhythm, propose_indicators

    cols = [
        ("Date", "date", 31), ("Client", "client", 400), ("Vendeur", "employe", 12), ("Produit", "produit", 20), ("Catégorie", "categorie", 6),
        ("Région", "region", 8), ("Quantité", "quantite", 90), ("Montant", "montant", 900),
    ]
    items = propose_indicators([{"name": n, "role": r, "distinct": d} for n, r, d in cols], "ventes")
    top = sorted((i for i in items if i.get("featured")), key=lambda i: i["featured"])
    assert len(top) == 6
    dims = [[d["column"] for d in i["plan"]["dimensions"]] for i in top]
    assert not {"Client", "Vendeur"} & {c for d in dims for c in d}
    assert len({tuple(d) for d in dims}) >= 5
    assert top[0]["plan"]["dimensions"][0]["bucket"] == "month"
    adapt_rhythm(items, {"Date": 31})  # un mois de données : lecture au jour
    assert top[0]["plan"]["dimensions"][0]["bucket"] == "day"
    assert "quotidienne" in top[0]["name"] and "mensuel" not in top[0]["name"]
