# ruff: noqa: E501
"""Exécuteur de plans d'analyse : filtres, regroupements, périodes, comparaisons, sécurité."""

import datetime as dt

import pandas as pd
import pyarrow.parquet as pq
import pytest

from app.analysis import PlanError, column_values, parse_plan, plan_json_schema, run_plan
from app.analysis.periods import DateRange, previous_range, resolve_relative
from app.datastore import frame_to_table

ROWS = [
    # date, région, sexe, montant, quantité, statut
    ("15/04/2026", "Conakry", "F", "1 000 GNF", "2", "Payé"),
    ("20/05/2026", "Conakry", "M", "2 000", "1", "Payé"),
    ("10/06/2026", "Kindia", "Femme", "3 000", "3", "En retard"),
    ("05/07/2026", "Conakry", "H", "4 000", "4", "Payé"),
    ("18/08/2026", "Kindia", "F", "5 000", "5", "Payé"),
    ("30/09/2026", "Labé", "M", "6 000", "6", None),
    ("02/09/2026", None, "F", "abc", "1", "Payé"),
]


def _write(tmp_path, rows=ROWS, name="v.parquet"):
    df = pd.DataFrame(rows, columns=["Date", "Région", "Sexe", "Montant", "Quantité", "Statut"])
    path = tmp_path / name
    pq.write_table(frame_to_table(df), path)
    return path


@pytest.fixture
def path(tmp_path):
    return _write(tmp_path)


def run(path, **plan):
    return run_plan(plan, path, today=dt.date(2026, 12, 1))


def test_count_and_sum_parse_raw_text(path):
    r = run(
        path, measures=[{"id": "n", "agg": "count"}, {"id": "s", "agg": "sum", "column": "Montant"}]
    )
    assert r["rows"] == [{"n": 7, "s": 21000.0}]
    assert any("Montant" in w for w in r["warnings"])  # « abc » ignoré et signalé
    assert r["chart"] == "kpi"


def test_all_aggregations(path):
    r = run(
        path,
        measures=[
            {"id": "mean", "agg": "mean", "column": "Montant"},
            {"id": "med", "agg": "median", "column": "Montant"},
            {"id": "mn", "agg": "min", "column": "Quantité"},
            {"id": "mx", "agg": "max", "column": "Quantité"},
            {"id": "dist", "agg": "count_distinct", "column": "Région"},
            {"id": "femmes", "agg": "share", "where": [{"column": "Sexe", "op": "female"}]},
            {"id": "q", "agg": "sum", "column": "Quantité", "hidden": True},
            {"id": "s", "agg": "sum", "column": "Montant", "hidden": True},
            {"id": "prix", "agg": "ratio", "of": ["s", "q"]},
            {"id": "ecart", "agg": "difference", "of": ["s", "q"]},
        ],
    )
    row = r["rows"][0]
    assert row["mean"] == 3500 and row["med"] == 3500
    assert row["mn"] == 1 and row["mx"] == 6
    assert row["dist"] == 3
    assert row["femmes"] == pytest.approx(4 / 7)
    assert row["prix"] == pytest.approx(21000 / 22)
    assert row["ecart"] == 21000 - 22
    keys = [c["key"] for c in r["columns"]]
    assert "q" not in keys and "s" not in keys  # mesures intermédiaires masquées


def test_filters_combined(path):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        filters=[
            {"column": "Région", "op": "in", "value": ["conakry", "KINDIA"]},
            {"column": "Montant", "op": "gte", "value": 2000},
            {"column": "Statut", "op": "contains", "value": "pay"},
        ],
    )
    assert r["rows"][0]["n"] == 3  # 2000 Conakry, 4000 Conakry, 5000 Kindia


def test_filter_ops_empty_neq_between_dates(path):
    assert (
        run(
            path,
            measures=[{"id": "n", "agg": "count"}],
            filters=[{"column": "Région", "op": "is_empty"}],
        )["rows"][0]["n"]
        == 1
    )
    assert (
        run(
            path,
            measures=[{"id": "n", "agg": "count"}],
            filters=[{"column": "Région", "op": "neq", "value": "Conakry"}],
        )["rows"][0]["n"]
        == 4
    )
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        filters=[{"column": "Date", "op": "between", "value": ["2026-05-01", "2026-06-30"]}],
    )
    assert r["rows"][0]["n"] == 2
    r = run(
        path, measures=[{"id": "n", "agg": "count"}], filters=[{"column": "Sexe", "op": "male"}]
    )
    assert r["rows"][0]["n"] == 3


def test_group_by_category_sorted_with_missing_label(path):
    r = run(path, measures=[{"id": "n", "agg": "count"}], dimensions=[{"column": "Région"}])
    assert r["rows"][0] == {"d0": "Conakry", "n": 3}
    assert {"d0": "Non renseigné", "n": 1} in r["rows"]
    assert r["chart"] == "donut"  # trois parts d'un tout


