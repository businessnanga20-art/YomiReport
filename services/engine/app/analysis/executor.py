# ruff: noqa: E501
"""Exécution d'un plan d'analyse avec DuckDB sur une version Parquet.

Sécurité : le SQL est entièrement construit ici. Les colonnes du fichier sont
chargées dans une table Arrow aux noms générés (``c0``, ``c1``…) ; les noms de
colonnes fournis par l'utilisateur ou l'IA ne sont jamais interpolés dans la
requête, et toutes les valeurs passent par des paramètres liés.
"""

from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import duckdb
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from app.analysis.columns import (
    Kind,
    parse_scalar_date,
    parse_scalar_number,
    schema_columns,
    typed_column,
)
from app.analysis.periods import (
    DateRange,
    bucket_label,
    previous_range,
    resolve_relative,
    same_period_last_year,
)
from app.analysis.periods import label as period_label
from app.analysis.plan import (
    AnalysisPlan,
    Dimension,
    Filter,
    Measure,
    Period,
    PlanError,
    parse_plan,
)
from app.datastore import json_value
from app.profiling.values import FALSE_TOKENS, TRUE_TOKENS

MAX_ROWS = 5000
MISSING_LABEL = "Non renseigné"

FEMALE_TOKENS = (
    "f",
    "femme",
    "femmes",
    "feminin",
    "female",
    "fille",
    "filles",
    "w",
    "woman",
    "women",
)
MALE_TOKENS = (
    "m",
    "h",
    "homme",
    "hommes",
    "masculin",
    "male",
    "garcon",
    "garcons",
    "man",
    "men",
)

AGG_LABELS = {
    "count": "Nombre de lignes",
    "count_distinct": "Nombre de valeurs distinctes de",
    "sum": "Somme de",
    "mean": "Moyenne de",
    "median": "Médiane de",
    "min": "Minimum de",
    "max": "Maximum de",
    "q1": "Premier quartile de",
    "q3": "Troisième quartile de",
    "share": "Part des lignes",
    "percent_of_total": "Part du total",
    "ratio": "Rapport",
    "difference": "Écart",
}
OP_LABELS = {
    "eq": "est égal à",
    "neq": "est différent de",
    "in": "fait partie de",
    "not_in": "ne fait pas partie de",
    "gt": "est supérieur à",
    "gte": "est supérieur ou égal à",
    "lt": "est inférieur à",
    "lte": "est inférieur ou égal à",
    "between": "est compris entre",
    "contains": "contient",
    "not_contains": "ne contient pas",
    "is_empty": "est vide",
    "not_empty": "est renseigné",
    "female": "désigne une femme",
    "male": "désigne un homme",
    "yes": "vaut « oui »",
    "no": "vaut « non »",
}
BUCKET_LABELS = {
    "day": "jour",
    "week": "semaine",
    "month": "mois",
    "quarter": "trimestre",
    "semester": "semestre",
    "year": "année",
}


# --------------------------------------------------------------------------- utilitaires


def fmt_number(value: float | int | None, kind: str = "number") -> str:
    """Nombre au format français : 1 250 000 · 12,5 %."""
    if value is None or (isinstance(value, float) and (math.isnan(value) or math.isinf(value))):
        return "—"
    if kind == "percent":
        return fmt_number(value * 100, "number") + " %"
    digits = 0 if float(value).is_integer() or abs(value) >= 1000 else 2
    if 0 < abs(value) < 1 and digits:
        digits = 3
    text = f"{value:,.{digits}f}".replace(",", " ").replace(".", ",")
    if "," in text:
        text = text.rstrip("0").rstrip(",")
    return text.replace(" ", " ")


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _strip_accents_lower(text: str) -> str:
    from app.profiling.values import strip_accents

    return strip_accents(str(text)).lower().strip()


def _is_iso_date(value: Any) -> bool:
    if isinstance(value, dt.date):
        return True
    if not isinstance(value, str) or len(value) < 8:
        return False
    try:
        dt.date.fromisoformat(value.strip()[:10])
        return value.strip()[4] == "-"
    except ValueError:
        return False


# --------------------------------------------------------------------------- contexte


