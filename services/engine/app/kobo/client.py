# ruff: noqa: E501
"""Client de l'API v2 de KoboToolbox (httpx), avec protection contre le SSRF.

* L'adresse du serveur est normalisée (https uniquement, origine seule) et
  refusée si elle désigne une adresse privée, locale ou réservée.
* Les redirections ne sont jamais suivies (pas de rebond vers le réseau interne).
* Le jeton n'apparaît dans aucun message d'erreur ni journal.
"""

from __future__ import annotations

import ipaddress
import socket
from collections.abc import Callable, Iterator
from typing import Any
from urllib.parse import urlsplit

import httpx

KNOWN_SERVERS = ("https://kf.kobotoolbox.org", "https://eu.kobotoolbox.org")
PAGE_SIZE = 1000
ASSET_PAGE_SIZE = 100
MAX_PAGES = 2000


class KoboError(RuntimeError):
    """Erreur au message français, affichable tel quel."""


Resolver = Callable[[str], list[str]]


def _system_resolver(host: str) -> list[str]:
    try:
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError) as exc:
        raise KoboError(
            f"Le serveur « {host} » est introuvable. Vérifiez l'adresse saisie."
        ) from exc
    return [str(info[4][0]) for info in infos]


def _is_public(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return bool(addr.is_global) and not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def normalize_server_url(raw: str) -> str:
    """Renvoie l'origine https normalisée (``https://hote[:port]``) ou lève KoboError."""
    value = (raw or "").strip()
    if not value:
        raise KoboError("Indiquez l'adresse du serveur KoboToolbox.")
    if "://" not in value:
        value = "https://" + value
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError as exc:
        raise KoboError("L'adresse du serveur KoboToolbox est invalide.") from exc
    if parts.scheme.lower() != "https":
        raise KoboError("L'adresse du serveur doit commencer par https:// (connexion chiffrée).")
    if parts.username or parts.password or "@" in parts.netloc:
        raise KoboError("L'adresse du serveur ne doit pas contenir d'identifiants.")
    host = (parts.hostname or "").strip(".").lower()
    if not host or len(host) > 253:
        raise KoboError("L'adresse du serveur KoboToolbox est invalide.")
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        raise KoboError("Cette adresse de serveur n'est pas autorisée.")
    netloc = f"[{host}]" if ":" in host else host
    if port and port != 443:
        netloc += f":{port}"
    return f"https://{netloc}"


def check_server_host(origin: str, resolver: Resolver | None = None) -> None:
    """Refuse les serveurs résolus vers une adresse non publique (protection SSRF)."""
    host = urlsplit(origin).hostname or ""
    try:
        ipaddress.ip_address(host)
        addresses = [host]
    except ValueError:
        addresses = (resolver or _system_resolver)(host)
    if not addresses or not all(_is_public(a) for a in addresses):
        raise KoboError("Cette adresse de serveur n'est pas autorisée (adresse privée ou locale).")


def validate_server_url(raw: str, resolver: Resolver | None = None) -> str:
    origin = normalize_server_url(raw)
    check_server_host(origin, resolver)
    return origin


class KoboClient:
    def __init__(
        self,
        server_url: str,
        token: str,
        *,
        transport: httpx.BaseTransport | None = None,
        resolver: Resolver | None = None,
        timeout: float = 60.0,
    ) -> None:
        token = (token or "").strip()
        if not token:
            raise KoboError("Indiquez le jeton d'API KoboToolbox.")
        if len(token) > 200 or any(c.isspace() for c in token):
            raise KoboError("Le jeton d'API KoboToolbox est invalide.")
        self.server_url = validate_server_url(server_url, resolver)
        self._client = httpx.Client(
            base_url=self.server_url,
            headers={"Authorization": f"Token {token}", "Accept": "application/json"},
            timeout=timeout,
            follow_redirects=False,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> KoboClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    # ----------------------------------------------------------------- HTTP
    def _get(self, path: str, params: dict[str, Any] | None = None, *, what: str = "") -> Any:
        try:
            r = self._client.get(path, params={"format": "json", **(params or {})})
        except httpx.TimeoutException as exc:
            raise KoboError(
                "Le serveur KoboToolbox met trop de temps à répondre. Réessayez plus tard."
            ) from exc
        except httpx.HTTPError as exc:
            raise KoboError(
                "Le serveur KoboToolbox ne répond pas. Vérifiez l'adresse et réessayez."
            ) from exc
        if r.status_code in (401, 403):
            raise KoboError(
                "Le jeton d'API a été refusé par le serveur KoboToolbox. Vérifiez-le dans "
                "les paramètres de votre compte Kobo (rubrique « Sécurité »)."
            )
        if r.status_code == 404:
            raise KoboError(
                what
                or "Ressource introuvable sur ce serveur : est-ce bien un serveur KoboToolbox ?"
            )
        if 300 <= r.status_code < 400:
            raise KoboError(
                "Ce serveur redirige vers une autre adresse : indiquez l'adresse exacte de "
                "l'application KoboToolbox (par exemple https://kf.kobotoolbox.org)."
            )
        if r.status_code == 429:
            raise KoboError(
                "Le serveur KoboToolbox limite le nombre de requêtes. Réessayez dans quelques minutes."
            )
        if r.status_code >= 400:
            raise KoboError(
                f"Le serveur KoboToolbox a renvoyé une erreur ({r.status_code}). Réessayez plus tard."
            )
        try:
            return r.json()
        except ValueError as exc:
            raise KoboError("Cette adresse ne semble pas être un serveur KoboToolbox.") from exc

    # ------------------------------------------------------------------ API
    def username(self) -> str | None:
        try:
            data = self._get("/me/")
        except KoboError:
            return None
        name = data.get("username") if isinstance(data, dict) else None
        return str(name)[:150] if name else None

    def list_forms(self) -> list[dict[str, Any]]:
        """Formulaires (assets de type « survey ») déployés, les plus récents d'abord."""
        forms: list[dict[str, Any]] = []
        offset = 0
        for _ in range(MAX_PAGES):
            data = self._get(
                "/api/v2/assets/",
                {"q": "asset_type:survey", "limit": ASSET_PAGE_SIZE, "offset": offset},
            )
            if not isinstance(data, dict) or not isinstance(data.get("results"), list):
                raise KoboError("Cette adresse ne semble pas être un serveur KoboToolbox.")
            results = data["results"]
            for a in results:
                if not isinstance(a, dict) or a.get("asset_type") != "survey":
                    continue
                if not (a.get("has_deployment") or a.get("deployment__active")):
                    continue
                forms.append(
                    {
                        "uid": str(a.get("uid") or ""),
                        "name": str(a.get("name") or "Formulaire sans titre")[:200],
                        "submission_count": int(a.get("deployment__submission_count") or 0),
                        "active": bool(a.get("deployment__active")),
                        "date_modified": a.get("date_modified"),
                        "owner": a.get("owner__username"),
                    }
                )
            offset += len(results)
            if not results or not data.get("next") or offset >= int(data.get("count") or 0):
                break
        forms = [f for f in forms if f["uid"]]
        forms.sort(key=lambda f: str(f.get("date_modified") or ""), reverse=True)
        return forms

    def get_form(self, uid: str) -> dict[str, Any]:
        """Définition du formulaire : nom et contenu XLSForm (survey, choices, translations)."""
        _check_uid(uid)
        data = self._get(
            f"/api/v2/assets/{uid}/",
            what="Ce formulaire est introuvable sur le serveur KoboToolbox (supprimé ou plus partagé avec ce compte).",
        )
        if not isinstance(data, dict):
            raise KoboError("La définition du formulaire est illisible.")
        return data

    def iter_submissions(
        self, uid: str, *, max_rows: int | None = None
    ) -> Iterator[tuple[list[dict[str, Any]], int]]:
        """Soumissions par pages : renvoie (page, total annoncé)."""
        _check_uid(uid)
        start = 0
        for _ in range(MAX_PAGES):
            data = self._get(
                f"/api/v2/assets/{uid}/data/",
                {"limit": PAGE_SIZE, "start": start},
                what="Les réponses de ce formulaire sont introuvables (formulaire non déployé ?).",
            )
            if not isinstance(data, dict) or not isinstance(data.get("results"), list):
                raise KoboError("Les réponses renvoyées par KoboToolbox sont illisibles.")
            total = int(data.get("count") or 0)
            if max_rows and total > max_rows:
                raise KoboError(
                    f"Ce formulaire contient {total:,} réponses, au-delà de la limite de votre "
                    f"formule ({max_rows:,} lignes).".replace(",", " ")
                )
            results = [r for r in data["results"] if isinstance(r, dict)]
            if results:
                yield results, total
            start += len(results)
            if not results or start >= total or not data.get("next"):
                return

    def fetch_submissions(self, uid: str, *, max_rows: int | None = None) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for page, _total in self.iter_submissions(uid, max_rows=max_rows):
            out.extend(page)
        return out


def _check_uid(uid: str) -> None:
    if not uid or len(uid) > 100 or not all(c.isalnum() or c in "-_" for c in uid):
        raise KoboError("Identifiant de formulaire invalide.")
