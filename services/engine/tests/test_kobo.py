# ruff: noqa: E501
"""Connexion KoboToolbox : chiffrement, SSRF, client API (HTTP simulé), tables, traitement."""

from __future__ import annotations

import base64
import os
from types import SimpleNamespace
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pandas as pd
import pytest

from app.jobs import kobo_job
from app.jobs.context import JobError
from app.kobo import KoboClient, KoboError, build_tables, crypto, parse_form, validate_server_url
from app.kobo.client import normalize_server_url

KEY = base64.b64encode(os.urandom(32)).decode()
ORG = "11111111-1111-1111-1111-111111111111"
PUBLIC = lambda host: ["93.184.216.34"]  # noqa: E731


# --------------------------------------------------------------------------- formulaire simulé

CONTENT: dict[str, Any] = {
    "translations": ["Français (fr)", "English (en)"],
    "survey": [
        {"type": "start", "name": "start"},
        {"type": "begin_group", "name": "menage", "label": ["Ménage", "Household"]},
        {"type": "text", "name": "village", "label": ["Village", "Village"]},
        {
            "type": "select_one",
            "select_from_list_name": "yn",
            "name": "eau",
            "label": ["Accès à l'eau ?", "Water?"],
        },
        {
            "type": "select_multiple",
            "select_from_list_name": "src",
            "name": "sources",
            "label": ["Sources d'eau", "Sources"],
        },
        {"type": "note", "name": "info", "label": ["Merci", "Thanks"]},
        {"type": "end_group"},
        {"type": "begin_repeat", "name": "membres", "label": ["Membres du ménage", "Members"]},
        {"type": "text", "name": "prenom", "label": ["Prénom", "First name"]},
        {"type": "integer", "name": "age", "label": ["Âge", "Age"]},
        {"type": "select_one yn", "name": "ecole", "label": ["Va à l'école ?", "School?"]},
        {"type": "begin_repeat", "name": "vaccins", "label": ["Vaccins", "Vaccines"]},
        {"type": "text", "name": "vaccin", "label": ["Vaccin", "Vaccine"]},
        {"type": "end_repeat"},
        {"type": "end_repeat"},
        {"type": "text", "name": "village2", "label": ["Village", "Village"]},
        {"type": "calculate", "name": "score"},
    ],
    "choices": [
        {"list_name": "yn", "name": "1", "label": ["Oui", "Yes"]},
        {"list_name": "yn", "name": "0", "label": ["Non", "No"]},
        {"list_name": "src", "name": "puits", "label": ["Puits", "Well"]},
        {"list_name": "src", "name": "riviere", "label": ["Rivière", "River"]},
    ],
}


def submission(i: int, members: int = 2) -> dict[str, Any]:
    return {
        "_id": 1000 + i,
        "_uuid": f"uuid-{i}",
        "_submission_time": "2026-12-01T10:00:00",
        "_submitted_by": "agent1",
        "_validation_status": {"label": "Approuvé"},
        "_attachments": [],
        "_geolocation": [None, None],
        "_tags": [],
        "_notes": [],
        "formhub/uuid": "abc",
        "meta/instanceID": f"uuid:{i}",
        "__version__": "v1",
        "start": "2026-12-01T09:00:00",
        "menage/village": f"Village {i}",
        "menage/eau": "1" if i % 2 else "0",
        "menage/sources": "puits riviere",
        "membres": [
            {
                "membres/prenom": f"P{i}-{m}",
                "membres/age": str(20 + m),
                "membres/ecole": "0",
                **({"membres/vaccins": [{"membres/vaccins/vaccin": "BCG"}]} if m == 1 else {}),
            }
            for m in range(1, members + 1)
        ],
        "village2": "Autre",
        "score": "3",
        "champ_inconnu": "x",
    }


