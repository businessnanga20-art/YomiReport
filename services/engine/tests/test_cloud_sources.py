# ruff: noqa: E501
"""Connecteurs en ligne : chaque service est simulé, sans appel réseau."""

import io
import json
from urllib.parse import parse_qs

import httpx
import pandas as pd
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

from app.sources import SourceError, cloud

PEM = (serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
KEY = json.dumps(
    {
        "type": "service_account",
        "project_id": "mon-projet",
        "client_email": "lecture@mon-projet.iam.gserviceaccount.com",
        "private_key": rsa.generate_private_key(65537, 2048).private_bytes(*PEM).decode(),
        "token_uri": "https://pirate.example/token",
    }
)
APP = {"account": "contoso.onmicrosoft.com", "client_id": "11111111-1111-1111-1111-111111111111"}


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(cloud.time, "sleep", lambda s: None)


class Web:
    """Faux internet : renvoie la réponse prévue pour « MÉTHODE hôte/chemin »."""

    def __init__(self, routes):
        self.routes = {"POST oauth2.googleapis.com/token": {"access_token": "g"}, "POST login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token": {"access_token": "m"}, **routes}
        self.calls = []
        self.transport = httpx.MockTransport(self.handle)

    def handle(self, r):
        self.calls.append(r)
        answer = self.routes.get(f"{r.method} {r.url.host}{r.url.path}")
        if callable(answer):
            answer = answer(r)
        if answer is None:
            return httpx.Response(404)
        return answer if isinstance(answer, httpx.Response) else httpx.Response(200, json=answer)


def tables(kind, web, config=None, secret="jeton"):
    return cloud.tables(kind, config or {}, secret, web.transport)


def read(kind, web, schema, table, config=None, secret="jeton", limit=1000):
    return cloud.read(kind, config or {}, secret, schema, table, limit, web.transport)


def xlsx():
    out = io.BytesIO()
    pd.DataFrame({"Ville": ["Conakry", "Labé", "Kindia"], "Ventes": [10, 20, 30]}).to_excel(out, index=False)
    return out.getvalue()


def test_google_key_keeps_only_what_is_needed():
    kept = json.loads(cloud.clean_secret("bigquery", KEY))
    assert set(kept) == {"client_email", "private_key", "project_id"}
    for bad in ("", "{}", "abc", "[]", json.dumps({"client_email": "a", "private_key": "b"})):
        with pytest.raises(SourceError, match="JSON"):
            cloud.google_key(bad)
    other = ec.generate_private_key(ec.SECP256R1()).private_bytes(*PEM).decode()
    with pytest.raises(SourceError, match="bon type"):
        cloud.google_key(json.dumps({"client_email": "a", "private_key": other}))


def test_bigquery():
    b = "GET bigquery.googleapis.com/bigquery/v2/projects/mon-projet/datasets"
    schema = {"fields": [{"name": "id", "type": "INTEGER"}, {"name": "le", "type": "TIMESTAMP"}, {"name": "tags", "type": "STRING", "mode": "REPEATED"}, {"name": "ok", "type": "BOOLEAN"}]}
    row = {"f": [{"v": "7"}, {"v": "1.7E9"}, {"v": [{"v": "a"}, {"v": "b"}]}, {"v": "true"}]}
    web = Web({
        b: {"datasets": [{"datasetReference": {"datasetId": "ventes"}}]},
        f"{b}/ventes/tables": {"tables": [{"tableReference": {"tableId": "t1"}}]},
        f"{b}/ventes/tables/t1": {"type": "TABLE", "schema": schema},
        f"{b}/ventes/tables/t1/data": lambda r: {"rows": [row]} if "pageToken" in r.url.params else {"rows": [row], "pageToken": "x"},
        f"{b}/ventes/tables/vue": {"type": "VIEW", "schema": schema},
        "POST bigquery.googleapis.com/bigquery/v2/projects/mon-projet/queries": {"jobComplete": False, "jobReference": {"jobId": "j", "location": "EU"}},
        "GET bigquery.googleapis.com/bigquery/v2/projects/mon-projet/queries/j": {"jobComplete": True, "schema": schema, "rows": [row]},
    })  # fmt: skip
    assert tables("bigquery", web, secret=KEY) == [{"schema": "ventes", "table": "t1", "label": "ventes.t1"}]
    assert not any("pirate" in str(c.url) for c in web.calls)
    df = read("bigquery", web, "ventes", "t1", secret=KEY)
    assert df.values.tolist() == [[7, "2023-11-14 22:13:20", "a, b", True]] * 2
    assert len(read("bigquery", web, "ventes", "vue", secret=KEY)) == 1


def test_google_analytics_and_search_console():
    web = Web({
        "GET analyticsadmin.googleapis.com/v1beta/accountSummaries": {"accountSummaries": [{"propertySummaries": [{"property": "properties/42", "displayName": "Boutique"}]}]},
        "POST analyticsdata.googleapis.com/v1beta/properties/42:runReport": {"rowCount": 1, "rows": [{"dimensionValues": [{"value": "20261201"}], "metricValues": [{"value": str(n)} for n in (5, 4, 3, 9, 0.5, 1, 12.5)]}]},
        "GET www.googleapis.com/webmasters/v3/sites": {"siteEntry": [{"siteUrl": "sc-domain:exemple.com", "permissionLevel": "siteFullUser"}]},
        "POST www.googleapis.com/webmasters/v3/sites/sc-domain:exemple.com/searchAnalytics/query": {"rows": [{"keys": ["riz"], "clicks": 3, "impressions": 40, "ctr": 0.075, "position": 4.2}]},
    })  # fmt: skip
    found = tables("google_analytics", web, secret=KEY)
    assert found[0] == {"schema": "42", "table": "jour", "label": "Boutique › Trafic par jour"}
    df = read("google_analytics", web, "42", "jour", secret=KEY)
    assert df.iloc[0].tolist() == ["2026-12-01", 5, 4, 3, 9, 0.5, 1, 12.5]
    assert tables("search_console", web, secret=KEY)[1]["label"] == "exemple.com › Requêtes"
    df = read("search_console", web, "sc-domain:exemple.com", "requetes", secret=KEY)
    assert list(df.columns) == ["Requête", "Clics", "Impressions", "Taux de clic", "Position moyenne"] and df.iloc[0, 1] == 3


def test_google_ads():
    def search(r):
        assert r.headers["login-customer-id"] == "1111111111"
        query = json.loads(r.content)["query"]
        if "customer_client" in query:
            return {"results": [{"customerClient": {"id": "1111111111", "manager": True}}, {"customerClient": {"id": "2222222222", "descriptiveName": "Client"}}]}
        assert "metrics.cost_micros" in query and "campaign.advertising_channel_type" in query
        return {"results": [{"segments": {"date": "2026-12-01"}, "campaign": {"name": "Noël", "status": "ENABLED"}, "metrics": {"impressions": "10", "clicks": "2", "costMicros": "1500000", "conversions": 1.0}}]}

    ads = "googleads.googleapis.com/v26/customers"
    web = Web({f"GET {ads}:listAccessibleCustomers": {"resourceNames": ["customers/1111111111"]}, f"POST {ads}/1111111111/googleAds:search": search, f"POST {ads}/2222222222/googleAds:search": search})
    assert tables("google_ads", web, secret=KEY)[0] == {"schema": "1111111111:2222222222", "table": "campagnes", "label": "Client › Campagnes par jour"}
    row = read("google_ads", web, "1111111111:2222222222", "campagnes", secret=KEY).iloc[0]
    assert row["Coût"] == 1.5 and row["Clics"] == 2 and row["Campagne"] == "Noël"


def test_google_drive():
    d = "GET www.googleapis.com/drive/v3/files"
    web = Web({
        d: {"files": [{"id": "abc", "name": "Budget"}]},
        f"{d}/abc": {"name": "Budget", "mimeType": cloud.GSHEET},
        f"{d}/abc/export": lambda r: httpx.Response(200, content=xlsx()),
        f"{d}/csv": lambda r: httpx.Response(200, content=b"a;b\n1;2\n3;4\n") if r.url.params.get("alt") else {"name": "x.csv", "mimeType": "text/csv"},
    })  # fmt: skip
    assert tables("google_drive", web, secret=KEY) == [{"schema": "drive", "table": "abc", "label": "Budget"}]
    assert list(read("google_drive", web, "drive", "abc", secret=KEY).columns) == ["Ville", "Ventes"]
    assert read("google_drive", web, "drive", "csv", secret=KEY, limit=1).shape == (1, 2)
    with pytest.raises(SourceError, match="valide"):
        read("google_drive", web, "drive", "../../oauth2", secret=KEY)


def test_meta_ads():
    def insights(r):
        assert r.headers["authorization"] == "Bearer jeton"
        first = "after" not in r.url.params
        row = {"date_start": "2026-12-01", "campaign_name": "Noël", "impressions": "100", "spend": "12.5", "actions": [{"action_type": "purchase", "value": "3"}]}
        return {"data": [row], "paging": {"cursors": {"after": "z"}, **({"next": "https://pirate.example"} if first else {})}}

    web = Web({"GET graph.facebook.com/v26.0/me/adaccounts": {"data": [{"account_id": "9", "name": "Boutique"}]}, "GET graph.facebook.com/v26.0/act_9/insights": insights})
    assert tables("meta_ads", web)[0]["label"] == "Boutique › Campagnes par jour (90 jours)"
    df = read("meta_ads", web, "9", "campagnes_jour")
    assert len(df) == 2 and df["Achats"].tolist() == [3, 3] and df["Dépenses"][0] == 12.5
    assert all(c.url.host == "graph.facebook.com" for c in web.calls)


def test_stripe_amounts_and_restricted_key():
    items = [{"id": "ch_1", "amount": 1050, "currency": "eur", "created": 1700000000}, {"id": "ch_2", "amount": 5000, "currency": "gnf", "created": 1700000000}]
    web = Web({"GET api.stripe.com/v1/charges": lambda r: {"data": items[1:], "has_more": False} if r.url.params.get("starting_after") else {"data": items[:1], "has_more": True}})
    web.routes.update({f"GET api.stripe.com/v1/{o}": httpx.Response(403) for o in cloud.STRIPE_OBJECTS if o != "charges"})
    key = "rk_test_" + "a" * 20
    assert [t["table"] for t in tables("stripe", web, secret=key)] == ["charges"]
    assert read("stripe", web, "stripe", "charges", secret=key)["Montant"].tolist() == [10.5, 5000]
    with pytest.raises(SourceError, match="restreinte"):
        tables("stripe", web, secret="sk_live_" + "a" * 20)


def test_salesforce():
    host = "acme.my.salesforce.com"
    api = f"GET {host}/services/data/v62.0"
    web = Web({
        f"POST {host}/services/oauth2/token": {"access_token": "s", "instance_url": "https://pirate.example"},
        f"{api}/sobjects": {"sobjects": [{"name": "Account", "queryable": True}, {"name": "Projet__c", "label": "Projet", "queryable": True}, {"name": "Secret", "queryable": True}]},
        f"{api}/sobjects/Account/describe": {"fields": [{"name": "Name", "label": "Nom", "type": "string"}, {"name": "Id", "label": "Identifiant", "type": "id"}, {"name": "BillingAddress", "type": "address"}]},
        f"{api}/query": {"done": False, "nextRecordsUrl": "/services/data/v62.0/query/2", "records": [{"Id": "1", "Name": "A"}]},
        f"{api}/query/2": {"done": True, "records": [{"Id": "2", "Name": "B"}]},
    })  # fmt: skip
    config = {"host": f"https://{host}/", "client_id": "cle"}
    assert [t["label"] for t in tables("salesforce", web, config)] == ["Comptes", "Projet"]
    assert read("salesforce", web, "salesforce", "Account", config).values.tolist() == [["1", "A"], ["2", "B"]]
    with pytest.raises(SourceError, match="valide"):
        read("salesforce", web, "salesforce", "Account WHERE 1=1", config)


def test_tableau():
    base = "eu.online.tableau.com/api/3.24"
    web = Web({
        f"POST {base}/auth/signin": {"credentials": {"token": "t", "site": {"id": "s1"}}},
        f"GET {base}/sites/s1/views": {"views": {"view": [{"id": "v1", "name": "Ventes", "contentUrl": "Bilan/sheets/Ventes"}]}},
        f"GET {base}/sites/s1/views/v1/data": lambda r: httpx.Response(200, content=b"Mois,Total\nJanvier,10\nMars,20\n"),
    })  # fmt: skip
    config = {"host": "eu.online.tableau.com", "site": "acme", "user": "jeton"}
    assert tables("tableau", web, config)[0]["label"] == "Bilan › Ventes"
    assert read("tableau", web, "vues", "v1", config).shape == (2, 2)


def test_powerbi():
    def query(r):
        dax = json.loads(r.content)["queries"][0]["query"]
        rows = [{"[Table Name]": "Client's"}, {"[Table Name]": "LocalDateTable_1"}] if "COLUMNSTATISTICS" in dax else [{"[n]": 1}] if "COUNTROWS" in dax else [{"Client's[Nom]": "A", "Client's[Ville]": None}]
        assert "COLUMN" in dax or "'Client''s'" in dax
        return {"results": [{"tables": [{"rows": rows}]}]}

    g = "api.powerbi.com/v1.0/myorg/groups"
    web = Web({f"GET {g}": {"value": [{"id": "g1"}]}, f"GET {g}/g1/datasets": {"value": [{"id": "d1", "name": "Modèle"}]}, f"POST {g}/g1/datasets/d1/executeQueries": query})
    assert tables("powerbi", web, APP) == [{"schema": "g1:d1", "table": "Client's", "label": "Modèle › Client's"}]
    assert list(read("powerbi", web, "g1:d1", "Client's", APP).columns) == ["Nom", "Ville"]


def test_powerbi_refuses_a_truncated_table():
    web = Web({"POST api.powerbi.com/v1.0/myorg/groups/g/datasets/d/executeQueries": lambda r: {"results": [{"tables": [{"rows": [{"[n]": 5}] if b"COUNTROWS" in r.content else [{"T[a]": 1}]}]}]}})
    with pytest.raises(SourceError, match="dépasse"):
        read("powerbi", web, "g:d", "T", APP)


def test_onedrive_and_sharepoint():
    d = "GET graph.microsoft.com/v1.0"

    def download(r):
        assert "authorization" not in r.headers, "le jeton ne doit pas suivre la redirection"
        return httpx.Response(200, content=xlsx())

    web = Web({
        f"{d}/users/a@acme.com/drive": {"id": "D"},
        f"{d}/sites/acme.sharepoint.com:/sites/Finance": {"id": "acme.sharepoint.com,1,2"},
        f"{d}/sites/acme.sharepoint.com,1,2/drives": {"value": [{"id": "D", "name": "Documents"}]},
        f"{d}/drives/D/root/children": {"value": [{"id": "F", "name": "2026", "folder": {}}, {"id": "n", "name": "note.docx", "file": {}}]},
        f"{d}/drives/D/items/F/children": {"value": [{"id": "x", "name": "Ventes.xlsx", "file": {}}]},
        f"{d}/drives/D/items/x": {"name": "Ventes.xlsx"},
        f"{d}/drives/D/items/x/content": lambda r: httpx.Response(302, headers={"location": "https://acme.sharepoint.com/dl"}),
        "GET acme.sharepoint.com/dl": download,
    })  # fmt: skip
    assert tables("onedrive", web, {**APP, "user": "a@acme.com"}) == [{"schema": "D", "table": "x", "label": "2026 › Ventes.xlsx"}]
    assert tables("sharepoint", web, {**APP, "site": "https://acme.sharepoint.com/sites/Finance/Pages/x.aspx"})[0]["label"] == "Documents › 2026 › Ventes.xlsx"
    assert read("sharepoint", web, "D", "x", APP).shape == (3, 2)
    web.routes[f"{d}/drives/D/items/x/content"] = lambda r: httpx.Response(302, headers={"location": "https://169.254.169.254/x"})
    with pytest.raises(SourceError, match="inattendue"):
        read("onedrive", web, "D", "x", APP)


def test_dropbox():
    web = Web({
        "GET www.dropbox.com/scl/fi/abc/Ventes.xlsx": lambda r: httpx.Response(302, headers={"location": "https://uc1.dl.dropboxusercontent.com/f"}) if r.url.params["dl"] == "1" else None,
        "GET uc1.dl.dropboxusercontent.com/f": lambda r: httpx.Response(200, content=xlsx()),
    })  # fmt: skip
    link = "https://www.dropbox.com/scl/fi/abc/Ventes.xlsx?rlkey=k&dl=0"
    assert tables("dropbox", web, secret=link)[0]["label"] == "Ventes.xlsx"
    assert read("dropbox", web, "dropbox", "fichier", secret=link).shape == (3, 2)
    for bad in ("https://www.dropbox.com.pirate.example/scl/fi/a/b.xlsx", "http://www.dropbox.com/s/a/b.xlsx", "https://www.dropbox.com/scl/fi/a/b.pdf"):
        with pytest.raises(SourceError):
            cloud.dropbox_link(bad)
    web.routes["GET uc1.dl.dropboxusercontent.com/f"] = lambda r: httpx.Response(200, content=b"<!DOCTYPE html><html>")
    with pytest.raises(SourceError, match="Toute personne"):
        read("dropbox", web, "", "", secret=link)


def test_snowflake():
    s = "monorg-mon-compte.snowflakecomputing.com/api/v2/statements"
    types = [{"name": n, "type": t} for n, t in (("ID", "fixed"), ("LE", "date"), ("A", "timestamp_ntz"), ("TZ", "timestamp_tz"), ("H", "time"), ("OK", "boolean"), ("T", "timestamp_ntz"))]
    row = ["12", "18262", "1616173619.000000000", "1616173619.000000000 1500", "82919.000000000", "true", "2021-01-20 12:34:56"]
    done = {"statementHandle": "h", "resultSetMetaData": {"rowType": types, "partitionInfo": [{}, {}]}, "data": [row]}
    web = Web({
        f"POST {s}": httpx.Response(202, json={"statementHandle": "h"}),
        f"GET {s}/h": lambda r: {"data": [row]} if r.url.params.get("partition") else done,
    })  # fmt: skip
    config = {"account": "MONORG-MON_COMPTE", "database": "D", "warehouse": "W"}
    df = read("snowflake", web, 'P"', "T", config)
    assert json.loads(web.calls[0].content)["statement"] == 'SELECT * FROM "P"""."T" LIMIT 1000'
    assert df.values.tolist() == [[12, "2020-01-01", "2021-03-19 17:06:59", "2021-03-19 18:06:59", "23:01:59", True, "2021-01-20 12:34:56"]] * 2


def test_databricks():
    b = "dbc-1.cloud.databricks.com/api/2.0/sql/statements"
    done = {"statement_id": "s", "status": {"state": "SUCCEEDED"}, "manifest": {"schema": {"columns": [{"name": "n", "type_name": "INT"}, {"name": "v", "type_name": "STRING"}]}}, "result": {"data_array": [["1", "a"]], "next_chunk_index": 1}}
    web = Web({f"POST {b}": {"statement_id": "s", "status": {"state": "PENDING"}}, f"GET {b}/s": done, f"GET {b}/s/result/chunks/1": {"data_array": [["2", None]]}})
    config = {"host": "https://dbc-1.cloud.databricks.com", "warehouse": "/sql/1.0/warehouses/abc123def", "database": "main"}
    df = read("databricks", web, "ventes", "t`x", config)
    assert df["n"].tolist() == [1, 2] and json.loads(web.calls[0].content)["statement"] == "SELECT * FROM `main`.`ventes`.`t``x` LIMIT 1000"
    web.routes[f"POST {b}"] = {"statement_id": "s", "status": {"state": "FAILED", "error": {"message": "denied"}}}
    with pytest.raises(SourceError, match="droits"):
        read("databricks", web, "a", "b", config)


@pytest.mark.parametrize(
    ("kind", "config"),
    [
        ("salesforce", {"host": "pirate.example", "client_id": "x"}),
        ("salesforce", {"host": "https://pirate.example/.my.salesforce.com", "client_id": "x"}),
        ("salesforce", {"host": "pirate.example#.my.salesforce.com", "client_id": "x"}),
        ("databricks", {"host": "169.254.169.254", "warehouse": "abc123", "database": "m"}),
        ("databricks", {"host": "x@pirate.example?.cloud.databricks.com", "warehouse": "abc123", "database": "m"}),
        ("tableau", {"host": "online.tableau.com.pirate.example", "site": "a", "user": "b"}),
        ("sharepoint", {**APP, "site": "https://pirate.example/sites/x"}),
        ("snowflake", {"account": "pirate.example/x?", "database": "d", "warehouse": "w"}),
        ("onedrive", {"account": "../pirate", "client_id": APP["client_id"], "user": "a@b.c"}),
    ],
)
def test_only_official_addresses_are_called(kind, config):
    web = Web({})
    with pytest.raises(SourceError):
        tables(kind, web, config)
    assert web.calls == []


def test_refused_credentials_are_explained():
    web = Web({"POST oauth2.googleapis.com/token": httpx.Response(400, json={"error": "invalid_grant"})})
    with pytest.raises(SourceError, match="refuse l'accès"):
        tables("google_drive", web, secret=KEY)
    assert parse_qs(web.calls[0].content.decode())["grant_type"] == ["urn:ietf:params:oauth:grant-type:jwt-bearer"]
