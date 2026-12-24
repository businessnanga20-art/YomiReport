# ruff: noqa: E501
"""Sources externes et tâches programmées."""

import json
import socket
import ssl

import httpx
import pandas as pd
import pytest

from app.jobs import alert_job, automation_job, notify, sheet_job, source_job
from app.jobs.context import JobContext, JobError
from app.sources import SourceError, databases, web
from app.sources.base import fingerprint, open_public_socket, to_frame

ORG = "11111111-1111-1111-1111-111111111111"
OTHER = "99999999-9999-9999-9999-999999999999"
P = "22222222-2222-2222-2222-222222222222"
D = "33333333-3333-3333-3333-333333333333"
A = "44444444-4444-4444-4444-444444444444"
C = "55555555-5555-5555-5555-555555555555"
R = "66666666-6666-6666-6666-666666666666"


def json_transport(handler):
    return httpx.MockTransport(lambda r: httpx.Response(200, json=handler(r)))


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.2", "169.254.169.254", "100.64.0.1", "::1", "::ffff:10.0.0.1", "0.0.0.0", "fd00::1"])
def test_private_addresses_are_refused(monkeypatch, ip):
    family = socket.AF_INET6 if ":" in ip else socket.AF_INET
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(socket.AF_INET, 1, 6, "", ("93.184.216.34", 5432)), (family, 1, 6, "", (ip, 5432))])
    monkeypatch.setattr(socket, "socket", lambda *a, **k: pytest.fail("aucune connexion ne doit être ouverte"))
    with pytest.raises(SourceError, match="adresse publique"):
        open_public_socket("base.exemple.com", 5432)


def test_host_must_be_a_name():
    for host in ("", "a b", "http://x.fr", "x/../y", "@x"):
        with pytest.raises(SourceError):
            open_public_socket(host, 5432)


def test_identifiers_are_quoted():
    assert databases.select_sql("postgresql", "public", 'a"; drop table b;--', 5) == 'SELECT * FROM "public"."a""; drop table b;--" LIMIT 5'
    assert databases.quote("mysql", "a`b") == "`a``b`" and databases.quote("sqlserver", "a]b") == "[a]]b]"
    assert databases.select_sql("sqlserver", "dbo", "t", 3).startswith("SELECT TOP 3 ")


def test_tls_is_strict_by_default():
    assert databases._tls({}).verify_mode == ssl.CERT_REQUIRED
    assert databases._tls({"allow_self_signed": True}).verify_mode == ssl.CERT_NONE


def test_write_only_reserved_tables():
    for table in ("clients", "yomireport_", "yomireport_a;b", "YOMIREPORT_A", "public.yomireport_a"):
        with pytest.raises(SourceError, match="doit commencer"):
            databases.write_table("postgresql", {}, "", table, pd.DataFrame({"a": [1]}))
    names = databases.column_names("postgresql", ["Taux %", "é" * 60, "é" * 60, "a", "A"])
    assert len({n.lower() for n in names}) == 5 and all(len(n.encode()) <= 63 for n in names) and "%" not in "".join(names)


def test_frame_and_fingerprint():
    a = to_frame(["x", "x", ""], [[1, None, {"k": 1}], [2, "b", ["u", "v"]]])
    assert list(a.columns) == ["x", "x (2)", "Colonne 3"] and a["Colonne 3"].tolist() == ['{"k": 1}', "u, v"]
    assert fingerprint(a) == fingerprint(a.iloc[::-1]) != fingerprint(a.assign(x=[1, 3]))


def test_airtable_reads_every_page_and_empty_fields():
    def handler(r):
        assert r.url.host == "api.airtable.com" and r.headers["authorization"] == "Bearer jeton"
        if r.url.path.endswith("/tables"):
            return {"tables": [{"id": "tbl1", "name": "T", "fields": [{"name": "Nom"}, {"name": "Vide"}]}]}
        if "offset" in r.url.params:
            return {"records": [{"fields": {"Nom": "B"}}]}
        return {"records": [{"fields": {"Nom": "A"}}], "offset": "suite"}

    df = web.airtable_read("jeton", "app1", "tbl1", 100, json_transport(handler))
    assert df["Nom"].tolist() == ["A", "B"] and "Vide" in df


