# ruff: noqa: E501
"""Découvertes, alertes, Google Sheets et présentation PowerPoint."""

import datetime as dt
import io
from types import SimpleNamespace

import httpx
import numpy as np
import pandas as pd
import pyarrow.parquet as pq
import pytest
from pptx import Presentation
from pydantic import ValidationError

from app.alerts import AlertRule, evaluate_alert
from app.analysis.plan import PlanError
from app.analysis.series import compute_series
from app.datastore import frame_to_table
from app.insights import discover
from app.jobs import alert_job, sheet_job
from app.jobs.context import JobError
from app.reports import ReportInputs, build_document, build_presentation
from app.sheets import SheetError, fetch_sheet

ORG = "11111111-1111-4111-8111-111111111111"
TODAY = dt.date(2026, 12, 24)
SHEET = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
SUM = {"title": "Ventes", "measures": [{"id": "v", "agg": "sum", "column": "Montant"}]}


def save(df, tmp_path, name="d.parquet"):
    p = tmp_path / name
    pq.write_table(frame_to_table(df), str(p))
    return p


def monthly(values, start=(2026, 1)):
    """Une ligne par mois (None = aucun enregistrement ce mois-là)."""
    rows = []
    for i, v in enumerate(values):
        y, m = start[0] + (start[1] - 1 + i) // 12, (start[1] - 1 + i) % 12 + 1
        if v is not None:
            rows.append({"Date": f"{y}-{m:02d}-15", "Montant": str(v)})
    return pd.DataFrame(rows)


def rule(condition, threshold=None, unit="month"):
    return AlertRule(condition=condition, threshold=threshold, date_column="Date", granularity=unit)


# --------------------------------------------------------------------------- alertes


def test_alert_threshold_replays_history(tmp_path):
    path = save(monthly([100, 40, 100, 30, 100, 100, 100, 100, 100, 100, 20]), tmp_path)
    res = evaluate_alert(SUM, rule("below", 50), path, name="Ventes", unit="GNF", today=TODAY)
    assert res["fired_count"] == 3 and res["state"] == "declenchee"
    assert res["period_key"] == "2026-11" and res["value"] == 20
    assert "en dessous du seuil de 50 GNF" in res["message"]


def test_alert_ignores_current_incomplete_and_future_periods(tmp_path):
    df = monthly([100] * 11 + [1])  # décembre 2026 est en cours
    df = pd.concat([df, pd.DataFrame([{"Date": "2031-01-01", "Montant": "1"}])])
    res = evaluate_alert(SUM, rule("below", 50), save(df, tmp_path), name="Ventes", today=TODAY)
    assert res["state"] == "normale" and res["fired_count"] == 0 and res["period_key"] == "2026-11"


def test_alert_change_and_no_data(tmp_path):
    path = save(monthly([100, 100, 100, 60, 100, 100, 100, 100, 100, 100]), tmp_path)
    down = evaluate_alert(SUM, rule("change_down", 30), path, name="Ventes", today=TODAY)
    assert [s["label"] for s in down["series"] if s["fired"]] == ["avr. 2026"]
    # Novembre est vide : seule la règle « aucune donnée » se déclenche.
    assert down["period_key"] == "2026-10"
    empty = evaluate_alert(SUM, rule("no_data"), path, name="Ventes", today=TODAY)
    assert empty["state"] == "declenchee" and empty["value"] is None and "aucune donnée reçue" in empty["message"]


def test_alert_percent_threshold_uses_displayed_unit(tmp_path):
    df = pd.DataFrame({"Statut": ["Payé"] * 7 + ["Dû"] * 3})
    plan = {"measures": [{"id": "t", "agg": "share", "where": [{"column": "Statut", "op": "eq", "value": "Payé"}]}]}
    r = AlertRule(condition="below", threshold=80)
    res = evaluate_alert(plan, r, save(df, tmp_path), name="Taux", fmt="pourcentage", today=TODAY)
    assert res["state"] == "declenchee" and res["value"] == pytest.approx(70) and "70 %" in res["message"]


