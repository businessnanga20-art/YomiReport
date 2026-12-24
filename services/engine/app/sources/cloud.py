# ruff: noqa: E501
"""Connecteurs en ligne : Google, Microsoft, Meta, Stripe, Salesforce, Tableau, Dropbox et entrepôts de données.

- Chaque client fournit des identifiants créés dans son propre compte.
- Un service n'est appelé qu'à son domaine officiel : une adresse saisie est toujours comparée à ce domaine.
- Lecture seule : aucune écriture, aucune requête libre. Les tables et rapports sont choisis dans une liste.
"""

from __future__ import annotations

import base64
import datetime as dt
import json
import re
import time
from collections.abc import Callable, Iterator
from pathlib import PurePosixPath
from typing import Any
from urllib.parse import parse_qsl, quote, unquote, urlencode, urljoin, urlsplit

import httpx
import pandas as pd
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app.io import FileReadError, read_table
from app.sources.base import SourceError, to_frame
from app.sources.web import _client, _send

Transport = httpx.BaseTransport | None
Table = dict[str, str]
MAX_ITEMS = 500
MAX_FILE = 25 * 1024 * 1024
FILE_EXT = (".xlsx", ".xlsm", ".xls", ".csv", ".tsv", ".txt")
ID_RE = re.compile(r"^[A-Za-z0-9_.:!-]{1,250}$")


def _need(value: Any, message: str, pattern: str = r"^.{1,253}$") -> str:
    text = str(value or "").strip()
    if not re.fullmatch(pattern, text):
        raise SourceError(message)
    return text


def _host(value: Any, suffixes: tuple[str, ...], message: str) -> str:
    """Nom d'hôte officiel, extrait d'une adresse complète si besoin."""
    text = str(value or "").strip().lower()
    host = (urlsplit(text).hostname or "") if "//" in text else text.split("/")[0]
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]*", host) or not host.endswith(suffixes):
        raise SourceError(message)
    return host


def _id(value: Any) -> str:
    text = str(value or "")
    if not ID_RE.match(text) or ".." in text:
        raise SourceError("Cet élément n'est pas valide : choisissez-le de nouveau dans la liste.")
    return quote(text, safe="")


def _epoch(value: Any, *, date: bool = False) -> str | None:
    if value in (None, ""):
        return None
    moment = dt.datetime(1970, 1, 1) + dt.timedelta(seconds=float(value))
    return moment.date().isoformat() if date else moment.isoformat(sep=" ", timespec="seconds")


def _number(value: Any) -> Any:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return value
    return int(number) if number.is_integer() and abs(number) < 2**53 else number


def _days(count: int) -> tuple[str, str]:
    today = dt.datetime.now(dt.UTC).date()
    return (today - dt.timedelta(days=count)).isoformat(), (today - dt.timedelta(days=1)).isoformat()


def _quote_ident(name: str, mark: str) -> str:
    return mark + name.replace(mark, mark * 2) + mark


# --------------------------------------------------------------------- Fichiers
def _file_frame(data: bytes, name: str, limit: int) -> pd.DataFrame:
    try:
        return read_table(data, name).df.head(limit)
    except FileReadError as exc:
        raise SourceError(str(exc)) from exc


def _download(client: httpx.Client, url: str, service: str, allowed: tuple[str, ...], *, headers: dict[str, str] | None = None) -> bytes:
    """Télécharge un fichier de taille limitée ; chaque redirection reste sur un domaine autorisé et perd le jeton."""
    for _ in range(6):
        parts = urlsplit(url)
        host = parts.hostname or ""
        if parts.scheme != "https" or parts.port not in (None, 443) or not any(host == a or host.endswith("." + a) for a in allowed):
            raise SourceError(f"{service} renvoie vers une adresse inattendue.")
        try:
            with client.stream("GET", url, headers=headers or {}) as r:
                if r.is_redirect:
                    url, headers = urljoin(url, r.headers.get("location", "")), {}
                    continue
                if r.status_code in (401, 403):
                    raise SourceError(f"{service} refuse l'accès à ce fichier.")
                if r.status_code != 200:
                    raise SourceError(f"Ce fichier est introuvable dans {service}.")
                data = bytearray()
                for chunk in r.iter_bytes():
                    data += chunk
                    if len(data) > MAX_FILE:
                        raise SourceError("Ce fichier dépasse 25 Mo : réduisez-le ou découpez-le.")
                return bytes(data)
        except httpx.HTTPError as exc:
            raise SourceError(f"{service} ne répond pas pour le moment. Réessayez dans quelques minutes.") from exc
    raise SourceError(f"{service} redirige trop de fois : vérifiez le lien.")


# ----------------------------------------------------------------------- Google
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
SCOPES = {
    "bigquery": "https://www.googleapis.com/auth/bigquery.readonly",
    "google_analytics": "https://www.googleapis.com/auth/analytics.readonly",
    "search_console": "https://www.googleapis.com/auth/webmasters.readonly",
    "google_ads": "https://www.googleapis.com/auth/adwords",
    "google_drive": "https://www.googleapis.com/auth/drive.readonly",
}


