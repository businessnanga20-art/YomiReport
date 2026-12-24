# ruff: noqa: E501
"""Rapports (section 8) : contenu HTML, classeur Excel, graphiques SVG, commentaires, confidentialité."""

import datetime as dt
import io
import json
import re
import xml.etree.ElementTree as ET

import openpyxl
import pandas as pd
import pyarrow.parquet as pq
import pytest

from app.datastore import frame_to_table
from app.reports import (
    ReportError,
    ReportInputs,
    ai_context,
    auto_commentary,
    build_document,
    build_workbook,
    draft_commentary,
    render_html,
)
from app.reports import commentary as commentary_module
from app.reports.excel import sheet_name
from app.reports.svg import (
    bar_chart,
    chart_for_result,
    donut_chart,
    gauge_chart,
    line_chart,
    nice_ticks,
)

ROWS = [
    # Date, Région, Client, Téléphone, Montant, Statut
    ("2026-09-03", "Conakry", "Mamadou Diallo", "+224 622 11 22 33", "1000", "Payé"),
    ("2026-09-15", "Kindia", "Aïssatou Barry", "+224 655 44 55 66", "2500", "Payé"),
    ("2026-10-02", "Conakry", "Mamadou Diallo", "+224 622 11 22 33", "3000", "Payé"),
    ("2026-10-10", "Labé", "Fatoumata Camara", "+224 664 77 88 99", "1500", "En retard"),
    ("2026-10-20", "Kindia", "Ibrahima Sow", "+224 620 00 11 22", "4000", "Payé"),
    ("2026-10-28", "Conakry", "Aïssatou Barry", "+224 655 44 55 66", "500", "Payé"),
]
COLUMNS = [
    {"name": "Date", "position": 0, "detected_type": "date", "semantic_role": "date", "is_sensitive": False, "profile": {"missing_rate": 0, "distinct_count": 6}},
    {"name": "Région", "position": 1, "detected_type": "texte", "semantic_role": "region", "is_sensitive": False, "profile": {"missing_rate": 0, "distinct_count": 3}},
    {"name": "Client", "position": 2, "detected_type": "texte", "semantic_role": "client", "is_sensitive": True, "profile": {"missing_rate": 0, "distinct_count": 4}},
    {"name": "Téléphone", "position": 3, "detected_type": "texte", "semantic_role": "telephone", "is_sensitive": True, "profile": {"missing_rate": 0.1}},
    {"name": "Montant", "position": 4, "detected_type": "decimal", "semantic_role": "montant", "is_sensitive": False, "profile": {"missing_rate": 0}},
    {"name": "Statut", "position": 5, "detected_type": "texte", "semantic_role": "statut", "is_sensitive": False, "profile": {"missing_rate": 0}},
]
PERIOD = {"column": "Date", "start": "2026-10-01", "end": "2026-10-31"}


@pytest.fixture
def path(tmp_path):
    df = pd.DataFrame(ROWS, columns=["Date", "Région", "Client", "Téléphone", "Montant", "Statut"])
    p = tmp_path / "ventes.parquet"
    pq.write_table(frame_to_table(df), p)
    return p


def indicators():
    return [
        {"id": "ca", "name": "Chiffre d'affaires", "definition": {"plan": {"measures": [{"id": "ca", "agg": "sum", "column": "Montant"}]}}, "format": "monnaie", "unit": "GNF", "target": 10000, "thresholds": {}},
        {"id": "nb", "name": "Nombre de ventes", "definition": {"measures": [{"id": "n", "agg": "count"}]}, "format": "nombre", "unit": None, "target": None, "thresholds": None},
        {"id": "retard", "name": "Part des ventes en retard", "definition": {"plan": {"measures": [{"id": "p", "agg": "share", "where": [{"column": "Statut", "op": "eq", "value": "En retard"}]}]}}, "format": "pourcentage", "unit": None, "target": None, "thresholds": {"direction": "lower_is_better", "green": 5, "orange": 15}},
        {"id": "region", "name": "CA par région", "definition": {"plan": {"measures": [{"id": "ca", "label": "Chiffre d'affaires", "agg": "sum", "column": "Montant"}], "dimensions": [{"column": "Région"}], "sort": [{"by": "ca"}]}}, "format": "monnaie"},
    ]


