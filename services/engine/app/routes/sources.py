"""Routes internes : connexions externes, aperçu d'une table, données publiques."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.kobo import CryptoError, decrypt_token, encrypt_token
from app.sources import SourceError, check_connection, preview_source
from app.sources.web import public_catalog

router = APIRouter(tags=["sources"])
Kind = Literal["postgresql", "mysql", "sqlserver", "airtable", "hubspot", "slack"]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DbConfig(_In):
    host: str = Field(default="", max_length=253)
    port: int | None = Field(default=None, ge=1, le=65535)
    database: str = Field(default="", max_length=128)
    user: str = Field(default="", max_length=128)
    allow_self_signed: bool = False


class ConnectIn(_In):
    organization_id: str
    kind: Kind
    config: DbConfig = DbConfig()
    secret: str = Field(min_length=1, max_length=2000)


class TablesIn(_In):
    organization_id: str
    kind: Kind
    config: DbConfig = DbConfig()
    secret_encrypted: str = Field(max_length=4000)


class PreviewIn(_In):
    organization_id: str
    kind: Literal[Kind, "public"]
    config: DbConfig = DbConfig()
    secret_encrypted: str | None = Field(default=None, max_length=4000)
    source: dict[str, Any]


@router.post("/sources/connect")
def connect(body: ConnectIn) -> dict[str, Any]:
    """Teste la connexion ; le secret n'est renvoyé que chiffré."""
    is_database = body.kind in ("postgresql", "mysql", "sqlserver")
    secret = body.secret if is_database else body.secret.strip()
    try:
        tables = check_connection(body.kind, body.config.model_dump(), secret)
        return {"secret_encrypted": encrypt_token(secret, body.organization_id), "tables": tables}
    except (SourceError, CryptoError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/sources/tables")
def tables(body: TablesIn) -> dict[str, Any]:
    if body.kind == "slack":
        return {"tables": []}
    try:
        secret = decrypt_token(body.secret_encrypted, body.organization_id)
        return {"tables": check_connection(body.kind, body.config.model_dump(), secret)}
    except (SourceError, CryptoError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/sources/preview")
def preview(body: PreviewIn) -> dict[str, Any]:
    try:
        secret = (
            decrypt_token(body.secret_encrypted, body.organization_id)
            if body.secret_encrypted
            else ""
        )
        return preview_source(body.kind, body.config.model_dump(), secret, body.source)
    except (SourceError, CryptoError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/sources/public")
def public() -> dict[str, Any]:
    try:
        return public_catalog()
    except SourceError as exc:
        raise HTTPException(422, str(exc)) from exc
