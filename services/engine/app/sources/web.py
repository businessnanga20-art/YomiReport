# ruff: noqa: E501
"""Airtable, HubSpot, données publiques de la Banque mondiale et envoi Slack.

Chaque service n'est appelé qu'à son adresse officielle, écrite ici.
"""

from __future__ import annotations

import re
import time
from typing import Any
from urllib.parse import quote, urlsplit

import httpx
import pandas as pd

from app.sources.base import SourceError, to_frame

AIRTABLE = "https://api.airtable.com/v0"
HUBSPOT = "https://api.hubapi.com/crm/v3"
WORLD_BANK = "https://api.worldbank.org/v2/fr"
HUBSPOT_OBJECTS = {"contacts": "Contacts", "companies": "Entreprises", "deals": "Transactions", "tickets": "Tickets", "products": "Produits"}
MAX_PROPERTIES = 60


def _send(
    client: httpx.Client, method: str, url: str, service: str, *, refused: tuple[int, ...] = (401, 403), accepted: tuple[int, ...] = (200,), **options: Any
) -> Any:
    """Appel JSON : réessaie si le service limite le débit et traduit chaque refus."""
    for attempt in range(3):
        try:
            r = client.request(method, url, **options)
        except httpx.ConnectError as exc:
            raise SourceError(f"{service} ne répond pas à cette adresse. Vérifiez-la, ou réessayez dans quelques minutes.") from exc
        except httpx.HTTPError as exc:
            raise SourceError(f"{service} ne répond pas pour le moment. Réessayez dans quelques minutes.") from exc
        if r.status_code != 429:
            break
        time.sleep(2 * (attempt + 1))
    if r.status_code in refused:
        raise SourceError(f"{service} refuse l'accès : vérifiez les identifiants et les autorisations qui leur sont données.")
    if r.status_code == 404:
        raise SourceError(f"Cet élément est introuvable dans {service}.")
    if r.status_code not in accepted:
        raise SourceError(f"{service} a renvoyé une erreur. Réessayez dans quelques minutes.")
    try:
        return r.json()
    except ValueError as exc:
        raise SourceError(f"La réponse de {service} est illisible.") from exc


def _get(client: httpx.Client, url: str, service: str, params: Any = None) -> Any:
    return _send(client, "GET", url, service, params=params)


def _client(token: str | None = None, transport: httpx.BaseTransport | None = None) -> httpx.Client:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return httpx.Client(timeout=60, follow_redirects=False, headers=headers, transport=transport)


# --------------------------------------------------------------------- Airtable
def airtable_tables(token: str, transport: httpx.BaseTransport | None = None) -> list[dict[str, str]]:
    with _client(token, transport) as c:
        bases = _get(c, f"{AIRTABLE}/meta/bases", "Airtable").get("bases") or []
        out = []
        for b in bases[:30]:
            for t in _get(c, f"{AIRTABLE}/meta/bases/{quote(b['id'], safe='')}/tables", "Airtable").get("tables") or []:
                out.append({"schema": b["id"], "table": t["id"], "label": f"{b['name']} › {t['name']}"})
    return out


def airtable_read(token: str, base: str, table: str, limit: int, transport: httpx.BaseTransport | None = None) -> pd.DataFrame:
    rows: list[dict[str, Any]] = []
    names: dict[str, None] = {}
    offset: str | None = None
    with _client(token, transport) as c:
        # Les champs vides sont absents des lignes : la liste complète vient de la structure.
        for t in _get(c, f"{AIRTABLE}/meta/bases/{quote(base, safe='')}/tables", "Airtable").get("tables") or []:
            if t["id"] == table:
                names = {f["name"]: None for f in t.get("fields") or []}
        while len(rows) < limit:
            page = _get(c, f"{AIRTABLE}/{quote(base, safe='')}/{quote(table, safe='')}", "Airtable", {"pageSize": 100, **({"offset": offset} if offset else {})})
            for r in page.get("records") or []:
                fields = r.get("fields") or {}
                rows.append(fields)
                names.update(dict.fromkeys(fields))
            offset = page.get("offset")
            if not offset:
                break
    return to_frame(list(names), [[r.get(n) for n in names] for r in rows[:limit]])


# ---------------------------------------------------------------------- HubSpot
def hubspot_tables(token: str, transport: httpx.BaseTransport | None = None) -> list[dict[str, str]]:
    out = []
    with _client(token, transport) as c:
        for key, label in HUBSPOT_OBJECTS.items():
            try:
                _get(c, f"{HUBSPOT}/objects/{key}", "HubSpot", {"limit": 1})
            except SourceError as exc:
                if "refuse" not in str(exc):
                    raise
                continue
            out.append({"schema": "crm", "table": key, "label": label})
    if not out:
        raise SourceError("HubSpot refuse l'accès : donnez à l'application privée le droit de lire les objets du CRM.")
    return out


