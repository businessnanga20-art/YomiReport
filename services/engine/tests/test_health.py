import time

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.security import compute_signature

SECRET = "secret-de-test"


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(engine_secret=SECRET)
    yield TestClient(app)
    app.dependency_overrides.clear()


def signed_headers(method: str, path: str, body: bytes = b"", ts: int | None = None) -> dict:
    timestamp = str(ts if ts is not None else int(time.time()))
    return {
        "x-engine-timestamp": timestamp,
        "x-engine-signature": compute_signature(SECRET, timestamp, method, path, body),
    }


def test_health_is_public(client):
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "yomireport-engine"


def test_internal_rejects_missing_signature(client):
    response = client.get("/internal/ping")
    assert response.status_code == 401
    assert response.json()["detail"] == "Signature absente."


def test_internal_accepts_valid_signature(client):
    response = client.get("/internal/ping", headers=signed_headers("GET", "/internal/ping"))
    assert response.status_code == 200
    assert response.json()["authenticated"] is True


def test_internal_rejects_tampered_signature(client):
    headers = signed_headers("GET", "/internal/ping")
    headers["x-engine-signature"] = "0" * 64
    response = client.get("/internal/ping", headers=headers)
    assert response.status_code == 401
    assert response.json()["detail"] == "Signature invalide."


def test_internal_rejects_expired_signature(client):
    old = int(time.time()) - 3600
    response = client.get("/internal/ping", headers=signed_headers("GET", "/internal/ping", ts=old))
    assert response.status_code == 401
    assert response.json()["detail"] == "Signature expirée."


def test_signature_bound_to_path(client):
    # Une signature valide pour un autre chemin ne doit pas être réutilisable.
    headers = signed_headers("GET", "/internal/autre")
    response = client.get("/internal/ping", headers=headers)
    assert response.status_code == 401


def test_unconfigured_engine_refuses_internal_calls():
    app.dependency_overrides[get_settings] = lambda: Settings(engine_secret="")
    try:
        response = TestClient(app).get("/internal/ping")
        assert response.status_code == 503
    finally:
        app.dependency_overrides.clear()