def google_key(secret: str) -> str:
    """Ne garde de la clé JSON que le nécessaire, après contrôle de la clé privée."""
    try:
        raw = json.loads(secret)
        key = {k: str(raw[k]) for k in ("client_email", "private_key")}
        key["project_id"] = str(raw.get("project_id") or "")
        loaded = serialization.load_pem_private_key(key["private_key"].encode(), None)
    except (ValueError, KeyError, TypeError) as exc:
        raise SourceError("Collez tout le contenu du fichier JSON de la clé du compte de service Google.") from exc
    if not isinstance(loaded, rsa.RSAPrivateKey):
        raise SourceError("Cette clé Google n'est pas du bon type : créez une clé JSON pour un compte de service.")
    return json.dumps(key)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _google(kind: str, secret: str, transport: Transport) -> tuple[httpx.Client, dict[str, str]]:
    key = json.loads(google_key(secret))
    now = int(time.time())
    claims = {"iss": key["client_email"], "scope": SCOPES[kind], "aud": GOOGLE_TOKEN, "iat": now, "exp": now + 3600}
    body = f"{_b64(json.dumps({'alg': 'RS256', 'typ': 'JWT'}).encode())}.{_b64(json.dumps(claims).encode())}"
    private = serialization.load_pem_private_key(key["private_key"].encode(), None)
    signature = private.sign(body.encode(), padding.PKCS1v15(), hashes.SHA256())  # type: ignore[union-attr,call-arg]
    with _client(None, transport) as c:
        token = _send(c, "POST", GOOGLE_TOKEN, "Google", refused=(400, 401, 403), data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": f"{body}.{_b64(signature)}"})
    return _client(str(token.get("access_token") or ""), transport), key


def _pages(client: httpx.Client, url: str, service: str, field: str, params: dict[str, Any] | None = None, limit: int = MAX_ITEMS) -> Iterator[dict[str, Any]]:
    """Listes Google : suit nextPageToken."""
    count, token = 0, None
    while True:
        page = _send(client, "GET", url, service, params={**(params or {}), **({"pageToken": token} if token else {})})
        for item in page.get(field) or []:
            yield item
            count += 1
            if count >= limit:
                return
        token = page.get("nextPageToken")
        if not token:
            return


# BigQuery
BIGQUERY = "https://bigquery.googleapis.com/bigquery/v2/projects"


def _bq_project(config: dict[str, Any], key: dict[str, str]) -> str:
    return _need(config.get("project") or key["project_id"], "Indiquez l'identifiant du projet Google Cloud.", r"[a-z0-9.:-]{4,100}")


def _bigquery_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, key = _google("bigquery", secret, transport)
    with client as c:
        base = f"{BIGQUERY}/{quote(_bq_project(config, key), safe='')}/datasets"
        out: list[Table] = []
        for d in _pages(c, base, "BigQuery", "datasets", limit=100):
            name = d["datasetReference"]["datasetId"]
            for t in _pages(c, f"{base}/{quote(name, safe='')}/tables", "BigQuery", "tables", limit=MAX_ITEMS - len(out)):
                table = t["tableReference"]["tableId"]
                out.append({"schema": name, "table": table, "label": f"{name}.{table}"})
            if len(out) >= MAX_ITEMS:
                break
        return out


def _bq_cell(field: dict[str, Any], value: Any) -> Any:
    if value is None:
        return None
    if field.get("mode") == "REPEATED":
        return [_bq_cell({**field, "mode": "NULLABLE"}, v.get("v")) for v in value]
    kind = field.get("type")
    if kind in ("RECORD", "STRUCT"):
        return {f["name"]: _bq_cell(f, c.get("v")) for f, c in zip(field.get("fields") or [], value.get("f") or [], strict=False)}
    if kind in ("INTEGER", "INT64", "FLOAT", "FLOAT64", "NUMERIC", "BIGNUMERIC"):
        return _number(value)
    if kind in ("BOOLEAN", "BOOL"):
        return str(value).lower() == "true"
    return _epoch(value) if kind == "TIMESTAMP" else value


def _bigquery_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    client, key = _google("bigquery", secret, transport)
    with client as c:
        project = _bq_project(config, key)
        root = f"{BIGQUERY}/{quote(project, safe='')}"
        url = f"{root}/datasets/{_id(schema)}/tables/{quote(table, safe='')}"
        meta = _send(c, "GET", url, "BigQuery")
        fields = (meta.get("schema") or {}).get("fields") or []
        rows: list[Any] = []
        if meta.get("type") == "TABLE":  # lecture directe, sans coût de requête
            page = _send(c, "GET", f"{url}/data", "BigQuery", params={"maxResults": min(limit, 10_000)})
            next_url, params = f"{url}/data", {}
        else:
            name = "`" + f"{project}.{schema}.{table}".replace("\\", "").replace("`", "") + "`"
            page = _send(c, "POST", f"{root}/queries", "BigQuery", json={"query": f"SELECT * FROM {name} LIMIT {int(limit)}", "useLegacySql": False, "maxResults": 10_000, "timeoutMs": 50_000})
            job = page.get("jobReference") or {}
            next_url, params = f"{root}/queries/{quote(str(job.get('jobId')), safe='')}", {"location": job.get("location")}
            for _ in range(5):
                if page.get("jobComplete"):
                    break
                page = _send(c, "GET", next_url, "BigQuery", params={**params, "maxResults": 10_000, "timeoutMs": 50_000})
            if not page.get("jobComplete"):
                raise SourceError("BigQuery met trop de temps à répondre : choisissez une table plus petite.")
            fields = (page.get("schema") or {}).get("fields") or fields
        while True:
            rows += [[_bq_cell(f, cell.get("v")) for f, cell in zip(fields, r["f"], strict=False)] for r in page.get("rows") or []]
            token = page.get("pageToken")
            if not token or len(rows) >= limit:
                break
            page = _send(c, "GET", next_url, "BigQuery", params={**params, "maxResults": 10_000, "pageToken": token})
    return to_frame([f["name"] for f in fields], rows[:limit])


# Google Analytics 4 : rapports prêts à l'emploi, sur les 12 derniers mois
GA_METRICS = {"sessions": "Sessions", "activeUsers": "Utilisateurs actifs", "newUsers": "Nouveaux utilisateurs", "screenPageViews": "Pages vues", "engagementRate": "Taux d'engagement", "keyEvents": "Événements clés", "totalRevenue": "Revenu total"}
GA_REPORTS: dict[str, tuple[str, dict[str, str], tuple[str, ...]]] = {
    "jour": ("Trafic par jour", {"date": "Date"}, tuple(GA_METRICS)),
    "canaux": ("Canaux d'acquisition par jour", {"date": "Date", "sessionDefaultChannelGroup": "Canal"}, ("sessions", "activeUsers", "newUsers", "engagementRate", "keyEvents", "totalRevenue")),
    "sources": ("Sources et supports", {"sessionSource": "Source", "sessionMedium": "Support"}, ("sessions", "activeUsers", "newUsers", "engagementRate", "keyEvents", "totalRevenue")),
    "pages": ("Pages les plus vues", {"pagePath": "Page", "pageTitle": "Titre"}, ("screenPageViews", "activeUsers")),
    "pays": ("Pays et villes", {"country": "Pays", "city": "Ville"}, ("sessions", "activeUsers", "newUsers", "engagementRate")),
    "appareils": ("Appareils", {"deviceCategory": "Appareil", "operatingSystem": "Système", "browser": "Navigateur"}, ("sessions", "activeUsers", "engagementRate")),
    "evenements": ("Événements", {"eventName": "Événement"}, ("eventCount", "activeUsers")),
}


def _ga_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, _ = _google("google_analytics", secret, transport)
    out: list[Table] = []
    with client as c:
        for account in _pages(c, "https://analyticsadmin.googleapis.com/v1beta/accountSummaries", "Google Analytics", "accountSummaries", {"pageSize": 200}):
            for p in account.get("propertySummaries") or []:
                out += [{"schema": p["property"].split("/")[-1], "table": k, "label": f"{p.get('displayName')} › {r[0]}"} for k, r in GA_REPORTS.items()]
    if not out:
        raise SourceError("Aucune propriété visible : dans Google Analytics, ajoutez l'adresse du compte de service avec le rôle « Lecteur ».")
    return out[:MAX_ITEMS]


def _ga_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    if table not in GA_REPORTS or not schema.isdigit():
        raise SourceError("Ce rapport Google Analytics n'existe pas.")
    _, dims, metrics = GA_REPORTS[table]
    start, end = _days(365)
    rows: list[list[Any]] = []
    client, _ = _google("google_analytics", secret, transport)
    with client as c:
        while len(rows) < limit:
            body = {
                "dateRanges": [{"startDate": start, "endDate": end}],
                "dimensions": [{"name": d} for d in dims],
                "metrics": [{"name": m} for m in metrics],
                "limit": str(min(100_000, limit - len(rows))),
                "offset": str(len(rows)),
                "orderBys": [{"dimension": {"dimensionName": "date"}}] if "date" in dims else [{"metric": {"metricName": metrics[0]}, "desc": True}],
            }
            page = _send(c, "POST", f"https://analyticsdata.googleapis.com/v1beta/properties/{schema}:runReport", "Google Analytics", json=body)
            batch = page.get("rows") or []
            for r in batch:
                names = [v.get("value") for v in r.get("dimensionValues") or []]
                if "date" in dims:
                    names[0] = f"{names[0][:4]}-{names[0][4:6]}-{names[0][6:]}"
                rows.append([*names, *[_number(v.get("value")) for v in r.get("metricValues") or []]])
            if not batch or len(rows) >= int(page.get("rowCount") or 0):
                break
    return to_frame([*dims.values(), *[GA_METRICS.get(m, "Nombre d'événements") for m in metrics]], rows[:limit])


# Search Console : 16 derniers mois, durée conservée par Google
GSC = "https://www.googleapis.com/webmasters/v3/sites"
GSC_REPORTS: dict[str, tuple[str, dict[str, str]]] = {
    "jour": ("Résultats par jour", {"date": "Date"}),
    "requetes": ("Requêtes", {"query": "Requête"}),
    "pages": ("Pages", {"page": "Page"}),
    "requetes_pages": ("Requêtes par page", {"query": "Requête", "page": "Page"}),
    "pays": ("Pays", {"country": "Pays"}),
    "appareils": ("Appareils", {"device": "Appareil"}),
}


def _gsc_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, _ = _google("search_console", secret, transport)
    with client as c:
        sites = [s["siteUrl"] for s in _send(c, "GET", GSC, "Search Console").get("siteEntry") or [] if s.get("permissionLevel") != "siteUnverifiedUser"]
    if not sites:
        raise SourceError("Aucun site visible : dans Search Console, ajoutez l'adresse du compte de service comme utilisateur du site.")
    return [{"schema": s, "table": k, "label": f"{s.removeprefix('sc-domain:')} › {r[0]}"} for s in sites[:80] for k, r in GSC_REPORTS.items()]


def _gsc_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    if table not in GSC_REPORTS:
        raise SourceError("Ce rapport Search Console n'existe pas.")
    dims = GSC_REPORTS[table][1]
    start, end = _days(480)
    rows: list[list[Any]] = []
    client, _ = _google("search_console", secret, transport)
    with client as c:
        while len(rows) < limit:
            size = min(25_000, limit - len(rows))
            page = _send(c, "POST", f"{GSC}/{quote(schema, safe='')}/searchAnalytics/query", "Search Console", json={"startDate": start, "endDate": end, "dimensions": list(dims), "rowLimit": size, "startRow": len(rows)})
            batch = page.get("rows") or []
            rows += [[*r["keys"], _number(r.get("clicks")), _number(r.get("impressions")), r.get("ctr"), r.get("position")] for r in batch]
            if len(batch) < size:
                break
    return to_frame([*dims.values(), "Clics", "Impressions", "Taux de clic", "Position moyenne"], rows[:limit])


# Google Ads
ADS = "https://googleads.googleapis.com/v26"
ADS_METRICS = {"metrics.impressions": "Impressions", "metrics.clicks": "Clics", "metrics.costMicros": "Coût", "metrics.conversions": "Conversions", "metrics.conversionsValue": "Valeur des conversions"}
ADS_REPORTS: dict[str, tuple[str, str, dict[str, str]]] = {
    "campagnes": ("Campagnes par jour", "campaign", {"segments.date": "Date", "campaign.name": "Campagne", "campaign.status": "État", "campaign.advertisingChannelType": "Type"}),
    "groupes": ("Groupes d'annonces par mois", "ad_group", {"segments.month": "Mois", "campaign.name": "Campagne", "adGroup.name": "Groupe d'annonces"}),
    "mots_cles": ("Mots-clés", "keyword_view", {"campaign.name": "Campagne", "adGroup.name": "Groupe d'annonces", "adGroupCriterion.keyword.text": "Mot-clé", "adGroupCriterion.keyword.matchType": "Correspondance"}),
    "recherches": ("Termes de recherche", "search_term_view", {"campaign.name": "Campagne", "searchTermView.searchTerm": "Terme recherché"}),
}


def _ads_search(client: httpx.Client, customer: str, login: str, query: str) -> Iterator[dict[str, Any]]:
    token = None
    while True:
        page = _send(client, "POST", f"{ADS}/customers/{customer}/googleAds:search", "Google Ads", headers={"login-customer-id": login}, json={"query": query, **({"pageToken": token} if token else {})})
        yield from page.get("results") or []
        token = page.get("nextPageToken")
        if not token:
            return


def _ads_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, _ = _google("google_ads", secret, transport)
    accounts: dict[str, tuple[str, str]] = {}
    refused: SourceError | None = None
    with client as c:
        for resource in (_send(c, "GET", f"{ADS}/customers:listAccessibleCustomers", "Google Ads").get("resourceNames") or [])[:20]:
            login = str(resource).split("/")[-1]
            try:
                # Un compte administrateur se voit lui-même et ses comptes clients.
                for r in _ads_search(c, login, login, "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager FROM customer_client WHERE customer_client.status = 'ENABLED'"):
                    cc = r["customerClient"]
                    if not cc.get("manager"):
                        accounts.setdefault(str(cc["id"]), (login, cc.get("descriptiveName") or str(cc["id"])))
            except SourceError as exc:
                refused = exc
    if not accounts:
        raise refused or SourceError("Aucun compte visible : dans Google Ads, ajoutez l'adresse du compte de service dans « Accès et sécurité ».")
    return [{"schema": f"{login}:{cid}", "table": k, "label": f"{name} › {r[0]}"} for cid, (login, name) in accounts.items() for k, r in ADS_REPORTS.items()][:MAX_ITEMS]


def _dig(item: Any, path: str) -> Any:
    for part in path.split("."):
        item = item.get(part) if isinstance(item, dict) else None
    return item


def _ads_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    if table not in ADS_REPORTS or not re.fullmatch(r"\d{4,15}:\d{4,15}", schema):
        raise SourceError("Ce rapport Google Ads n'existe pas.")
    login, customer = schema.split(":")
    _, resource, dims = ADS_REPORTS[table]
    fields = {**dims, **ADS_METRICS}
    snake = [re.sub(r"([A-Z])", lambda m: "_" + m.group(1).lower(), f) for f in fields]
    start, end = _days(365)
    query = f"SELECT {', '.join(snake)} FROM {resource} WHERE segments.date BETWEEN '{start}' AND '{end}' ORDER BY metrics.impressions DESC LIMIT {int(limit)}"
    client, _ = _google("google_ads", secret, transport)
    rows = []
    with client as c:
        for r in _ads_search(c, customer, login, query):
            values = [_dig(r, f) for f in fields]
            rows.append([_number(v) / 1_000_000 if f == "metrics.costMicros" and v is not None else _number(v) if f.startswith("metrics.") else v for f, v in zip(fields, values, strict=True)])
    return to_frame(list(fields.values()), rows[:limit])


# Google Drive : fichiers et dossiers partagés avec le compte de service
DRIVE = "https://www.googleapis.com/drive/v3/files"
GSHEET = "application/vnd.google-apps.spreadsheet"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _drive_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, _ = _google("google_drive", secret, transport)
    types = [GSHEET, XLSX, "application/vnd.ms-excel", "text/csv", "text/tab-separated-values"]
    params = {
        "q": "trashed = false and (" + " or ".join(f"mimeType = '{t}'" for t in types) + ")",
        "fields": "nextPageToken, files(id, name)",
        "orderBy": "modifiedTime desc",
        "pageSize": 200,
        "supportsAllDrives": "true",
        "includeItemsFromAllDrives": "true",
    }
    with client as c:
        files = list(_pages(c, DRIVE, "Google Drive", "files", params))
    if not files:
        raise SourceError("Aucun fichier Excel, CSV ou Google Sheets visible : partagez le fichier ou son dossier avec l'adresse du compte de service.")
    return [{"schema": "drive", "table": f["id"], "label": f["name"]} for f in files]


def _drive_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    client, _ = _google("google_drive", secret, transport)
    with client as c:
        url = f"{DRIVE}/{_id(table)}"
        meta = _send(c, "GET", url, "Google Drive", params={"fields": "name, mimeType", "supportsAllDrives": "true"})
        sheet = meta.get("mimeType") == GSHEET
        target = f"{url}/export?{urlencode({'mimeType': XLSX})}" if sheet else f"{url}?alt=media&supportsAllDrives=true"
        data = _download(c, target, "Google Drive", ("googleapis.com", "googleusercontent.com"))
    return _file_frame(data, f"{meta['name']}.xlsx" if sheet else meta["name"], limit)


# --------------------------------------------------------------------- Meta Ads
META = "https://graph.facebook.com/v26.0"
META_REPORTS: dict[str, tuple[str, str, dict[str, str], dict[str, Any], int]] = {
    "campagnes_jour": ("Campagnes par jour (90 jours)", "campaign", {"date_start": "Date", "campaign_name": "Campagne"}, {"time_increment": 1}, 90),
    "campagnes_mois": ("Campagnes par mois (12 mois)", "campaign", {"date_start": "Mois", "campaign_name": "Campagne"}, {"time_increment": "monthly"}, 365),
    "publicites": ("Publicités (12 mois)", "ad", {"campaign_name": "Campagne", "adset_name": "Ensemble", "ad_name": "Publicité"}, {}, 365),
    "pays": ("Pays (12 mois)", "campaign", {"campaign_name": "Campagne", "country": "Pays"}, {"breakdowns": "country"}, 365),
    "age_sexe": ("Âge et sexe (12 mois)", "campaign", {"campaign_name": "Campagne", "age": "Âge", "gender": "Sexe"}, {"breakdowns": "age,gender"}, 365),
    "plateformes": ("Facebook et Instagram (12 mois)", "campaign", {"campaign_name": "Campagne", "publisher_platform": "Plateforme"}, {"breakdowns": "publisher_platform"}, 365),
}
META_METRICS = {"impressions": "Impressions", "reach": "Couverture", "clicks": "Clics", "spend": "Dépenses"}


def _meta_pages(client: httpx.Client, url: str, params: dict[str, Any], limit: int) -> Iterator[dict[str, Any]]:
    count, after = 0, None
    while count < limit:
        page = _send(client, "GET", url, "Meta", params={**params, **({"after": after} if after else {})}, refused=(400, 401, 403))
        for item in page.get("data") or []:
            yield item
            count += 1
        paging = page.get("paging") or {}
        after = (paging.get("cursors") or {}).get("after")
        if not paging.get("next") or not after:
            return


def _meta_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    with _client(secret, transport) as c:
        accounts = list(_meta_pages(c, f"{META}/me/adaccounts", {"fields": "account_id,name,currency", "limit": 100}, 80))
    if not accounts:
        raise SourceError("Aucun compte publicitaire visible : attribuez-en un à l'utilisateur système, avec le droit « ads_read ».")
    return [{"schema": a["account_id"], "table": k, "label": f"{a.get('name') or a['account_id']} › {r[0]}"} for a in accounts for k, r in META_REPORTS.items()]


def _action(row: dict[str, Any], field: str, names: tuple[str, ...]) -> Any:
    values = {a.get("action_type"): a.get("value") for a in row.get(field) or []}
    return next((_number(values[n]) for n in names if n in values), None)


def _meta_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    if table not in META_REPORTS or not schema.isdigit():
        raise SourceError("Ce rapport Meta n'existe pas.")
    _, level, dims, extra, days = META_REPORTS[table]
    since, until = _days(days)
    fields = [d for d in dims if d not in str(extra.get("breakdowns", "")).split(",") and d != "date_start"]
    params = {"level": level, "fields": ",".join([*fields, *META_METRICS, "actions", "action_values"]), "time_range": json.dumps({"since": since, "until": until}), "limit": 200, **extra}
    purchase = ("omni_purchase", "purchase")
    with _client(secret, transport) as c:
        rows = [
            [*[r.get(d) for d in dims], *[_number(r.get(m)) for m in META_METRICS], _action(r, "actions", ("lead",)), _action(r, "actions", purchase), _action(r, "action_values", purchase)]
            for r in _meta_pages(c, f"{META}/act_{schema}/insights", params, limit)
        ]
    return to_frame([*dims.values(), *META_METRICS.values(), "Prospects", "Achats", "Valeur des achats"], rows[:limit])


# ----------------------------------------------------------------------- Stripe
STRIPE = "https://api.stripe.com/v1"
STRIPE_VERSION = "2024-06-20"
NO_CENTS = {"bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"}
THREE_DECIMALS = {"bhd", "jod", "kwd", "omr", "tnd"}
# (libellé, paramètres, colonnes : libellé → (chemin, format)). « m » : montant, « d » : date.
STRIPE_OBJECTS: dict[str, tuple[str, dict[str, str], dict[str, tuple[str, str]]]] = {
    "charges": ("Paiements", {}, {"Identifiant": ("id", ""), "Date": ("created", "d"), "Montant": ("amount", "m"), "Remboursé": ("amount_refunded", "m"), "Devise": ("currency", "u"), "État": ("status", ""), "Client": ("customer", ""), "Description": ("description", ""), "Moyen de paiement": ("payment_method_details.type", ""), "Motif d'échec": ("failure_code", "")}),
    "customers": ("Clients", {}, {"Identifiant": ("id", ""), "Créé le": ("created", "d"), "Nom": ("name", ""), "E-mail": ("email", ""), "Pays": ("address.country", ""), "Devise": ("currency", "u"), "Impayé": ("delinquent", "")}),
    "subscriptions": ("Abonnements", {"status": "all"}, {"Identifiant": ("id", ""), "Créé le": ("created", "d"), "Client": ("customer", ""), "État": ("status", ""), "Formule": ("plan.nickname", ""), "Produit": ("plan.product", ""), "Montant": ("plan.amount", "m"), "Quantité": ("quantity", ""), "Devise": ("currency", "u"), "Périodicité": ("plan.interval", ""), "Début de période": ("current_period_start", "d"), "Fin de période": ("current_period_end", "d"), "Annulé le": ("canceled_at", "d")}),
    "invoices": ("Factures", {}, {"Identifiant": ("id", ""), "Numéro": ("number", ""), "Date": ("created", "d"), "Échéance": ("due_date", "d"), "Client": ("customer", ""), "État": ("status", ""), "Total": ("total", "m"), "Payé": ("amount_paid", "m"), "Reste dû": ("amount_remaining", "m"), "Devise": ("currency", "u")}),
    "refunds": ("Remboursements", {}, {"Identifiant": ("id", ""), "Date": ("created", "d"), "Paiement": ("charge", ""), "Montant": ("amount", "m"), "Devise": ("currency", "u"), "État": ("status", ""), "Motif": ("reason", "")}),
    "products": ("Produits", {}, {"Identifiant": ("id", ""), "Créé le": ("created", "d"), "Nom": ("name", ""), "Actif": ("active", ""), "Description": ("description", "")}),
}  # fmt: skip


def _money(value: Any, currency: Any) -> Any:
    if value is None:
        return None
    code = str(currency or "").lower()
    return value if code in NO_CENTS else value / (1000 if code in THREE_DECIMALS else 100)


def _stripe_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    if not re.fullmatch(r"rk_(live|test)_[A-Za-z0-9]{10,300}", secret):
        raise SourceError("Utilisez une clé restreinte Stripe en lecture seule (elle commence par « rk_ »), jamais votre clé secrète complète.")
    out = []
    with _client(secret, transport) as c:
        for key, (label, params, _) in STRIPE_OBJECTS.items():
            try:
                _send(c, "GET", f"{STRIPE}/{key}", "Stripe", params={**params, "limit": 1}, headers={"Stripe-Version": STRIPE_VERSION})
            except SourceError as exc:
                if "refuse" not in str(exc):
                    raise
                continue
            out.append({"schema": "stripe", "table": key, "label": label})
    if not out:
        raise SourceError("Stripe refuse l'accès : donnez à la clé restreinte le droit de lire les paiements, clients, factures ou abonnements.")
    return out


def _stripe_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    if table not in STRIPE_OBJECTS:
        raise SourceError("Cet élément Stripe n'est pas pris en charge.")
    _, params, columns = STRIPE_OBJECTS[table]
    formats: dict[str, Callable[[Any, Any], Any]] = {"": lambda v, _: v, "d": lambda v, _: _epoch(v), "u": lambda v, _: str(v).upper() if v else None, "m": _money}
    rows: list[list[Any]] = []
    after = None
    with _client(secret, transport) as c:
        while len(rows) < limit:
            page = _send(c, "GET", f"{STRIPE}/{table}", "Stripe", params={**params, "limit": min(100, limit), **({"starting_after": after} if after else {})}, headers={"Stripe-Version": STRIPE_VERSION})
            items = page.get("data") or []
            rows += [[formats[f](_dig(i, path), i.get("currency")) for path, f in columns.values()] for i in items]
            if not page.get("has_more") or not items:
                break
            after = items[-1]["id"]
    return to_frame(list(columns), rows[:limit])


# ------------------------------------------------------------------- Salesforce
SF_API = "/services/data/v62.0"
SF_OBJECTS = {"Account": "Comptes", "Contact": "Contacts", "Lead": "Pistes", "Opportunity": "Opportunités", "OpportunityLineItem": "Lignes d'opportunité", "Case": "Requêtes", "Campaign": "Campagnes", "Product2": "Produits", "Order": "Commandes", "Contract": "Contrats", "Task": "Tâches", "Event": "Événements"}


def _salesforce(config: dict[str, Any], secret: str, transport: Transport) -> tuple[httpx.Client, str]:
    host = _host(config.get("host"), (".my.salesforce.com",), "Indiquez l'adresse « Mon domaine » de Salesforce, par exemple entreprise.my.salesforce.com.")
    with _client(None, transport) as c:
        token = _send(c, "POST", f"https://{host}/services/oauth2/token", "Salesforce", refused=(400, 401, 403), data={"grant_type": "client_credentials", "client_id": _need(config.get("client_id"), "Indiquez la clé client Salesforce."), "client_secret": secret})
    return _client(str(token.get("access_token") or ""), transport), f"https://{host}"


def _salesforce_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, base = _salesforce(config, secret, transport)
    with client as c:
        found = {o["name"]: o for o in _send(c, "GET", f"{base}{SF_API}/sobjects", "Salesforce").get("sobjects") or [] if o.get("queryable")}
    names = [n for n in SF_OBJECTS if n in found] + sorted(n for n in found if n.endswith("__c"))
    return [{"schema": "salesforce", "table": n, "label": SF_OBJECTS.get(n) or found[n].get("label") or n} for n in names[:MAX_ITEMS]]


def _salesforce_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    name = _need(table, "Cet objet Salesforce n'est pas valide.", r"[A-Za-z][A-Za-z0-9_]{0,79}")
    client, base = _salesforce(config, secret, transport)
    with client as c:
        fields = [f for f in _send(c, "GET", f"{base}{SF_API}/sobjects/{name}/describe", "Salesforce").get("fields") or [] if f.get("type") not in ("address", "location", "base64", "complexvalue", "anyType")]
        fields.sort(key=lambda f: (f["name"] != "Id", not f.get("custom") and f["name"].startswith("System")))
        fields = fields[:100]
        if not fields:
            raise SourceError("Aucun champ lisible dans cet objet Salesforce.")
        page = _send(c, "GET", f"{base}{SF_API}/query", "Salesforce", params={"q": f"SELECT {', '.join(f['name'] for f in fields)} FROM {name} LIMIT {int(limit)}"})
        rows: list[list[Any]] = []
        while True:
            rows += [[r.get(f["name"]) for f in fields] for r in page.get("records") or []]
            following = str(page.get("nextRecordsUrl") or "")
            if page.get("done", True) or not following.startswith("/services/data/") or len(rows) >= limit:
                break
            page = _send(c, "GET", f"{base}{following}", "Salesforce")
    df = to_frame([f.get("label") or f["name"] for f in fields], rows[:limit])
    return df.dropna(axis=1, how="all") if len(df) else df


# ------------------------------------------------------------ Tableau Cloud
TABLEAU_API = "3.24"


def _tableau(config: dict[str, Any], secret: str, transport: Transport) -> tuple[httpx.Client, str]:
    host = _host(config.get("host"), (".online.tableau.com",), "Indiquez l'adresse de Tableau Cloud, par exemple prod-uk-a.online.tableau.com.")
    site = _need(config.get("site"), "Indiquez le nom du site Tableau (visible dans l'adresse, après /site/).", r"[A-Za-z0-9_-]{1,100}")
    body = {"credentials": {"personalAccessTokenName": _need(config.get("user"), "Indiquez le nom du jeton Tableau."), "personalAccessTokenSecret": secret, "site": {"contentUrl": site}}}
    accept = {"Accept": "application/json"}
    with _client(None, transport) as c:
        credentials = _send(c, "POST", f"https://{host}/api/{TABLEAU_API}/auth/signin", "Tableau", refused=(400, 401, 403), json=body, headers=accept).get("credentials") or {}
    client = _client(None, transport)
    client.headers.update({**accept, "X-Tableau-Auth": str(credentials.get("token") or "")})
    return client, f"https://{host}/api/{TABLEAU_API}/sites/{_id((credentials.get('site') or {}).get('id'))}"


def _tableau_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    client, base = _tableau(config, secret, transport)
    with client as c:
        views = (_send(c, "GET", f"{base}/views", "Tableau", params={"pageSize": MAX_ITEMS}).get("views") or {}).get("view") or []
    # contentUrl : « Classeur/sheets/Vue »
    return [{"schema": "vues", "table": v["id"], "label": f"{str(v.get('contentUrl') or '').split('/')[0]} › {v.get('name') or 'Vue'}"} for v in views]


def _tableau_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    client, base = _tableau(config, secret, transport)
    with client as c:
        host = urlsplit(base).hostname or ""
        data = _download(c, f"{base}/views/{_id(table)}/data", "Tableau", (host,), headers={"Accept": "*/*"})
    return _file_frame(data, "vue.csv", limit)


# -------------------------------------------------------------------- Microsoft
GRAPH = "https://graph.microsoft.com/v1.0"
POWERBI = "https://api.powerbi.com/v1.0/myorg"


def _microsoft(config: dict[str, Any], secret: str, resource: str, transport: Transport) -> httpx.Client:
    tenant = _need(config.get("account"), "Indiquez l'identifiant de l'annuaire (locataire) Microsoft.", r"[A-Za-z0-9][A-Za-z0-9.-]{2,100}")
    client_id = _need(config.get("client_id"), "Indiquez l'identifiant de l'application Microsoft.", r"[0-9a-fA-F-]{36}")
    with _client(None, transport) as c:
        token = _send(c, "POST", f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", "Microsoft", refused=(400, 401, 403), data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": secret, "scope": f"{resource}/.default"})
    return _client(str(token.get("access_token") or ""), transport)


