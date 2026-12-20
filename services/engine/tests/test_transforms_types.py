"""Opérations de conversion de types (section 6.2)."""

import pandas as pd
import pytest

from app.transforms import TransformError, apply_step
from app.transforms.kernels import _parse_number


def raw(**columns):
    return pd.DataFrame(columns, dtype=object)


def run(df, op, **params):
    return apply_step(df, {"op": op, "params": params})


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("1.250,50", 1250.5),
        ("1,250.50", 1250.5),
        ("1 250,50", 1250.5),
        ("1 250,50", 1250.5),
        ("45 000 GNF", 45000),
        ("12 %", 12),
        ("3,5 kg", 3.5),
        ("6.22E+08", 622000000),
        ("(1 250)", -1250),
        ("-12,5", -12.5),
        ("1.250", 1250),
        ("1.5", 1.5),
        ("abc", None),
        ("1 2", None),
        ("12-15", None),
        ("", None),
    ],
)
def test_parse_number(text, expected):
    assert _parse_number(text) == expected


def test_parse_number_english_settings():
    assert _parse_number("1,250", decimal=".", thousands=",") == 1250
    assert _parse_number("1,5", decimal=".", thousands=",") == 1.5


def test_to_number_integer_and_float_columns():
    result = run(raw(n=["1 000", "20", None]), "to_number", column="n")
    assert str(result.df["n"].dtype) == "Int64"
    assert result.df["n"].tolist()[:2] == [1000, 20]
    result = run(raw(m=["1.250,50", "45 000 GNF", "x"]), "to_number", column="m")
    assert str(result.df["m"].dtype) == "Float64"
    assert result.df["m"].tolist()[:2] == [1250.5, 45000.0]
    assert result.cells_changed == 3
    assert "n'a pas pu être convertie" in result.warnings[0]
    assert "« x »" in result.warnings[0]


def test_to_number_bad_params():
    with pytest.raises(TransformError, match="différents"):
        run(raw(n=["1"]), "to_number", column="n", decimal=",", thousands=",")
    with pytest.raises(TransformError, match="decimal"):
        run(raw(n=["1"]), "to_number", column="n", decimal=";")


def test_to_date_auto_dayfirst_and_french_months():
    df = raw(
        d=["12/03/2024", "2024-01-05", "1er janvier 2024", "5 févr. 2023", "pas une date", None]
    )
    result = run(df, "to_date", column="d")
    values = result.df["d"].tolist()
    assert str(result.df["d"].dtype) == "datetime64[ns]"
    assert values[0] == pd.Timestamp("2024-03-12")
    assert values[1] == pd.Timestamp("2024-01-05")
    assert values[2] == pd.Timestamp("2024-01-01")
    assert values[3] == pd.Timestamp("2023-02-05")
    assert pd.isna(values[4]) and pd.isna(values[5])
    assert len(result.warnings) == 1


def test_to_date_monthfirst_and_explicit_format():
    assert run(raw(d=["03/04/2026"]), "to_date", column="d", dayfirst=False).df["d"][
        0
    ] == pd.Timestamp("2026-03-04")
    explicit = run(raw(d=["20240131"]), "to_date", column="d", formats=["%Y%m%d"])
    assert explicit.df["d"][0] == pd.Timestamp("2024-01-31")


def test_to_date_bad_format():
    with pytest.raises(TransformError, match="codes %d"):
        run(raw(d=["x"]), "to_date", column="d", formats=["AAAA-MM-JJ"])


def test_excel_serial_to_date():
    result = run(raw(d=["45321", "45321.5", "abc", None]), "excel_serial_to_date", column="d")
    assert result.df["d"][0] == pd.Timestamp("2024-01-30")
    assert result.df["d"][1] == pd.Timestamp("2024-01-30 12:00:00")
    assert pd.isna(result.df["d"][2])
    assert result.warnings


def test_excel_serial_missing_column():
    with pytest.raises(TransformError, match="introuvable"):
        run(raw(d=["1"]), "excel_serial_to_date", column="x")


def test_to_boolean_defaults_and_custom():
    result = run(raw(b=["Oui", "non", " O ", "1", "peut-être", None]), "to_boolean", column="b")
    assert str(result.df["b"].dtype) == "boolean"
    assert result.df["b"].tolist()[:4] == [True, False, True, True]
    assert pd.isna(result.df["b"][4])
    custom = run(
        raw(b=["Fait", "Pas fait"]),
        "to_boolean",
        column="b",
        true_values=["fait"],
        false_values=["pas fait"],
    )
    assert custom.df["b"].tolist() == [True, False]


def test_to_boolean_conflicting_values():
    with pytest.raises(TransformError, match="à la fois oui et non"):
        run(raw(b=["x"]), "to_boolean", column="b", true_values=["x"], false_values=["X"])


def test_to_text_keep_zeros():
    result = run(raw(c=["00123", "123.0", "45", None]), "to_text_keep_zeros", column="c", width=5)
    assert result.df["c"].tolist()[:3] == ["00123", "00123", "00045"]
    with pytest.raises(TransformError, match="width"):
        run(raw(c=["1"]), "to_text_keep_zeros", column="c", width=0)


def test_fix_scientific_notation():
    result = run(
        raw(t=["6.22E+08", "6,22E+08", "1.5e-3", "622123456", None]),
        "fix_scientific_notation",
        column="t",
    )
    assert result.df["t"].tolist()[:4] == ["622000000", "622000000", "0.0015", "622123456"]
    assert result.rows_affected == 3
