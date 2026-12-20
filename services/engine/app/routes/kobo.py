"""Connexion KoboToolbox : vérification du jeton et liste des formulaires.

Le jeton en clair n'est reçu qu'une fois (``/kobo/connect``) ; le moteur le
renvoie chiffré (AES-GCM) pour stockage. Ensuite, seul le bloc chiffré circule.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.kobo import CryptoError, KoboClient, KoboError, decrypt_token, encrypt_token

router = APIRouter(tags=["kobo"])


class ConnectIn(BaseModel):
    organization_id: str = Field(min_length=1, max_length=64)
    server_url: str = Field(min_length=1, max_length=300)
    api_token: str = Field(min_length=1, max_length=200)


class FormsIn(BaseModel):
    organization_id: str = Field(min_length=1, max_length=64)
    server_url: str = Field(min_length=1, max_length=300)
    token_encrypted: str = Field(min_length=1, max_length=2000)


@router.post("/kobo/connect")
def kobo_connect(body: ConnectIn) -> dict[str, Any]:
    try:
        with KoboClient(body.server_url, body.api_token) as client:
            forms = client.list_forms()
            username = client.username()
            server_url = client.server_url
        blob = encrypt_token(body.api_token.strip(), body.organization_id)
    except (KoboError, CryptoError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {
        "server_url": server_url,
        "username": username,
        "token_encrypted": blob,
        "forms": forms,
    }


@router.post("/kobo/forms")
def kobo_forms(body: FormsIn) -> dict[str, Any]:
    try:
        token = decrypt_token(body.token_encrypted, body.organization_id)
        with KoboClient(body.server_url, token) as client:
            return {"forms": client.list_forms()}
    except (KoboError, CryptoError) as exc:
        raise HTTPException(422, str(exc)) from exc