def items():
    return [
        {"id": "a1", "title": "Top clients", "dataset_id": "ds1", "plan": {"measures": [{"id": "ca", "agg": "sum", "column": "Montant"}], "dimensions": [{"column": "Client"}], "sort": [{"by": "ca"}]}, "chart": "bar", "note": "Les clients fidèles portent l'activité."},
        {"id": "a2", "title": "Évolution mensuelle", "dataset_id": "ds1", "plan": {"measures": [{"id": "ca", "agg": "sum", "column": "Montant"}], "dimensions": [{"column": "Date", "bucket": "month"}]}, "chart": "line"},
        {"id": "a3", "title": "Analyse cassée", "dataset_id": "ds1", "plan": {"measures": [{"id": "x", "agg": "sum", "column": "Inconnue"}]}},
    ]


def audit_parts():
    audit = {"status": "termine", "quality_score": 82.5, "dimension_scores": {"completude": 95, "validite": 80, "unicite": 100, "coherence": 70, "exactitude": 90, "conformite": 100}, "summary": {}, "finished_at": "2026-11-02T10:00:00+00:00"}
    anomalies = [
        {"code": "MAN-01", "family": "manquants", "title": "Téléphones manquants", "severity": "importante", "column_names": ["Téléphone"], "affected_rows": 1, "status": "ouverte", "suggested_steps": []},
        {"code": "INC-01", "family": "incoherences", "title": "Variantes d'écriture", "severity": "mineure", "column_names": ["Région"], "affected_rows": 2, "status": "corrigee", "suggested_steps": []},
        {"code": "DOU-01", "family": "doublons", "title": "Lignes en double", "severity": "bloquante", "column_names": [], "affected_rows": 3, "status": "ouverte", "suggested_steps": [{"op": "drop_duplicates", "params": {}}]},
    ]
    steps = [{"operation": "trim_whitespace", "params": {"columns": ["Région"]}, "rows_affected": 2, "applied_at": "2026-11-01T09:00:00+00:00"}]
    history = [{"version_number": 1, "quality_score": 64, "created_at": "2026-10-30T09:00:00+00:00"}, {"version_number": 2, "quality_score": 82.5, "created_at": "2026-11-01T09:00:00+00:00", "note": "Corrections sûres"}]
    return audit, anomalies, steps, history


def inputs(path, kind="pdf", **kw):
    audit, anomalies, steps, history = audit_parts()
    base = dict(
        kind=kind,
        title="Rapport mensuel des ventes",
        subtitle="Direction commerciale",
        organization={"id": "org", "name": "Boutique Kaloum", "brand_color": "#0d9488", "default_currency": "GNF"},
        dataset={"id": "ds1", "name": "Ventes octobre", "version_number": 2, "row_count": 6, "column_count": 6},
        path=path,
        columns=COLUMNS,
        indicators=indicators(),
        items=items(),
        period=PERIOD,
        audit=audit,
        anomalies=anomalies,
        steps=steps,
        history=history,
        resolve_path=lambda ds: path if ds == "ds1" else None,
        dataset_names={"ds1": "Ventes octobre"},
        today=dt.date(2026, 11, 5),
        now=dt.datetime(2026, 11, 5, 8, 30, tzinfo=dt.UTC),
    )
    base.update(kw)
    return ReportInputs(**base)


# --------------------------------------------------------------------------- SVG


def _parse(svg):
    return ET.fromstring(svg)


def test_nice_ticks_cover_range():
    t = nice_ticks(0, 1234)
    assert t[0] == 0 and t[-1] >= 1234
    assert nice_ticks(-50, 120)[0] <= -50