def hubspot_read(token: str, table: str, limit: int, transport: httpx.BaseTransport | None = None) -> pd.DataFrame:
    if table not in HUBSPOT_OBJECTS:
        raise SourceError("Cet élément HubSpot n'est pas pris en charge.")
    with _client(token, transport) as c:
        props = _get(c, f"{HUBSPOT}/properties/{table}", "HubSpot").get("results") or []
        usable = [p for p in props if not p.get("hidden") and not str(p["name"]).startswith("hs_")]
        # Propriétés créées par l'entreprise d'abord, puis celles de HubSpot.
        usable.sort(key=lambda p: (bool(p.get("hubspotDefined")), p.get("displayOrder") or 0))
        usable = usable[:MAX_PROPERTIES]
        rows: list[list[Any]] = []
        after: str | None = None
        while len(rows) < limit:
            params = {"limit": 100, "properties": ",".join(p["name"] for p in usable), **({"after": after} if after else {})}
            page = _get(c, f"{HUBSPOT}/objects/{table}", "HubSpot", params)
            for r in page.get("results") or []:
                values = r.get("properties") or {}
                rows.append([r.get("id"), *[values.get(p["name"]) or None for p in usable]])
            after = ((page.get("paging") or {}).get("next") or {}).get("after")
            if not after:
                break
    df = to_frame(["Identifiant HubSpot", *[p.get("label") or p["name"] for p in usable]], rows[:limit])
    return df.dropna(axis=1, how="all") if len(df) else df


# --------------------------------------------------------- Banque mondiale
INDICATORS: dict[str, tuple[str, str]] = {
    "SP.POP.TOTL": ("Population", "Population totale"),
    "SP.POP.GROW": ("Population", "Croissance de la population (%)"),
    "SP.URB.TOTL.IN.ZS": ("Population", "Population urbaine (%)"),
    "SP.POP.0014.TO.ZS": ("Population", "Population de 0 à 14 ans (%)"),
    "SP.POP.65UP.TO.ZS": ("Population", "Population de 65 ans et plus (%)"),
    "SP.DYN.TFRT.IN": ("Population", "Enfants par femme"),
    "SM.POP.NETM": ("Population", "Solde migratoire"),
    "NY.GDP.MKTP.CD": ("Économie", "PIB (dollars courants)"),
    "NY.GDP.MKTP.KD.ZG": ("Économie", "Croissance du PIB (%)"),
    "NY.GDP.PCAP.CD": ("Économie", "PIB par habitant (dollars courants)"),
    "FP.CPI.TOTL.ZG": ("Économie", "Inflation (%)"),
    "NE.EXP.GNFS.ZS": ("Économie", "Exportations (% du PIB)"),
    "NE.IMP.GNFS.ZS": ("Économie", "Importations (% du PIB)"),
    "BX.KLT.DINV.WD.GD.ZS": ("Économie", "Investissements étrangers (% du PIB)"),
    "BX.TRF.PWKR.DT.GD.ZS": ("Économie", "Transferts des migrants (% du PIB)"),
    "PA.NUS.FCRF": ("Économie", "Taux de change (monnaie locale pour 1 dollar)"),
    "SL.UEM.TOTL.ZS": ("Emploi", "Chômage (% de la population active)"),
    "SL.UEM.1524.ZS": ("Emploi", "Chômage des 15-24 ans (%)"),
    "SL.TLF.CACT.FE.ZS": ("Emploi", "Activité des femmes (%)"),
    "SL.AGR.EMPL.ZS": ("Emploi", "Emploi agricole (% de l'emploi)"),
    "SP.DYN.LE00.IN": ("Santé", "Espérance de vie (années)"),
    "SH.DYN.MORT": ("Santé", "Mortalité avant 5 ans (pour 1 000)"),
    "SH.STA.MMRT": ("Santé", "Mortalité maternelle (pour 100 000 naissances)"),
    "SH.XPD.CHEX.GD.ZS": ("Santé", "Dépenses de santé (% du PIB)"),
    "SH.MED.PHYS.ZS": ("Santé", "Médecins (pour 1 000 habitants)"),
    "SH.IMM.MEAS": ("Santé", "Vaccination contre la rougeole (%)"),
    "SE.PRM.ENRR": ("Éducation", "Scolarisation au primaire (taux brut, %)"),
    "SE.SEC.ENRR": ("Éducation", "Scolarisation au secondaire (taux brut, %)"),
    "SE.PRM.CMPT.ZS": ("Éducation", "Achèvement du primaire (%)"),
    "SE.ADT.LITR.ZS": ("Éducation", "Alphabétisation des adultes (%)"),
    "SE.XPD.TOTL.GD.ZS": ("Éducation", "Dépenses d'éducation (% du PIB)"),
    "SI.POV.GINI": ("Pauvreté", "Indice de Gini (inégalités)"),
    "SI.POV.NAHC": ("Pauvreté", "Pauvreté, seuil national (%)"),
    "EG.ELC.ACCS.ZS": ("Infrastructures", "Accès à l'électricité (%)"),
    "SH.H2O.BASW.ZS": ("Infrastructures", "Accès à l'eau de base (%)"),
    "IT.NET.USER.ZS": ("Infrastructures", "Utilisateurs d'internet (%)"),
    "IT.CEL.SETS.P2": ("Infrastructures", "Abonnements mobiles (pour 100 habitants)"),
    "AG.LND.ARBL.ZS": ("Agriculture", "Terres arables (% du territoire)"),
    "AG.YLD.CREL.KG": ("Agriculture", "Rendement des céréales (kg par hectare)"),
    "NV.AGR.TOTL.ZS": ("Agriculture", "Agriculture (% du PIB)"),
}  # fmt: skip


