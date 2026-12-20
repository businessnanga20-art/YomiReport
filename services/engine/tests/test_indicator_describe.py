# ruff: noqa: E501
"""Indicateur décrit en français : validation du plan proposé, relance, contexte masqué."""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

import pandas as pd
import pytest

from app.ai import indicator_describe as mod
from app.io.parquet import write_parquet


@pytest.fixture
def dataset(tmp_path):
    df = pd.DataFrame(
        {
            "region": ["Conakry", "Kindia", "Conakry"],
            "montant": ["100", "200", "300"],
            "nom_client": ["Mamadou Diallo", "Aissatou Bah", "Ibrahima Sow"],
        }
    )
    path = tmp_path / "v.parquet"
    write_parquet(df, path)
    cols = [
        {"name": "region", "detected_type": "texte", "semantic_role": "region", "is_sensitive": False, "profile": {"top_values": [{"value": "Conakry", "count": 2}], "distinct_count": 2}},
        {"name": "montant", "detected_type": "nombre", "semantic_role": "montant", "is_sensitive": False, "profile": {}},
        {"name": "nom_client", "detected_type": "texte", "semantic_role": "nom_personne", "is_sensitive": True, "profile": {"examples": ["Mamadou Diallo"]}},
    ]
    return path, cols


def _fake(responses: list[dict[str, Any]], prompts: list[str]):
    def fake(**kw: Any) -> Any:
        prompts.append(kw["prompt"])
        return SimpleNamespace(data=mod.IndicatorProposal(**responses.pop(0)))

    return fake


def test_describe_retries_then_validates(monkeypatch, dataset):
    path, cols = dataset
    prompts: list[str] = []
    bad = {"name": "CA", "format": "monnaie", "plan_json": json.dumps({"measures": [{"id": "ca", "agg": "sum", "column": "inconnue"}]}), "explanation": "x"}
    good = {"name": "CA par région", "format": "monnaie", "unit": "GNF", "plan_json": json.dumps({"measures": [{"id": "ca", "agg": "sum", "column": "montant"}], "dimensions": [{"column": "region"}]}), "explanation": "Somme des montants."}
    monkeypatch.setattr(mod, "ai_available", lambda: True)
    monkeypatch.setattr(mod, "complete_json", _fake([bad, good], prompts))
    out = mod.describe_indicator("chiffre d'affaires par région", cols, path, organization_id="o")
    assert out["name"] == "CA par région" and out["unit"] == "GNF"
    assert out["plan"]["measures"][0]["column"] == "montant"
    assert len(prompts) == 2 and "invalide" in prompts[1]
    assert all("Mamadou" not in p and "Diallo" not in p for p in prompts)


def test_describe_not_configured(monkeypatch, dataset):
    path, cols = dataset
    monkeypatch.setattr(mod, "ai_available", lambda: False)
    with pytest.raises(mod.DescribeError):
        mod.describe_indicator("x y z", cols, path, organization_id="o")
