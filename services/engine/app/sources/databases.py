# ruff: noqa: E501
"""Lecture de tables PostgreSQL, MySQL et SQL Server ; écriture dans une table réservée.

- L'utilisateur choisit une table dans une liste : aucune requête libre.
- Toute connexion est chiffrée ; la session de lecture est en lecture seule.
- L'écriture ne concerne que des tables préfixées « yomireport_ », recréées à chaque envoi.
"""

from __future__ import annotations

import re
import ssl
from contextlib import contextmanager
from typing import Any

import pandas as pd

from app.sources.base import SourceError, open_public_socket, to_frame

KINDS = {"postgresql": 5432, "mysql": 3306, "sqlserver": 1433}
MAX_TABLES = 500
WRITE_PREFIX = "yomireport_"
WRITE_RE = re.compile(r"^yomireport_[a-z0-9_]{1,40}$")
SYSTEM = ("information_schema", "pg_catalog", "mysql", "performance_schema", "sys")


def _tls(config: dict[str, Any]) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    if config.get("allow_self_signed"):
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _friendly(exc: Exception) -> SourceError:
    text = f"{type(exc).__name__} {exc}".lower()
    if "certificate" in text or "certificat" in text:
        return SourceError("Le certificat de sécurité de la base n'est pas reconnu. Si c'est votre serveur, cochez « Accepter le certificat de mon serveur ».")
    if any(w in text for w in ("password", "authentication", "access denied", "login failed", "28p01", "28000", "tenant or user not found")):
        return SourceError("Identifiants refusés : vérifiez l'utilisateur, le mot de passe et le nom de la base.")
    if any(w in text for w in ("ssl", "tls", "encrypt")):
        return SourceError("La base refuse les connexions chiffrées. Activez SSL sur votre serveur pour vous connecter.")
    if any(w in text for w in ("does not exist", "unknown database", "3d000", "cannot open database")):
        return SourceError("Cette base de données est introuvable sur le serveur.")
    if any(w in text for w in ("permission", "denied", "42501", "read-only", "read only")):
        return SourceError("Cet utilisateur n'a pas les droits nécessaires sur la base.")
    if any(w in text for w in ("timeout", "timed out", "canceling statement")):
        return SourceError("La base met trop de temps à répondre. Réessayez, ou choisissez une table plus petite.")
    return SourceError("La base a refusé l'opération. Vérifiez les paramètres de connexion.")


@contextmanager
def connect(kind: str, config: dict[str, Any], password: str, *, write: bool = False):
    if kind not in KINDS:
        raise SourceError("Type de base non pris en charge.")
    host, port = str(config.get("host") or ""), int(config.get("port") or KINDS[kind])
    user, database = str(config.get("user") or ""), str(config.get("database") or "")
    sock = open_public_socket(host, port)
    conn: Any = None
    try:
        sock.settimeout(90)
        if kind == "postgresql":
            import pg8000.dbapi

            conn = pg8000.dbapi.connect(
                user=user, password=password, host=host, port=port, database=database,
                ssl_context=_tls(config), sock=sock, application_name="YomiReport", timeout=90,
            )  # fmt: skip
            cur = conn.cursor()
            # Réglages limités à cette transaction : rien ne reste sur une connexion partagée (« pooler »).
            if not write:
                cur.execute("SET TRANSACTION READ ONLY")
            cur.execute("SET LOCAL statement_timeout = '80s'")
        elif kind == "mysql":
            import pymysql

            conn = pymysql.connect(
                host=host, port=port, user=user, password=password, database=database, ssl=_tls(config),
                charset="utf8mb4", connect_timeout=20, read_timeout=90, write_timeout=90,
                defer_connect=True, local_infile=False,
            )  # fmt: skip
            conn.connect(sock)
            if not write:
                conn.cursor().execute("SET SESSION TRANSACTION READ ONLY")
        else:
            import certifi
            import pytds

            conn = pytds.connect(
                server=host, port=port, user=user, password=password, database=database, sock=sock,
                cafile=certifi.where(), validate_host=not config.get("allow_self_signed"), timeout=90, readonly=True,
                disable_connect_retry=True, appname="YomiReport",
            )  # fmt: skip
        yield conn
    except SourceError:
        raise
    except Exception as exc:
        raise _friendly(exc) from exc
    finally:
        for c in (conn, sock):
            try:
                if c is not None:
                    c.close()
            except Exception:
                pass


def quote(kind: str, name: str) -> str:
    if "\x00" in name:
        raise SourceError("Nom de table non valide.")
    if kind == "mysql":
        return "`" + name.replace("`", "``") + "`"
    if kind == "sqlserver":
        return "[" + name.replace("]", "]]") + "]"
    return '"' + name.replace('"', '""') + '"'


