"""Doublons, règles, formats, unités, données personnelles et calcul (section 6.2)."""

import hashlib

import pandas as pd
import pytest

from app.transforms import TransformError, apply_step


def raw(**columns):
    return pd.DataFrame(columns, dtype=object)


def run(df, operation, **params):
    return apply_step(df, {"op": operation, "params": params})


def vals(series):
    return [None if pd.isna(v) else v for v in series.tolist()]


def numbers(df, *columns):
    for column in columns:
        df = run(df, "to_number", column=column).df
    return df


def dates(df, *columns):
    for column in columns:
        df = run(df, "to_date", column=column).df
    return df


# --- Doublons ---------------------------------------------------------------


def test_drop_exact_duplicates():
    df = raw(a=["1", "1", "2", None, None], b=["x", "x", "y", None, None])
    result = run(df, "drop_exact_duplicates")
    assert result.df["a"].tolist() == ["1", "2", None]
    assert result.rows_affected == 2
    subset = run(raw(a=["1", "1"], b=["x", "y"]), "drop_exact_duplicates", columns=["a"])
    assert len(subset.df) == 1


def test_resolve_id_duplicates_strategies():
    df = raw(
        id=["A", "A", "B", "A", None, None],
        date=["2024-01-01", "2024-03-01", "2024-01-01", "2024-02-01", "2024-01-01", "2024-01-01"],
        tel=[None, None, "1", "622", None, None],
    )
    df = dates(df, "date")
    recent = run(
        df, "resolve_id_duplicates", id_column="id", strategy="most_recent", date_column="date"
    )
    assert recent.df["date"].tolist()[0] == pd.Timestamp("2024-03-01")
    assert len(recent.df) == 4  # A (1), B, et les deux lignes sans identifiant
    complete = run(df, "resolve_id_duplicates", id_column="id", strategy="most_complete")
    assert complete.df.loc[complete.df["id"] == "A", "tel"].tolist() == ["622"]
    first = run(df, "resolve_id_duplicates", id_column="id")
    assert first.df["date"].tolist()[0] == pd.Timestamp("2024-01-01")


def test_resolve_id_duplicates_errors():
    with pytest.raises(TransformError, match="colonne de date"):
        run(raw(id=["A"]), "resolve_id_duplicates", id_column="id", strategy="most_recent")
    with pytest.raises(TransformError, match="n'est pas une date"):
        run(
            raw(id=["A"], d=["x"]),
            "resolve_id_duplicates",
            id_column="id",
            strategy="most_recent",
            date_column="d",
        )


def test_merge_fuzzy_duplicates():
    df = raw(ville=["Conakri", "Conakry", "Konakry ", "Kindia"])
    result = run(
        df,
        "merge_fuzzy_duplicates",
        column="ville",
        groups=[{"target": "Conakry", "members": ["Conakri", "Konakry"]}],
    )
    assert result.df["ville"].tolist() == ["Conakry", "Conakry", "Conakry", "Kindia"]
    with pytest.raises(TransformError, match="groups"):
        run(df, "merge_fuzzy_duplicates", column="ville", groups=[])


# --- Règles -----------------------------------------------------------------


def test_flag_rows():
    df = numbers(raw(age=["12", "150", "40"]), "age")
    result = run(df, "flag_rows", condition={"column": "age", "op": "gt", "value": 120})
    assert vals(result.df["a_verifier"]) == [None, "à vérifier", None]
    again = run(result.df, "flag_rows", rows=[1, 2], label="âge suspect")
    assert vals(again.df["a_verifier"]) == [None, "à vérifier ; âge suspect", "âge suspect"]


def test_flag_rows_errors():
    with pytest.raises(TransformError, match="indiquez des lignes"):
        run(raw(a=["1"]), "flag_rows")
    with pytest.raises(TransformError, match="n'existe pas"):
        run(raw(a=["1"]), "flag_rows", rows=[3])


def test_set_null_if():
    df = numbers(raw(age=["-3", "40", None]), "age")
    result = run(df, "set_null_if", column="age", condition={"op": "lt", "value": 0})
    assert result.df["age"].isna().tolist() == [True, False, True]
    assert str(result.df["age"].dtype) == "Int64"
    text = run(
        raw(v=["inconnu", "x"]),
        "set_null_if",
        column="v",
        condition={"op": "eq", "value": "inconnu"},
    )
    assert text.df["v"].isna().tolist() == [True, False]
    with pytest.raises(TransformError, match="op"):
        run(df, "set_null_if", column="age", condition={"op": "between", "value": 1})