def _powerbi_query(client: httpx.Client, schema: str, dax: str) -> list[dict[str, Any]]:
    group, dataset = schema.split(":") if schema.count(":") == 1 else ("", "")
    body = _send(client, "POST", f"{POWERBI}/groups/{_id(group)}/datasets/{_id(dataset)}/executeQueries", "Power BI", json={"queries": [{"query": dax}], "serializerSettings": {"includeNulls": True}})
    result = (body.get("results") or [{}])[0]
    if body.get("error") or result.get("error"):
        raise SourceError("Power BI n'a pas pu lire ce modèle.")
    return ((result.get("tables") or [{}])[0]).get("rows") or []


def _powerbi_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    out: list[Table] = []
    refused: SourceError | None = None
    models = 0
    with _microsoft(config, secret, "https://analysis.windows.net/powerbi/api", transport) as c:
        for g in (_send(c, "GET", f"{POWERBI}/groups", "Power BI", params={"$top": 50}).get("value")) or []:
            for d in _send(c, "GET", f"{POWERBI}/groups/{_id(g['id'])}/datasets", "Power BI").get("value") or []:
                if models >= 40:
                    break
                models += 1
                schema = f"{g['id']}:{d['id']}"
                try:
                    rows = _powerbi_query(c, schema, "EVALUATE COLUMNSTATISTICS()")
                except SourceError as exc:  # modèle sans droit de lecture ou non pris en charge
                    refused = exc
                    continue
                names = sorted({str(r.get("[Table Name]")) for r in rows if r.get("[Table Name]")})
                out += [{"schema": schema, "table": n, "label": f"{d.get('name')} › {n}"} for n in names if not n.startswith(("LocalDateTable_", "DateTableTemplate_"))]
    if not out:
        raise refused or SourceError("Aucun modèle visible : ajoutez l'application comme membre de l'espace de travail Power BI.")
    return out[:MAX_ITEMS]