def test_hubspot_custom_properties_first():
    def handler(r):
        assert r.url.host == "api.hubapi.com"
        if "/properties/" in r.url.path:
            return {"results": [{"name": "email", "label": "E-mail", "hubspotDefined": True}, {"name": "zone", "label": "Zone"}, {"name": "hs_x", "label": "X"}]}
        return {"results": [{"id": "1", "properties": {"email": "a@b.fr", "zone": "Nord"}}]}

    assert list(web.hubspot_read("j", "contacts", 10, json_transport(handler)).columns) == ["Identifiant HubSpot", "Zone", "E-mail"]


def test_public_data_joins_indicators():
    def handler(r):
        v = 5 if "SP.POP.TOTL" in r.url.path else None
        return [{}, [{"country": {"value": "Guinée"}, "date": "2020", "value": v}, {"country": {"value": "Guinée"}, "date": "2021", "value": 7}]]

    df = web.public_read({"indicators": ["SP.POP.TOTL", "NY.GDP.PCAP.CD", "INCONNU"], "countries": ["GIN", "../x"], "start": 2020, "end": 2021}, 100, json_transport(handler))
    assert list(df.columns) == ["Pays", "Année", "Population totale", "PIB par habitant (dollars courants)"] and len(df) == 2
    with pytest.raises(SourceError):
        web.public_read({"indicators": ["INCONNU"], "countries": ["GIN"]}, 10)


def test_slack_only_calls_slack():
    for url in ("https://exemple.com/services/T/B/x1234567", "http://hooks.slack.com/services/T/B/x1234567", "https://hooks.slack.com@evil.fr/services/abcdefghijk", "https://hooks.slack.com:8080/services/abcdefghijk"):
        with pytest.raises(SourceError):
            web.check_slack_url(url)
    seen = []

    def handler(r):
        seen.append(json.loads(r.content)["text"])
        return httpx.Response(200, text="ok")

    web.send_slack("https://hooks.slack.com/services/T000/B000/abcdef", "<!channel> A & B", httpx.MockTransport(handler))
    assert seen == ["&lt;!channel&gt; A &amp; B"]


class Supa:
    """Base en mémoire : seuls les filtres d'égalité sont appliqués."""

    def __init__(self, **tables):
        self.t = {k: list(v) for k, v in tables.items()}

    def select(self, table, params):
        eq = {k: v[3:] for k, v in params.items() if isinstance(v, str) and v.startswith("eq.")}
        return [r for r in self.t.get(table, []) if all(str(r.get(k)) == v for k, v in eq.items())]

    def select_one(self, table, params):
        return next(iter(self.select(table, params)), None)

    def insert(self, table, rows, returning=True):
        rows = rows if isinstance(rows, list) else [rows]
        rows = [{"id": f"{table}-{len(self.t.get(table, [])) + i}", **r} for i, r in enumerate(rows)]
        self.t.setdefault(table, []).extend(rows)
        return rows

    def update(self, table, match, values):
        for r in self.t.get(table, []):
            if all(str(r.get(k)) == str(v) for k, v in match.items()):
                r.update(values)
        return []