def test_cap_values():
    df = numbers(raw(n=["-5", "50", "500"]), "n")
    assert run(df, "cap_values", column="n", min=0, max=100).df["n"].tolist() == [0, 50, 100]
    assert str(run(df, "cap_values", column="n", max=10.5).df["n"].dtype) == "Float64"
    with pytest.raises(TransformError, match="au moins une borne"):
        run(df, "cap_values", column="n")
    with pytest.raises(TransformError, match="n'est pas numérique"):
        run(raw(n=["abc"]), "cap_values", column="n", max=1)


def test_fix_swapped_dates():
    df = dates(
        raw(debut=["2024-05-01", "2024-01-01"], fin=["2024-01-01", "2024-02-01"]), "debut", "fin"
    )
    result = run(df, "fix_swapped_dates", start="debut", end="fin")
    assert result.df["debut"].tolist() == [pd.Timestamp("2024-01-01"), pd.Timestamp("2024-01-01")]
    assert result.df["fin"].tolist() == [pd.Timestamp("2024-05-01"), pd.Timestamp("2024-02-01")]
    assert result.rows_affected == 1
    with pytest.raises(TransformError, match="n'est pas une date"):
        run(raw(debut=["x"], fin=["y"]), "fix_swapped_dates", start="debut", end="fin")


def test_recompute_column():
    df = numbers(raw(q=["2", "3", None], p=["1,5", "2", "4"]), "q", "p")
    result = run(df, "recompute_column", target="Montant", left="q", op="*", right="p")
    assert result.df["Montant"].tolist()[:2] == [3.0, 6.0]
    assert pd.isna(result.df["Montant"][2])
    ints = numbers(raw(a=["2"], b=["0"]), "a", "b")
    assert (
        str(run(ints, "recompute_column", target="s", left="a", op="+", right=1).df["s"].dtype)
        == "Int64"
    )
    assert pd.isna(
        run(ints, "recompute_column", target="d", left="a", op="/", right="b").df["d"][0]
    )
    with pytest.raises(TransformError, match="op"):
        run(ints, "recompute_column", target="x", left="a", op="^", right="b")


# --- Formats ----------------------------------------------------------------


def test_normalize_phone():
    df = raw(tel=["622 12 34 56", "00224 622123456", "+33 6 12 34 56 78", "123", None])
    result = run(df, "normalize_phone", column="tel")
    assert result.df["tel"].tolist()[:4] == [
        "+224622123456",
        "+224622123456",
        "+33612345678",
        "123",
    ]
    assert "1 numéro invalide" in result.warnings[0]
    nulled = run(df, "normalize_phone", column="tel", on_invalid="null")
    assert pd.isna(nulled.df["tel"][3])
    with pytest.raises(TransformError, match="region"):
        run(df, "normalize_phone", column="tel", region="GUI")


def test_normalize_email():
    df = raw(mail=[" Awa.Diallo@Exemple.COM ", "pas-un-mail", None])
    result = run(df, "normalize_email", column="mail")
    assert result.df["mail"].tolist()[:2] == ["awa.diallo@exemple.com", "pas-un-mail"]
    assert result.df["mail invalide"].tolist()[:2] == [False, True]
    assert result.warnings
    nulled = run(df, "normalize_email", column="mail", on_invalid="null")
    assert pd.isna(nulled.df["mail"][1]) and "mail invalide" not in nulled.df.columns


def test_pad_codes():
    result = run(raw(code=["123", "4.0", "00099", None]), "pad_codes", column="code", width=5)
    assert result.df["code"].tolist()[:3] == ["00123", "00004", "00099"]
    with pytest.raises(TransformError, match="width"):
        run(raw(code=["1"]), "pad_codes", column="code")


# --- Unités et monnaies -----------------------------------------------------


def test_convert_units():
    df = raw(poids=["3,5 kg", "500 g", "2 t", "12", "3 m", None])
    result = run(df, "convert_units", column="poids", target_unit="kg", source_unit="g")
    assert result.df["poids"].tolist()[:4] == [3.5, 0.5, 2000.0, 0.012]
    assert pd.isna(result.df["poids"][4])
    assert result.warnings
    with pytest.raises(TransformError, match="unité inconnue"):
        run(df, "convert_units", column="poids", target_unit="lb")
    with pytest.raises(TransformError, match="même grandeur"):
        run(df, "convert_units", column="poids", target_unit="kg", source_unit="km")