def test_top_n_and_percent_of_total(path):
    r = run(
        path,
        measures=[{"id": "p", "agg": "percent_of_total", "column": "Montant"}],
        dimensions=[{"column": "Région"}],
        sort=[{"by": "p", "direction": "desc"}],
        limit=2,
    )
    assert len(r["rows"]) == 2 and r["rows"][0]["d0"] == "Kindia"
    assert r["rows"][0]["p"] == pytest.approx(8000 / 21000)


@pytest.mark.parametrize(
    "bucket,first,count",
    [
        ("month", "avr. 2026", 6),
        ("quarter", "T2 2026", 2),
        ("semester", "S1 2026", 2),
        ("year", "2026", 1),
        ("day", "15 avr. 2026", 7),
        ("week", "sem. 16 2026", 7),
    ],
)
def test_time_buckets(path, bucket, first, count):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        dimensions=[{"column": "Date", "bucket": bucket}],
    )
    assert r["rows"][0]["d0"] == first
    assert len(r["rows"]) == count
    if bucket == "month":
        assert r["chart"] == "line"


def test_numeric_bins_and_two_dimensions(path):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        dimensions=[{"column": "Quantité", "bins": [2, 4]}, {"column": "Sexe"}],
    )
    labels = [row["d0"] for row in r["rows"]]
    assert labels[0] == "< 2" and labels[-1] == "≥ 4"
    assert r["chart"] == "stacked_bar"


def test_absolute_and_relative_period(path):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        period={"column": "Date", "start": "2026-07-01", "end": "2026-09-30"},
    )
    assert r["rows"][0]["n"] == 4
    assert r["period"]["label"] == "T3 2026"
    # Période relative ancrée sur la dernière date des données (30/09/2026).
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        period={"column": "Date", "relative": "this_quarter"},
    )
    assert r["rows"][0]["n"] == 4
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        period={"column": "Date", "relative": "last_quarter"},
    )
    assert r["rows"][0]["n"] == 3


def test_compare_previous_period_t3_vs_t2(path):
    r = run(
        path,
        measures=[{"id": "ca", "agg": "sum", "column": "Montant", "label": "CA"}],
        period={"column": "Date", "start": "2026-07-01", "end": "2026-09-30"},
        comparison={"type": "previous_period"},
    )
    row = r["rows"][0]
    assert row["ca__a"] == 6000 and row["ca__b"] == 15000
    assert row["ca__diff"] == 9000 and row["ca__pct"] == pytest.approx(1.5)
    assert r["periods"]["a"]["label"] == "T2 2026" and r["periods"]["b"]["label"] == "T3 2026"
    assert "CA" in r["summary"]


def test_compare_two_free_periods_by_category(path):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        dimensions=[{"column": "Région"}],
        period={"column": "Date", "start": "2026-07-01", "end": "2026-09-30"},
        comparison={
            "type": "periods",
            "period": {"column": "Date", "start": "2026-04-01", "end": "2026-06-30"},
        },
    )
    by = {row["d0"]: row for row in r["rows"]}
    assert by["Conakry"]["n__a"] == 2 and by["Conakry"]["n__b"] == 1
    assert by["Labé"]["n__a"] is None and by["Labé"]["n__b"] == 1


def test_compare_versions(tmp_path):
    a = _write(tmp_path, ROWS[:3], "a.parquet")
    b = _write(tmp_path, ROWS, "b.parquet")
    r = run_plan(
        {"measures": [{"id": "n", "agg": "count"}], "comparison": {"type": "versions"}},
        b,
        compare_path=a,
    )
    assert r["rows"][0]["n__a"] == 3 and r["rows"][0]["n__b"] == 7


def test_compare_versions_requires_same_structure(tmp_path):
    a = tmp_path / "a.parquet"
    pq.write_table(frame_to_table(pd.DataFrame({"Autre": ["1"]})), a)
    b = _write(tmp_path)
    with pytest.raises(PlanError, match="même structure"):
        run_plan(
            {
                "measures": [{"id": "s", "agg": "sum", "column": "Montant"}],
                "comparison": {"type": "versions"},
            },
            b,
            compare_path=a,
        )


def test_having_and_count_groups(path):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        dimensions=[{"column": "Région"}],
        having=[{"measure": "n", "op": "gte", "value": 2}],
        count_groups=True,
    )
    assert r["rows"] == [{"n_groupes": 2}]


def test_years_since_transform(tmp_path):
    df = pd.DataFrame({"Embauche": ["2016-12-01", "2021-12-01"]})
    p = tmp_path / "rh.parquet"
    pq.write_table(frame_to_table(df), p)
    r = run_plan(
        {
            "measures": [
                {"id": "a", "agg": "mean", "column": "Embauche", "transform": "years_since"}
            ],
            "reference_date": "2026-12-01",
        },
        p,
    )
    assert r["rows"][0]["a"] == pytest.approx(7.5, abs=0.01)


