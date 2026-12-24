"""Point d'entrée FastAPI du moteur YomiReport.

Toutes les routes métier sont internes : protégées par la signature HMAC
(voir app/security.py). Seule /health est publique et ne renvoie aucune donnée.
"""

import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, FastAPI

from app import __version__
from app.config import get_settings
from app.security import verify_signature

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Démarre la file de traitements à côté de l'API si ``WORKER_IN_API`` est actif."""
    if not settings.worker_in_api:
        yield
        return
    from app import worker

    worker.configure_logging()
    stop = threading.Event()
    thread = threading.Thread(target=worker.run_loop, args=(stop,), name="worker", daemon=True)
    thread.start()
    yield
    stop.set()
    thread.join(timeout=20)


app = FastAPI(
    lifespan=lifespan,
    title="YomiReport — Moteur",
    version=__version__,
    # Pas de documentation publique hors développement.
    docs_url="/docs" if settings.app_env == "development" else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.app_env == "development" else None,
)


@app.get("/health", tags=["santé"])
def health() -> dict:
    return {
        "status": "ok",
        "service": "yomireport-engine",
        "version": __version__,
        "time": datetime.now(UTC).isoformat(),
    }


internal = APIRouter(prefix="/internal", dependencies=[Depends(verify_signature)])


@internal.get("/ping", tags=["interne"])
def ping() -> dict:
    """Vérifie de bout en bout que la signature serveur → moteur fonctionne."""
    return {"status": "ok", "authenticated": True}


import importlib  # noqa: E402

# Chaque module de app/routes expose un ``router`` ; les modules absents sont ignorés.
_MODULES = "data transform indicators assistant reports kobo insights sources tools"
for _module in _MODULES.split():
    try:
        internal.include_router(importlib.import_module(f"app.routes.{_module}").router)
    except ModuleNotFoundError as _exc:
        if _exc.name != f"app.routes.{_module}":
            raise
app.include_router(internal)