@dataclass
class _Ctx:
    """Colonnes chargées et paramètres liés d'une requête."""

    path: Path
    schema: dict[str, str]
    aliases: dict[tuple[str, str], str] = field(default_factory=dict)
    params: dict[str, Any] = field(default_factory=dict)

    def col(self, name: str, kind: Kind) -> str:
        if name not in self.schema:
            raise PlanError(f"La colonne « {name} » n'existe pas dans ce jeu de données.")
        key = (name, kind)
        if key not in self.aliases:
            self.aliases[key] = f"c{len(self.aliases)}"
        return f'"{self.aliases[key]}"'

    def param(self, value: Any) -> str:
        name = f"p{len(self.params)}"
        self.params[name] = value
        return f"${name}"

    def table(self) -> pa.Table:
        arrays = {alias: typed_column(self.path, n, k) for (n, k), alias in self.aliases.items()}
        if not arrays:
            n = pq.read_metadata(str(self.path)).num_rows
            return pa.table({"_": pa.nulls(n, pa.int8())})
        return pa.table(arrays)


def _filter_kind(f: Filter, schema: dict[str, str]) -> Kind:
    if f.op in {"gt", "gte", "lt", "lte", "between"}:
        values = f.value if isinstance(f.value, list) else [f.value]
        if all(_is_iso_date(v) for v in values):
            return "date"
        return "number"
    if f.op in {"eq", "neq", "in", "not_in"}:
        values = f.value if isinstance(f.value, list) else [f.value]
        if schema.get(f.column) == "date" and all(_is_iso_date(v) for v in values):
            return "date"
        if schema.get(f.column) == "number" and all(
            isinstance(v, (int, float)) and not isinstance(v, bool) for v in values
        ):
            return "number"
    return "text"


def _filter_sql(f: Filter, ctx: _Ctx) -> str:
    kind = _filter_kind(f, ctx.schema)
    c = ctx.col(f.column, kind)
    op = f.op
    if op == "is_empty":
        return f"({c} is null)"
    if op == "not_empty":
        return f"({c} is not null)"
    if op in {"female", "male", "yes", "no"}:
        tokens = {
            "female": FEMALE_TOKENS,
            "male": MALE_TOKENS,
            "yes": tuple(sorted(TRUE_TOKENS)),
            "no": tuple(sorted(FALSE_TOKENS)),
        }[op]
        return f"(strip_accents(lower({c})) in ({', '.join(ctx.param(t) for t in tokens)}))"
    if op in {"contains", "not_contains"}:
        values = f.value if isinstance(f.value, list) else [f.value]
        parts = [
            f"strip_accents(lower({c})) like {ctx.param('%' + _escape_like(_strip_accents_lower(str(v))) + '%')} escape '\\'"
            for v in values
        ]
        joined = " or ".join(parts)
        return f"({joined})" if op == "contains" else f"(coalesce(not ({joined}), true))"

    def conv(v: Any) -> Any:
        if kind == "number":
            n = parse_scalar_number(v)
            if n is None:
                raise PlanError(
                    f"La valeur « {v} » du filtre sur « {f.column} » n'est pas un nombre."
                )
            return n
        if kind == "date":
            d = parse_scalar_date(v)
            if d is None:
                raise PlanError(
                    f"La valeur « {v} » du filtre sur « {f.column} » n'est pas une date."
                )
            return d
        return (
            _strip_accents_lower(" ".join(str(v).split()))
            if not isinstance(v, bool)
            else ("oui" if v else "non")
        )

    expr = f"strip_accents(lower({c}))" if kind == "text" else c
    if op in {"eq", "neq"}:
        p = ctx.param(conv(f.value))
        return f"({expr} = {p})" if op == "eq" else f"({expr} is null or {expr} <> {p})"
    if op in {"in", "not_in"}:
        values = f.value if isinstance(f.value, list) else [f.value]
        inner = ", ".join(ctx.param(conv(v)) for v in values)
        return (
            f"({expr} in ({inner}))"
            if op == "in"
            else f"({expr} is null or {expr} not in ({inner}))"
        )
    if op == "between":
        lo, hi = f.value  # type: ignore[misc]
        return f"({c} between {ctx.param(conv(lo))} and {ctx.param(conv(hi))})"
    if kind == "text":
        # Comparaison d'ordre sur du texte : interprétée numériquement.
        kind = "number"
        c = ctx.col(f.column, "number")
    sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
    return f"({c} {sym} {ctx.param(conv(f.value))})"


def _where(filters: list[Filter], ctx: _Ctx) -> str:
    return " and ".join(_filter_sql(f, ctx) for f in filters) if filters else ""


def _value_expr(column: str, transform: str | None, ctx: _Ctx, ref: dt.date) -> str:
    if transform:
        c = ctx.col(column, "date")
        days = f"date_diff('day', {c}, {ctx.param(ref)}::DATE)"
        return f"({days} / 365.25)" if transform == "years_since" else f"({days})::DOUBLE"
    return ctx.col(column, "number")


