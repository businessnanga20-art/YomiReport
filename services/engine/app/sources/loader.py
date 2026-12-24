# ruff: noqa: E501
"""Point d'entrée unique : vérifie, liste et lit une source selon son type."""

from __future__ import annotations

from typing import Any

import pandas as pd

from app.sources import cloud, databases, web
from app.sources.base import SourceError

DEFAULT_LIMIT = 200_000


def check_connection(kind: str, config: dict[str, Any], secret: str) -> list[dict[str, str]]:
    """Teste la connexion et renvoie les tables lisibles."""
    if kind in databases.KINDS:
        return [{**t, "label": t["table"] if t["schema"] in ("public", "dbo") or kind == "mysql" else f"{t['schema']}.{t['table']}"} for t in databases.list_tables(kind, config, secret)]
    if kind == "airtable":
        return web.airtable_tables(secret)
    if kind == "hubspot":
        return web.hubspot_tables(secret)
    if kind in cloud.READERS:
        return cloud.tables(kind, config, secret)
    if kind == "slack":
        web.send_slack(secret, "YomiReport est connecté : vos tâches programmées pourront écrire dans ce canal.")
        return []
    raise SourceError("Type de connexion non pris en charge.")


def load_source(kind: str, config: dict[str, Any], secret: str, source: dict[str, Any], limit: int) -> pd.DataFrame:
    """Lit la table choisie. Une ligne de plus que ``limit`` permet de détecter un dépassement."""
    if kind == "public":
        return web.public_read(source, limit + 1)
    schema, table = str(source.get("schema") or ""), str(source.get("table") or "")
    if not table:
        raise SourceError("Aucune table n'a été choisie.")
    if kind in databases.KINDS:
        return databases.read_table(kind, config, secret, schema, table, limit + 1)
    if kind == "airtable":
        return web.airtable_read(secret, schema, table, limit + 1)
    if kind == "hubspot":
        return web.hubspot_read(secret, table, limit + 1)
    if kind in cloud.READERS:
        return cloud.read(kind, config, secret, schema, table, limit + 1)
    raise SourceError("Cette connexion ne fournit pas de données.")


def preview_source(kind: str, config: dict[str, Any], secret: str, source: dict[str, Any]) -> dict[str, Any]:
    df = load_source(kind, config, secret, source, 20)
    head = df.head(8).astype(object).where(df.head(8).notna(), None)
    return {"columns": [str(c) for c in df.columns][:100], "rows": [[None if v is None else str(v)[:80] for v in r[:100]] for r in head.itertuples(index=False, name=None)], "more": len(df) > 8}
