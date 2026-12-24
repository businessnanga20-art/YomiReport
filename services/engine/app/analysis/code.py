# ruff: noqa: E501
"""Code reproductible d'un plan d'analyse (« code de l'analyse », section 9.3).

Deux variantes lisibles : pandas (Python) et SQL DuckDB sur le fichier Parquet ou
CSV exporté. Ce code est fourni pour la transparence et la reproduction ; il n'est
jamais exécuté par le moteur.
"""

from __future__ import annotations

from app.analysis.periods import DateRange
from app.analysis.plan import AnalysisPlan, Dimension, Filter, Measure


def _py(v: object) -> str:
    return repr(v)


def _sql_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _sql_lit(v: object) -> str:
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


# --------------------------------------------------------------------------- pandas

_PY_HELPERS = '''import re
import pandas as pd

df = pd.read_parquet("donnees.parquet")  # ou pd.read_csv("donnees.csv")


def nombre(s: pd.Series) -> pd.Series:
    """Texte → nombre (« 1 250 000 GNF » → 1250000, « 12,5 » → 12.5)."""
    t = s.astype("string").str.replace(r"[\\s\\u00a0\\u202f]", "", regex=True)
    t = t.str.replace(r"[^0-9,.\\-eE+]", "", regex=True).str.replace(",", ".", regex=False)
    return pd.to_numeric(t, errors="coerce")


def date(s: pd.Series) -> pd.Series:
    return pd.to_datetime(s, errors="coerce", dayfirst=True)


def texte(s: pd.Series) -> pd.Series:
    return s.astype("string").str.strip().str.lower()

'''

_PY_TOKENS = {
    "female": "['f', 'femme', 'femmes', 'feminin', 'féminin', 'female', 'fille', 'filles']",
    "male": "['m', 'h', 'homme', 'hommes', 'masculin', 'male', 'garcon', 'garçon']",
    "yes": "['oui', 'o', 'yes', 'y', 'vrai', 'true', '1', 'ok', 'x']",
    "no": "['non', 'n', 'no', 'faux', 'false', '0']",
}


def _py_cond(f: Filter, frame: str = "df") -> str:
    col = f"{frame}[{_py(f.column)}]"
    v = f.value
    op = f.op
    if op == "is_empty":
        return f"{col}.isna()"
    if op == "not_empty":
        return f"{col}.notna()"
    if op in _PY_TOKENS:
        return f"texte({col}).isin({_PY_TOKENS[op]})"
    if op in {"contains", "not_contains"}:
        vals = v if isinstance(v, list) else [v]
        pattern = "|".join(str(x).lower() for x in vals)
        expr = f"texte({col}).str.contains({_py(pattern)}, regex=False, na=False)"
        if len(vals) > 1:
            expr = f"texte({col}).str.contains({_py('|'.join(map(str, vals)).lower())}, na=False)"
        return expr if op == "contains" else f"~({expr})"
    if op in {"gt", "gte", "lt", "lte", "between"}:
        vals = v if isinstance(v, list) else [v]
        is_date = all(isinstance(x, str) and len(x) >= 8 and x[4:5] == "-" for x in vals)
        conv = "date" if is_date else "nombre"
        wrap = (lambda x: f"pd.Timestamp({_py(x)})") if is_date else _py
        if op == "between":
            return f"{conv}({col}).between({wrap(vals[0])}, {wrap(vals[1])})"
        sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
        return f"({conv}({col}) {sym} {wrap(vals[0])})"
    if op in {"in", "not_in"}:
        vals = [str(x).lower() for x in (v if isinstance(v, list) else [v])]
        expr = f"texte({col}).isin({_py(vals)})"
        return expr if op == "in" else f"~({expr})"
    expr = f"(texte({col}) == {_py(str(v).lower())})"
    return expr if op == "eq" else f"~{expr}"


def _py_value(m: Measure, frame: str = "g") -> str:
    if m.transform:
        unit = "/ 365.25" if m.transform == "years_since" else ""
        return f"((REF - date({frame}[{_py(m.column)}])).dt.days {unit})".replace("  ", " ")
    return f"nombre({frame}[{_py(m.column)}])"


