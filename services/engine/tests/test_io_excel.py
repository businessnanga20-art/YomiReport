"""Lecture Excel : affichage des valeurs, cellules fusionnées, feuilles, plusieurs tableaux."""

import io
from datetime import datetime

from openpyxl import Workbook

from app.io import inspect_file, read_table


def _xlsx() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Ventes"
    ws.append(["Rapport des ventes"])
    ws.append(["Code", "Date", "Tel", "Taux", "Région", "Montant", "Texte num"])
    ws.append([123, datetime(2026, 1, 12), 622000000, 0.125, "Kindia", 1500.5, "1250"])
    ws.append([45, datetime(2026, 1, 13, 10, 30), 621000000, 0.5, None, 45321, "300"])
    ws["A3"].number_format = "00000"
    ws["A4"].number_format = "00000"
    ws["C3"].number_format = "0.00E+00"
    ws["D3"].number_format = "0.0%"
    ws.merge_cells("E3:E4")
    ws2 = wb.create_sheet("Objectifs")
    ws2.append(["Région", "Janv", "Févr", "Mars"])
    ws2.append(["Kindia", 1, 2, 3])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_read_xlsx_display_values():
    table = read_table(_xlsx(), "ventes.xlsx")
    df = table.df
    assert table.meta.header_row == 1
    assert df["Code"].tolist() == ["00123", "00045"]
    assert df["Date"].tolist() == ["2026-01-12", "2026-01-13 10:30:00"]
    assert df["Tel"].iloc[0] == "6.22E+08"
    assert df["Taux"].iloc[0] == "12.5%"
    assert df["Montant"].tolist() == ["1500.5", "45321"]
    assert table.meta.native_date_columns == ["Date"]
    assert table.meta.text_numeric_cells["Texte num"] == [0, 1]
    merged = table.meta.merged_ranges[0]
    assert merged.ref == "E3:E4" and merged.data_rows == [0, 1] and merged.columns == ["Région"]


def test_inspect_xlsx_sheets():
    insp = inspect_file(_xlsx(), "ventes.xlsx")
    assert [s.name for s in insp.sheets] == ["Ventes", "Objectifs"]
    assert insp.sheets[0].has_merged_cells and insp.sheets[0].rows == 2
    assert insp.selected_sheet == "Ventes"
    assert any("fusionnées" in w for w in insp.warnings)
    other = read_table(_xlsx(), "ventes.xlsx", sheet="Objectifs")
    assert list(other.df.columns) == ["Région", "Janv", "Févr", "Mars"]


def test_side_by_side_tables():
    wb = Workbook()
    ws = wb.active
    ws.append(["Ville", "Montant", None, "Produit", "Stock"])
    ws.append(["Conakry", 1, None, "Riz", 5])
    ws.append(["Kindia", 2, None, "Sucre", 6])
    buf = io.BytesIO()
    wb.save(buf)
    insp = inspect_file(buf.getvalue(), "f.xlsx")
    assert insp.sheets[0].multiple_tables_suspected