def test_method_and_code_are_generated(path):
    r = run_plan(
        {
            "measures": [{"id": "ca", "agg": "sum", "column": "Montant"}],
            "dimensions": [{"column": "Date", "bucket": "month"}],
            "filters": [{"column": "Région", "op": "eq", "value": "Conakry"}],
        },
        path,
        include_code=True,
    )
    text = " ".join(r["method"])
    assert "Somme" in text or "somme" in text
    assert "Région" in text and "mois" in text
    assert "GROUP BY ALL" in r["code"]["sql"]
    assert "groupby" in r["code"]["python"]
    compile(r["code"]["python"], "<analyse>", "exec")


# --------------------------------------------------------------------------- sécurité


INJECTIONS = [
    'Montant"; DROP TABLE t; --',
    "Montant') or 1=1 --",
    "x\" from read_csv('/etc/passwd') --",
]


@pytest.mark.parametrize("bad", INJECTIONS)
def test_injection_in_column_names_is_refused(path, bad):
    with pytest.raises(PlanError, match="n'existe pas"):
        run(path, measures=[{"id": "s", "agg": "sum", "column": bad}])
    with pytest.raises(PlanError, match="n'existe pas"):
        run(path, measures=[{"id": "n", "agg": "count"}], dimensions=[{"column": bad}])


@pytest.mark.parametrize("bad", ["'; DROP TABLE t; --", "Conakry' OR '1'='1", "%", "_", "\\"])
def test_injection_in_values_is_bound(path, bad):
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        filters=[{"column": "Région", "op": "eq", "value": bad}],
    )
    assert r["rows"][0]["n"] == 0
    r = run(
        path,
        measures=[{"id": "n", "agg": "count"}],
        filters=[{"column": "Région", "op": "contains", "value": bad}],
    )
    assert r["rows"][0]["n"] == 0


def test_column_named_like_sql_works_when_it_exists(tmp_path):
    weird = 'Montant"; DROP TABLE t; --'
    p = tmp_path / "w.parquet"
    pq.write_table(frame_to_table(pd.DataFrame({weird: ["1", "2"]})), p)
    r = run_plan({"measures": [{"id": "s", "agg": "sum", "column": weird}]}, p)
    assert r["rows"][0]["s"] == 3


def test_raw_sql_or_unknown_fields_are_rejected():
    with pytest.raises(PlanError, match="non autorisé"):
        parse_plan({"measures": [{"id": "n", "agg": "count"}], "sql": "select 1"})
    with pytest.raises(PlanError):
        parse_plan({"measures": [{"id": "n", "agg": "count(*)); drop"}]})
    with pytest.raises(PlanError, match="identifiant"):
        parse_plan({"measures": [{"id": "N; drop", "agg": "count"}]})


def test_plan_validation_messages_are_french():
    with pytest.raises(PlanError) as exc:
        parse_plan({"measures": [{"id": "s", "agg": "sum"}]})
    assert "demande une colonne" in str(exc.value)
    with pytest.raises(PlanError, match="définie avant"):
        parse_plan({"measures": [{"id": "r", "agg": "ratio", "of": ["a", "b"]}]})
    with pytest.raises(PlanError, match="période"):
        parse_plan(
            {"measures": [{"id": "n", "agg": "count"}], "comparison": {"type": "previous_period"}}
        )


def test_json_schema_is_exported():
    schema = plan_json_schema()
    assert schema["type"] == "object"
    assert "measures" in schema["properties"]
    assert schema.get("additionalProperties") is False


def test_column_values(path):
    v = column_values(path, "Région")
    assert v["values"][0] == {"value": "Conakry", "count": 3}
    assert v["distinct"] == 3


def test_period_helpers():
    t3 = DateRange(dt.date(2026, 7, 1), dt.date(2026, 9, 30))
    assert previous_range(t3) == DateRange(dt.date(2026, 4, 1), dt.date(2026, 6, 30))
    assert resolve_relative("last_month", dt.date(2026, 3, 15)) == DateRange(
        dt.date(2026, 2, 1), dt.date(2026, 2, 28)
    )
    free = DateRange(dt.date(2026, 3, 10), dt.date(2026, 3, 19))
    assert previous_range(free) == DateRange(dt.date(2026, 2, 28), dt.date(2026, 3, 9))


def test_quartiles_for_box_plot(tmp_path):
    import pandas as pd

    path = tmp_path / "q.parquet"
    pd.DataFrame({"r": ["A"] * 5, "v": [1.0, 2.0, 3.0, 4.0, 5.0]}).to_parquet(path)
    plan = {
        "measures": [{"id": a, "agg": a, "column": "v"} for a in ("min", "q1", "median", "q3", "max")],
        "dimensions": [{"column": "r"}],
        "chart": "boxplot",
    }  # fmt: skip
    result = run_plan(plan, path)
    assert result["chart"] == "boxplot"
    assert [result["rows"][0][a] for a in ("min", "q1", "median", "q3", "max")] == [1, 2, 3, 4, 5]