def _powerbi_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    name = _quote_ident(table, "'")
    with _microsoft(config, secret, "https://analysis.windows.net/powerbi/api", transport) as c:
        total = _powerbi_query(c, schema, f'EVALUATE ROW("n", COUNTROWS({name}))')
        rows = _powerbi_query(c, schema, f"EVALUATE TOPN({int(limit)}, {name})")
    expected = min(limit, int((total[0].get("[n]") if total else 0) or 0))
    if len(rows) < expected:
        raise SourceError("Cette table dépasse la quantité que Power BI accepte d'envoyer (100 000 lignes ou 15 Mo) : choisissez une table plus petite.")
    names = list(dict.fromkeys(k for r in rows for k in r))
    return to_frame([re.sub(r"^.*?\[(.*)\]$", r"\1", n) for n in names], [[r.get(n) for n in names] for r in rows[:limit]])


def _drive_files(client: httpx.Client, drive: str, service: str, prefix: str = "") -> list[Table]:
    """Fichiers de données d'un espace Microsoft, dossiers compris (parcours borné)."""
    out: list[Table] = []
    folders = [("root", prefix)]
    seen = 0
    while folders and seen < 60 and len(out) < 300:
        folder, path = folders.pop(0)
        seen += 1
        part = "root" if folder == "root" else f"items/{_id(folder)}"
        url: str | None = f"{GRAPH}/drives/{_id(drive)}/{part}/children"
        params: dict[str, Any] | None = {"$top": 200, "$select": "id,name,file,folder"}
        while url and len(out) < 300:
            page = _send(client, "GET", url, service, params=params)
            for item in page.get("value") or []:
                if item.get("folder") is not None:
                    folders.append((item["id"], f"{path}{item['name']} › "))
                elif str(item.get("name", "")).lower().endswith(FILE_EXT):
                    out.append({"schema": drive, "table": item["id"], "label": f"{path}{item['name']}"})
            url, params = page.get("@odata.nextLink"), None
            if url and not url.startswith(f"{GRAPH}/"):
                break
    return out