def public_catalog(transport: httpx.BaseTransport | None = None) -> dict[str, Any]:
    with _client(None, transport) as c:
        data = _get(c, f"{WORLD_BANK}/country", "La Banque mondiale", {"format": "json", "per_page": 400})
    # Les groupes de pays (« Monde », « Zone euro »…) n'ont pas de capitale.
    countries = [{"code": x["id"], "name": x["name"]} for x in (data[1] if len(data) > 1 else []) if x.get("capitalCity")]
    return {
        "indicators": [{"code": k, "theme": t, "label": v} for k, (t, v) in INDICATORS.items()],
        "countries": sorted(countries, key=lambda x: x["name"]),
    }


def public_read(config: dict[str, Any], limit: int, transport: httpx.BaseTransport | None = None) -> pd.DataFrame:
    codes = [c for c in config.get("indicators") or [] if c in INDICATORS][:10]
    countries = [c for c in config.get("countries") or [] if re.fullmatch(r"[A-Z]{3}", str(c))][:60]
    start, end = int(config.get("start") or 2000), int(config.get("end") or 2025)
    if not codes or not countries or not 1960 <= start <= end <= 2100:
        raise SourceError("Choisissez au moins un pays, un indicateur et une période valide.")
    table: dict[tuple[str, int], dict[str, Any]] = {}
    with _client(None, transport) as c:
        for code in codes:
            data = _get(c, f"{WORLD_BANK}/country/{';'.join(countries)}/indicator/{code}", "La Banque mondiale", {"format": "json", "per_page": 20000, "date": f"{start}:{end}"})
            for r in (data[1] if len(data) > 1 else None) or []:
                if r.get("value") is None:
                    continue
                key = (r["country"]["value"], int(r["date"]))
                table.setdefault(key, {})[code] = r["value"]
    if not table:
        raise SourceError("La Banque mondiale ne publie aucune valeur pour ce choix : élargissez la période ou changez d'indicateur.")
    rows = [[country, year, *[v.get(c) for c in codes]] for (country, year), v in sorted(table.items())]
    return to_frame(["Pays", "Année", *[INDICATORS[c][1] for c in codes]], rows[:limit])


# ------------------------------------------------------------------------ Slack
def check_slack_url(url: str) -> str:
    parts = urlsplit(url.strip())
    if parts.scheme != "https" or parts.netloc != "hooks.slack.com" or not re.fullmatch(r"/(services|workflows|triggers)/[A-Za-z0-9/_-]{10,300}", parts.path):
        raise SourceError("Collez l'adresse « Incoming Webhook » fournie par Slack (https://hooks.slack.com/services/…).")
    return f"https://hooks.slack.com{parts.path}"


def send_slack(url: str, text: str, transport: httpx.BaseTransport | None = None) -> None:
    safe = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")[:3500]
    with _client(None, transport) as c:
        try:
            r = c.post(check_slack_url(url), json={"text": safe})
        except httpx.HTTPError as exc:
            raise SourceError("Slack ne répond pas pour le moment.") from exc
    if r.status_code != 200:
        raise SourceError("Slack a refusé le message : l'adresse du webhook n'est peut-être plus active.")
