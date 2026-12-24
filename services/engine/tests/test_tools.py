"""Modèles Excel, génération par IA et conversion PDF côté route."""

import io

import openpyxl
import pytest
from fastapi import HTTPException

from app.routes import tools
from app.tools import generate as gen
from app.tools.templates import TEMPLATES, build_template


@pytest.mark.parametrize("key", list(TEMPLATES))
def test_template_opens_and_formulas_use_existing_columns(key):
    book = openpyxl.load_workbook(io.BytesIO(build_template(key)))
    assert book.sheetnames == ["Synthèse", "Saisie"]
    template = TEMPLATES[key]
    assert [c.value for c in book["Saisie"][1]] == [c.title for c in template.columns]
    last = openpyxl.utils.get_column_letter(len(template.columns))
    for row in book["Synthèse"].iter_rows(min_row=4, min_col=2, max_col=2):
        for part in str(row[0].value).split("Saisie!$")[1:]:
            assert part[0] <= last


def test_generation_without_key_is_explained(monkeypatch):
    monkeypatch.setattr(gen, "ai_available", lambda: False)
    with pytest.raises(gen.AIError, match="pas encore activée"):
        gen.generate("sql", "total par ville", supa=None, organization_id="o", user_id=None)


class FakeSupa:
    def __init__(self, data: bytes):
        self.data, self.removed = data, []

    def download(self, bucket, path):
        return self.data

    def remove(self, bucket, paths):
        self.removed += paths

    def close(self):
        pass


ORG = "11111111-1111-4111-8111-111111111111"


def test_pdf_is_removed_even_when_unreadable(monkeypatch):
    supa = FakeSupa(b"pas un pdf")
    monkeypatch.setattr(tools, "Supa", lambda: supa)
    path = f"{ORG}/outils/a/source.pdf"
    with pytest.raises(HTTPException) as err:
        tools.pdf_to_excel(tools.PdfIn(organization_id=ORG, storage_path=path))
    assert err.value.status_code == 422 and supa.removed == [path]


def test_pdf_of_another_organization_is_refused(monkeypatch):
    monkeypatch.setattr(tools, "Supa", lambda: pytest.fail("ne doit pas être appelé"))
    with pytest.raises(HTTPException) as err:
        tools.pdf_to_excel(tools.PdfIn(organization_id=ORG, storage_path="autre/outils/a.pdf"))
    assert err.value.status_code == 403