def _tables(conn: Any, kind: str) -> list[dict[str, str]]:
    marks = ", ".join(f"'{s}'" for s in SYSTEM)
    where = "table_schema = database()" if kind == "mysql" else f"lower(table_schema) not in ({marks})"
    cur = conn.cursor()
    cur.execute(f"select table_schema, table_name from information_schema.tables where {where} order by table_schema, table_name")
    return [{"schema": str(s), "table": str(t)} for s, t in list(cur.fetchall())[:MAX_TABLES]]


def list_tables(kind: str, config: dict[str, Any], password: str) -> list[dict[str, str]]:
    with connect(kind, config, password) as conn:
        return _tables(conn, kind)


def select_sql(kind: str, schema: str, table: str, limit: int) -> str:
    target = f"{quote(kind, schema)}.{quote(kind, table)}"
    if kind == "sqlserver":
        return f"SELECT TOP {int(limit)} * FROM {target}"
    return f"SELECT * FROM {target} LIMIT {int(limit)}"


def read_table(kind: str, config: dict[str, Any], password: str, schema: str, table: str, limit: int) -> pd.DataFrame:
    with connect(kind, config, password) as conn:
        # Le nom vient d'une liste : il est revérifié auprès de la base avant d'être utilisé.
        if {"schema": schema, "table": table} not in _tables(conn, kind):
            raise SourceError("Cette table n'existe plus dans la base, ou l'utilisateur n'y a pas accès.")
        cur = conn.cursor()
        cur.execute(select_sql(kind, schema, table, limit))
        return to_frame([d[0] for d in cur.description], list(cur.fetchall()))


def _sql_type(kind: str, s: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(s.dtype):
        return "boolean"
    if pd.api.types.is_integer_dtype(s.dtype):
        return "bigint"
    if pd.api.types.is_float_dtype(s.dtype):
        return "double precision"
    if pd.api.types.is_datetime64_any_dtype(s.dtype):
        return "timestamp" if kind == "postgresql" else "datetime"
    return "text" if kind == "postgresql" else "longtext"


def column_names(kind: str, columns: list[str]) -> list[str]:
    """Noms acceptés par la base (63 octets pour PostgreSQL, 64 caractères pour MySQL), sans doublon."""
    limit = 63 if kind == "postgresql" else 64
    out: list[str] = []
    seen: set[str] = set()
    for i, c in enumerate(columns):
        base = str(c).replace("%", "pct").strip() or f"colonne_{i + 1}"
        name, n = base.encode()[:limit].decode(errors="ignore").strip(), 2
        while name.lower() in seen:
            suffix = f"_{n}"
            name, n = base.encode()[: limit - len(suffix)].decode(errors="ignore").strip() + suffix, n + 1
        seen.add(name.lower())
        out.append(name)
    return out


def write_table(kind: str, config: dict[str, Any], password: str, table: str, df: pd.DataFrame) -> int:
    """Remplace la table réservée : la nouvelle est remplie à part puis échangée, l'ancienne reste lisible jusque-là."""
    if kind not in ("postgresql", "mysql"):
        raise SourceError("L'envoi vers une base est possible avec PostgreSQL et MySQL.")
    if not WRITE_RE.match(table):
        raise SourceError(f"Le nom de la table doit commencer par « {WRITE_PREFIX} » et ne contenir que des minuscules, chiffres et tirets bas.")
    q = lambda n: quote(kind, n)  # noqa: E731
    names = column_names(kind, [str(c) for c in df.columns])
    temp = f"{table}_tmp"
    columns = ", ".join(f"{q(n)} {_sql_type(kind, df[c])}" for n, c in zip(names, df.columns, strict=True))
    clean = df.astype(object).where(df.notna(), None)
    rows = [[v.to_pydatetime() if isinstance(v, pd.Timestamp) else v for v in r] for r in clean.itertuples(index=False, name=None)]
    batch = max(1, min(500, 30_000 // max(1, len(names))))
    with connect(kind, config, password, write=True) as conn:
        cur = conn.cursor()
        cur.execute(f"DROP TABLE IF EXISTS {q(temp)}")
        cur.execute(f"CREATE TABLE {q(temp)} ({columns})")
        one = "(" + ", ".join(["%s"] * len(names)) + ")"
        head = f"INSERT INTO {q(temp)} ({', '.join(q(n) for n in names)}) VALUES "
        for i in range(0, len(rows), batch):
            part = rows[i : i + batch]
            cur.execute(head + ", ".join([one] * len(part)), [v for r in part for v in r])
        cur.execute(f"DROP TABLE IF EXISTS {q(table)}")
        cur.execute(f"ALTER TABLE {q(temp)} RENAME TO {q(table)}")
        conn.commit()
    return len(rows)