def test_alert_rejects_invalid_rules(tmp_path):
    for bad in ({"condition": "above"}, {"condition": "no_data"}, {"condition": "change_up", "threshold": -1, "date_column": "Date", "granularity": "month"}, {"condition": "above", "threshold": 1, "date_column": "Date"}):
        with pytest.raises(ValidationError):
            AlertRule(**bad)
    path = save(monthly([1, 2]), tmp_path)
    with pytest.raises(PlanError):
        evaluate_alert({**SUM, "dimensions": [{"column": "Date"}]}, rule("above", 1), path, name="x", today=TODAY)
    with pytest.raises(PlanError):
        evaluate_alert(SUM, AlertRule(condition="no_data", date_column="Autre", granularity="month"), path, name="x", today=TODAY)


@pytest.mark.parametrize("unit", ["day", "week", "month", "quarter"])
def test_series_labels_match_every_granularity(tmp_path, unit):
    df = pd.DataFrame({"Date": pd.date_range("2025-10-01", "2026-12-20").strftime("%Y-%m-%d"), "Montant": "1"})
    points, _ = compute_series(SUM, save(df, tmp_path), "Date", unit, today=TODAY)
    assert len(points) >= 4 and points[-1].range.end < TODAY
    inside = [p for p in points if p.range.end <= dt.date(2026, 12, 20) and p.range.start >= dt.date(2025, 10, 1)]
    assert inside and all(p.value == (p.range.end - p.range.start).days + 1 for p in inside)


class Supa:
    def __init__(self, **tables):
        self.t = {k: list(v) for k, v in tables.items()}

    def select(self, table, params):
        def ok(r):
            for k, v in params.items():
                if k in ("select", "order", "limit"):
                    continue
                op, want = v.split(".", 1)
                got = r.get(k)
                got = str(got).lower() if isinstance(got, bool) else str(got)
                if (op == "gte" and got < want) or (op in ("eq", "is") and got != want):
                    return False
            return True

        return [r for r in self.t.get(table, []) if ok(r)]

    def select_one(self, table, params):
        return next(iter(self.select(table, params)), None)

    def insert(self, table, rows, returning=True):
        rows = rows if isinstance(rows, list) else [rows]
        self.t.setdefault(table, []).extend(rows)
        return rows

    def update(self, table, match, values):
        for r in self.t.get(table, []):
            if all(r.get(k) == v for k, v in match.items()):
                r.update(values)


def context(supa, payload):
    queued = []
    return SimpleNamespace(
        supa=supa, payload=payload, organization_id=ORG, job={"id": "j", "created_by": "u"}, queued=queued,
        progress=lambda *a, **k: None, enqueue=lambda t, p: queued.append((t, p)) or "job",
    )


def test_alert_job_records_each_period_once(tmp_path, monkeypatch):
    path = save(monthly([100] * 5 + [10]), tmp_path)
    monkeypatch.setattr(alert_job, "ensure_local", lambda s, p: path)
    base = {"organization_id": ORG, "project_id": "p"}
    alert = {**base, "id": "a", "indicator_id": "i", "condition": "below", "threshold": 50, "date_column": "Date", "granularity": "month", "active": True, "state": "en_attente", "last_period": None}
    broken = {**alert, "id": "b", "date_column": "Disparue"}
    supa = Supa(
        datasets=[{**base, "id": "d", "current_version_id": "v"}],
        dataset_versions=[{"id": "v", "organization_id": ORG, "storage_path": "x"}],
        alerts=[alert, broken, {**alert, "id": "off", "active": False}],
        indicators=[{**base, "id": "i", "name": "Ventes", "definition": {"plan": SUM, "dataset_id": "d"}}],
    )
    ctx = context(supa, {"dataset_id": "d"})
    assert alert_job.run_alert_job(ctx) == {"checked": 2, "fired": 1}
    assert alert_job.run_alert_job(ctx)["fired"] == 0
    assert len(supa.t["alert_events"]) == 1 and alert["state"] == "declenchee"
    assert broken["state"] == "erreur" and "Disparue" in broken["last_message"]


