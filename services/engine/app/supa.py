# ruff: noqa: E501
"""Accès à Supabase (REST, RPC, Storage) avec la clé service_role.

Utilisé uniquement par le moteur et le worker, côté serveur. Chaque requête
métier filtre explicitement sur ``organization_id`` : la clé service_role
contourne la RLS, la séparation entre organisations est donc vérifiée ici.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx

from app.config import get_settings


class SupabaseError(RuntimeError):
    pass


class Supa:
    def __init__(
        self, url: str | None = None, key: str | None = None, timeout: float = 120.0
    ) -> None:
        settings = get_settings()
        self.url = (url or settings.supabase_url).rstrip("/")
        key = key or settings.supabase_service_role_key
        if not self.url or not key:
            raise SupabaseError(
                "SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant dans la configuration du moteur."
            )
        self._client = httpx.Client(
            timeout=timeout,
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
        )

    def close(self) -> None:
        self._client.close()

    # ------------------------------------------------------------------ REST
    def _check(self, r: httpx.Response) -> httpx.Response:
        if r.status_code >= 400:
            raise SupabaseError(f"Supabase {r.status_code} : {r.text[:500]}")
        return r

    def select(self, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
        r = self._client.get(f"{self.url}/rest/v1/{table}", params=params)
        return self._check(r).json()

    def select_one(self, table: str, params: dict[str, str]) -> dict[str, Any] | None:
        rows = self.select(table, {**params, "limit": "1"})
        return rows[0] if rows else None

    def insert(
        self, table: str, rows: dict | list[dict], returning: bool = True
    ) -> list[dict[str, Any]]:
        headers = {"Prefer": "return=representation" if returning else "return=minimal"}
        r = self._client.post(f"{self.url}/rest/v1/{table}", json=rows, headers=headers)
        self._check(r)
        return r.json() if returning else []

    def update(
        self, table: str, match: dict[str, str], values: dict[str, Any]
    ) -> list[dict[str, Any]]:
        params = {k: f"eq.{v}" for k, v in match.items()}
        r = self._client.patch(
            f"{self.url}/rest/v1/{table}",
            params=params,
            json=values,
            headers={"Prefer": "return=representation"},
        )
        return self._check(r).json()

    def delete(self, table: str, match: dict[str, str]) -> None:
        params = {k: f"eq.{v}" for k, v in match.items()}
        self._check(self._client.delete(f"{self.url}/rest/v1/{table}", params=params))

    def rpc(self, fn: str, args: dict[str, Any] | None = None) -> Any:
        r = self._client.post(f"{self.url}/rest/v1/rpc/{fn}", json=args or {})
        return self._check(r).json()

    # --------------------------------------------------------------- Storage
    def download(self, bucket: str, path: str) -> bytes:
        r = self._client.get(f"{self.url}/storage/v1/object/{bucket}/{quote(path)}")
        return self._check(r).content

    def upload(
        self, bucket: str, path: str, data: bytes, content_type: str, upsert: bool = True
    ) -> None:
        r = self._client.post(
            f"{self.url}/storage/v1/object/{bucket}/{quote(path)}",
            content=data,
            headers={"Content-Type": content_type, "x-upsert": "true" if upsert else "false"},
        )
        self._check(r)

    def remove(self, bucket: str, paths: list[str]) -> None:
        if not paths:
            return
        r = self._client.request(
            "DELETE", f"{self.url}/storage/v1/object/{bucket}", json={"prefixes": paths}
        )
        self._check(r)

    def list(self, bucket: str, prefix: str, limit: int = 1000) -> list[dict[str, Any]]:
        r = self._client.post(
            f"{self.url}/storage/v1/object/list/{bucket}",
            json={"prefix": prefix, "limit": limit, "offset": 0},
        )
        return self._check(r).json()


def assert_org_path(organization_id: str, path: str) -> None:
    """Refuse tout chemin de stockage qui n'appartient pas à l'organisation."""
    if not path.startswith(f"{organization_id}/") or ".." in path:
        raise PermissionError("Chemin de fichier refusé pour cette organisation.")
