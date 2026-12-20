# ruff: noqa: E501
"""Propositions d'indicateurs sur les jeux de démonstration, calcul et seuils."""

import pyarrow.parquet as pq
import pytest

from app.analysis import parse_plan
from app.datastore import frame_to_table
from app.indicators import (
    IndicatorDefinition,
    Thresholds,
    compute_indicators,
    propose_indicators,
    status_for,
)
from app.indicators.catalog import LIBRARIES
from app.io import read_table
from app.profiling.roles import guess_domain, guess_roles
from demo.generate import generate_all

DEMOS = {
    "ventes": ("ventes", "Ventes"),
    "rh": ("rh", None),
    "suivi": ("suivi_evaluation", None),
    "stocks": ("stocks", None),
}


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    out = tmp_path_factory.mktemp("demo_ind")
    paths = generate_all(out)
    data = {}
    for key, (_domain, sheet) in DEMOS.items():
        table = read_table(paths[key].read_bytes(), paths[key].name, sheet=sheet)
        roles = guess_roles(table.df)
        parquet = out / f"{key}.parquet"
        pq.write_table(frame_to_table(table.df), parquet)
        data[key] = {
            "domain": guess_domain(list(table.df.columns), roles),
            "columns": [{"name": n, "role": r} for n, r in roles.items()],
            "parquet": parquet,
        }
    return data


def _keys(items):
    return {i["key"] for i in items}


@pytest.mark.parametrize("key", list(DEMOS))
def test_domain_detected(demo, key):
    assert demo[key]["domain"] == DEMOS[key][0]


def test_ventes_proposals(demo):
    items = propose_indicators(demo["ventes"]["columns"], "ventes")
    keys = _keys(items)
    for k in [
        "ca",
        "nb_ventes",
        "panier_moyen",
        "quantites",
        "ca_produit",
        "ca_region",
        "ca_vendeur",
        "top_produits",
        "top_clients",
        "ca_mensuel",
        "croissance",
        "part_categorie",
        "clients_actifs",
    ]:
        assert f"ventes.{k}" in keys, k
    # Pas de colonne « cible » dans la feuille des ventes : pas de taux de réalisation.
    assert "ventes.realisation_objectifs" not in keys
    assert "generique.nb_lignes" in keys


def test_rh_proposals(demo):
    keys = _keys(propose_indicators(demo["rh"]["columns"], "rh"))
    for k in [
        "effectif_total",
        "effectif_actif",
        "effectif_departement",
        "effectif_sexe",
        "tranches_age",
        "anciennete_moyenne",
        "embauches",
        "departs",
        "taux_rotation",
        "masse_salariale",
        "salaire_moyen",
        "salaire_median",
        "ecart_salarial",
    ]:
        assert f"rh.{k}" in keys, k
    assert "rh.absenteisme" not in keys  # aucune donnée d'absence


def test_suivi_and_stocks_proposals(demo):
    suivi = _keys(propose_indicators(demo["suivi"]["columns"], "suivi_evaluation"))
    assert {
        "suivi_evaluation.beneficiaires",
        "suivi_evaluation.beneficiaires_sexe",
        "suivi_evaluation.beneficiaires_region",
    } <= suivi
    assert "suivi_evaluation.taux_realisation" not in suivi
    stocks = _keys(propose_indicators(demo["stocks"]["columns"], "stocks"))
    assert {
        "stocks.entrees",
        "stocks.sorties",
        "stocks.stock_article",
        "stocks.stock_site",
    } <= stocks


def test_only_indicators_with_existing_roles():
    cols = [{"name": "Montant", "role": "montant"}]
    keys = _keys(propose_indicators(cols, "ventes"))
    assert "ventes.ca" in keys
    assert not any(k.startswith("ventes.ca_") for k in keys)
    assert "ventes.nb_ventes" not in keys


def test_all_library_templates_are_valid_plans():
    """Chaque modèle, une fois instancié avec des noms factices, est un plan valide."""
    for templates in LIBRARIES.values():
        for t in templates:
            binding = {k: f"col_{k}" for k in t.bindings}
            parse_plan(t.instantiate(binding))


@pytest.mark.parametrize("key", list(DEMOS))
def test_all_proposals_compute_on_demo(demo, key):
    d = demo[key]
    items = propose_indicators(d["columns"], d["domain"])
    defs = [
        IndicatorDefinition(id=i["key"], name=i["name"], plan=i["plan"], format=i["format"])
        for i in items
    ]
    results = compute_indicators(defs, d["parquet"])
    errors = [(r["id"], r.get("error")) for r in results if not r["ok"]]
    assert errors == []
    assert all(r["kind"] in {"value", "table"} for r in results)


def test_rh_values(demo):
    items = {i["key"]: i for i in propose_indicators(demo["rh"]["columns"], "rh")}
    defs = [
        IndicatorDefinition(
            id=k, name=items[k]["name"], plan=items[k]["plan"], format=items[k]["format"]
        )
        for k in ["rh.effectif_actif", "rh.part_femmes", "rh.effectif_departement"]
    ]
    res = {r["id"]: r for r in compute_indicators(defs, demo["rh"]["parquet"])}
    assert 0 < res["rh.effectif_actif"]["value"] <= 320
    assert 0 < res["rh.part_femmes"]["value"] < 1
    assert len(res["rh.effectif_departement"]["result"]["rows"]) >= 3


def test_kpi_variation_with_global_period_and_filters(demo):
    items = {i["key"]: i for i in propose_indicators(demo["stocks"]["columns"], "stocks")}
    date_col = next(c["name"] for c in demo["stocks"]["columns"] if c["role"] == "date")
    defs = [IndicatorDefinition(id="n", name="Lignes", plan=items["generique.nb_lignes"]["plan"])]
    res = compute_indicators(
        defs,
        demo["stocks"]["parquet"],
        period={"column": date_col, "relative": "this_month"},
        filters=[{"column": "Colonne absente", "op": "not_empty"}],
    )[0]
    assert res["ok"] and res["value"] is not None and res["previous"] is not None
    assert res["periods"]["a"]["label"] != res["periods"]["b"]["label"]
    assert any("ignoré" in w for w in res["result"]["warnings"])


def test_status_thresholds_and_target():
    up = Thresholds(direction="higher_is_better", green=90, orange=70)
    assert status_for(95, None, up) == "vert"
    assert status_for(80, None, up) == "orange"
    assert status_for(10, None, up) == "rouge"
    down = Thresholds(direction="lower_is_better", green=5, orange=10)
    assert status_for(3, None, down) == "vert"
    assert status_for(12, None, down) == "rouge"
    assert status_for(85, 100, None) == "orange"
    assert status_for(None, 100, None) is None
    with pytest.raises(ValueError):
        Thresholds(direction="higher_is_better", green=50, orange=70)


def test_percentage_indicator_status_uses_percent_units(tmp_path):
    import pandas as pd

    p = tmp_path / "s.parquet"
    pq.write_table(frame_to_table(pd.DataFrame({"Sexe": ["F", "F", "M", "F"]})), p)
    d = IndicatorDefinition(
        id="f",
        name="Part des femmes",
        format="pourcentage",
        target=70,
        plan={
            "measures": [{"id": "t", "agg": "share", "where": [{"column": "Sexe", "op": "female"}]}]
        },
    )
    r = compute_indicators([d], p)[0]
    assert r["value"] == 0.75 and r["status"] == "vert"
