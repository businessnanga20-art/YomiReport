"""Worker de la file de traitements (section 14.4).

Lancement : ``python -m app.worker``. Réclame une tâche à la fois avec
``claim_next_job`` (FOR UPDATE SKIP LOCKED), met à jour la progression,
relance jusqu'à 3 fois en cas d'erreur technique.
"""

from __future__ import annotations

import logging
import signal
import time
import traceback
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from app.jobs.context import JobContext, JobError
from app.supa import Supa

log = logging.getLogger("yomireport.worker")
MAX_ATTEMPTS = 3


def _handlers() -> dict[str, Callable[[JobContext], dict[str, Any] | None]]:
    from app.jobs.importer import run_import

    handlers: dict[str, Callable[[JobContext], dict[str, Any] | None]] = {"import": run_import}
    try:
        from app.jobs.audit_job import run_audit_job

        handlers["audit"] = run_audit_job
    except ImportError:  # pragma: no cover
        pass
    for module, name, job_type in [
        ("app.jobs.transform_job", "run_transform_job", "transform"),
        ("app.jobs.report_job", "run_report_job", "report"),
        ("app.jobs.kobo_job", "run_kobo_job", "kobo_sync"),
        ("app.jobs.mission_job", "run_mission_job", "mission"),
    ]:
        try:
            mod = __import__(module, fromlist=[name])
            handlers[job_type] = getattr(mod, name)
        except (ImportError, AttributeError):
            pass
    return handlers


def process_one(supa: Supa, handlers: dict[str, Callable[[JobContext], Any]]) -> bool:
    """Traite une tâche si disponible. Renvoie False si la file est vide."""
    claimed = supa.rpc("claim_next_job", {"job_types": list(handlers.keys())})
    if not claimed:
        return False
    job = claimed[0]
    ctx = JobContext(supa=supa, job=job)
    log.info("Tâche %s (%s), tentative %s", job["id"], job["type"], job["attempts"])
    try:
        result = handlers[job["type"]](ctx) or {}
        payload = {**(job.get("payload") or {}), "result": result}
        supa.update(
            "jobs",
            {"id": job["id"]},
            {
                "status": "termine",
                "progress": 100,
                "step_label": "Terminé",
                "finished_at": datetime.now(UTC).isoformat(),
                "payload": payload,
            },
        )
    except JobError as exc:
        _finish_failed(supa, job, str(exc))
    except Exception as exc:  # erreur technique : nouvelle tentative
        log.error("Erreur sur la tâche %s : %s\n%s", job["id"], exc, traceback.format_exc())
        if job["attempts"] < MAX_ATTEMPTS:
            delay = 30 * job["attempts"]
            payload = {
                **(job.get("payload") or {}),
                "not_before": (datetime.now(UTC) + timedelta(seconds=delay)).isoformat(),
            }
            supa.update(
                "jobs",
                {"id": job["id"]},
                {
                    "status": "en_attente",
                    "step_label": f"Nouvelle tentative dans {delay} secondes…",
                    "payload": payload,
                    "error": "Erreur technique temporaire.",
                },
            )
        else:
            _finish_failed(
                supa,
                job,
                "Le traitement a échoué après plusieurs tentatives. Notre équipe a été prévenue.",
            )
    return True


def _finish_failed(supa: Supa, job: dict[str, Any], message: str) -> None:
    supa.update(
        "jobs",
        {"id": job["id"]},
        {
            "status": "echoue",
            "error": message,
            "step_label": "Échec",
            "finished_at": datetime.now(UTC).isoformat(),
        },
    )


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    supa = Supa()
    handlers = _handlers()
    log.info("Worker démarré — traitements : %s", ", ".join(sorted(handlers)))
    running = True

    def stop(*_: object) -> None:
        nonlocal running
        running = False

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    last_requeue = 0.0
    idle = 0.5
    while running:
        try:
            if time.monotonic() - last_requeue > 60:
                supa.rpc("requeue_stale_jobs", {"max_minutes": 30})
                last_requeue = time.monotonic()
            if process_one(supa, handlers):
                idle = 0.5
                continue
        except Exception as exc:  # réseau indisponible, etc.
            log.warning("Boucle du worker : %s", exc)
        time.sleep(idle)
        idle = min(idle * 1.5, 3.0)
    supa.close()


if __name__ == "__main__":
    main()