def make(steps, monkeypatch, **extra):
    scope = {"organization_id": ORG, "project_id": P}
    df = pd.DataFrame({"Ville": [" Conakry ", "Labé"], "Montant": [1.0, 2.0]})
    supa = Supa(
        automations=[{**scope, "id": A, "name": "Suivi", "steps": steps, "created_by": "u1"}],
        automation_runs=[{**scope, "id": R, "automation_id": A, "status": "en_attente"}],
        projects=[{"id": P, "organization_id": ORG, "visibility": "prive", "created_by": "u1"}],
        memberships=[{"organization_id": ORG, "user_id": u, "role": r} for u, r in (("u1", "analyst"), ("u2", "viewer"), ("u3", "org_admin"), ("u4", "viewer"))],
        project_members=[{**scope, "user_id": "u4"}],
        datasets=[{**scope, "id": D, "name": "Ventes", "source": "connection", "connection_id": C, "current_version_id": "v1", "source_config": {"schema": "public", "table": "ventes"}}],
        dataset_versions=[{"id": "v1", "organization_id": ORG, "storage_path": "x"}],
        connections=[{"id": C, "organization_id": ORG, "kind": "postgresql", "name": "Base", "config": {}, "secret_encrypted": "s"}],
        **extra,
    )
    monkeypatch.setattr(source_job, "decrypt_token", lambda s, o: "secret")
    monkeypatch.setattr(automation_job, "load_version", lambda s, p: df)
    job = {"id": "j", "organization_id": ORG, "created_by": "u1", "payload": {"automation_id": A, "run_id": R}}
    return supa, JobContext(supa=supa, job=job)


def test_automation_runs_steps_in_order_and_notifies_project_audience(monkeypatch):
    sent = []
    monkeypatch.setattr(databases, "write_table", lambda kind, cfg, secret, table, df: sent.append((kind, secret, table)) or len(df))
    supa, ctx = make([{"type": "export", "dataset_id": D, "connection_id": C, "table": "yomireport_ventes"}, {"type": "notify", "message": "Bonjour"}], monkeypatch)
    assert automation_job.run_automation_job(ctx)["status"] == "termine"
    assert sent == [("postgresql", "secret", "yomireport_ventes")]
    # Projet privé : la personne non invitée (u2) n'est pas prévenue.
    assert {n["user_id"] for n in supa.t["notifications"]} == {"u1", "u3", "u4"}
    assert "Bonjour" in supa.t["notifications"][0]["body"] and "2 lignes" in supa.t["notifications"][0]["body"]
    run = supa.t["automation_runs"][0]
    assert run["status"] == "termine" and [e["ok"] for e in run["log"]] == [True, True] and run["finished_at"]


def test_automation_stops_on_error_and_warns_owner(monkeypatch):
    supa, ctx = make([{"type": "indicators"}, {"type": "refresh", "dataset_id": D}, {"type": "notify"}], monkeypatch)

    def refuse(*a, **k):
        raise SourceError("La base ne répond pas.")

    monkeypatch.setattr(source_job, "load_source", refuse)
    assert automation_job.run_automation_job(ctx)["status"] == "partiel"
    assert [e["ok"] for e in supa.t["automation_runs"][0]["log"]] == [True, False, None]
    assert [n["user_id"] for n in supa.t["notifications"]] == ["u1"]
    assert supa.t["datasets"][0]["sheet_error"] == "La base ne répond pas."


@pytest.mark.parametrize("table", ["datasets", "recipes", "reports"])
def test_automation_never_leaves_its_project(monkeypatch, table):
    steps = {
        "datasets": {"type": "export", "dataset_id": OTHER, "connection_id": C, "table": "yomireport_a"},
        "recipes": {"type": "recipe", "dataset_id": D, "recipe_id": OTHER},
        "reports": {"type": "report", "report_id": OTHER},
    }
    supa, ctx = make([steps[table]], monkeypatch)
    supa.t.setdefault(table, []).append({"id": OTHER, "organization_id": ORG, "project_id": OTHER, "name": "x", "current_version_id": "v1", "steps": []})
    res = automation_job.run_automation_job(ctx)
    assert res["status"] == "echoue" and "n'existe plus" in res["error"]


def test_automation_rejects_unknown_steps(monkeypatch):
    supa, ctx = make([{"type": "sql", "query": "drop table x"}], monkeypatch)
    assert automation_job.run_automation_job(ctx)["status"] == "echoue"