def _graph_tables(kind: str) -> Callable[[dict[str, Any], str, Transport], list[Table]]:
    def tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
        if kind == "onedrive":
            user = _need(config.get("user"), "Indiquez l'adresse professionnelle du propriétaire du OneDrive.", r"[^\s/@]+@[^\s/@]+")
            with _microsoft(config, secret, "https://graph.microsoft.com", transport) as c:
                drive = _send(c, "GET", f"{GRAPH}/users/{quote(user, safe='@')}/drive", "OneDrive")
                out = _drive_files(c, drive["id"], "OneDrive")
        else:
            address = str(config.get("site") or "").strip()
            host = _host(address, (".sharepoint.com",), "Indiquez l'adresse du site, par exemple https://entreprise.sharepoint.com/sites/Finance.")
            path = "/".join(quote(unquote(p), safe="") for p in urlsplit(address if "//" in address else f"https://{address}").path.split("/")[:3] if p)
            with _microsoft(config, secret, "https://graph.microsoft.com", transport) as c:
                site = _send(c, "GET", f"{GRAPH}/sites/{host}" + (f":/{path}" if path else ""), "SharePoint")
                drives = _send(c, "GET", f"{GRAPH}/sites/{quote(site['id'], safe=',')}/drives", "SharePoint").get("value") or []
                out = [t for d in drives[:10] for t in _drive_files(c, d["id"], "SharePoint", f"{d.get('name')} › ")][:MAX_ITEMS]
        if not out:
            raise SourceError("Aucun fichier Excel ou CSV trouvé à cet endroit.")
        return out

    return tables