def _bin_labels(bins: list[float]) -> list[str]:
    ints = all(float(b).is_integer() for b in bins)

    def f(v: float) -> str:
        return fmt_number(int(v) if ints else v).replace(" ", " ")

    labels = [f"< {f(bins[0])}"]
    for a, b in zip(bins, bins[1:], strict=False):
        labels.append(f"{f(a)} – {f(b - 1)}" if ints else f"{f(a)} – < {f(b)}")
    labels.append(f"≥ {f(bins[-1])}")
    return labels


def _dimension_sql(d: Dimension, ctx: _Ctx, ref: dt.date) -> tuple[str, str | None]:
    """Expression de regroupement et éventuelle expression d'ordre."""
    if d.bucket:
        c = ctx.col(d.column, "date")
        exprs = {
            "day": f"strftime({c}, '%Y-%m-%d')",
            "week": f"strftime({c}, '%G-W%V')",
            "month": f"strftime({c}, '%Y-%m')",
            "quarter": f"(cast(year({c}) as varchar) || '-T' || cast(quarter({c}) as varchar))",
            "semester": f"(cast(year({c}) as varchar) || '-S' || case when month({c}) <= 6 then '1' else '2' end)",
            "year": f"cast(year({c}) as varchar)",
        }
        return exprs[d.bucket], None
    if d.bins is not None:
        v = _value_expr(d.column, d.transform, ctx, ref)
        labels = _bin_labels(d.bins)
        lab = ["case when " + v + " is null then null"]
        ordx = ["case when " + v + " is null then 999"]
        for i, b in enumerate(d.bins):
            pb = ctx.param(float(b))
            lab.append(f"when {v} < {pb} then {ctx.param(labels[i])}")
            ordx.append(f"when {v} < {pb} then {i}")
        lab.append(f"else {ctx.param(labels[-1])} end")
        ordx.append(f"else {len(d.bins)} end")
        return " ".join(lab), " ".join(ordx)
    if d.transform:
        v = _value_expr(d.column, d.transform, ctx, ref)
        return f"cast(floor({v}) as varchar)", f"floor({v})"
    return ctx.col(d.column, "text"), None


# --------------------------------------------------------------------------- requête


@dataclass
class _Query:
    sql: str
    params: dict[str, Any]
    ctx: _Ctx
    dim_keys: list[str]
    measure_ids: list[str]


