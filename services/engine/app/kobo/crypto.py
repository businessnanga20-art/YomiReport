"""Chiffrement des jetons d'API KoboToolbox (AES-256-GCM).

Le jeton n'est déchiffré que dans le moteur. Le serveur web ne manipule que le
bloc chiffré. L'identifiant de l'organisation sert de donnée associée (AAD) :
un bloc copié vers une autre organisation ne se déchiffre pas.

Format : ``v1:`` + base64url(nonce de 12 octets + texte chiffré + étiquette).
"""

from __future__ import annotations

import base64
import binascii
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import get_settings

PREFIX = "v1:"


class CryptoError(RuntimeError):
    """Erreur de chiffrement, au message français affichable."""


def _key(key_b64: str | None = None) -> bytes:
    raw = key_b64 if key_b64 is not None else get_settings().encryption_key
    if not raw:
        raise CryptoError("Le chiffrement n'est pas configuré sur le moteur (ENCRYPTION_KEY).")
    try:
        key = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise CryptoError("La clé de chiffrement du moteur est invalide.") from exc
    if len(key) != 32:
        raise CryptoError("La clé de chiffrement du moteur doit faire 32 octets.")
    return key


def encrypt_token(token: str, organization_id: str, *, key_b64: str | None = None) -> str:
    nonce = os.urandom(12)
    ct = AESGCM(_key(key_b64)).encrypt(nonce, token.encode(), organization_id.encode())
    return PREFIX + base64.urlsafe_b64encode(nonce + ct).decode()


def decrypt_token(blob: str, organization_id: str, *, key_b64: str | None = None) -> str:
    if not blob or not blob.startswith(PREFIX):
        raise CryptoError("Le jeton KoboToolbox enregistré est illisible : reconnectez le compte.")
    try:
        data = base64.urlsafe_b64decode(blob[len(PREFIX) :].encode())
        plain = AESGCM(_key(key_b64)).decrypt(data[:12], data[12:], organization_id.encode())
    except (InvalidTag, binascii.Error, ValueError) as exc:
        raise CryptoError(
            "Le jeton KoboToolbox enregistré ne peut pas être déchiffré : reconnectez le compte."
        ) from exc
    return plain.decode()