def _graph_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    with _microsoft(config, secret, "https://graph.microsoft.com", transport) as c:
        url = f"{GRAPH}/drives/{_id(schema)}/items/{_id(table)}"
        name = str(_send(c, "GET", url, "Microsoft", params={"$select": "name"}).get("name") or "")
        # Le jeton ne doit pas suivre la redirection vers l'adresse de téléchargement.
        token = c.headers.pop("Authorization")
        data = _download(c, f"{url}/content", "Microsoft", ("graph.microsoft.com", "sharepoint.com", "microsoftpersonalcontent.com", "svc.ms"), headers={"Authorization": token})
    return _file_frame(data, name, limit)


# ---------------------------------------------------------------------- Dropbox
def dropbox_link(link: str) -> tuple[str, str]:
    """Lien de partage vérifié, en téléchargement direct, et nom du fichier."""
    parts = urlsplit(link.strip())
    if parts.scheme != "https" or parts.netloc not in ("www.dropbox.com", "dropbox.com") or not re.match(r"^/(scl/fi|s)/", parts.path):
        raise SourceError("Collez le lien de partage d'un fichier Dropbox (https://www.dropbox.com/scl/fi/…).")
    name = PurePosixPath(unquote(parts.path)).name
    if not name.lower().endswith(FILE_EXT):
        raise SourceError("Ce lien doit mener à un fichier Excel, CSV ou TSV.")
    query = {k: v for k, v in parse_qsl(parts.query) if k != "dl"} | {"dl": "1"}
    return f"https://www.dropbox.com{parts.path}?{urlencode(query)}", name


