"""Fonctions de masquage (affichage) et de pseudonymisation (hachage salé).

Utilisées pour masquer les exemples d'anomalies des colonnes sensibles : le
rapport d'audit et l'IA ne doivent jamais voir de valeurs personnelles brutes.
"""

from __future__ import annotations

import hashlib
import re

SENSITIVE_ROLES: frozenset[str] = frozenset(
    {"nom_personne", "telephone", "email", "date_naissance", "texte_libre", "client", "employe"}
)

_STARS = "*****"
_YEAR_RE = re.compile(r"(?<!\d)(19|20)\d{2}(?!\d)")


def is_sensitive_role(role: str | None) -> bool:
    """Vrai si le rôle sémantique désigne une donnée personnelle."""
    return role in SENSITIVE_ROLES


def _mask_word(word: str) -> str:
    if not word:
        return word
    return word[0] + _STARS


def _mask_email(value: str) -> str:
    local, _, domain = value.strip().partition("@")
    if not domain:
        return _mask_text(value)
    host, dot, tld = domain.rpartition(".")
    if not dot:
        host, tld = domain, ""
    masked_domain = (host[:1] + "***") + ("." + tld if tld else "")
    return f"{local[:1]}***@{masked_domain}"


def _mask_phone(value: str) -> str:
    digits = [i for i, ch in enumerate(value) if ch.isdigit()]
    keep = set(digits[-2:])
    return "".join(ch if (not ch.isdigit() or i in keep) else "*" for i, ch in enumerate(value))


def _mask_date(value: str) -> str:
    year = _YEAR_RE.search(value)
    masked = re.sub(r"\d", "*", value)
    if year:
        masked = masked[: year.start()] + year.group(0) + masked[year.end() :]
    return masked


def _mask_text(value: str) -> str:
    return " ".join(_mask_word(w) for w in value.split())


def mask_value(value: object, role: str | None = None) -> str | None:
    """Masque une valeur pour l'affichage.

    - « Mamadou Diallo » -> « M***** D***** »
    - téléphone : seuls les 2 derniers chiffres restent visibles
    - e-mail : « mamadou@gmail.com » -> « m***@g***.com »
    - date de naissance : seule l'année reste visible
    """
    if value is None:
        return None
    text = str(value)
    if text.strip() == "":
        return text
    if role == "email" or (role is None and "@" in text):
        return _mask_email(text)
    if role == "telephone":
        return _mask_phone(text)
    if role == "date_naissance":
        return _mask_date(text)
    if role in (None, "nom_personne", "client", "employe", "fournisseur", "texte_libre"):
        return _mask_text(text)
    return _STARS


def hash_value(value: object, salt: str) -> str | None:
    """Pseudonymise une valeur (SHA-256 hexadécimal, salé par organisation).

    La valeur est normalisée (espaces en début et fin retirés) pour que
    « Diallo » et « Diallo  » donnent le même pseudonyme.
    """
    if value is None:
        return None
    text = str(value).strip()
    return hashlib.sha256((salt + "\x1f" + text).encode("utf-8")).hexdigest()