def test_bar_chart_is_valid_svg_with_escaped_labels():
    svg = bar_chart(["A & B", "<C>"], [("CA", [1000, 2500])], brand="#0D9488", title="Ventes")
    root = _parse(svg)
    assert root.tag.endswith("svg")
    assert "A &amp; B" in svg and "&lt;C&gt;" in svg
    assert svg.count("<rect") >= 2
    assert "#0D9488" in svg
    assert re.search(r"2\s500", svg)  # nombres au format français


def test_horizontal_stacked_line_donut_gauge():
    for svg in (
        bar_chart(["a", "b"], [("x", [1, -2]), ("y", [3, 4])], horizontal=True),
        bar_chart(["a", "b"], [("x", [1, 2]), ("y", [3, 4])], stacked=True),
        line_chart(["janv.", "févr.", "mars"], [("CA", [1, None, 3])], area=True),
        donut_chart(["a", "b", "c"], [0.2, 0.3, 0.5], kind="percent"),
        gauge_chart(82.5, label="Score"),
    ):
        _parse(svg)
    donut = donut_chart([str(i) for i in range(10)], list(range(1, 11)))
    assert "Autres" in donut


def test_empty_inputs_give_no_chart():
    assert bar_chart([], []) == ""
    assert line_chart(["a"], [("x", [None])]) == ""
    assert donut_chart(["a"], [0]) == ""
    assert chart_for_result({"columns": [], "rows": [], "chart": "kpi"}) == ""


def test_chart_for_comparison_result(path):
    from app.analysis import run_plan

    r = run_plan(
        {"measures": [{"id": "ca", "agg": "sum", "column": "Montant"}], "dimensions": [{"column": "Région"}], "period": PERIOD, "comparison": {"type": "previous_period"}},
        path,
        today=dt.date(2026, 11, 5),
    )
    svg = chart_for_result(r, brand="#4338CA")
    assert "Période analysée" in svg
    _parse(svg)


# --------------------------------------------------------------------------- document et HTML


def test_document_contents(path):
    doc = build_document(inputs(path))
    names = {k.name: k for k in doc.kpis}
    ca = names["Chiffre d'affaires"]
    assert ca.value == 9000
    assert ca.previous == 3500  # septembre
    assert re.sub(r"\s", " ", ca.value_text) == "9 000 GNF"
    assert ca.pct_text.startswith("+")
    assert ca.status == "orange"  # 9 000 / 10 000 = 90 %
    assert names["Part des ventes en retard"].value_text == "25 %"
    assert names["Part des ventes en retard"].status == "rouge"
    assert doc.period_label == "du 1 oct. 2026 au 31 oct. 2026"
    titles = [s.title for s in doc.sections]
    assert titles == ["CA par région", "Top clients", "Évolution mensuelle", "Analyse cassée"]
    broken = doc.sections[-1]
    assert broken.error and "Inconnue" in broken.error
    assert doc.warnings
    assert doc.comparisons
    assert doc.brand == "#0D9488"


def test_html_report_sections(path):
    html = re.sub(r"[\u202f\u00a0]", " ", render_html(build_document(inputs(path))))
    for text in (
        "Rapport mensuel des ventes",
        "Boutique Kaloum",
        "Sommaire",
        "L'essentiel",
        "Le contexte et les données",
        "Ce qui n'allait pas, ce qui a été fait",
        "Des lignes en double",
        "Indicateurs clés",
        "Analyses détaillées",
        "Comparaison avec la période précédente",
        "Contrôle des données",
        "Dictionnaire des données",
        "Méthodologie",
        "Les clients fidèles portent l'activité.",
        "9 000 GNF",
        "5 nov. 2026",
        "--brand: #0D9488",
        "<svg",
        "target-counter",
    ):
        assert text.replace("'", "&#39;") in html or text in html, text
    assert "Cette analyse n" in html  # élément en erreur signalé, pas d'échec global