def _dropbox_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    url, name = dropbox_link(secret)
    with _client(None, transport) as c:
        data = _download(c, url, "Dropbox", ("dropbox.com", "dropboxusercontent.com"))
    if data[:200].lstrip().lower().startswith((b"<!doctype", b"<html")):
        raise SourceError("Dropbox demande une connexion : réglez le lien sur « Toute personne disposant du lien ».")
    return _file_frame(data, name, limit)


def _dropbox_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    _dropbox_read(config, secret, "", "", 1, transport)
    return [{"schema": "dropbox", "table": "fichier", "label": dropbox_link(secret)[1]}]


# -------------------------------------------------------------------- Snowflake
def _snowflake(config: dict[str, Any], secret: str, sql: str, limit: int, transport: Transport) -> tuple[list[dict[str, Any]], list[list[Any]]]:
    account = _need(config.get("account"), "Indiquez l'identifiant de compte Snowflake, par exemple MONORG-MONCOMPTE.", r"[A-Za-z0-9][A-Za-z0-9_.-]{2,120}")
    account = re.sub(r"\.snowflakecomputing\.com$", "", account.lower()).replace("_", "-")
    base = f"https://{account}.snowflakecomputing.com/api/v2/statements"
    body = {"statement": sql, "timeout": 100, "database": _need(config.get("database"), "Indiquez la base Snowflake."), "warehouse": _need(config.get("warehouse"), "Indiquez l'entrepôt (warehouse) Snowflake.")}
    if config.get("role"):
        body["role"] = str(config["role"])
    with _client(secret, transport) as c:
        c.headers.update({"Accept": "application/json", "X-Snowflake-Authorization-Token-Type": "PROGRAMMATIC_ACCESS_TOKEN"})
        try:
            page = _send(c, "POST", base, "Snowflake", json=body, accepted=(200, 202))
        except SourceError as exc:
            if "introuvable" in str(exc):
                raise SourceError("Ce compte Snowflake est introuvable : vérifiez son identifiant (MONORG-MONCOMPTE).") from exc
            raise
        handle = _id(page.get("statementHandle"))
        for _ in range(40):
            if "resultSetMetaData" in page:
                break
            time.sleep(2)
            page = _send(c, "GET", f"{base}/{handle}", "Snowflake", accepted=(200, 202))
        meta = page.get("resultSetMetaData")
        if not meta:
            raise SourceError("Snowflake met trop de temps à répondre : choisissez une table plus petite.")
        rows = page.get("data") or []
        for n in range(1, len(meta.get("partitionInfo") or [])):
            if len(rows) >= limit:
                break
            rows += _send(c, "GET", f"{base}/{handle}", "Snowflake", params={"partition": n}).get("data") or []
    return meta.get("rowType") or [], rows[:limit]


