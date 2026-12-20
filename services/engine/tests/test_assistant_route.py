# ruff: noqa: E501
"""Route /internal/assistant/mission : chemins refusés, mise à jour de la mission (Supabase simulé)."""

from __future__ import annotations

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routes import assistant as route_mod
from app.security import verify_signature
from tests.test_assistant import ORG, PLAN_BY_REGION, dataset, fake_ai  # noqa: F401

MISSION = "22222222-2222-2222-2222-222222222222"
VERSION = "33333333-3333-3333-3333-333333333333"
DATASET = "44444444-4444-4444-4444-444444444444"


class FakeSupa:
    def __init__(self, columns: list[dict[str, Any]]) -> None:
        self.columns = columns
        self.updates: list[tuple[str, dict[str, str], dict[str, Any]]] = []
        self.inserts: list[tuple[str, Any]] = []

    def select(self, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
        assert params.get("organization_id") == f"eq.{ORG}"
        return self.columns if table == "columns" else []

    def select_one(self, table: str, params: dict[str, str]) -> dict[str, Any] | None:
        return None

    def update(self, table: str, match: dict[str, str], values: dict[str, Any]) -> list[dict[str, Any]]:
        self.updates.append((table, match, values))
        return []

    def insert(self, table: str, rows: Any, returning: bool = True) -> list[dict[str, Any]]:
        self.inserts.append((table, rows))
        return []

    def close(self) -> None:
        pass


@pytest.fixture
def client():
    app.dependency_overrides[verify_signature] = lambda: None
    yield TestClient(app)
    app.dependency_overrides.clear()


def _body(**kw: Any) -> dict[str, Any]:
    return {
        "organization_id": ORG,
        "user_id": None,
        "mission_id": MISSION,
        "dataset_id": DATASET,
        "version_id": VERSION,
        "storage_path": f"{ORG}/{DATASET}/v1.parquet",
        "question": "Montant par région ?",
        "dataset_name": "Ventes",
        **kw,
    }


def test_route_refuses_foreign_path(client):
    r = client.post("/internal/assistant/mission", json=_body(storage_path="autre-org/x.parquet"))
    assert r.status_code == 403


def test_route_runs_mission_and_updates_row(client, dataset, fake_ai, monkeypatch):  # noqa: F811
    path, columns = dataset
    supa = FakeSupa(columns)
    monkeypatch.setattr(route_mod, "Supa", lambda: supa)
    monkeypatch.setattr(route_mod, "ensure_local", lambda s, p: path)
    fake_ai(
        [
            {"kind": "analysis", "plan_json": json.dumps(PLAN_BY_REGION)},
            {"answer": "Conakry arrive en tête.", "explanation": "Somme par région."},
        ]
    )
    r = client.post("/internal/assistant/mission", json=_body())
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["status"] == "termine"
    assert data["result_summary"]["dataset_id"] == DATASET
    final = [u for u in supa.updates if u[2].get("status") == "termine"]
    assert final and final[0][1] == {"id": MISSION, "organization_id": ORG}
    assert final[0][2]["tokens_in"] == 2000
    # Consommation enregistrée pour chaque appel IA (table ai_usage).
    assert [t for t, _ in supa.inserts] == ["ai_usage", "ai_usage"]