def test_recipe_step_skips_when_nothing_changes(monkeypatch):
    recipe = {"id": R, "organization_id": ORG, "project_id": P, "name": "Espaces", "steps": [{"op": "trim", "params": {"columns": ["Montant"]}}]}
    monkeypatch.setattr("app.jobs.transform_job.run_transform_job", lambda c: pytest.fail("aucune version à créer"))
    supa, ctx = make([{"type": "recipe", "dataset_id": D, "recipe_id": R}], monkeypatch, recipes=[recipe])
    assert automation_job.run_automation_job(ctx)["status"] == "termine"


def test_source_job_detects_changes_and_limits(monkeypatch):
    supa, ctx = make([], monkeypatch)
    data = {"df": pd.DataFrame({"a": [1, 2]})}
    monkeypatch.setattr(source_job, "load_source", lambda *a: data["df"])
    made = []

    def create_version(c, dataset, df, **k):
        made.append(df)
        return {"id": f"n{len(made)}", "created_at": "2026-12-25"}

    monkeypatch.setattr(sheet_job, "create_version", create_version)
    monkeypatch.setattr(sheet_job, "queue_alert_check", lambda *a: None)
    ctx.job["payload"] = {"dataset_id": D, "max_rows": 2}
    assert source_job.run_source_job(ctx)["rows"] == 2
    data["df"] = data["df"].iloc[::-1]
    assert source_job.run_source_job(ctx)["unchanged"] and len(made) == 1
    data["df"] = pd.DataFrame({"a": [1, 2, 3]})
    with pytest.raises(JobError, match="limite"):
        source_job.run_source_job(ctx)


def test_context_and_agent_are_scoped_and_masked():
    from app.ai.assistant import MissionInput, guidance, load_ai_context

    entry = {"organization_id": ORG, "kind": "regle", "title": "CA", "body": "Hors taxes. Contact : awa@exemple.com"}
    supa = Supa(
        context_entries=[{**entry, "project_id": None}, {**entry, "project_id": OTHER, "title": "Secret"}, {**entry, "organization_id": OTHER, "project_id": None, "title": "Autre"}],
        agents=[
            {"id": A, "organization_id": ORG, "name": "Finance", "instructions": "Sois bref.", "checks": ["Montants négatifs"], "depth": "concise", "focus": "chiffres", "business_context": "Exercice clos en juin. Appeler awa@exemple.com"},
            {"id": C, "organization_id": ORG, "name": "Qualité", "instructions": "Cherche les doublons.", "depth": "detaillee"},
            {"id": D, "organization_id": OTHER, "name": "Voisin", "instructions": "x"},
        ],
    )
    supa.t["context_entries"].append({**entry, "project_id": None, "agent_id": C, "title": "Note qualité"})
    context, agents = load_ai_context(supa, ORG, P, [A])
    assert [c["title"] for c in context] == ["CA"]
    assert load_ai_context(supa, OTHER, P, [A])[1] == []
    context, agents = load_ai_context(supa, ORG, P, [A, C, D, A])
    assert [a["name"] for a in agents] == ["Finance", "Qualité"] and context[0]["title"] == "Note qualité"
    text = "\n".join(guidance(MissionInput(question="?", columns=[], path=None, organization_id=ORG, business_context=context, agent=agents[0], specialists=agents[1:])))
    assert "Sois bref." in text and "Montants négatifs" in text and "awa@exemple.com" not in text
    assert "Exercice clos en juin" in text and "Cherche les doublons" in text
    assert "concise" in text and "détaillée" not in text, "seul l'agent principal fixe la présentation"


def test_alert_notification_uses_audience(monkeypatch):
    supa, ctx = make([], monkeypatch)
    assert notify.notify(ctx, P, "alerte", "t", "b", "/x", only="u2") == 0
    assert notify.notify(ctx, OTHER, "alerte", "t", "b", "/x") == 0
    assert alert_job.notify is notify.notify
