"""Lecture des fichiers texte : encodage, séparateur, décimales, en-tête."""

import pytest

from app.io import FileReadError, inspect_file, read_table

CSV_FR = "Ville;Montant;Date\r\nNzérékoré;1 250,50;12/01/2026\r\nLabé;300,00;13/01/2026\r\n"


@pytest.mark.parametrize(
    "encoding,expected",
    [
        ("utf-8", "utf-8"),
        ("utf-8-sig", "utf-8-sig"),
        ("cp1252", "windows-1252"),
        ("utf-16", "utf-16"),
    ],
)
def test_encodings(encoding, expected):
    table = read_table(CSV_FR.encode(encoding), "f.csv")
    assert table.meta.encoding == expected
    assert table.df.iloc[0, 0] == "Nzérékoré"


def test_latin1_with_undefined_cp1252_byte():
    data = "Ville;Code\nZürich;\x81A\n".encode("latin-1")
    assert read_table(data, "f.csv").meta.encoding == "iso-8859-1"


@pytest.mark.parametrize("delim", [",", ";", "\t", "|"])
def test_delimiters(delim):
    text = (
        delim.join(["a", "b", "c"])
        + "\n"
        + delim.join(["x", "1", "2"])
        + "\n"
        + delim.join(["y", "3", "4"])
    )
    table = read_table(text.encode(), "f.txt")
    assert table.meta.delimiter == delim
    assert list(table.df.columns) == ["a", "b", "c"]


def test_values_kept_as_raw_text():
    data = b"Code;Tel;Date;Montant\n00123;6.22E+08;45321;1.250,50\n00045;;;\n"
    df = read_table(data, "f.csv").df
    assert df.iloc[0].tolist() == ["00123", "6.22E+08", "45321", "1.250,50"]
    assert df.iloc[1].tolist() == ["00045", None, None, None]


def test_decimal_and_quote_detection():
    insp = inspect_file(CSV_FR.encode(), "f.csv")
    assert insp.decimal_separator == ","
    assert insp.delimiter == ";"
    assert insp.quote_char == '"'
    assert insp.detected_types["Date"] == "date"
    assert insp.total_rows == 2 and insp.total_columns == 3
    assert insp.preview_rows[0][0] == "Nzérékoré"


def test_quoted_fields():
    data = b'Nom,Adresse\n"Diallo, Mamadou","Rue 5, Kaloum"\n'
    df = read_table(data, "f.csv").df
    assert df.iloc[0].tolist() == ["Diallo, Mamadou", "Rue 5, Kaloum"]


def test_header_detection_and_override():
    text = "Rapport mensuel;;\nVille;Montant;Date\nConakry;10;2026-01-01\nKindia;12;2026-01-02\n"
    insp = inspect_file(text.encode(), "f.csv")
    assert insp.header_row == 1 and insp.columns == ["Ville", "Montant", "Date"]
    assert any("ligne 2" in w for w in insp.warnings)
    forced = read_table(text.encode(), "f.csv", header_row=2)
    assert list(forced.df.columns) == ["Conakry", "10", "2026-01-01"]
    none = read_table(text.encode(), "f.csv", header_row=-1)
    assert list(none.df.columns)[0] == "Colonne_1"


def test_errors_in_french():
    with pytest.raises(FileReadError, match="vide"):
        read_table(b"", "f.csv")
    with pytest.raises(FileReadError, match="Format non pris en charge"):
        read_table(b"abc", "f.pdf")
