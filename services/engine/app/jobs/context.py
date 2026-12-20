# ruff: noqa: E501
"""Contexte passé à chaque traitement : progression, client Supabase, tâche."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

from app.supa import Supa


class JobError(Exception):
    """Erreur métier, au message clair en français, à afficher tel quel. Pas de nouvelle tentative."""


@dataclass
class JobContext:
    supa: Supa
    job: dict[str, Any]
    _last: float = field(default=0.0)

    @property
    def payload(self) -> dict[str, Any]:
        return self.job.get("payload") or {}

    @property
    def organization_id(self) -> str:
        return self.job["organization_id"]

    def progress(self, pct: int, label: str, force: bool = False) -> None:
        """Met à jour la progression (diffusée en temps réel), au plus toutes les 0,5 s."""
        now = time.monotonic()
        if not force and now - self._last < 0.5 and pct < 100:
            return
        self._last = now
        self.supa.update(
            "jobs",
            {"id": self.job["id"]},
            {"progress": max(0, min(100, int(pct))), "step_label": label},
        )

    def enqueue(self, job_type: str, payload: dict[str, Any]) -> str:
        row = self.supa.insert(
            "jobs",
            {
                "organization_id": self.organization_id,
                "type": job_type,
                "payload": payload,
                "created_by": self.job.get("created_by"),
            },
        )[0]
        return row["id"]
