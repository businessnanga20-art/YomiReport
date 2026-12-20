"""Authentification des appels internes par signature HMAC-SHA256.

Le navigateur n'appelle jamais le moteur. Seul le serveur Next.js (ou le worker)
signe ses requêtes avec ENGINE_SECRET :

    message   = f"{timestamp}.{METHOD}.{path}.{sha256(corps)}"
    signature = hex(HMAC-SHA256(ENGINE_SECRET, message))

En-têtes envoyés : X-Engine-Timestamp, X-Engine-Signature.
"""

import hashlib
import hmac
import time
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status

from app.config import Settings, get_settings


def compute_signature(secret: str, timestamp: str, method: str, path: str, body: bytes) -> str:
    body_hash = hashlib.sha256(body).hexdigest()
    message = f"{timestamp}.{method.upper()}.{path}.{body_hash}".encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def _reject(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)


async def verify_signature(
    request: Request, settings: Annotated[Settings, Depends(get_settings)]
) -> None:
    if not settings.engine_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Le moteur n'est pas configuré (ENGINE_SECRET manquant).",
        )

    timestamp = request.headers.get("x-engine-timestamp")
    signature = request.headers.get("x-engine-signature")
    if not timestamp or not signature:
        raise _reject("Signature absente.")

    try:
        age = abs(time.time() - int(timestamp))
    except ValueError:
        raise _reject("Horodatage invalide.") from None
    if age > settings.signature_max_age:
        raise _reject("Signature expirée.")

    body = await request.body()
    expected = compute_signature(
        settings.engine_secret, timestamp, request.method, request.url.path, body
    )
    if not hmac.compare_digest(expected, signature):
        raise _reject("Signature invalide.")
