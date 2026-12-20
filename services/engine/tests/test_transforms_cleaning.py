"""Valeurs manquantes et opérations d'écriture (section 6.2)."""

import pandas as pd
import pytest

from app.transforms import TransformError, apply_step


def raw(**columns):
    return pd.DataFrame(columns, dtype=object)


def vals(series):
    return [None if pd.isna(v) else v for v in series.tolist()]


def run(df, op, **params):
    return apply_step(df, {"op": op, "params": params})


# --- Valeurs manquantes -----------------------------------------------------


def test_standardize_missing_default_tokens():
    df = raw(a=["N/A", " - ", "néant", "Conakry", "  ", None, "NA"])
    result = run(df, "standardize_missing")
    assert result.df["a"].tolist()[3] == "Conakry"
    assert result.df["a"].isna().sum() == 6
    assert result.cells_changed == 5


def test_standardize_missing_custom_values_and_columns():
    df = raw(a=["inconnu", "x"], b=["inconnu", "y"])
    result = run(df, "standardize_missing", columns=["a"], values=["Inconnu"])
    assert pd.isna(result.df["a"][0]) and result.df["b"][0] == "inconnu"


def test_standardize_missing_unknown_column():
    with pytest.raises(TransformError, match="introuvable"):
        run(raw(a=["x"]), "standardize_missing", columns=["z"])


def test_replace_sentinel_text_and_numeric():
    df = raw(age=["99", "999", "34", "99.0", None])
    result = run(df, "replace_sentinel", column="age", values=[99, "999"])
    assert result.df["age"].tolist()[2] == "34"
    assert result.df["age"].isna().sum() == 4
    numeric = run(
        run(df, "to_number", column="age", decimal=".", thousands="").df,
        "replace_sentinel",
        column="age",
        values=[99, 999],
    )
    assert numeric.df["age"].dropna().tolist() == [34]


def test_replace_sentinel_requires_values():
    with pytest.raises(TransformError, match="ne peut pas être vide"):
        run(raw(a=["1"]), "replace_sentinel", column="a", values=[])


@pytest.mark.parametrize(("method", "expected"), [("mean", 2.0), ("median", 2.0)])
def test_impute_mean_median(method, expected):
    df = run(raw(n=["1", None, "3"]), "to_number", column="n").df
    result = run(df, "impute", column="n", method=method)
    assert result.df["n"].tolist() == [1, expected, 3]
    assert "hypothèse" in result.warnings[0]


def test_impute_mean_on_integers_becomes_float():
    df = run(raw(n=["1", None, "2"]), "to_number", column="n").df
    result = run(df, "impute", column="n", method="mean")
    assert str(result.df["n"].dtype) == "Float64"
    assert result.df["n"][1] == 1.5


def test_impute_mode_constant_ffill():
    df = raw(v=["Conakry", None, "Kindia", "Conakry", ""])
    assert run(df, "impute", column="v", method="mode").df["v"].tolist() == [
        "Conakry",
        "Conakry",
        "Kindia",
        "Conakry",
        "Conakry",
    ]
    assert run(df, "impute", column="v", method="constant", value="Inconnu").df["v"][1] == "Inconnu"
    assert run(df, "impute", column="v", method="ffill").df["v"].tolist() == [
        "Conakry",
        "Conakry",
        "Kindia",
        "Conakry",
        "Conakry",
    ]


def test_impute_errors():
    with pytest.raises(TransformError, match="n'est pas numérique"):
        run(raw(v=["a", None]), "impute", column="v", method="mean")
    with pytest.raises(TransformError, match="demande une valeur"):
        run(raw(v=["a", None]), "impute", column="v", method="constant")
    with pytest.raises(TransformError, match="method"):
        run(raw(v=["a"]), "impute", column="v", method="magic")


def test_flag_missing():
    result = run(raw(tel=["1", None, " "], x=["a", "b", "c"]), "flag_missing", column="tel")
    assert list(result.df.columns) == ["tel", "tel manquant", "x"]
    assert result.df["tel manquant"].tolist() == [False, True, True]
    named = run(raw(tel=[None]), "flag_missing", column="tel", flag_column="sans_tel")
    assert "sans_tel" in named.df.columns


# --- Écriture ---------------------------------------------------------------


def test_trim_and_collapse_spaces():
    df = raw(v=["  Conakry ", "Kankan  ville", None], n=["1", "2", "3"])
    trimmed = run(df, "trim", columns=["v"])
    assert trimmed.df["v"].tolist()[:2] == ["Conakry", "Kankan  ville"]
    collapsed = run(trimmed.df, "collapse_spaces")
    assert collapsed.df["v"][1] == "Kankan ville"
    assert collapsed.rows_affected == 1


