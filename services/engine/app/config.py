# ruff: noqa: E501
"""Configuration du moteur, lue depuis les variables d'environnement."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(Path(__file__).resolve().parent.parent / ".env", ".env"), env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    engine_secret: str = ""
    # Fenêtre de validité d'une signature (secondes) — protège contre le rejeu.
    signature_max_age: int = 300

    supabase_url: str = ""
    supabase_service_role_key: str = ""

    anthropic_api_key: str = ""
    anthropic_model: str = ""

    # Lance la file de traitements dans le processus de l'API (hébergement à mémoire limitée).
    worker_in_api: bool = False

    default_phone_region: str = "GN"
    max_upload_mb: int = 50

    # Clé AES-256-GCM (32 octets en base64) pour chiffrer les jetons KoboToolbox.
    encryption_key: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