# --------------------------------------------------------------------------- Google Sheets


def sheet_transport(handler):
    return httpx.MockTransport(handler)


def test_sheet_follows_only_google_redirects():
    def ok(req):
        if req.url.host == "docs.google.com":
            assert req.url.params["gid"] == "42"
            return httpx.Response(307, headers={"location": "https://doc-0s-sheets.googleusercontent.com/export/x"})
        return httpx.Response(200, content=b"a,b\n1,2\n", headers={"content-type": "text/csv", "content-disposition": "attachment; filename=\"x.csv\"; filename*=UTF-8''Ventes%20-%20Feuille%201.csv"})

    assert fetch_sheet(SHEET, "42", transport=sheet_transport(ok)) == (b"a,b\n1,2\n", "Ventes - Feuille 1")
    for target in ("http://169.254.169.254/latest", "https://accounts.google.com/login", "https://evil.example/googleusercontent.com", "http://x.googleusercontent.com/"):
        seen = []

        def bad(req, target=target, seen=seen):
            seen.append(req.url.host)
            return httpx.Response(302, headers={"location": target})

        with pytest.raises(SheetError, match="Partager"):
            fetch_sheet(SHEET, transport=sheet_transport(bad))
        assert seen == ["docs.google.com"]


def test_sheet_refuses_bad_ids_and_html():
    for sid, gid in (("../../etc", None), (SHEET + "/x", None), (SHEET, "1&x=2")):
        with pytest.raises(SheetError):
            fetch_sheet(sid, gid)
    html = sheet_transport(lambda r: httpx.Response(200, text="<html>", headers={"content-type": "text/html"}))
    with pytest.raises(SheetError):
        fetch_sheet(SHEET, transport=html)


@pytest.fixture
def sheet_env(monkeypatch):
    ds = {"id": "d", "organization_id": ORG, "project_id": "p", "source": "google_sheets", "sheet_id": SHEET, "status": "import_en_cours"}
    supa = Supa(datasets=[ds], dataset_versions=[], transform_steps=[])
    env = SimpleNamespace(ds=ds, supa=supa, data=b"Ville,Montant\n conakry ,10\nLabe,20\n", frames=[])

    def create_version(ctx, dataset, df, *, note, parent_version_id=None, progress=(0, 0)):
        env.frames.append(df)
        v = {"id": f"v{len(env.frames)}", "organization_id": ORG, "created_at": f"2026-12-{len(env.frames):02d}T00:00:00", "note": note}
        supa.t["dataset_versions"].append(v)
        ds.update(current_version_id=v["id"], row_count=len(df), status="pret")
        return v

    monkeypatch.setattr(sheet_job, "create_version", create_version)
    monkeypatch.setattr(sheet_job, "fetch_sheet", lambda s, g=None: (env.data, None))
    env.ctx = context(supa, {"dataset_id": "d"})
    return env


def test_sheet_job_replays_corrections_only_when_changed(sheet_env):
    e = sheet_env
    assert sheet_job.run_sheet_job(e.ctx)["version_id"] == "v1"
    assert sheet_job.run_sheet_job(e.ctx)["unchanged"] and len(e.frames) == 1

    def step(op, params, day, undone=False):
        return {"organization_id": ORG, "dataset_id": "d", "operation": op, "params": params, "applied_at": f"2026-12-{day:02d}T10:00:00", "undone": undone, "id": str(day)}

    e.supa.t["transform_steps"] += [
        step("rename_columns", {"mapping": {"Ville": "Commune"}, "_description": "x"}, 1),
        step("rename_columns", {"mapping": {"Montant": "Annulé"}}, 1, undone=True),
    ]
    e.data += b"Boke,30\n"
    res = sheet_job.run_sheet_job(e.ctx)
    assert res["version_id"] == "v3" and res["rows"] == 3 and res["corrections"]["applied"] == 1
    assert list(e.frames[-1].columns) == ["Commune", "Montant"] and e.ds["sheet_base_version_id"] == "v2"
    assert e.ctx.queued[-1][0] == "audit"
    # Troisième lecture : la correction rejouée l'est une seule fois.
    e.supa.t["transform_steps"][-1] |= {"applied_at": "2026-12-03T10:00:00", "undone": False}
    e.data += b"Kindia,40\n"
    assert sheet_job.run_sheet_job(e.ctx)["corrections"]["applied"] == 1