def test_personal_data_masked_in_report(path):
    doc = build_document(inputs(path))
    top = next(s for s in doc.sections if s.title == "Top clients")
    flat = json.dumps(top.rows, ensure_ascii=False)
    assert "Mamadou" not in flat and "M*****" in flat
    assert top.summary is None
    html = render_html(doc)
    assert "Mamadou Diallo" not in html
    assert "622 11 22 33" not in html


def test_audit_html(path):
    doc = build_document(inputs(path, kind="audit", indicators=[], items=[], title=""))
    assert doc.title == "Rapport d'audit de la qualité des données"
    html = render_html(doc)
    for text in ("Score de qualité", "Anomalies par famille et gravité", "Corrections appliquées", "Étapes restantes", "Lignes en double", "Doublons", "Évolution du score"):
        assert text in html, text
    q = doc.quality
    assert q.open_by_severity == {"bloquante": 1, "importante": 1, "mineure": 0}
    assert q.remaining[0]["severity"] == "bloquante"
    assert len(q.corrections) == 1


def test_audit_without_audit_fails(path):
    with pytest.raises(ReportError, match="audit"):
        build_document(inputs(path, kind="audit", audit=None))


def test_empty_report_fails(path):
    with pytest.raises(ReportError, match="aucun indicateur"):
        build_document(inputs(path, indicators=[], items=[]))


def test_regenerate_on_new_period(path):
    doc = build_document(inputs(path, period={"column": "Date", "start": "2026-09-01", "end": "2026-09-30"}))
    ca = next(k for k in doc.kpis if k.name == "Chiffre d'affaires")
    assert ca.value == 3500
    assert "sept." in doc.period_label


def test_regenerate_on_other_structure_fails_clearly(tmp_path, path):
    other = tmp_path / "autre.parquet"
    pq.write_table(frame_to_table(pd.DataFrame({"Colonne": ["1", "2"]})), other)
    with pytest.raises(ReportError, match="même structure"):
        build_document(inputs(other, resolve_path=lambda ds: other, period=None, indicators=[indicators()[0], indicators()[3]]))


def test_saved_commentary_is_used(path):
    doc = build_document(inputs(path, commentary={"summary": "Mois record.", "strengths": "- Ventes en hausse\n- Bon recouvrement", "attention": "", "source": "utilisateur"}))
    assert doc.commentary.summary == "Mois record."
    assert doc.commentary.strengths == ["Ventes en hausse", "Bon recouvrement"]
    html = render_html(doc)
    assert "Mois record." in html and "rédigé par l&#39;équipe" in html


# --------------------------------------------------------------------------- commentaires


def test_auto_commentary_in_french(path):
    doc = build_document(inputs(path))
    c = auto_commentary(doc)
    assert c.source == "automatique"
    assert "Ventes octobre" in c.summary
    assert any("anomalie" in a for a in c.attention)
    assert c.strengths


def test_fallback_without_ai(path, monkeypatch):
    monkeypatch.setattr("app.ai.client.ai_available", lambda: False)
    doc = build_document(inputs(path))
    c = draft_commentary(doc)
    assert c.source == "automatique" and c.summary


def test_ai_prompt_has_no_raw_personal_data(path, monkeypatch):
    captured = {}

    def fake_complete_json(**kw):
        captured.update(kw)
        from app.ai.client import AIResult

        out = commentary_module.CommentaryOut(summary="Activité en hausse.", strengths=["Contact : jean@exemple.com"], attention=["Retards à suivre."])
        return AIResult(out, 10, 10, 0.0, "modele-test")

    monkeypatch.setattr("app.ai.client.ai_available", lambda: True)
    monkeypatch.setattr("app.ai.client.complete_json", fake_complete_json)
    doc = build_document(inputs(path))
    c = draft_commentary(doc, organization_id="org")
    assert c.source == "ia"
    assert captured["feature"] == "rapport"
    prompt = captured["prompt"]
    for raw in ("Mamadou", "Diallo", "Aïssatou", "622 11 22 33", "+224"):
        assert raw not in prompt, raw
    assert "M*****" in prompt  # groupes « clients » masqués
    assert "Chiffre d'affaires" in prompt  # résultats agrégés présents
    assert "jean@exemple.com" not in c.strengths[0]  # sortie nettoyée


