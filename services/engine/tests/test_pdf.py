"""PDF vers Excel : petits documents construits pour chaque cas."""

import io

import openpyxl
import pytest

from app.pdf import PdfError, extract_tables, parse_pages, to_workbook
from app.pdf.tables import to_number


def make_pdf(pages: list[list[tuple[float, float, str]]], lines: list[tuple] = ()) -> bytes:
    """PDF minimal : textes placés (x, y) et traits (x0, y0, x1, y1), en Helvetica 10."""
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        None,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    kids = []
    for texts in pages:
        ops = [f"{a} {b} m {c} {d} l S" for a, b, c, d in lines]
        ops += [f"BT /F1 10 Tf {x} {y} Td ({t}) Tj ET" for x, y, t in texts]
        body = "\n".join(ops)
        objs.append(f"<< /Length {len(body)} >>\nstream\n{body}\nendstream")
        objs.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents {len(objs)} 0 R "
            "/Resources << /Font << /F1 3 0 R >> >> >>"
        )
        kids.append(f"{len(objs)} 0 R")
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>"
    out, offsets = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{o}\nendobj\n"
    start = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n"
    out += "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF"
    return out.encode("latin-1")


def grid(rows: list[list[str]], top: float = 750) -> list[tuple[float, float, str]]:
    return [(60 + 150 * j, top - 20 * i, c) for i, r in enumerate(rows) for j, c in enumerate(r)]


ROWS = [
    ["Date", "Libelle", "Montant"],
    ["01/02/2026", "Achat de riz", "1 250,50"],
    ["02/02/2026", "Vente", "300"],
    ["03/02/2026", "Loyer", "00123"],
]


def test_table_without_lines():
    tables, warnings, pages = extract_tables(
        make_pdf([[(60, 800, "Releve de compte"), *grid(ROWS)]])
    )
    assert pages == 1 and warnings == []
    assert [t.rows for t in tables] == [ROWS]


def test_table_with_lines():
    ys = [764 - 20 * i for i in range(5)]
    xs = [55, 205, 355, 505]
    lines = [(55, y, 505, y) for y in ys] + [(x, ys[0], x, ys[-1]) for x in xs]
    tables, _, _ = extract_tables(make_pdf([grid(ROWS)], lines))
    assert [t.rows for t in tables] == [ROWS]


def test_table_continues_on_next_page_without_repeated_header():
    second = [ROWS[0], ["04/02/2026", "Vente", "10"], ["05/02/2026", "Vente", "20"]]
    tables, _, _ = extract_tables(make_pdf([grid(ROWS), grid(second)]))
    assert len(tables) == 1 and tables[0].pages == [1, 2]
    assert tables[0].rows == ROWS + second[1:]


def test_empty_cell_keeps_its_column():
    rows = [ROWS[0], ["01/02/2026", "", "5"], ["02/02/2026", "Vente", "6"]]
    assert extract_tables(make_pdf([grid(rows)]))[0][0].rows == rows


def test_page_selection():
    data = make_pdf([grid(ROWS), grid(ROWS), grid(ROWS)])
    tables, _, pages = extract_tables(data, "1, 3")
    assert pages == 2 and [t.pages for t in tables] == [[1], [3]]
    assert parse_pages("2-9", 4) == [2, 3, 4]
    for bad in ("abc", "3-1", "0"):
        with pytest.raises(PdfError):
            parse_pages(bad, 4)


def test_clear_errors():
    with pytest.raises(PdfError, match="valide"):
        extract_tables(b"bonjour")
    with pytest.raises(PdfError, match="image"):
        extract_tables(make_pdf([[]]))
    with pytest.raises(PdfError, match="Aucun tableau"):
        extract_tables(make_pdf([[(60, 700, "Une simple phrase.")]]))


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("1 250,50", 1250.5),
        ("1.250,50", 1250.5),
        ("1,250.50", 1250.5),
        ("-12", -12),
        ("0,5", 0.5),
        ("00123", None),
        ("1,250", None),
        ("1234567890123456", None),
        ("01/02/2026", None),
        ("", None),
    ],
)
def test_numbers(text, expected):
    assert to_number(text) == expected


def test_workbook_never_contains_formulas():
    tables, _, _ = extract_tables(
        make_pdf([grid([ROWS[0], ["a", "=1+1", "1 250,50"], ["b", "x", "00123"]])])
    )
    book = openpyxl.load_workbook(io.BytesIO(to_workbook(tables)))
    sheet = book["Tableau 1"]
    assert (sheet["B2"].value, sheet["B2"].data_type) == ("=1+1", "s")
    assert sheet["C2"].value == 1250.5 and sheet["C3"].value == "00123"
    assert openpyxl.load_workbook(io.BytesIO(to_workbook(tables * 2, True))).sheetnames == [
        "Tableaux"
    ]