def test_sheet_job_reports_errors_and_limits(sheet_env, monkeypatch):
    e = sheet_env
    e.ctx.payload["max_rows"] = 1
    with pytest.raises(JobError, match="limite de votre formule"):
        sheet_job.run_sheet_job(e.ctx)
    assert e.ds["status"] == "erreur" and e.ds["sheet_error"]
    e.ctx.payload["max_rows"] = None
    sheet_job.run_sheet_job(e.ctx)
    assert e.ds["sheet_error"] is None and e.ds["status"] == "pret"

    def refuse(s, g=None):
        raise SheetError("Feuille non partagée.")

    monkeypatch.setattr(sheet_job, "fetch_sheet", refuse)
    with pytest.raises(JobError):
        sheet_job.run_sheet_job(e.ctx)
    # Les données déjà importées restent utilisables.
    assert e.ds["status"] == "pret" and e.ds["sheet_error"] == "Feuille non partagée."


# --------------------------------------------------------------------------- découvertes


def col(name, typ, role, sensitive=False):
    return {"name": name, "detected_type": typ, "semantic_role": role, "is_sensitive": sensitive}


COLS = [col("Date", "date", "date"), col("Région", "texte", "region"), col("Client", "texte", "client"), col("Montant", "decimal", "montant"), col("Quantité", "entier", "quantite")]


def sales(seed=1, growth=8.0, n=1800):
    g = np.random.default_rng(seed)
    day = np.sort(g.integers(0, 700, n))
    region = g.choice(["Conakry", "Kindia", "Labé", "Boké", "Mamou", "Faranah"], n, p=[0.6, 0.25, 0.05, 0.04, 0.03, 0.03])
    qty = g.integers(1, 40, n)
    amount = qty * (20 + growth * day / 100) * g.uniform(0.9, 1.1, n)
    return pd.DataFrame(
        {"Date": [(dt.date(2025, 1, 1) + dt.timedelta(days=int(d))).isoformat() for d in day], "Région": region, "Client": [f"Client {i % 50}" for i in range(n)], "Montant": amount.round(2).astype(str), "Quantité": qty.astype(str)}
    )


def test_discover_finds_planted_patterns(tmp_path):
    res = discover(save(sales(), tmp_path), COLS, today=TODAY)
    kinds = {i["kind"]: i for i in reversed(res["insights"])}
    assert {"tendance", "concentration", "lien", "prevision"} <= kinds.keys()
    assert "progresse" in kinds["tendance"]["title"] and "Conakry" in kinds["concentration"]["text"]
    assert res["excluded"] == ["Client"]
    assert "Client " not in str(res["insights"])
    for i in res["insights"]:
        assert i["result"]["rows"] and i["plan"]["measures"]


def test_discover_stays_silent_on_noise(tmp_path):
    """Données sans aucun signal : presque aucune fausse découverte sur 20 tirages."""
    false = 0
    for seed in range(20):
        g = np.random.default_rng(seed)
        n = 400
        df = pd.DataFrame(
            {"Date": [(dt.date(2025, 1, 1) + dt.timedelta(days=int(d))).isoformat() for d in g.integers(0, 700, n)], "Région": g.choice(list("ABCDEF"), n), "Client": "x", "Montant": g.normal(100, 15, n).round(2).astype(str), "Quantité": g.integers(1, 40, n).astype(str)}
        )
        res = discover(save(df, tmp_path, f"{seed}.parquet"), COLS, today=TODAY)
        false += sum(i["kind"] in ("tendance", "lien", "ecart", "concentration") for i in res["insights"])
    assert false <= 2