def test_ai_context_scrubs_contacts(path):
    doc = build_document(inputs(path))
    doc.sections[0].rows.append(["joe@mail.org", "+224 622 00 00 00"])
    text = json.dumps(ai_context(doc), ensure_ascii=False)
    assert "joe@mail.org" not in text and "622 00 00 00" not in text


# --------------------------------------------------------------------------- Excel


def test_excel_workbook_structure(path):
    doc = build_document(inputs(path, kind="excel"))
    data = pd.DataFrame(ROWS, columns=["Date", "Région", "Client", "Téléphone", "Montant", "Statut"])
    content = build_workbook(doc, data)
    wb = openpyxl.load_workbook(io.BytesIO(content))
    names = wb.sheetnames
    assert names[0] == "Synthèse"
    assert "1. CA par région" in names
    assert "Qualité" in names and "Données propres" in names and "Dictionnaire" in names and "Méthodologie" in names
    summary = wb["Synthèse"]
    assert summary["A1"].value == "Rapport mensuel des ventes"
    values = [c.value for row in summary.iter_rows() for c in row if c.value is not None]
    assert "Chiffre d'affaires" in values and 9000 in values
    region = wb["1. CA par région"]
    assert region["A3"].value == "Région"
    assert region.tables  # tableau mis en forme
    assert region._charts  # graphique Excel natif
    assert wb["Données propres"].max_row == len(ROWS) + 1
    dico = wb["Dictionnaire"]
    assert dico["A1"].value == "Colonne" and dico["F4"].value == "Oui"


def test_sheet_names_are_valid_and_unique():
    used: set[str] = set()
    a = sheet_name("Ventes / région : [2026]?", used)
    b = sheet_name("Ventes / région : [2026]?", used)
    assert len(a) <= 31 and not any(ch in a for ch in "[]:*?/\\")
    assert a != b and len(b) <= 31


# --------------------------------------------------------------------------- PDF (si WeasyPrint est disponible)


def test_pdf_rendering(path):
    try:
        import weasyprint  # noqa: F401
    except (ImportError, OSError):
        pytest.skip("WeasyPrint indisponible sur cette machine (bibliothèques système manquantes).")
    from app.reports import render_pdf

    pdf = render_pdf(build_document(inputs(path)))
    assert pdf.startswith(b"%PDF")


# --------------------------------------------------------------------------- traitement complet (Supabase simulé)

ORG = "11111111-1111-1111-1111-111111111111"
OTHER_ORG = "22222222-2222-2222-2222-222222222222"
PROJECT = "33333333-3333-3333-3333-333333333333"
DATASET = "44444444-4444-4444-4444-444444444444"
VERSION = "55555555-5555-5555-5555-555555555555"
REPORT = "66666666-6666-6666-6666-666666666666"
IND = "77777777-7777-7777-7777-777777777777"


class FakeSupa:
    def __init__(self, tables):
        self.tables = tables
        self.uploads = {}

    def _match(self, row, params):
        for k, v in params.items():
            if k in ("select", "order", "limit"):
                continue
            if v.startswith("eq."):
                if str(row.get(k)) != v[3:]:
                    return False
            elif v.startswith("in.("):
                if str(row.get(k)) not in v[4:-1].split(","):
                    return False
            elif v == "is.false":
                if row.get(k) is not False:
                    return False
        return True

    def select(self, table, params):
        return [dict(r) for r in self.tables.get(table, []) if self._match(r, params)]

    def select_one(self, table, params):
        rows = self.select(table, params)
        return rows[0] if rows else None

    def update(self, table, match, values):
        for r in self.tables.get(table, []):
            if all(str(r.get(k)) == str(v) for k, v in match.items()):
                r.update(values)
        return []

    def insert(self, table, rows, returning=True):
        rows = rows if isinstance(rows, list) else [rows]
        self.tables.setdefault(table, []).extend({"id": f"id-{len(self.tables.get(table, []))}", **r} for r in rows)
        return rows

    def upload(self, bucket, path, data, content_type, upsert=True):
        self.uploads[(bucket, path)] = (data, content_type)

    def remove(self, bucket, paths):
        for p in paths:
            self.uploads.pop((bucket, p), None)

    def download(self, bucket, path):
        raise FileNotFoundError(path)