def _snow_cell(column: dict[str, Any], value: Any) -> Any:
    kind = str(column.get("type") or "").lower()
    if value is None:
        return None
    if kind in ("fixed", "real"):
        return _number(value)
    if kind == "boolean":
        return str(value).lower() == "true"
    # Snowflake renvoie des secondes (ou des jours) depuis 1970, ou une date déjà lisible selon le réglage du compte.
    if kind == "date" and re.fullmatch(r"-?\d{1,6}", str(value)):
        return _epoch(int(value) * 86_400, date=True)
    if kind.startswith("timestamp") and (m := re.fullmatch(r"(-?\d+(?:\.\d+)?)(?: (\d{1,4}))?", str(value))):
        return _epoch(float(m[1]) + ((int(m[2]) - 1440) * 60 if m[2] else 0))
    if kind == "time" and re.fullmatch(r"\d+(\.\d+)?", str(value)):
        return str(_epoch(value))[11:]
    return value


def _snowflake_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    _, rows = _snowflake(config, secret, f"SELECT table_schema, table_name FROM information_schema.tables WHERE table_schema <> 'INFORMATION_SCHEMA' ORDER BY 1, 2 LIMIT {MAX_ITEMS}", MAX_ITEMS, transport)
    return [{"schema": s, "table": t, "label": f"{s}.{t}"} for s, t in rows]


def _snowflake_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    columns, rows = _snowflake(config, secret, f"SELECT * FROM {_quote_ident(schema, chr(34))}.{_quote_ident(table, chr(34))} LIMIT {int(limit)}", limit, transport)
    return to_frame([c["name"] for c in columns], [[_snow_cell(c, v) for c, v in zip(columns, r, strict=False)] for r in rows])


# ------------------------------------------------------------------- Databricks
def _databricks(config: dict[str, Any], secret: str, sql: str, limit: int, transport: Transport) -> tuple[list[dict[str, Any]], list[list[Any]]]:
    host = _host(config.get("host"), (".cloud.databricks.com", ".azuredatabricks.net", ".gcp.databricks.com"), "Indiquez l'adresse de l'espace Databricks, par exemple dbc-1234.cloud.databricks.com.")
    # Accepte l'identifiant seul ou le chemin HTTP complet « /sql/1.0/warehouses/abc123 ».
    warehouse = _need(str(config.get("warehouse") or "").rstrip("/").split("/")[-1], "Indiquez l'identifiant de l'entrepôt SQL Databricks.", r"[A-Za-z0-9]{6,64}")
    base = f"https://{host}/api/2.0/sql/statements"
    with _client(secret, transport) as c:
        page = _send(c, "POST", base, "Databricks", json={"warehouse_id": warehouse, "statement": sql, "row_limit": limit, "wait_timeout": "50s", "on_wait_timeout": "CONTINUE", "disposition": "INLINE", "format": "JSON_ARRAY"})
        statement = _id(page.get("statement_id"))
        for _ in range(40):  # un entrepôt arrêté met quelques instants à démarrer
            if (page.get("status") or {}).get("state") not in ("PENDING", "RUNNING"):
                break
            time.sleep(2)
            page = _send(c, "GET", f"{base}/{statement}", "Databricks")
        status = page.get("status") or {}
        if status.get("state") != "SUCCEEDED":
            text = str((status.get("error") or {}).get("message") or "").lower()
            if "byte" in text or "size" in text:
                raise SourceError("Cette table est trop volumineuse pour être lue en une fois (25 Mo au maximum).")
            raise SourceError("Databricks n'a pas pu lire cette table : vérifiez les droits du compte et l'état de l'entrepôt SQL.")
        result = page.get("result") or {}
        rows = result.get("data_array") or []
        while result.get("next_chunk_index") is not None and len(rows) < limit:
            chunk = _send(c, "GET", f"{base}/{statement}/result/chunks/{int(result['next_chunk_index'])}", "Databricks")
            result = chunk.get("result") or chunk
            rows += result.get("data_array") or []
    return ((page.get("manifest") or {}).get("schema") or {}).get("columns") or [], rows[:limit]


def _catalog(config: dict[str, Any]) -> str:
    return _quote_ident(_need(config.get("database"), "Indiquez le catalogue Databricks."), "`")


def _databricks_tables(config: dict[str, Any], secret: str, transport: Transport) -> list[Table]:
    _, rows = _databricks(config, secret, f"SELECT table_schema, table_name FROM {_catalog(config)}.information_schema.tables WHERE table_schema <> 'information_schema' ORDER BY 1, 2 LIMIT {MAX_ITEMS}", MAX_ITEMS, transport)
    return [{"schema": s, "table": t, "label": f"{s}.{t}"} for s, t in rows]


def _databricks_read(config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport) -> pd.DataFrame:
    columns, rows = _databricks(config, secret, f"SELECT * FROM {_catalog(config)}.{_quote_ident(schema, '`')}.{_quote_ident(table, '`')} LIMIT {int(limit)}", limit, transport)

    def cell(column: dict[str, Any], value: Any) -> Any:
        kind = str(column.get("type_name") or "")
        if kind in ("BYTE", "SHORT", "INT", "LONG", "FLOAT", "DOUBLE", "DECIMAL"):
            return _number(value)
        return value if kind != "BOOLEAN" or value is None else str(value).lower() == "true"

    return to_frame([c["name"] for c in columns], [[cell(c, v) for c, v in zip(columns, r, strict=False)] for r in rows])


READERS: dict[str, tuple[Callable[..., list[Table]], Callable[..., pd.DataFrame]]] = {
    "bigquery": (_bigquery_tables, _bigquery_read),
    "google_analytics": (_ga_tables, _ga_read),
    "search_console": (_gsc_tables, _gsc_read),
    "google_ads": (_ads_tables, _ads_read),
    "google_drive": (_drive_tables, _drive_read),
    "meta_ads": (_meta_tables, _meta_read),
    "stripe": (_stripe_tables, _stripe_read),
    "salesforce": (_salesforce_tables, _salesforce_read),
    "tableau": (_tableau_tables, _tableau_read),
    "powerbi": (_powerbi_tables, _powerbi_read),
    "onedrive": (_graph_tables("onedrive"), _graph_read),
    "sharepoint": (_graph_tables("sharepoint"), _graph_read),
    "dropbox": (_dropbox_tables, _dropbox_read),
    "snowflake": (_snowflake_tables, _snowflake_read),
    "databricks": (_databricks_tables, _databricks_read),
}


def tables(kind: str, config: dict[str, Any], secret: str, transport: Transport = None) -> list[Table]:
    return READERS[kind][0](config, secret, transport)


def read(kind: str, config: dict[str, Any], secret: str, schema: str, table: str, limit: int, transport: Transport = None) -> pd.DataFrame:
    return READERS[kind][1](config, secret, schema, table, limit, transport)


def clean_secret(kind: str, secret: str) -> str:
    return google_key(secret) if kind in SCOPES else secret
