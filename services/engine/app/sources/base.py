# ruff: noqa: E501
"""Éléments communs aux sources externes : erreurs, réseau protégé, mise en tableau."""

from __future__ import annotations

import decimal
import hashlib
import ipaddress
import json
import re
import socket
from typing import Any

import pandas as pd

TIMEOUT = 20
HOST_RE = re.compile(r"^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$")
UNREACHABLE = (
    "La base ne répond pas à cette adresse. Vérifiez l'hôte et le port, et que la base accepte les connexions "
    "venant d'internet. Avec Supabase, utilisez l'adresse du « Session pooler »."
)


class SourceError(RuntimeError):
    """Erreur au message français, affichable tel quel."""


def _is_public(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    mapped = getattr(addr, "ipv4_mapped", None)
    addr = mapped or addr
    return addr.is_global and not addr.is_multicast


def open_public_socket(host: str, port: int) -> socket.socket:
    """Connexion TCP à une adresse publique seulement.

    L'adresse vérifiée est celle qui est appelée : un nom de domaine qui changerait
    d'adresse entre la vérification et l'appel ne donne pas accès au réseau interne.
    """
    if not HOST_RE.match(host or "") or not 1 <= int(port) <= 65535:
        raise SourceError("L'adresse du serveur n'est pas valide.")
    try:
        found = socket.getaddrinfo(host, int(port), type=socket.SOCK_STREAM)
    except (OSError, UnicodeError) as exc:
        raise SourceError("Ce serveur est introuvable : vérifiez l'adresse.") from exc
    if not found or not all(_is_public(str(a[4][0])) for a in found):
        raise SourceError("Cette adresse n'est pas accessible depuis YomiReport : utilisez l'adresse publique de la base.")
    for family, kind, proto, _, addr in found[:4]:
        sock = socket.socket(family, kind, proto)
        sock.settimeout(TIMEOUT)
        try:
            sock.connect(addr)
            return sock
        except OSError:
            sock.close()
    raise SourceError(UNREACHABLE)


def _cell(v: Any) -> Any:
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    if isinstance(v, decimal.Decimal):
        return float(v)
    if isinstance(v, (bytes, bytearray, memoryview)):
        return None
    if isinstance(v, (list, tuple)):
        return ", ".join(str(_cell(x)) for x in v if x is not None) if all(not isinstance(x, (dict, list)) for x in v) else json.dumps(v, ensure_ascii=False, default=str)
    if isinstance(v, dict):
        return json.dumps(v, ensure_ascii=False, default=str)
    return v


def to_frame(columns: list[str], rows: list[Any]) -> pd.DataFrame:
    """Tableau à partir de lignes brutes ; noms de colonnes uniques et non vides."""
    names: list[str] = []
    for i, c in enumerate(columns):
        base = str(c or f"Colonne {i + 1}").strip()[:180] or f"Colonne {i + 1}"
        name, n = base, 2
        while name in names:
            name, n = f"{base} ({n})", n + 1
        names.append(name)
    df = pd.DataFrame([[_cell(v) for v in r] for r in rows], columns=names, dtype=object)
    return df.infer_objects() if len(df) else df


def fingerprint(df: pd.DataFrame) -> str:
    """Empreinte du contenu, indépendante de l'ordre des lignes renvoyé par la source."""
    h = hashlib.sha256("\x1f".join(map(str, df.columns)).encode())
    lines = df.astype(str)
    h.update(pd.util.hash_pandas_object(lines, index=False).sort_values().to_numpy().tobytes())
    return h.hexdigest()