def _tables(kind="excel", org=ORG):
    return {
        "reports": [{"id": REPORT, "organization_id": org, "project_id": PROJECT, "name": "Rapport mensuel", "type": kind, "template": True, "config": {"dataset_id": DATASET, "indicator_ids": [IND], "period": PERIOD, "items": items()[:2]}}],
        "organizations": [{"id": ORG, "name": "Boutique Kaloum", "brand_color": "#4338CA", "default_currency": "GNF", "logo_url": None}],
        "datasets": [{"id": DATASET, "organization_id": ORG, "project_id": PROJECT, "name": "Ventes", "current_version_id": VERSION, "status": "pret"}],
        "dataset_versions": [{"id": VERSION, "organization_id": ORG, "dataset_id": DATASET, "version_number": 1, "storage_path": f"{ORG}/{DATASET}/versions/1.parquet", "row_count": 6, "column_count": 6, "quality_score": None, "created_at": "2026-11-01"}],
        "columns": [{**c, "organization_id": ORG, "dataset_version_id": VERSION} for c in COLUMNS],
        "indicators": [{**indicators()[0], "id": IND, "organization_id": ORG, "project_id": PROJECT}],
        "audits": [],
        "anomalies": [],
        "transform_steps": [],
        "usage_counters": [],
        "jobs": [],
    }


def _ctx(supa, payload):
    from app.jobs.context import JobContext

    return JobContext(supa=supa, job={"id": "job", "organization_id": ORG, "payload": payload})


def test_report_job_excel_end_to_end(path, monkeypatch):
    from app.jobs import report_job

    monkeypatch.setattr("app.reports.loader.ensure_local", lambda supa, p: path)
    monkeypatch.setattr(report_job, "load_version", lambda supa, p: pd.DataFrame(ROWS, columns=["Date", "Région", "Client", "Téléphone", "Montant", "Statut"]))
    supa = FakeSupa(_tables())
    out = report_job.run_report_job(_ctx(supa, {"report_id": REPORT}))
    assert out["format"] == "xlsx" and out["file_path"].startswith(f"{ORG}/{REPORT}/")
    data, mime = supa.uploads[("reports", out["file_path"])]
    assert "spreadsheetml" in mime
    wb = openpyxl.load_workbook(io.BytesIO(data))
    assert "Synthèse" in wb.sheetnames
    report = supa.tables["reports"][0]
    assert report["last_file_path"] == out["file_path"] and report["generated_at"]
    assert report["config"]["history"][0]["path"] == out["file_path"]
    assert report["config"]["commentary"]["source"] == "automatique"
    assert supa.tables["usage_counters"][0]["reports_generated"] == 1
    # Regénération du modèle sur une autre période, en un clic.
    out2 = report_job.run_report_job(_ctx(supa, {"report_id": REPORT, "period": {"column": "Date", "start": "2026-09-01", "end": "2026-09-30"}}))
    assert out2["period_label"].startswith("du 1 sept.")
    assert len(supa.tables["reports"][0]["config"]["history"]) == 2
    assert supa.tables["usage_counters"][0]["reports_generated"] == 2


def test_report_job_refuses_other_organization(path, monkeypatch):
    from app.jobs import report_job
    from app.jobs.context import JobError

    monkeypatch.setattr("app.reports.loader.ensure_local", lambda supa, p: path)
    supa = FakeSupa(_tables(org=OTHER_ORG))
    with pytest.raises(JobError, match="introuvable"):
        report_job.run_report_job(_ctx(supa, {"report_id": REPORT}))
    assert not supa.uploads