def test_discover_small_file_and_missing_dates(tmp_path):
    small = discover(save(sales(n=20), tmp_path), COLS, today=TODAY)
    assert small["insights"] == [] and "30 lignes" in small["note"]
    df = sales().drop(columns=["Date"])
    assert all(i["kind"] not in ("tendance", "prevision") for i in discover(save(df, tmp_path, "x.parquet"), COLS, today=TODAY)["insights"])


def test_forecast_interval_contains_future_values(tmp_path):
    """Fourchette à 80 % : contrôlée sur des séries dont la suite est connue."""
    hits = total = 0
    for seed in range(40):
        g = np.random.default_rng(seed)
        full = 1000 + 30 * np.arange(21) + g.normal(0, 60, 21)
        path = save(monthly([round(float(v), 2) for v in full[:20] for _ in (0,)], start=(2025, 1)), tmp_path, f"f{seed}.parquet")
        # Assez de lignes pour l'analyse : chaque mois est découpé en 3 montants.
        df = pd.DataFrame([{"Date": f"{2025 + i // 12}-{i % 12 + 1:02d}-{d}", "Montant": str(v / 3)} for i, v in enumerate(full[:20]) for d in ("05", "15", "28")])
        df = pd.concat([df, pd.DataFrame([{"Date": "2026-08-31", "Montant": "0"}])])
        path = save(df, tmp_path, f"f{seed}.parquet")
        res = discover(path, COLS, today=dt.date(2026, 9, 10))
        for i in res["insights"]:
            if i["kind"] == "prevision" and "Montant" in i["title"]:
                row = next(r for r in i["result"]["rows"] if r["d0"] == "sept. 2026")
                total += 1
                hits += row["bas"] <= full[20] <= row["haut"]
    assert total >= 35 and 0.65 <= hits / total <= 0.95


# --------------------------------------------------------------------------- PowerPoint


def test_presentation_native_charts_notes_and_masking(tmp_path):
    path = save(sales(), tmp_path)
    plan = {"measures": [{"id": "v", "agg": "sum", "column": "Montant", "label": "Montant"}]}

    def item(i, dim, chart):
        return {"id": i, "title": f"Analyse {i}", "chart": chart, "plan": {**plan, "dimensions": [dim]}}

    dims = [("a", {"column": "Région"}, "horizontal_bar"), ("b", {"column": "Date", "bucket": "month"}, "line"), ("c", {"column": "Région"}, "donut"), ("d", {"column": "Client"}, "table"), ("e", {"column": "Client"}, "bar")]
    doc = build_document(
        ReportInputs(
            kind="presentation", title="Bilan\x0b des ventes", organization={"name": "ONG Test"}, dataset={"id": "d", "name": "Ventes"}, path=path,
            columns=[{**c, "position": n, "profile": {}} for n, c in enumerate(COLS)],
            indicators=[{"id": "i", "name": "Chiffre d'affaires", "definition": {"plan": plan}, "format": "monnaie", "unit": "GNF"}],
            items=[item(*d) for d in dims], today=TODAY,
        )
    )
    prs = Presentation(io.BytesIO(build_presentation(doc)))
    slides = list(prs.slides)
    assert all(s.shapes.title is not None and s.shapes.title.text_frame.text.strip() for s in slides)
    assert sum(sh.has_chart for s in slides for sh in s.shapes) == 4
    assert sum(sh.has_table for s in slides for sh in s.shapes) == 1
    text = " ".join(sh.text_frame.text for s in slides for sh in s.shapes if sh.has_text_frame)
    cells = " ".join(c.text for s in slides for sh in s.shapes if sh.has_table for r in sh.table.rows for c in r.cells)
    cats = " ".join(str(c) for s in slides for sh in s.shapes if sh.has_chart for c in sh.chart.plots[0].categories)
    assert "Client 1" not in text + cells + cats and "Conakry" in cats
    assert any("Méthode" in s.notes_slide.notes_text_frame.text for s in slides if s.has_notes_slide)