def test_trim_leaves_numeric_columns_untouched():
    df = run(raw(n=["1"], v=[" a "]), "to_number", column="n").df
    result = run(df, "trim")
    assert str(result.df["n"].dtype) == "Int64"
    assert result.df["v"][0] == "a"


@pytest.mark.parametrize(
    ("mode", "expected"),
    [
        ("lower", "n'zérékoré ville"),
        ("upper", "N'ZÉRÉKORÉ VILLE"),
        ("title", "N'Zérékoré Ville"),
        ("sentence", "N'zérékoré ville"),
    ],
)
def test_change_case(mode, expected):
    assert run(raw(v=["n'ZÉRÉKORÉ ville"]), "change_case", mode=mode).df["v"][0] == expected


def test_change_case_bad_mode():
    with pytest.raises(TransformError, match="mode"):
        run(raw(v=["a"]), "change_case", mode="camel")


def test_fix_encoding():
    result = run(raw(v=["Ã©cole", "PÃ©rou", "déjà bon"]), "fix_encoding")
    assert result.df["v"].tolist() == ["école", "Pérou", "déjà bon"]
    assert result.cells_changed == 2


def test_remove_invisible_chars():
    result = run(raw(v=["Con​akry", "﻿Kindia", "a b"]), "remove_invisible_chars")
    assert result.df["v"].tolist() == ["Conakry", "Kindia", "a b"]


def test_map_values_case_and_space_insensitive():
    df = raw(v=["conakry", " CONAKRY ", "Cky", "Kindia", None])
    result = run(df, "map_values", column="v", mapping={"Conakry": "Conakry", "cky": "Conakry"})
    assert result.df["v"].tolist()[:4] == ["Conakry", "Conakry", "Conakry", "Kindia"]
    strict = run(df, "map_values", column="v", mapping={"Cky": "Conakry"}, case_insensitive=False)
    assert strict.df["v"].tolist()[:3] == ["conakry", " CONAKRY ", "Conakry"]


def test_map_values_empty_mapping():
    with pytest.raises(TransformError, match="mapping"):
        run(raw(v=["a"]), "map_values", column="v", mapping={})


def test_split_column():
    df = raw(nom=["Diallo, Mamadou", "Camara", None], x=["1", "2", "3"])
    result = run(df, "split_column", column="nom", separator=",", into=["Nom", "Prénom"])
    assert list(result.df.columns) == ["nom", "Nom", "Prénom", "x"]
    assert vals(result.df["Prénom"])[:2] == ["Mamadou", None]
    dropped = run(
        df, "split_column", column="nom", separator=",", into=["Nom", "Prénom"], keep_original=False
    )
    assert list(dropped.df.columns) == ["Nom", "Prénom", "x"]


def test_split_column_errors():
    with pytest.raises(TransformError, match="existe déjà"):
        run(raw(a=["x,y"], b=["1"]), "split_column", column="a", separator=",", into=["b", "c"])
    with pytest.raises(TransformError, match="into"):
        run(raw(a=["x"]), "split_column", column="a", separator=",", into=["b"])


def test_merge_columns():
    df = raw(Prénom=["Mamadou", None], Nom=["Diallo", "Camara"])
    result = run(df, "merge_columns", columns=["Prénom", "Nom"], into="Nom complet")
    assert result.df["Nom complet"].tolist() == ["Mamadou Diallo", "Camara"]
    dropped = run(
        df,
        "merge_columns",
        columns=["Prénom", "Nom"],
        into="Nom complet",
        separator=" - ",
        drop_originals=True,
    )
    assert list(dropped.df.columns) == ["Nom complet"]
    with pytest.raises(TransformError, match="existe déjà"):
        run(raw(a=["1"], b=["2"], c=["3"]), "merge_columns", columns=["a", "b"], into="c")


def test_extract_pattern():
    df = raw(ref=["CMD-2024-001", "sans code", None])
    result = run(df, "extract_pattern", column="ref", regex=r"(\d{4})", into="Année")
    assert vals(result.df["Année"]) == ["2024", None, None]
    whole = run(
        df, "extract_pattern", column="ref", regex=r"cmd-\d+", into="code", ignore_case=True
    )
    assert whole.df["code"][0] == "CMD-2024"


def test_extract_pattern_invalid_regex():
    with pytest.raises(TransformError, match="expression régulière"):
        run(raw(a=["x"]), "extract_pattern", column="a", regex="([", into="b")