def _py_measure(m: Measure) -> str:
    sub = "g"
    if m.where and m.agg != "share":
        cond = " & ".join(f"({_py_cond(f, 'g')})" for f in m.where)
        sub = f"g[{cond}]"
    if m.agg == "count":
        return f"len({sub})"
    if m.agg == "count_distinct":
        return f"{sub}[{_py(m.column)}].nunique()"
    if m.agg in {"sum", "mean", "median", "min", "max"}:
        return f"{_py_value(m, sub)}.{m.agg}()"
    if m.agg in {"q1", "q3"}:
        return f"{_py_value(m, sub)}.quantile({0.25 if m.agg == 'q1' else 0.75})"
    if m.agg == "share":
        cond = " & ".join(f"({_py_cond(f, 'g')})" for f in m.where)
        if m.column:
            return f"{_py_value(m, f'g[{cond}]')}.sum() / {_py_value(m)}.sum()"
        return f"({cond}).mean()"
    if m.agg == "percent_of_total":
        return f"{_py_value(m, sub)}.sum()" if m.column else f"len({sub})"
    return "None"


def _py_dim(d: Dimension, i: int) -> str:
    col = f"df[{_py(d.column)}]"
    if d.bucket:
        fmt = {
            "day": "date({c}).dt.strftime('%Y-%m-%d')",
            "week": "date({c}).dt.strftime('%G-W%V')",
            "month": "date({c}).dt.to_period('M').astype(str)",
            "quarter": "date({c}).dt.to_period('Q').astype(str)",
            "semester": "date({c}).dt.year.astype('Int64').astype(str) + '-S' + "
            "((date({c}).dt.month > 6) + 1).astype(str)",
            "year": "date({c}).dt.year.astype('Int64').astype(str)",
        }[d.bucket]
        return f"df['d{i}'] = " + fmt.format(c=col)
    if d.bins is not None:
        val = f"((REF - date({col})).dt.days / 365.25)" if d.transform else f"nombre({col})"
        edges = ["-float('inf')", *map(repr, d.bins), "float('inf')"]
        return f"df['d{i}'] = pd.cut({val}, bins=[{', '.join(edges)}], right=False)"
    return f"df['d{i}'] = {col}.astype('string').str.strip()"


