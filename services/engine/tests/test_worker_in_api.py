"""File de traitements lancée dans l'API (hébergement gratuit)."""

import threading

import pytest
from fastapi.testclient import TestClient

from app import main, worker


@pytest.mark.parametrize("enabled", [True, False])
def test_worker_follows_setting(monkeypatch: pytest.MonkeyPatch, enabled: bool) -> None:
    started, stopped = threading.Event(), threading.Event()

    def fake_loop(stop: threading.Event) -> None:
        started.set()
        stop.wait(10)
        stopped.set()

    monkeypatch.setattr(worker, "run_loop", fake_loop)
    monkeypatch.setattr(main.settings, "worker_in_api", enabled)
    with TestClient(main.app) as client:
        assert client.get("/health").status_code == 200
        assert started.wait(5 if enabled else 0.2) is enabled
    assert stopped.is_set() is enabled


def test_loop_survives_errors_and_stops(monkeypatch: pytest.MonkeyPatch) -> None:
    stop = threading.Event()
    calls: list[str] = []

    class FakeSupa:
        def rpc(self, name: str, _args: dict) -> list:
            calls.append(name)
            if len(calls) == 1:
                raise RuntimeError("réseau indisponible")
            if name == "claim_next_job":
                stop.set()
            return []

        def close(self) -> None:
            calls.append("close")

    monkeypatch.setattr(worker, "Supa", FakeSupa)
    worker.run_loop(stop)
    assert calls == ["requeue_stale_jobs", "requeue_stale_jobs", "claim_next_job", "close"]
