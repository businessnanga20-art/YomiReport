"""Export des données propres (section 6.7)."""

import io

import openpyxl
import pandas as pd
import pytest

from app.io.export import (
    DATA_SHEET,
    DICTIONARY_SHEET,
    ExportError,
    build_dictionary,
    export_csv,
    export_xlsx,
)


@pytest.fixture
def clean_df():
    return pd.DataFrame(
        {
            "Ville": pd.Series(["Conakry", None, "Kindia"], dtype="string"),
            "Montant": pd.Series([1250.5, None, 3.0], dtype="Float64"),
            "Quantité": pd.Series([1, 2, None], dtype="Int64"),
            "Date": pd.to_datetime(pd.Series(["2024-01-05", None, "2024-03-01"])).astype(
                "datetime64[ns]"
            ),
            "Payé": pd.Series([True, False, None], dtype="boolean"),
        }
    )


def test_export_xlsx_has_data_and_dictionary_sheets(clean_df):
    dictionary = [
        {
            "column": "Montant",
            "role": "Mesure",
            "type": "Nombre décimal",
            "description": "Montant de la vente en GNF",
            "missing": 1,
        }
    ]
    content = export_xlsx(clean_df, dictionary)
    workbook = openpyxl.load_workbook(io.BytesIO(content))
    assert workbook.sheetnames == [DATA_SHEET, DICTIONARY_SHEET]
    data = workbook[DATA_SHEET]
    assert [c.value for c in data[1]] == list(clean_df.columns)
    assert data.freeze_panes == "A2"
    assert data["A2"].value == "Conakry"
    assert data["B2"].value == 1250.5
    assert data["D2"].value.year == 2024 and data["D2"].number_format == "dd/mm/yyyy"
    assert data["E2"].value is True
    assert data["A3"].value is None
    dico = workbook[DICTIONARY_SHEET]
    assert [c.value for c in dico[1]] == [
        "Colonne",
        "Rôle",
        "Type",
        "Description",
        "Valeurs manquantes",
    ]
    rows = {row[0].value: [c.value for c in row] for row in dico.iter_rows(min_row=2)}
    assert rows["Montant"] == [
        "Montant",
        "Mesure",
        "Nombre décimal",
        "Montant de la vente en GNF",
        1,
    ]
    assert rows["Ville"][2] == "Texte" and rows["Ville"][4] == 1
    assert rows["Date"][2] == "Date"


def test_export_xlsx_does_not_turn_text_into_formulas():
    df = pd.DataFrame({"a": pd.Series(["=SUM(A1:A2)", "00123"], dtype="string")})
    workbook = openpyxl.load_workbook(io.BytesIO(export_xlsx(df, [])))
    sheet = workbook[DATA_SHEET]
    assert sheet["A2"].value == "=SUM(A1:A2)" and sheet["A2"].data_type == "s"
    assert sheet["A3"].value == "00123"


def test_build_dictionary_defaults(clean_df):
    entries = build_dictionary(clean_df)
    assert [e["column"] for e in entries] == list(clean_df.columns)
    assert {e["column"]: e["type"] for e in entries}["Quantité"] == "Nombre entier"
    assert {e["column"]: e["missing"] for e in entries}["Payé"] == 1


def test_export_csv_semicolon_with_bom(clean_df):
    content = export_csv(clean_df, sep=";")
    assert content.startswith(b"\xef\xbb\xbf")
    lines = content.decode("utf-8-sig").splitlines()
    assert lines[0] == "Ville;Montant;Quantité;Date;Payé"
    assert lines[1] == "Conakry;1250,5;1;2024-01-05;Oui"
    assert lines[2] == ";;2;;Non"


@pytest.mark.parametrize("sep", [",", "\t"])
def test_export_csv_other_separators(clean_df, sep):
    content = export_csv(clean_df, sep=sep, bom=False)
    assert not content.startswith(b"\xef\xbb\xbf")
    back = pd.read_csv(io.BytesIO(content), sep=sep, dtype=str, keep_default_na=False)
    assert back["Montant"].tolist() == ["1250.5", "", "3"]
    assert back["Ville"].tolist() == ["Conakry", "", "Kindia"]


def test_export_csv_quotes_separators_in_text():
    df = pd.DataFrame({"a": ["x;y", 'dit "oui"']})
    back = pd.read_csv(io.BytesIO(export_csv(df, sep=";")), sep=";", encoding="utf-8-sig")
    assert back["a"].tolist() == ["x;y", 'dit "oui"']


def test_export_csv_rejects_bad_separator(clean_df):
    with pytest.raises(ExportError, match="Séparateur non pris en charge"):
        export_csv(clean_df, sep="|")
    with pytest.raises(ExportError, match="différent"):
        export_csv(clean_df, sep=",", decimal=",")