def mock_server(n_submissions: int = 5, assets: list[dict[str, Any]] | None = None, page: int = 2):
    calls: list[str] = []
    assets = (
        assets
        if assets is not None
        else [
            {
                "uid": "aForm1",
                "name": "Enquête ménages",
                "asset_type": "survey",
                "has_deployment": True,
                "deployment__active": True,
                "deployment__submission_count": n_submissions,
                "date_modified": "2026-12-10",
            },
            {"uid": "aDraft", "name": "Brouillon", "asset_type": "survey", "has_deployment": False},
            {"uid": "aBlock", "name": "Bloc", "asset_type": "block", "has_deployment": False},
            {
                "uid": "aForm2",
                "name": "Suivi",
                "asset_type": "survey",
                "has_deployment": True,
                "deployment__active": False,
                "date_modified": "2026-11-01",
            },
        ]
    )
    subs = [submission(i) for i in range(n_submissions)]

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        assert request.headers["Authorization"] == "Token secret-token"
        q = {k: v[0] for k, v in parse_qs(urlsplit(str(request.url)).query).items()}
        path = request.url.path
        if path == "/me/":
            return httpx.Response(200, json={"username": "demo"})
        if path == "/api/v2/assets/":
            offset, limit = int(q.get("offset", 0)), 2  # pagination forcée à 2 par page
            chunk = assets[offset : offset + limit]
            nxt = (
                "https://kf.kobotoolbox.org/api/v2/assets/?offset=x"
                if offset + limit < len(assets)
                else None
            )
            return httpx.Response(200, json={"count": len(assets), "next": nxt, "results": chunk})
        if path == "/api/v2/assets/aForm1/":
            return httpx.Response(
                200, json={"uid": "aForm1", "name": "Enquête ménages", "content": CONTENT}
            )
        if path == "/api/v2/assets/aForm1/data/":
            start = int(q.get("start", 0))
            chunk = subs[start : start + page]
            nxt = "https://kf.kobotoolbox.org/next" if start + page < len(subs) else None
            return httpx.Response(200, json={"count": len(subs), "next": nxt, "results": chunk})
        return httpx.Response(404, json={"detail": "Not found"})

    return httpx.MockTransport(handler), calls


def client(transport: httpx.MockTransport) -> KoboClient:
    return KoboClient("kf.kobotoolbox.org", "secret-token", transport=transport, resolver=PUBLIC)


# --------------------------------------------------------------------------- chiffrement


def test_kobo_encryption_round_trip():
    blob = crypto.encrypt_token("secret-token", ORG, key_b64=KEY)
    assert blob.startswith("v1:") and "secret-token" not in blob
    assert crypto.decrypt_token(blob, ORG, key_b64=KEY) == "secret-token"
    # Nonce aléatoire : deux chiffrements différents.
    assert crypto.encrypt_token("secret-token", ORG, key_b64=KEY) != blob


def test_kobo_encryption_bound_to_organization_and_key():
    blob = crypto.encrypt_token("secret-token", ORG, key_b64=KEY)
    with pytest.raises(crypto.CryptoError):
        crypto.decrypt_token(blob, "22222222-2222-2222-2222-222222222222", key_b64=KEY)
    with pytest.raises(crypto.CryptoError):
        crypto.decrypt_token(blob, ORG, key_b64=base64.b64encode(os.urandom(32)).decode())
    with pytest.raises(crypto.CryptoError):
        crypto.decrypt_token(blob[:-4] + "AAAA", ORG, key_b64=KEY)
    with pytest.raises(crypto.CryptoError):
        crypto.encrypt_token("x", ORG, key_b64="")
    with pytest.raises(crypto.CryptoError):
        crypto.encrypt_token("x", ORG, key_b64=base64.b64encode(b"court").decode())


# --------------------------------------------------------------------------- SSRF


def test_kobo_server_url_normalization():
    assert normalize_server_url("kf.kobotoolbox.org") == "https://kf.kobotoolbox.org"
    assert (
        normalize_server_url(" https://EU.kobotoolbox.org/#/forms ") == "https://eu.kobotoolbox.org"
    )
    assert (
        normalize_server_url("https://kobo.example.org:8443/x") == "https://kobo.example.org:8443"
    )