def test_convert_currency():
    df = raw(m=["45 000 GNF", "10 USD", "$ 5", "20 €", "7", "3 ZZZ"])
    result = run(
        df,
        "convert_currency",
        column="m",
        target="GNF",
        rates={"USD": 8600, "EUR": 9300},
        source_currency="GNF",
    )
    assert result.df["m"].tolist()[:5] == [45000.0, 86000.0, 43000.0, 186000.0, 7.0]
    assert pd.isna(result.df["m"][5])
    assert "8600" in result.note
    with pytest.raises(TransformError, match="strictement positifs"):
        run(df, "convert_currency", column="m", target="GNF", rates={"USD": 0})


# --- Données personnelles ---------------------------------------------------


def test_mask_column():
    result = run(raw(tel=["622123456", None]), "mask_column", column="tel", keep_last=2)
    assert vals(result.df["tel"]) == ["****56", None]


def test_hash_column():
    salt = "sel-organisation-42"
    result = run(raw(nom=["Awa", None]), "hash_column", column="nom", salt=salt)
    assert result.df["nom"][0] == hashlib.sha256((salt + "Awa").encode()).hexdigest()
    assert pd.isna(result.df["nom"][1])
    assert "SHA-256" in result.note
    with pytest.raises(TransformError, match="salt"):
        run(raw(nom=["Awa"]), "hash_column", column="nom", salt="")


def test_drop_column():
    assert list(run(raw(a=["1"], b=["2"]), "drop_column", column="a").df.columns) == ["b"]
    with pytest.raises(TransformError, match="introuvable"):
        run(raw(a=["1"]), "drop_column", column="z")


# --- Calcul -----------------------------------------------------------------


def test_derive_column_arith_and_if():
    df = numbers(raw(q=["2", "5"], p=["100", "10"]), "q", "p")
    total = {"fn": "arith", "op": "*", "left": {"col": "q"}, "right": {"col": "p"}}
    result = run(df, "derive_column", into="Total", expression=total)
    assert result.df["Total"].tolist() == [200, 50]
    assert str(result.df["Total"].dtype) == "Int64"
    label = {
        "fn": "if",
        "cond": {"left": {"col": "q"}, "op": "ge", "right": {"value": 3}},
        "then": {"value": "gros"},
        "else": {"value": "petit"},
    }
    assert run(df, "derive_column", into="Taille", expression=label).df["Taille"].tolist() == [
        "petit",
        "gros",
    ]


def test_derive_column_dates_age_bins():
    df = dates(
        raw(
            naissance=["2000-06-15", "1990-01-01", None], visite=["2024-02-10", "2024-11-30", None]
        ),
        "naissance",
        "visite",
    )
    age = run(
        df,
        "derive_column",
        into="Âge",
        expression={"fn": "age", "column": "naissance", "reference_date": "2024-06-14"},
    )
    assert age.df["Âge"].tolist()[:2] == [23, 34]
    bins = run(
        age.df,
        "derive_column",
        into="Tranche",
        expression={
            "fn": "bins",
            "column": "Âge",
            "edges": [0, 18, 30, 200],
            "labels": ["0-17", "18-29", "30+"],
        },
    )
    assert bins.df["Tranche"].tolist()[:2] == ["18-29", "30+"]
    for fn, expected in (("year", 2024), ("month", 2), ("quarter", 1)):
        out = run(df, "derive_column", into=fn, expression={"fn": fn, "column": "visite"})
        assert out.df[fn][0] == expected


def test_derive_column_default_reference_date_is_today():
    df = dates(raw(n=["2000-01-01"]), "n")
    result = run(df, "derive_column", into="age", expression={"fn": "age", "column": "n"})
    assert result.df["age"][0] >= 24
    assert "âge au" in result.description


@pytest.mark.parametrize(
    "expression",
    [
        {"fn": "eval", "code": "__import__('os')"},
        {"fn": "arith", "op": "**", "left": {"col": "a"}, "right": {"value": 2}},
        {"fn": "bins", "column": "a", "edges": [10, 0], "labels": ["x"]},
        {"fn": "bins", "column": "a", "edges": [0, 10], "labels": ["x", "y"]},
        {"col": "a", "extra": 1},
        "a * 2",
    ],
)
def test_derive_column_rejects_invalid_formulas(expression):
    with pytest.raises(TransformError, match="formule invalide|expression"):
        run(raw(a=["1"]), "derive_column", into="b", expression=expression)


def test_derive_column_requires_numeric_columns():
    with pytest.raises(TransformError, match="n'est pas numérique"):
        run(
            raw(a=["1"]),
            "derive_column",
            into="b",
            expression={"fn": "arith", "op": "+", "left": {"col": "a"}, "right": {"value": 1}},
        )
    with pytest.raises(TransformError, match="introuvable"):
        run(raw(a=["1"]), "derive_column", into="b", expression={"col": "zz"})