def _build(plan: AnalysisPlan, ctx: _Ctx, rng: DateRange | None, ref: dt.date) -> _Query:
    where_parts: list[str] = []
    w = _where(plan.filters, ctx)
    if w:
        where_parts.append(w)
    if plan.period and rng is not None:
        pc_ = ctx.col(plan.period.column, "date")
        where_parts.append(f"({pc_} between {ctx.param(rng.start)} and {ctx.param(rng.end)})")
    where_sql = f"where {' and '.join(where_parts)}" if where_parts else ""

    dim_select: list[str] = []
    dim_keys: list[str] = []
    order_dims: list[str] = []
    for i, d in enumerate(plan.dimensions):
        expr, ordx = _dimension_sql(d, ctx, ref)
        dim_select.append(f"{expr} as d{i}")
        dim_keys.append(f"d{i}")
        if ordx is not None:
            dim_select.append(f"min({ordx}) as o{i}")
            order_dims.append(f"o{i}")
        else:
            order_dims.append(f"d{i}")
    agg_select: list[str] = []
    calc: dict[str, str] = {}
    for j, m in enumerate(plan.measures):
        alias = f"m{j}"
        filt = ""
        if m.where and m.agg != "share":
            filt = f" filter (where {_where(m.where, ctx)})"
        if m.agg == "count":
            agg_select.append(f"count(*){filt} as {alias}")
            calc[m.id] = alias
        elif m.agg == "count_distinct":
            agg_select.append(f"count(distinct {ctx.col(m.column or '', 'text')}){filt} as {alias}")
            calc[m.id] = alias
        elif m.agg in {"sum", "mean", "median", "min", "max"}:
            fn = {"sum": "sum", "mean": "avg", "median": "median", "min": "min", "max": "max"}[
                m.agg
            ]
            v = _value_expr(m.column or "", m.transform, ctx, ref)
            agg_select.append(f"{fn}({v}){filt} as {alias}")
            calc[m.id] = alias
        elif m.agg in {"q1", "q3"}:
            v = _value_expr(m.column or "", m.transform, ctx, ref)
            q = "0.25" if m.agg == "q1" else "0.75"
            agg_select.append(f"quantile_cont({v}, {q}){filt} as {alias}")
            calc[m.id] = alias
        elif m.agg == "share":
            cond = _where(m.where, ctx)
            if m.column:
                v = _value_expr(m.column, m.transform, ctx, ref)
                agg_select.append(
                    f"(sum({v}) filter (where {cond}))::DOUBLE / nullif(sum({v}), 0) as {alias}"
                )
            else:
                agg_select.append(
                    f"(count(*) filter (where {cond}))::DOUBLE / nullif(count(*), 0) as {alias}"
                )
            calc[m.id] = alias
        elif m.agg == "percent_of_total":
            if m.column:
                v = _value_expr(m.column, m.transform, ctx, ref)
                agg_select.append(f"sum({v}){filt} as {alias}")
            else:
                agg_select.append(f"count(*){filt} as {alias}")
            calc[m.id] = f"({alias})::DOUBLE / nullif(sum({alias}) over (), 0)"
        else:
            a, b = (calc[x] for x in m.of or [])
            if m.agg == "ratio":
                calc[m.id] = f"(({a})::DOUBLE / nullif(({b})::DOUBLE, 0))"
            else:
                calc[m.id] = f"(({a})::DOUBLE - ({b})::DOUBLE)"

    group = "group by all" if plan.dimensions else ""
    agg_sql = f"select {', '.join(dim_select + agg_select) or 'count(*) as m_rows'} from t {where_sql} {group}"
    calc_cols = [*dim_keys] + [o for o in order_dims if o.startswith("o")]
    measure_ids = [m.id for m in plan.measures]
    calc_select = calc_cols + [f"{calc[mid]} as m_{k}" for k, mid in enumerate(measure_ids)]
    calc_sql = f"select {', '.join(calc_select)} from agg"

    having: list[str] = []
    for h in plan.having:
        k = measure_ids.index(h.measure)
        sym = {"eq": "=", "neq": "<>", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[h.op]
        having.append(f"m_{k} {sym} {ctx.param(float(h.value))}")
    having_sql = f"where {' and '.join(having)}" if having else ""

    order: list[str] = []
    for s in plan.sort:
        if s.by in measure_ids:
            order.append(f"m_{measure_ids.index(s.by)} {s.direction} nulls last")
            continue
        matched = [i for i, d in enumerate(plan.dimensions) if s.by in {d.column, f"d{i}"}]
        if not matched:
            raise PlanError(f"Le tri cite « {s.by} », qui n'est ni une mesure ni un regroupement.")
        order.append(f"{order_dims[matched[0]]} {s.direction} nulls last")
    if not order and plan.dimensions:
        ordered = any(d.bucket or d.bins is not None or d.transform for d in plan.dimensions)
        if ordered:
            order = [f"{o} asc nulls last" for o in order_dims]
        else:
            first = next(k for k, m in enumerate(plan.measures) if not m.hidden)
            order = [f"m_{first} desc nulls last"] + [f"{o} asc nulls last" for o in order_dims]
    order_sql = f"order by {', '.join(order)}" if order else ""
    limit = min(plan.limit or MAX_ROWS, MAX_ROWS)

    final = (
        f"with agg as ({agg_sql}), calc as ({calc_sql}) select * from calc {having_sql} {order_sql}"
    )
    if plan.count_groups:
        final = f"select count(*) as m_0 from ({final})"
    else:
        final += f" limit {int(limit) + 1}"
    return _Query(final, ctx.params, ctx, dim_keys, measure_ids)


# --------------------------------------------------------------------------- exécution


@dataclass
class _Raw:
    rows: list[dict[str, Any]]
    truncated: bool
    rows_considered: int


def _execute(plan: AnalysisPlan, path: Path, rng: DateRange | None, ref: dt.date) -> _Raw:
    ctx = _Ctx(path, schema_columns(path))
    q = _build(plan, ctx, rng, ref)
    table = ctx.table()
    con = duckdb.connect()
    try:
        con.register("t", table)
        cur = con.execute(q.sql, q.params)
        names = [d[0] for d in cur.description]
        fetched = cur.fetchall()
        # Lignes retenues par les filtres et la période (transparence de la méthode).
        considered = _count_rows(con, plan, ctx, rng)
    finally:
        con.close()
    limit = min(plan.limit or MAX_ROWS, MAX_ROWS)
    truncated = not plan.count_groups and len(fetched) > limit
    fetched = fetched[:limit] if not plan.count_groups else fetched
    rows: list[dict[str, Any]] = []
    for r in fetched:
        rec = dict(zip(names, r, strict=True))
        out: dict[str, Any] = {}
        if plan.count_groups:
            out["n_groupes"] = int(rec["m_0"] or 0)
        else:
            for i, d in enumerate(plan.dimensions):
                v = rec[f"d{i}"]
                if d.bucket:
                    v = bucket_label(d.bucket, v)
                out[f"d{i}"] = MISSING_LABEL if v is None else json_value(v)
            for k, mid in enumerate(q.measure_ids):
                out[mid] = json_value(rec[f"m_{k}"])
        rows.append(out)
    return _Raw(rows, truncated, considered)


def _count_rows(
    con: duckdb.DuckDBPyConnection, plan: AnalysisPlan, ctx: _Ctx, rng: DateRange | None
) -> int:
    sub = _Ctx(ctx.path, ctx.schema, dict(ctx.aliases), {})
    parts: list[str] = []
    w = _where(plan.filters, sub)
    if w:
        parts.append(w)
    if plan.period and rng is not None:
        c = sub.col(plan.period.column, "date")
        parts.append(f"({c} between {sub.param(rng.start)} and {sub.param(rng.end)})")
    if sub.aliases.keys() - ctx.aliases.keys():  # ne devrait pas arriver
        return -1
    sql = f"select count(*) from t {'where ' + ' and '.join(parts) if parts else ''}"
    return int(con.execute(sql, sub.params).fetchone()[0])


def _anchor(period: Period, path: Path, today: dt.date) -> dt.date:
    if period.anchor == "today":
        return today
    if period.column not in schema_columns(path):
        raise PlanError(f"La colonne « {period.column} » n'existe pas dans ce jeu de données.")
    arr = typed_column(path, period.column, "date")
    mx = pc.max(arr).as_py()
    if mx is None:
        raise PlanError(f"La colonne « {period.column} » ne contient aucune date exploitable.")
    return mx


def resolve_period(period: Period | None, path: Path, today: dt.date) -> DateRange | None:
    if period is None:
        return None
    if period.relative:
        return resolve_relative(period.relative, _anchor(period, path, today))
    if period.start is None and period.end is None:
        return None
    start = period.start or dt.date(1, 1, 1)
    end = period.end or dt.date(9999, 12, 31)
    return DateRange(start, end)


# --------------------------------------------------------------------------- description


def _measure_text(m: Measure, plan: AnalysisPlan) -> str:
    name = m.label or m.id
    if m.agg == "count":
        base = "nombre de lignes"
    elif m.agg in {"ratio", "difference"}:
        a, b = m.of or ["", ""]
        la = next((x.label or x.id for x in plan.measures if x.id == a), a)
        lb = next((x.label or x.id for x in plan.measures if x.id == b), b)
        base = f"« {la} » {'divisé par' if m.agg == 'ratio' else 'moins'} « {lb} »"
    elif m.agg == "share":
        cond = " et ".join(_filter_text(f) for f in m.where)
        what = f"de la somme de « {m.column} »" if m.column else "des lignes"
        base = f"part {what} pour lesquelles {cond}"
    elif m.agg == "percent_of_total":
        base = f"part de chaque groupe dans le total ({'somme de « ' + m.column + ' »' if m.column else 'nombre de lignes'})"
    else:
        target = f"« {m.column} »"
        if m.transform == "years_since":
            target = f"l'ancienneté en années depuis {target}"
        elif m.transform == "days_since":
            target = f"le nombre de jours depuis {target}"
        base = f"{AGG_LABELS[m.agg].lower()} {target}"
    if m.where and m.agg != "share":
        base += " (lignes où " + " et ".join(_filter_text(f) for f in m.where) + ")"
    return f"{name} : {base}"


def _filter_text(f: Filter) -> str:
    v = f.value
    if isinstance(v, list):
        if f.op == "between":
            vt = f"{v[0]} et {v[1]}"
        else:
            vt = ", ".join(f"« {x} »" for x in v)
    elif v is None:
        vt = ""
    else:
        vt = f"« {v} »"
    return f"« {f.column} » {OP_LABELS[f.op]}{(' ' + vt) if vt else ''}"


def _dimension_text(d: Dimension) -> str:
    if d.bucket:
        return f"par {BUCKET_LABELS[d.bucket]} de « {d.column} »"
    if d.bins is not None:
        what = "tranche d'années écoulées depuis" if d.transform else "tranche de"
        return f"par {what} « {d.column} » ({', '.join(_bin_labels(d.bins))})"
    return f"par « {d.column} »"


def describe(
    plan: AnalysisPlan, rng: DateRange | None, ref_rng: DateRange | None, considered: int | None
) -> list[str]:
    lines = ["Calcul — " + "; ".join(_measure_text(m, plan) for m in plan.measures if not m.hidden)]
    hidden = [m for m in plan.measures if m.hidden]
    if hidden:
        lines.append(
            "Mesures intermédiaires — " + "; ".join(_measure_text(m, plan) for m in hidden)
        )
    if plan.filters:
        lines.append("Filtres — " + " ; ".join(_filter_text(f) for f in plan.filters))
    if plan.period:
        if rng:
            lines.append(f"Période — {period_label(rng)} (colonne « {plan.period.column} »)")
        else:
            lines.append(f"Période — toutes les dates (colonne « {plan.period.column} »)")
    if plan.dimensions:
        lines.append("Regroupement — " + ", ".join(_dimension_text(d) for d in plan.dimensions))
    if plan.having:
        lines.append(
            "Groupes retenus — "
            + " et ".join(
                f"{h.measure} {OP_LABELS[h.op]} {fmt_number(h.value)}" for h in plan.having
            )
        )
    if plan.count_groups:
        lines.append("Résultat — nombre de groupes qui respectent ces conditions")
    if plan.limit:
        lines.append(f"Limite — les {plan.limit} premiers résultats")
    if plan.comparison and ref_rng:
        lines.append(
            f"Comparaison — {period_label(ref_rng)} (A) comparé à {period_label(rng) if rng else 'la période analysée'} (B)"
        )
    if plan.comparison and plan.comparison.type == "versions":
        lines.append("Comparaison — version de référence (A) comparée à la version analysée (B)")
    if considered is not None and considered >= 0:
        lines.append(f"Lignes prises en compte — {fmt_number(considered)}")
    return lines


# --------------------------------------------------------------------------- API publique


def _columns_meta(plan: AnalysisPlan) -> list[dict[str, Any]]:
    cols: list[dict[str, Any]] = []
    if plan.count_groups:
        return [
            {
                "key": "n_groupes",
                "label": plan.title or "Nombre de groupes",
                "role": "measure",
                "type": "integer",
            }
        ]
    for i, d in enumerate(plan.dimensions):
        label = d.label or (f"{d.column} ({BUCKET_LABELS[d.bucket]})" if d.bucket else d.column)
        cols.append(
            {
                "key": f"d{i}",
                "label": label,
                "role": "dimension",
                "type": "period" if d.bucket else ("range" if d.bins is not None else "text"),
                "column": d.column,
                "bucket": d.bucket,
            }
        )
    for m in plan.measures:
        if m.hidden:
            continue
        typ = "number"
        if m.agg in {"count", "count_distinct"}:
            typ = "integer"
        elif m.agg in {"share", "percent_of_total"}:
            typ = "percent"
        cols.append(
            {
                "key": m.id,
                "label": m.label or AGG_LABELS[m.agg] + (f" « {m.column} »" if m.column else ""),
                "role": "measure",
                "type": typ,
                "agg": m.agg,
            }
        )
    return cols


def suggest_chart(plan: AnalysisPlan) -> str:
    if plan.chart:
        return plan.chart
    if plan.count_groups or not plan.dimensions:
        return "kpi"
    if plan.comparison:
        return "bar"
    if len(plan.dimensions) >= 2:
        return "stacked_bar" if plan.dimensions[0].bucket or len(plan.dimensions) == 2 else "pivot"
    d = plan.dimensions[0]
    if d.bucket:
        return "line"
    if any(m.agg == "percent_of_total" for m in plan.measures):
        return "donut"
    return "bar"


def _pct(a: Any, b: Any) -> float | None:
    if a is None or b is None or not isinstance(a, (int, float)) or a == 0:
        return None
    return (b - a) / abs(a)


def _diff(a: Any, b: Any) -> float | None:
    if a is None or b is None or not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
        return None
    return b - a


def _merge(plan: AnalysisPlan, a: _Raw, b: _Raw) -> list[dict[str, Any]]:
    visible = (
        [m.id for m in plan.measures if not m.hidden] if not plan.count_groups else ["n_groupes"]
    )
    dkeys = [f"d{i}" for i in range(len(plan.dimensions))] if not plan.count_groups else []
    index_a = {tuple(r.get(k) for k in dkeys): r for r in a.rows}
    index_b = {tuple(r.get(k) for k in dkeys): r for r in b.rows}
    keys = list(index_b) + [k for k in index_a if k not in index_b]
    out: list[dict[str, Any]] = []
    for key in keys:
        ra, rb = index_a.get(key), index_b.get(key)
        rec = {k: v for k, v in zip(dkeys, key, strict=True)}
        for mid in visible:
            va = ra.get(mid) if ra else None
            vb = rb.get(mid) if rb else None
            rec[f"{mid}__a"] = va
            rec[f"{mid}__b"] = vb
            rec[f"{mid}__diff"] = _diff(va, vb)
            rec[f"{mid}__pct"] = _pct(va, vb)
        out.append(rec)
    return out


def summarize(
    plan: AnalysisPlan,
    columns: list[dict[str, Any]],
    rows: list[dict[str, Any]],
    rng: DateRange | None,
    comparison: bool,
) -> str:
    measures = [c for c in columns if c["role"] == "measure"]
    if not measures:
        return ""
    m = measures[0]
    when = f" ({period_label(rng)})" if rng else ""
    if not rows:
        return "Aucune donnée ne correspond à ces critères."
    if comparison and not plan.dimensions:
        r = rows[0]
        a, b, pct = r.get(f"{m['key']}__a"), r.get(f"{m['key']}__b"), r.get(f"{m['key']}__pct")
        trend = ""
        if pct is not None:
            trend = f", soit {'+' if pct >= 0 else '−'}{fmt_number(abs(pct), 'percent')}"
        return (
            f"{m['label']} : {fmt_number(b, m['type'])} contre {fmt_number(a, m['type'])}{trend}."
        )
    if comparison:
        return f"Comparaison de « {m['label']} » sur {len(rows)} groupe(s)."
    if not plan.dimensions or plan.count_groups:
        return f"{m['label']}{when} : {fmt_number(rows[0].get(m['key']), m['type'])}."
    top = rows[0]
    dim = columns[0]
    return (
        f"{m['label']}{when} sur {len(rows)} groupe(s) ; « {top.get('d0')} » arrive en tête "
        f"avec {fmt_number(top.get(m['key']), m['type'])}."
        if not plan.dimensions[0].bucket and dim["role"] == "dimension"
        else f"{m['label']}{when} : {len(rows)} point(s) {_dimension_text(plan.dimensions[0])}."
    )


def run_plan(
    plan_data: Any,
    path: Path,
    *,
    compare_path: Path | None = None,
    today: dt.date | None = None,
    include_code: bool = False,
    source_label: str | None = None,
) -> dict[str, Any]:
    """Exécute un plan et renvoie un résultat prêt à afficher (tableau, graphique, méthode)."""
    plan = parse_plan(plan_data)
    today = today or dt.date.today()
    ref = plan.reference_date or today
    schema = schema_columns(path)
    _check_columns(plan, schema)

    rng = resolve_period(plan.period, path, today)
    columns = _columns_meta(plan)
    warnings = _parse_warnings(plan, path)
    ref_rng: DateRange | None = None
    periods: dict[str, Any] | None = None
    if plan.comparison:
        ctype = plan.comparison.type
        if ctype == "versions":
            if compare_path is None:
                raise PlanError("Choisissez la version ou le fichier à comparer.")
            missing = sorted(_referenced(plan) - set(schema_columns(compare_path)))
            if missing:
                raise PlanError(
                    "Les deux fichiers n'ont pas la même structure : colonne(s) absente(s) dans "
                    "la version de référence — " + ", ".join(f"« {c} »" for c in missing) + "."
                )
            b = _execute(plan, path, rng, ref)
            a = _execute(plan, compare_path, resolve_period(plan.period, compare_path, today), ref)
        else:
            if rng is None:
                raise PlanError("Choisissez une période à comparer.")
            if ctype == "previous_period":
                ref_rng = previous_range(rng)
            elif ctype == "same_period_last_year":
                ref_rng = same_period_last_year(rng)
            else:
                ref_rng = resolve_period(plan.comparison.period, path, today)
                if ref_rng is None:
                    raise PlanError("La période de référence A est incomplète.")
            b = _execute(plan, path, rng, ref)
            a = _execute(plan, path, ref_rng, ref)
            periods = {"a": ref_rng.to_dict(), "b": rng.to_dict()}
        rows = _merge(plan, a, b)
        truncated = a.truncated or b.truncated
        considered = b.rows_considered
        comp_cols: list[dict[str, Any]] = [c for c in columns if c["role"] == "dimension"]
        for c in columns:
            if c["role"] != "measure":
                continue
            comp_cols += [
                {
                    **c,
                    "key": f"{c['key']}__a",
                    "label": f"{c['label']} — A",
                    "compare": "a",
                    "measure": c["key"],
                },
                {
                    **c,
                    "key": f"{c['key']}__b",
                    "label": f"{c['label']} — B",
                    "compare": "b",
                    "measure": c["key"],
                },
                {
                    **c,
                    "key": f"{c['key']}__diff",
                    "label": "Écart",
                    "compare": "diff",
                    "measure": c["key"],
                    "type": "points" if c["type"] == "percent" else c["type"],
                },
                {
                    **c,
                    "key": f"{c['key']}__pct",
                    "label": "Écart en %",
                    "compare": "pct",
                    "measure": c["key"],
                    "type": "percent",
                },
            ]
        out_columns = comp_cols
    else:
        raw = _execute(plan, path, rng, ref)
        rows, truncated, considered = raw.rows, raw.truncated, raw.rows_considered
        out_columns = columns

    result: dict[str, Any] = {
        "title": plan.title,
        "columns": out_columns,
        "rows": rows,
        "row_count": len(rows),
        "truncated": truncated,
        "rows_considered": considered,
        "chart": suggest_chart(plan),
        "period": rng.to_dict()
        if rng and plan.period and (plan.period.relative or plan.period.start or plan.period.end)
        else None,
        "periods": periods,
        "comparison": plan.comparison.type if plan.comparison else None,
        "method": describe(plan, rng, ref_rng, considered),
        "summary": summarize(plan, columns, rows, rng, bool(plan.comparison)),
        "warnings": warnings,
        "plan": plan.model_dump(mode="json", exclude_none=True),
    }
    if source_label:
        result["source"] = source_label
    if include_code:
        from app.analysis.code import plan_to_pandas, plan_to_sql

        result["code"] = {
            "python": plan_to_pandas(plan, rng, ref_rng),
            "sql": plan_to_sql(plan, rng),
        }
    return result


def _referenced(plan: AnalysisPlan) -> set[str]:
    cols: set[str] = set()
    for m in plan.measures:
        if m.column:
            cols.add(m.column)
        cols |= {f.column for f in m.where}
    cols |= {d.column for d in plan.dimensions}
    cols |= {f.column for f in plan.filters}
    if plan.period:
        cols.add(plan.period.column)
    if plan.comparison and plan.comparison.period:
        cols.add(plan.comparison.period.column)
    return cols


def _check_columns(plan: AnalysisPlan, schema: dict[str, str]) -> None:
    for c in sorted(_referenced(plan)):
        if c not in schema:
            raise PlanError(f"La colonne « {c} » n'existe pas dans ce jeu de données.")


def _parse_warnings(plan: AnalysisPlan, path: Path) -> list[str]:
    """Signale les valeurs ignorées car illisibles comme nombre ou date."""
    needs: dict[str, Kind] = {}
    for m in plan.measures:
        if m.column and m.agg in {
            "sum",
            "mean",
            "median",
            "min",
            "max",
            "share",
            "percent_of_total",
        }:
            needs[m.column] = "date" if m.transform else "number"
    for d in plan.dimensions:
        if d.bucket:
            needs[d.column] = "date"
        elif d.bins is not None:
            needs[d.column] = "date" if d.transform else "number"
    if plan.period:
        needs[plan.period.column] = "date"
    out: list[str] = []
    for col, kind in needs.items():
        raw = typed_column(path, col, "text")
        typed = typed_column(path, col, kind)
        lost = (len(raw) - raw.null_count) - (len(typed) - typed.null_count)
        if lost > 0:
            what = "des nombres" if kind == "number" else "des dates"
            out.append(
                f"{fmt_number(lost)} valeur(s) de « {col} » n'ont pas pu être lues comme {what} "
                "et ne sont pas prises en compte."
            )
    return out


def column_values(path: Path, column: str, limit: int = 200) -> dict[str, Any]:
    """Valeurs distinctes les plus fréquentes d'une colonne (pour les filtres globaux)."""
    schema = schema_columns(path)
    if column not in schema:
        raise PlanError(f"La colonne « {column} » n'existe pas dans ce jeu de données.")
    arr = typed_column(path, column, "text")
    con = duckdb.connect()
    try:
        con.register("t", pa.table({"v": arr}))
        rows = con.execute(
            "select v, count(*) as n from t where v is not null group by v order by n desc, v limit $lim",
            {"lim": max(1, min(int(limit), 1000))},
        ).fetchall()
        distinct = con.execute("select count(distinct v) from t").fetchone()[0]
    finally:
        con.close()
    return {
        "column": column,
        "values": [{"value": v, "count": int(n)} for v, n in rows],
        "distinct": int(distinct),
    }


def date_bounds(path: Path, column: str) -> dict[str, Any]:
    if column not in schema_columns(path):
        raise PlanError(f"La colonne « {column} » n'existe pas dans ce jeu de données.")
    arr = typed_column(path, column, "date")
    mn, mx = pc.min(arr).as_py(), pc.max(arr).as_py()
    return {
        "column": column,
        "min": mn.isoformat() if mn else None,
        "max": mx.isoformat() if mx else None,
    }
