"""Charte graphique des rapports et traduction des catégories."""

from __future__ import annotations

from types import SimpleNamespace

import pandas as pd
import pytest

from app.ai import translate as tr
from app.main import app
from app.reports.builder import ReportDocument
from app.reports.svg import PALETTE, palette


def test_custom_palette_is_completed():
    colors = palette(["#112233", "#4338ca"])
    assert colors[:3] == ["#112233", "#4338CA", "#0D9488"] and len(colors) == 8
    assert palette(None) == PALETTE


def test_footer_cannot_escape_the_css_string():
    doc = ReportDocument.__new__(ReportDocument)
    doc.footer = 'Étude"; } </style><script>'
    css = doc.footer_css
    assert css[0] == css[-1] == '"' and '"' not in css[1:-1]
    assert not set("<>;}") & set(css)
    doc.footer = "à b"
    assert doc.footer_css == '"\\e0  b"'  # l'espace qui ferme le code ne mange pas celui du texte
    doc.footer = None
    assert "avec YomiReport" in doc.footer_css


def test_free_text_is_never_translated():
    with pytest.raises(tr.TranslateError, match="texte libre"):
        tr.categories(pd.Series(["Avis de Awa", "Avis de Jean", "Avis de Paul"]))
    assert tr.categories(pd.Series(["Payé", "Payé ", None, "En retard", "En retard"])) == [
        "Payé",
        "En retard",
    ]


def test_personal_values_are_not_sent(monkeypatch):
    sent = {}

    def fake(**kw):
        sent["prompt"] = kw["prompt"]
        return SimpleNamespace(data=tr.Translations(values=["Paid"]))

    monkeypatch.setattr(tr, "complete_json", fake)
    mapping = tr.translate(
        ["Payé", "awa@exemple.com"], "en", supa=None, organization_id="o", user_id=None
    )
    assert mapping == {"Payé": "Paid"}
    assert "awa@" not in sent["prompt"]


def test_every_router_is_registered():
    """Un module de app/routes oublié dans main.py rendrait ses écrans inutilisables."""
    from pathlib import Path

    import app.main as main

    modules = {p.stem for p in (Path(main.__file__).parent / "routes").glob("*.py")} - {"__init__"}
    assert modules == set(main._MODULES.split())
    assert app is main.app