def plan_to_pandas(
    plan: AnalysisPlan, rng: DateRange | None, ref_rng: DateRange | None = None
) -> str:
    lines = [_PY_HELPERS]
    ref = plan.reference_date.isoformat() if plan.reference_date else None
    if any(m.transform for m in plan.measures) or any(d.transform for d in plan.dimensions):
        lines.append(
            f"REF = pd.Timestamp({_py(ref)})" if ref else "REF = pd.Timestamp.today().normalize()"
        )
    for f in plan.filters:
        lines.append(f"df = df[{_py_cond(f)}]")
    if plan.period and rng:
        c = f"df[{_py(plan.period.column)}]"
        lines.append(f"# Période : {rng.start.isoformat()} → {rng.end.isoformat()}")
        lines.append(
            f"df = df[date({c}).between(pd.Timestamp({_py(rng.start.isoformat())}), "
            f"pd.Timestamp({_py(rng.end.isoformat())}))]"
        )
    for i, d in enumerate(plan.dimensions):
        lines.append(_py_dim(d, i))
    lines.append("")
    lines.append("def mesures(g: pd.DataFrame) -> pd.Series:")
    lines.append("    r = {}")
    for m in plan.measures:
        if m.agg in {"ratio", "difference"}:
            a, b = m.of or ["", ""]
            sym = "/" if m.agg == "ratio" else "-"
            lines.append(
                f"    r[{_py(m.id)}] = r[{_py(a)}] {sym} r[{_py(b)}] if r[{_py(b)}] else None"
            )
        else:
            lines.append(f"    r[{_py(m.id)}] = {_py_measure(m)}")
    lines.append("    return pd.Series(r)")
    lines.append("")
    if plan.dimensions:
        keys = [f"d{i}" for i in range(len(plan.dimensions))]
        lines.append(
            f"res = df.groupby({_py(keys)}, dropna=False, observed=True).apply(mesures).reset_index()"
        )
        for m in plan.measures:
            if m.agg == "percent_of_total":
                lines.append(f"res[{_py(m.id)}] = res[{_py(m.id)}] / res[{_py(m.id)}].sum()")
        for h in plan.having:
            sym = {"eq": "==", "neq": "!=", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[h.op]
            lines.append(f"res = res[res[{_py(h.measure)}] {sym} {h.value!r}]")
        if plan.sort:
            by = [s.by for s in plan.sort]
            asc = [s.direction == "asc" for s in plan.sort]
            lines.append(f"res = res.sort_values({_py(by)}, ascending={_py(asc)})")
        if plan.limit:
            lines.append(f"res = res.head({plan.limit})")
        if plan.count_groups:
            lines.append("resultat = len(res)")
        else:
            lines.append("print(res)")
    else:
        lines.append("res = mesures(df)")
        lines.append("print(res)")
    if ref_rng:
        lines.append("")
        lines.append(
            f"# Comparaison : relancer le même calcul sur la période {ref_rng.start.isoformat()} → "
            f"{ref_rng.end.isoformat()}, puis écart = B - A et écart % = (B - A) / |A|."
        )
    return "\n".join(lines)


# --------------------------------------------------------------------------- SQL


def _sql_num(col: str) -> str:
    return (
        "TRY_CAST(REPLACE(REGEXP_REPLACE(CAST(" + _sql_ident(col) + " AS VARCHAR), "
        "'[^0-9,.\\-]', '', 'g'), ',', '.') AS DOUBLE)"
    )


def _sql_date(col: str) -> str:
    c = f"CAST({_sql_ident(col)} AS VARCHAR)"
    return f"COALESCE(TRY_CAST({c} AS DATE), TRY_STRPTIME({c}, '%d/%m/%Y')::DATE)"


def _sql_text(col: str) -> str:
    return f"LOWER(TRIM(CAST({_sql_ident(col)} AS VARCHAR)))"


_SQL_TOKENS = {
    "female": "('f', 'femme', 'femmes', 'feminin', 'female', 'fille', 'filles')",
    "male": "('m', 'h', 'homme', 'hommes', 'masculin', 'male', 'garcon', 'garcons')",
    "yes": "('oui', 'o', 'yes', 'y', 'vrai', 'true', '1', 'ok', 'x')",
    "no": "('non', 'n', 'no', 'faux', 'false', '0')",
}


def _sql_cond(f: Filter) -> str:
    v = f.value
    op = f.op
    if op == "is_empty":
        return f"{_sql_ident(f.column)} IS NULL"
    if op == "not_empty":
        return f"{_sql_ident(f.column)} IS NOT NULL"
    if op in _SQL_TOKENS:
        return f"STRIP_ACCENTS({_sql_text(f.column)}) IN {_SQL_TOKENS[op]}"
    if op in {"contains", "not_contains"}:
        vals = v if isinstance(v, list) else [v]
        inner = " OR ".join(
            f"{_sql_text(f.column)} LIKE {_sql_lit('%' + str(x).lower() + '%')}" for x in vals
        )
        return f"({inner})" if op == "contains" else f"NOT ({inner})"
    if op in {"gt", "gte", "lt", "lte", "between"}:
        vals = v if isinstance(v, list) else [v]
        is_date = all(isinstance(x, str) and x[4:5] == "-" for x in vals)
        expr = _sql_date(f.column) if is_date else _sql_num(f.column)
        lit = (lambda x: f"DATE {_sql_lit(x)}") if is_date else _sql_lit
        if op == "between":
            return f"{expr} BETWEEN {lit(vals[0])} AND {lit(vals[1])}"
        sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
        return f"{expr} {sym} {lit(vals[0])}"
    if op in {"in", "not_in"}:
        vals = v if isinstance(v, list) else [v]
        inner = ", ".join(_sql_lit(str(x).lower()) for x in vals)
        return f"{_sql_text(f.column)} {'IN' if op == 'in' else 'NOT IN'} ({inner})"
    return f"{_sql_text(f.column)} {'=' if op == 'eq' else '<>'} {_sql_lit(str(v).lower())}"


def _sql_value(m: Measure | Dimension, ref: str) -> str:
    if m.transform:
        days = f"DATE_DIFF('day', {_sql_date(m.column or '')}, {ref})"
        return f"({days} / 365.25)" if m.transform == "years_since" else days
    return _sql_num(m.column or "")


def plan_to_sql(plan: AnalysisPlan, rng: DateRange | None) -> str:
    ref = (
        f"DATE {_sql_lit(plan.reference_date.isoformat())}"
        if plan.reference_date
        else "CURRENT_DATE"
    )
    dims: list[str] = []
    for i, d in enumerate(plan.dimensions):
        if d.bucket:
            c = _sql_date(d.column)
            expr = {
                "day": f"STRFTIME({c}, '%Y-%m-%d')",
                "week": f"STRFTIME({c}, '%G-W%V')",
                "month": f"STRFTIME({c}, '%Y-%m')",
                "quarter": f"YEAR({c}) || '-T' || QUARTER({c})",
                "semester": f"YEAR({c}) || '-S' || CASE WHEN MONTH({c}) <= 6 THEN 1 ELSE 2 END",
                "year": f"CAST(YEAR({c}) AS VARCHAR)",
            }[d.bucket]
        elif d.bins is not None:
            v = _sql_value(d, ref)
            parts = [f"WHEN {v} < {b!r} THEN {i2}" for i2, b in enumerate(d.bins)]
            expr = f"CASE {' '.join(parts)} ELSE {len(d.bins)} END  -- numéro de tranche"
        else:
            expr = f"TRIM(CAST({_sql_ident(d.column)} AS VARCHAR))"
        dims.append(f"  {expr} AS d{i}")
    meas: list[str] = []
    calc: dict[str, str] = {}
    for m in plan.measures:
        filt = ""
        if m.where and m.agg != "share":
            filt = " FILTER (WHERE " + " AND ".join(_sql_cond(f) for f in m.where) + ")"
        alias = _sql_ident(m.id)
        if m.agg == "count":
            expr = f"COUNT(*){filt}"
        elif m.agg == "count_distinct":
            expr = f"COUNT(DISTINCT TRIM(CAST({_sql_ident(m.column or '')} AS VARCHAR))){filt}"
        elif m.agg in {"sum", "mean", "median", "min", "max"}:
            fn = {"sum": "SUM", "mean": "AVG", "median": "MEDIAN", "min": "MIN", "max": "MAX"}[
                m.agg
            ]
            expr = f"{fn}({_sql_value(m, ref)}){filt}"
        elif m.agg in {"q1", "q3"}:
            q = "0.25" if m.agg == "q1" else "0.75"
            expr = f"QUANTILE_CONT({_sql_value(m, ref)}, {q}){filt}"
        elif m.agg == "share":
            cond = " AND ".join(_sql_cond(f) for f in m.where)
            if m.column:
                v = _sql_value(m, ref)
                expr = f"SUM({v}) FILTER (WHERE {cond}) / NULLIF(SUM({v}), 0)"
            else:
                expr = f"COUNT(*) FILTER (WHERE {cond}) / NULLIF(COUNT(*), 0)"
        elif m.agg == "percent_of_total":
            base = f"SUM({_sql_value(m, ref)}){filt}" if m.column else f"COUNT(*){filt}"
            expr = f"{base} / NULLIF(SUM({base}) OVER (), 0)"
        else:
            a, b = m.of or ["", ""]
            sym = "/" if m.agg == "ratio" else "-"
            expr = (
                f"({calc[a]}) {sym} NULLIF({calc[b]}, 0)"
                if sym == "/"
                else f"({calc[a]}) - ({calc[b]})"
            )
        calc[m.id] = expr
        meas.append(f"  {expr} AS {alias}")
    where = [_sql_cond(f) for f in plan.filters]
    if plan.period and rng:
        where.append(
            f"{_sql_date(plan.period.column)} BETWEEN DATE {_sql_lit(rng.start.isoformat())} "
            f"AND DATE {_sql_lit(rng.end.isoformat())}"
        )
    sql = ["SELECT", ",\n".join(dims + meas), "FROM read_parquet('donnees.parquet')"]
    if where:
        sql.append("WHERE " + "\n  AND ".join(where))
    if plan.dimensions:
        sql.append("GROUP BY ALL")
    if plan.having:
        sym = {"eq": "=", "neq": "<>", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}
        sql.append(
            "HAVING "
            + " AND ".join(f"{calc[h.measure]} {sym[h.op]} {h.value!r}" for h in plan.having)
        )
    if plan.sort:
        sql.append(
            "ORDER BY "
            + ", ".join(
                f"{_sql_ident(s.by) if s.by in calc else 'd' + str(next((i for i, d in enumerate(plan.dimensions) if d.column == s.by), 0))} {s.direction.upper()}"
                for s in plan.sort
            )
        )
    elif plan.dimensions:
        sql.append("ORDER BY 1")
    if plan.limit:
        sql.append(f"LIMIT {int(plan.limit)}")
    text = "\n".join(sql) + ";"
    if plan.count_groups:
        text = "SELECT COUNT(*) AS nombre FROM (\n" + text.rstrip(";") + "\n);"
    return "-- Requête DuckDB équivalente (les colonnes texte sont converties à la volée)\n" + text