@pytest.mark.parametrize(
    "url",
    [
        "http://kf.kobotoolbox.org",
        "ftp://kf.kobotoolbox.org",
        "https://localhost",
        "https://127.0.0.1",
        "https://10.0.0.5",
        "https://192.168.1.10",
        "https://169.254.169.254",
        "https://[::1]",
        "https://[::ffff:127.0.0.1]",
        "https://0.0.0.0",
        "https://user:pass@kf.kobotoolbox.org",
        "https://metadata.internal",
        "",
    ],
)
def test_kobo_ssrf_rejected(url):
    with pytest.raises(KoboError):
        validate_server_url(url, resolver=PUBLIC)


def test_kobo_ssrf_hostname_resolving_to_private_rejected():
    with pytest.raises(KoboError):
        validate_server_url(
            "https://kobo.evil.example", resolver=lambda h: ["93.184.216.34", "10.1.2.3"]
        )
    assert (
        validate_server_url("https://kobo.example.org", resolver=PUBLIC)
        == "https://kobo.example.org"
    )


def test_kobo_redirect_not_followed():
    transport = httpx.MockTransport(
        lambda r: httpx.Response(302, headers={"Location": "http://169.254.169.254/"})
    )
    with client(transport) as c, pytest.raises(KoboError, match="redirige"):
        c.list_forms()


def test_kobo_token_refused():
    transport = httpx.MockTransport(
        lambda r: httpx.Response(401, json={"detail": "Invalid token."})
    )
    with client(transport) as c, pytest.raises(KoboError, match="refusé") as err:
        c.list_forms()
    assert "secret-token" not in str(err.value)


# --------------------------------------------------------------------------- client API


def test_kobo_list_forms_paginated_and_filtered():
    transport, calls = mock_server()
    with client(transport) as c:
        forms = c.list_forms()
        assert c.username() == "demo"
    assert [f["uid"] for f in forms] == ["aForm1", "aForm2"]
    assert forms[0]["submission_count"] == 5 and forms[0]["name"] == "Enquête ménages"
    assert sum("/api/v2/assets/?" in u for u in calls) == 2


def test_kobo_submissions_paginated():
    transport, calls = mock_server(n_submissions=5, page=2)
    with client(transport) as c:
        subs = c.fetch_submissions("aForm1")
    assert [s["_id"] for s in subs] == [1000, 1001, 1002, 1003, 1004]
    assert sum("/data/" in u for u in calls) == 3


def test_kobo_submissions_row_limit():
    transport, _ = mock_server(n_submissions=5)
    with client(transport) as c, pytest.raises(KoboError, match="limite"):
        c.fetch_submissions("aForm1", max_rows=3)


def test_kobo_invalid_form_uid():
    transport, _ = mock_server()
    with client(transport) as c, pytest.raises(KoboError):
        c.get_form("../../admin")


# --------------------------------------------------------------------------- tables


def test_kobo_parse_form_groups_and_repeats():
    schema = parse_form(CONTENT)
    by = {f.xpath: f for f in schema.fields}
    assert by["menage/village"].label == "Village"
    assert by["menage/eau"].list_name == "yn"
    assert by["membres/ecole"].list_name == "yn"  # syntaxe « select_one yn »
    assert by["membres/vaccins/vaccin"].repeat == "membres/vaccins"
    assert by["start"].label == "Début de l'enquête"
    assert "menage/info" not in by  # notes ignorées
    assert set(schema.repeats) == {"membres", "membres/vaccins"}
    assert schema.repeats["membres/vaccins"].parent == "membres"


