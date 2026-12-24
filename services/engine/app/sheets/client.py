# ruff: noqa: E501
"""Lecture d'une feuille Google Sheets partagée par lien, en lecture seule.

L'adresse est toujours reconstruite à partir de l'identifiant (jamais l'URL
saisie) et seules les redirections vers les serveurs de fichiers de Google sont
suivies : aucun accès possible au réseau interne.
"""

from __future__ import annotations

import re
from urllib.parse import urljoin, urlsplit

import httpx

MAX_BYTES = 50 * 1024 * 1024
MAX_REDIRECTS = 4
ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,120}$")
GID_RE = re.compile(r"^[0-9]{1,15}$")
NOT_SHARED = (
    "Cette feuille n'est pas accessible. Dans Google Sheets, cliquez sur « Partager » puis choisissez "
    "« Tous les utilisateurs disposant du lien » avec le rôle « Lecteur »."
)


class SheetError(RuntimeError):
    """Erreur au message français, affichable tel quel."""


def _allowed(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    return parts.scheme == "https" and (host == "docs.google.com" or host.endswith(".googleusercontent.com"))


def fetch_sheet(sheet_id: str, gid: str | None = None, *, transport: httpx.BaseTransport | None = None) -> tuple[bytes, str | None]:
    """Contenu CSV de la feuille et nom du classeur si Google le fournit."""
    if not ID_RE.match(sheet_id or "") or (gid is not None and not GID_RE.match(gid)):
        raise SheetError("Ce lien Google Sheets n'est pas valide.")
    url = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv" + (f"&gid={gid}" if gid else "")
    try:
        with httpx.Client(timeout=60, follow_redirects=False, transport=transport) as client:
            for _ in range(MAX_REDIRECTS + 1):
                with client.stream("GET", url) as r:
                    if r.is_redirect:
                        url = urljoin(url, r.headers.get("location", ""))
                        if not _allowed(url):
                            raise SheetError(NOT_SHARED)
                        continue
                    if r.status_code in (401, 403):
                        raise SheetError(NOT_SHARED)
                    if r.status_code in (400, 404, 410):
                        raise SheetError("Cette feuille Google Sheets est introuvable : vérifiez le lien.")
                    if r.status_code != 200:
                        raise SheetError("Google Sheets ne répond pas pour le moment. Réessayez dans quelques minutes.")
                    if "text/csv" not in r.headers.get("content-type", ""):
                        raise SheetError(NOT_SHARED)
                    data = bytearray()
                    for chunk in r.iter_bytes():
                        data += chunk
                        if len(data) > MAX_BYTES:
                            raise SheetError("Cette feuille est trop volumineuse (plus de 50 Mo).")
                    return bytes(data), _title(r.headers.get("content-disposition", ""))
    except httpx.HTTPError as exc:
        raise SheetError("Google Sheets ne répond pas pour le moment. Réessayez dans quelques minutes.") from exc
    raise SheetError(NOT_SHARED)


def _title(disposition: str) -> str | None:
    m = re.search(r"filename\*=UTF-8''([^;]+)", disposition)
    if not m:
        return None
    from urllib.parse import unquote

    # « Classeur - Feuille.csv »
    return unquote(m.group(1)).removesuffix(".csv").strip()[:180] or None
