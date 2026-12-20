"""Opérations de structure (section 6.2)."""

import pandas as pd
import pytest

from app.transforms import TransformError, apply_step


def raw(**columns):
    return pd.DataFrame(columns, dtype=object)


def run(df, op, **params):
    return apply_step(df, {"op": op, "params": params})


def test_set_header_row():
    df = raw(A=["Rapport ventes", "Ville", "Conakry", "Kindia"], B=[None, "Montant", "10", "20"])
    result = run(df, "set_header_row", row=1)
    assert list(result.df.columns) == ["Ville", "Montant"]
    assert result.df["Ville"].tolist() == ["Conakry", "Kindia"]
    assert result.rows_affected == 2


def test_set_header_row_out_of_range():
    with pytest.raises(TransformError, match="n'existe pas"):
        run(raw(A=["x"]), "set_header_row", row=5)


def test_set_header_row_negative_is_refused():
    with pytest.raises(TransformError, match="supérieur ou égal"):
        run(raw(A=["x"]), "set_header_row", row=-1)


def test_set_header_row_blank_and_duplicate_names():
    df = raw(A=["Nom", "x"], B=[None, "y"], C=["Nom", "z"])
    result = run(df, "set_header_row", row=0)
    assert list(result.df.columns) == ["Nom", "Colonne 2", "Nom (2)"]


def test_rename_columns():
    result = run(raw(a=["1"], b=["2"]), "rename_columns", mapping={"a": "Âge"})
    assert list(result.df.columns) == ["Âge", "b"]
    assert result.rows_affected == 0


def test_rename_columns_errors():
    with pytest.raises(TransformError, match="introuvable"):
        run(raw(a=["1"]), "rename_columns", mapping={"zz": "y"})
    with pytest.raises(TransformError, match="en double"):
        run(raw(a=["1"], b=["2"]), "rename_columns", mapping={"a": "b"})
    with pytest.raises(TransformError, match="ne peut pas être vide"):
        run(raw(a=["1"]), "rename_columns", mapping={})


def test_drop_rows_by_index_and_condition():
    df = raw(Ville=["Conakry", "Kindia", "Labé", "Boké"], Montant=["10", "20", "30", "-5"])
    result = run(df, "drop_rows", rows=[0])
    assert result.df["Ville"].tolist() == ["Kindia", "Labé", "Boké"]
    result = run(df, "drop_rows", condition={"column": "Montant", "op": "lt", "value": 0})
    assert result.df["Ville"].tolist() == ["Conakry", "Kindia", "Labé"]
    assert result.rows_affected == 1


def test_drop_rows_requires_rows_or_condition():
    with pytest.raises(TransformError, match="indiquez des lignes"):
        run(raw(a=["1"]), "drop_rows")


def test_drop_rows_composite_condition():
    df = raw(Ville=["Conakry", "Kindia", "Labé"], Montant=["10", "20", "30"])
    cond = {
        "all": [
            {"column": "Ville", "op": "ne", "value": "Labé"},
            {"column": "Montant", "op": "ge", "value": "15"},
        ]
    }
    assert run(df, "drop_rows", condition=cond).df["Ville"].tolist() == ["Conakry", "Labé"]


def test_drop_empty_rows():
    df = raw(a=["1", None, "  ", "4"], b=["x", None, None, None])
    result = run(df, "drop_empty_rows")
    assert result.df["a"].tolist() == ["1", "4"]
    assert result.rows_affected == 2


def test_drop_columns():
    result = run(raw(a=["1"], b=["2"], c=["3"]), "drop_columns", columns=["a", "c"])
    assert list(result.df.columns) == ["b"]
    with pytest.raises(TransformError, match="introuvable"):
        run(raw(a=["1"]), "drop_columns", columns=["z"])


def test_fill_down_merged():
    df = raw(Region=["Kindia", None, "", "Labé", None], v=["1", "2", "3", "4", "5"])
    result = run(df, "fill_down_merged", columns=["Region"])
    assert result.df["Region"].tolist() == ["Kindia", "Kindia", "Kindia", "Labé", "Labé"]
    assert result.cells_changed == 3


def test_split_tables_keeps_requested_table():
    df = raw(A=["Conakry", "Kindia", None, "Produit", "Riz"], B=["1", "2", None, "Prix", "500"])
    first = run(df, "split_tables")
    assert first.df["A"].tolist() == ["Conakry", "Kindia"]
    assert "2 tableaux détectés" in first.note
    second = run(df, "split_tables", keep=1)
    assert list(second.df.columns) == ["Produit", "Prix"]
    assert second.df["Prix"].tolist() == ["500"]
    with pytest.raises(TransformError, match="n'existe pas"):
        run(df, "split_tables", keep=4)


def test_remove_total_rows():
    df = raw(
        Ville=["Conakry", "Total", "Kindia", "Sous-total Kindia", "TOTAL GÉNÉRAL", "Totalement"],
        Montant=["1", "2", "3", "4", "5", "6"],
    )
    result = run(df, "remove_total_rows", column="Ville")
    assert result.df["Ville"].tolist() == ["Conakry", "Kindia", "Totalement"]
    everywhere = run(raw(a=["x", "y"], b=["1", "Total"]), "remove_total_rows")
    assert everywhere.df["a"].tolist() == ["x"]


def test_unpivot():
    df = raw(Ville=["Conakry", "Kindia"], Janvier=["10", "20"], Février=["11", "21"])
    result = run(df, "unpivot", id_columns=["Ville"], var_name="Mois", value_name="Ventes")
    assert list(result.df.columns) == ["Ville", "Mois", "Ventes"]
    assert len(result.df) == 4
    assert result.df["Mois"].tolist() == ["Janvier", "Janvier", "Février", "Février"]


def test_unpivot_name_clash():
    with pytest.raises(TransformError, match="différents"):
        run(raw(Ville=["a"], x=["1"]), "unpivot", id_columns=["Ville"], var_name="Ville")


def test_pivot_sum_and_first():
    df = raw(
        Ville=["Conakry", "Conakry", "Kindia"], Mois=["jan", "fév", "jan"], Ventes=["1", "2", "3"]
    )
    wide = run(df, "pivot", index=["Ville"], columns="Mois", values="Ventes", aggfunc="first")
    assert list(wide.df.columns) == ["Ville", "fév", "jan"]
    assert wide.df.loc[wide.df["Ville"] == "Kindia", "fév"].isna().all()
    numeric = run(df, "to_number", column="Ventes").df
    summed = run(numeric, "pivot", index="Ville", columns="Mois", values="Ventes", aggfunc="sum")
    assert summed.df.loc[0, "jan"] == 1


def test_pivot_sum_requires_numbers():
    df = raw(Ville=["a"], Mois=["jan"], Ventes=["x"])
    with pytest.raises(TransformError, match="n'est pas numérique"):
        run(df, "pivot", index=["Ville"], columns="Mois", values="Ventes", aggfunc="sum")
    with pytest.raises(TransformError, match="aggfunc"):
        run(df, "pivot", index=["Ville"], columns="Mois", values="Ventes", aggfunc="median")