def test_kobo_build_tables_labels_and_repeats():
    subs = [submission(i) for i in range(3)]
    tables = build_tables(CONTENT, subs, "Enquête ménages")
    main, members, vaccines = tables
    assert main.repeat_path is None and main.label == "Enquête ménages"
    df = main.df
    assert len(df) == 3
    cols = list(df.columns)
    assert cols[0] == "ID de soumission"
    # Libellés au lieu des codes, groupes aplatis, doublon de libellé désambiguïsé.
    assert "Accès à l'eau ?" in cols and "Village" in cols
    assert "Ménage — Village" not in cols and "Village (village2)" in cols
    assert df["Accès à l'eau ?"].tolist() == ["Non", "Oui", "Non"]
    assert df["Sources d'eau"].iloc[0] == "Puits; Rivière"
    assert df["Début de l'enquête"].iloc[0] == "2026-12-01T09:00:00"
    assert df["Statut de validation"].iloc[0] == "Approuvé"
    assert df["UUID de soumission"].iloc[1] == "uuid-1"
    assert "champ_inconnu" in cols
    for technical in ("formhub/uuid", "meta/instanceID", "_attachments", "membres"):
        assert technical not in cols
    assert all(v is None or isinstance(v, str) for v in df.to_numpy().ravel())

    assert members.repeat_path == "membres" and members.label == "Membres du ménage"
    m = members.df
    assert len(m) == 6
    assert m["ID de soumission"].tolist()[:2] == ["1000", "1000"]
    assert m["Réf. ligne"].tolist()[:2] == ["1000.1", "1000.2"]
    assert m["Prénom"].iloc[0] == "P0-1" and m["Va à l'école ?"].iloc[0] == "Non"

    assert vaccines.repeat_path == "membres/vaccins"
    v = vaccines.df
    assert len(v) == 3
    assert v["Réf. ligne parente"].tolist() == ["1000.1", "1001.1", "1002.1"]
    assert v["Réf. ligne"].iloc[0] == "1000.1.1" and v["Vaccin"].iloc[0] == "BCG"


def test_kobo_build_tables_empty_repeat_keeps_columns():
    tables = build_tables(CONTENT, [submission(0, members=0)], "F")
    assert tables[1].df.empty and "Prénom" in tables[1].df.columns


# --------------------------------------------------------------------------- traitement kobo_sync


class FakeSupa:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "datasets": [
                {
                    "id": "ds-main",
                    "organization_id": ORG,
                    "project_id": "p1",
                    "name": "Enquête ménages",
                    "source": "kobo",
                    "kobo_asset_uid": "aForm1",
                    "kobo_connection_id": "c1",
                    "kobo_repeat_group": None,
                    "kobo_recipe_id": None,
                    "current_version_id": None,
                    "status": "import_en_cours",
                },
            ],
            "kobo_connections": [
                {
                    "id": "c1",
                    "organization_id": ORG,
                    "server_url": "https://kf.kobotoolbox.org",
                    "api_token_encrypted": crypto.encrypt_token("secret-token", ORG, key_b64=KEY),
                },
            ],
            "recipes": [
                {
                    "id": "r1",
                    "organization_id": ORG,
                    "name": "Nettoyage",
                    "steps": [
                        {"op": "rename_columns", "params": {"mapping": {"Village": "Localité"}}},
                        {"op": "rename_columns", "params": {"mapping": {"Colonne absente": "X"}}},
                    ],
                },
            ],
            "jobs": [],
            "transform_steps": [],
        }
        self.n = 0

    def _match(self, row: dict[str, Any], params: dict[str, str]) -> bool:
        for k, v in params.items():
            if k in ("select", "limit", "order"):
                continue
            want = v[3:] if v.startswith("eq.") else v
            if str(row.get(k)) != want:
                return False
        return True

    def select(self, table, params):
        return [r for r in self.tables.get(table, []) if self._match(r, params)]

    def select_one(self, table, params):
        rows = self.select(table, params)
        return rows[0] if rows else None

    def insert(self, table, rows, returning=True):
        rows = rows if isinstance(rows, list) else [rows]
        out = []
        for r in rows:
            self.n += 1
            r = {"id": f"{table}-{self.n}", **r}
            self.tables.setdefault(table, []).append(r)
            out.append(r)
        return out

    def update(self, table, match, values):
        rows = [
            r
            for r in self.tables.get(table, [])
            if all(str(r.get(k)) == str(v) for k, v in match.items())
        ]
        for r in rows:
            r.update(values)
        return rows


@pytest.fixture
def job_env(monkeypatch):
    monkeypatch.setattr(crypto, "get_settings", lambda: SimpleNamespace(encryption_key=KEY))
    transport, _ = mock_server(n_submissions=4, page=3)
    monkeypatch.setattr(
        kobo_job,
        "KoboClient",
        lambda url, token: KoboClient(url, token, transport=transport, resolver=PUBLIC),
    )
    versions: list[tuple[str, pd.DataFrame, str | None]] = []

    def fake_create_version(ctx, dataset, df, *, note, parent_version_id=None, progress=(0, 0)):
        vid = f"v{len(versions) + 1}"
        versions.append((dataset["id"], df, parent_version_id))
        ctx.supa.update(
            "datasets", {"id": dataset["id"]}, {"current_version_id": vid, "status": "pret"}
        )
        return {"id": vid}

    monkeypatch.setattr(kobo_job, "create_version", fake_create_version)
    supa = FakeSupa()
    ctx = SimpleNamespace(
        supa=supa,
        payload={"dataset_id": "ds-main", "max_rows": None},
        organization_id=ORG,
        job={"id": "j1", "created_by": "u1"},
        progress=lambda *a, **k: None,
        enqueue=lambda t, p: supa.insert("jobs", {"type": t, "payload": p})[0]["id"],
    )
    return ctx, supa, versions


def test_kobo_job_first_import_creates_repeat_datasets(job_env):
    ctx, supa, versions = job_env
    result = kobo_job.run_kobo_job(ctx)
    assert result["submissions"] == 4 and result["first_import"]
    names = [d["name"] for d in supa.tables["datasets"]]
    assert names == [
        "Enquête ménages",
        "Enquête ménages — Membres du ménage",
        "Enquête ménages — Vaccins",
    ]
    repeat = supa.tables["datasets"][1]
    assert (
        repeat["source"] == "kobo"
        and repeat["kobo_repeat_group"] == "membres"
        and repeat["kobo_asset_uid"] == "aForm1"
    )
    assert len(versions) == 3 and len(versions[0][1]) == 4
    assert [j["type"] for j in supa.tables["jobs"]] == ["audit"] * 3
    assert all(d.get("kobo_synced_at") for d in supa.tables["datasets"])


def test_kobo_job_update_replays_recipe(job_env):
    ctx, supa, versions = job_env
    kobo_job.run_kobo_job(ctx)
    supa.tables["datasets"][0]["kobo_recipe_id"] = "r1"
    result = kobo_job.run_kobo_job(ctx)
    assert not result["first_import"]
    # Pas de doublon de tables liées.
    assert len(supa.tables["datasets"]) == 3
    main = result["tables"][0]
    assert main["recipe"]["name"] == "Nettoyage"
    assert len(main["recipe"]["applied"]) == 1 and len(main["recipe"]["failed"]) == 1
    # Version importée puis version de la recette, chaînées.
    main_versions = [v for v in versions if v[0] == "ds-main"]
    assert len(main_versions) == 3
    assert main_versions[1][2] == "v1"  # mise à jour : parent = version précédente
    assert "Localité" in main_versions[2][1].columns
    assert supa.tables["transform_steps"][0]["operation"] == "rename_columns"
    audit = supa.tables["jobs"][-3]
    assert audit["payload"]["version_id"] == main["version_id"]


def test_kobo_job_rejects_foreign_or_missing_connection(job_env):
    ctx, supa, _ = job_env
    supa.tables["kobo_connections"][0]["organization_id"] = "autre-org"
    with pytest.raises(JobError, match="introuvable"):
        kobo_job.run_kobo_job(ctx)
    assert supa.tables["datasets"][0]["status"] == "erreur"
