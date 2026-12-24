# ruff: noqa: E501
"""Découvertes automatiques : tendances, périodes inhabituelles, concentrations, écarts, liens, prévisions.

Calcul statistique déterministe, sans IA. Prudence voulue : effectifs minimaux,
seuils stricts (beaucoup de combinaisons sont testées), colonnes personnelles
exclues, et rappel qu'un lien statistique n'est pas une cause.
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.compute as pc
from scipy import stats

from app.analysis.columns import schema_columns, typed_column
from app.analysis.executor import fmt_number, run_plan
from app.analysis.periods import bucket_key, bucket_label, next_bucket
from app.analysis.plan import PlanError
from app.analysis.series import Point, compute_series
from app.privacy.masking import is_sensitive_role

P_MAX = 0.01
MIN_ROWS = 30
MAX_SAMPLE = 50_000
MAX_INSIGHTS = 12
MAX_NUMERIC, MAX_CATEGORIES = 6, 6

ADDITIVE = ("montant", "realise", "quantite")
AVERAGED = ("prix_unitaire", "pourcentage", "salaire", "age", "cible")
NOT_NUMERIC = {"identifiant", "latitude", "longitude", "date", "date_naissance", "date_embauche", "date_sortie", "telephone", "email", "texte_libre"}
CATEGORY_ROLES = ("region", "ville", "produit", "categorie", "departement", "fournisseur", "statut", "pays", "poste", "sexe")
UNITS = {"month": ("mois", "par mois"), "week": ("semaines", "par semaine"), "day": ("jours", "par jour")}
FREQUENCIES = (("month", 8), ("week", 10), ("day", 21))


def _n(v: float) -> str:
    a = abs(v)
    return fmt_number(round(v) if a >= 100 else round(v, 1) if a >= 10 else round(v, 2))


def _pct(v: float) -> str:
    return f"{fmt_number(round(v * 100))} %"


def _plan(column: str | None, agg: str, label: str, **kw: Any) -> dict[str, Any]:
    measure: dict[str, Any] = {"id": "valeur", "agg": agg, "label": label}
    if column:
        measure["column"] = column
    return {"title": label, "measures": [measure], **kw}


def _usable(columns: list[dict[str, Any]], schema: dict[str, str]) -> list[dict[str, Any]]:
    return [
        c
        for c in columns
        if c.get("name") in schema and not c.get("is_sensitive") and not is_sensitive_role(c.get("semantic_role"))
    ]


def _numeric(cols: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rank = {r: i for i, r in enumerate((*ADDITIVE, *AVERAGED))}
    found = [c for c in cols if c.get("detected_type") in ("entier", "decimal") and c.get("semantic_role") not in NOT_NUMERIC and c.get("semantic_role") not in CATEGORY_ROLES]
    return sorted(found, key=lambda c: rank.get(c.get("semantic_role") or "", 50))[:MAX_NUMERIC]


def _categories(cols: list[dict[str, Any]], path: Path, rows: int) -> list[tuple[str, int]]:
    rank = {r: i for i, r in enumerate(CATEGORY_ROLES)}
    out: list[tuple[int, str, int]] = []
    for c in cols:
        role = c.get("semantic_role") or ""
        if role in NOT_NUMERIC or (role not in rank and c.get("detected_type") not in ("texte", "booleen")):
            continue
        distinct = pc.count_distinct(typed_column(path, c["name"], "text"), mode="only_valid").as_py()
        # Une « catégorie » presque unique par ligne est un identifiant ou un texte libre.
        if 2 <= distinct <= max(2, min(300, rows // 5)):
            out.append((rank.get(role, 50), c["name"], distinct))
    out.sort(key=lambda t: (t[0], t[2]))
    return [(name, d) for _, name, d in out[:MAX_CATEGORIES]]


def _numbers(path: Path, column: str) -> np.ndarray:
    return typed_column(path, column, "number").to_numpy(zero_copy_only=False).astype(float)


def _insight(kind: str, key: str, title: str, text: str, score: float, plan: dict[str, Any], result: dict[str, Any], caution: str | None = None) -> dict[str, Any]:
    return {"id": f"{kind}:{key}"[:200], "kind": kind, "title": title, "text": text, "caution": caution, "score": round(float(score), 4), "plan": plan, "result": result}


# --------------------------------------------------------------------------- évolution


def _best_series(path: Path, date_column: str, today: dt.date) -> tuple[str, list[Point]] | None:
    """Fréquence la plus large qui donne assez de périodes complètes, sur le nombre de lignes."""
    for unit, minimum in FREQUENCIES:
        points, _ = compute_series(_plan(None, "count", "Nombre de lignes"), path, date_column, unit, today=today)
        filled = sum(1 for p in points if p.value)
        if filled >= minimum and filled >= 0.7 * len(points):
            return unit, points
    return None


def _reference_day(path: Path, date_column: str, today: dt.date) -> dt.date | None:
    """Lendemain de la dernière date des données : une période entamée n'est jamais comparée."""
    dates = typed_column(path, date_column, "date")
    past = dates.filter(pc.less_equal(dates, today))
    last = pc.max(past).as_py() if len(past) else None
    return min(today, last + dt.timedelta(days=1)) if last else None


def _time_insights(path: Path, date_column: str, numeric: list[dict[str, Any]], today: dt.date) -> list[dict[str, Any]]:
    ref = _reference_day(path, date_column, today)
    best = _best_series(path, date_column, ref) if ref else None
    if not best or not ref:
        return []
    unit, counts = best
    out: list[dict[str, Any]] = []
    targets: list[tuple[str, dict[str, Any], bool]] = [("Nombre de lignes", _plan(None, "count", "Nombre de lignes"), True)]
    for c in numeric:
        additive = c.get("semantic_role") in ADDITIVE
        targets.append((c["name"], _plan(c["name"], "sum" if additive else "mean", f"{c['name']} ({'total' if additive else 'moyenne'})"), additive))
    for name, plan, additive in targets:
        points, result = (counts, None) if name == "Nombre de lignes" else compute_series(plan, path, date_column, unit, today=ref)
        if result is None:
            points, result = compute_series(plan, path, date_column, unit, today=ref)
        if not result:
            continue
        # Une période sans ligne vaut 0 pour un total ; pour une moyenne, elle est ignorée.
        values = [(p, p.value if p.value is not None else 0.0) for p in points if additive or p.value is not None]
        if len(values) < 8:
            continue
        y = np.array([v for _, v in values])
        if np.ptp(y) == 0:
            continue
        x = np.arange(len(y), dtype=float)
        label = plan["title"]
        run = {**result["plan"]}
        tau, p = stats.kendalltau(x, y)
        slope = float(stats.theilslopes(y, x)[0])
        typical = float(np.median(np.abs(y))) or float(np.mean(np.abs(y)))
        trending = p < P_MAX and abs(tau) >= 0.35 and typical > 0 and abs(slope) / typical >= 0.005
        many, per = UNITS[unit]
        if trending:
            verb = "progresse" if slope > 0 else "recule"
            out.append(
                _insight(
                    "tendance", name, f"« {label} » {verb} régulièrement",
                    f"Sur {len(y)} {many}, la valeur {'augmente' if slope > 0 else 'diminue'} d'environ {_n(abs(slope))} {per}, soit {fmt_number(round(abs(slope) / typical * 100, 1))} % du niveau habituel.",
                    1.0 + abs(tau), run, result,
                    "Seules les périodes complètes sont prises en compte.",
                )
            )
        # Période récente inhabituelle : écart au reste de l'historique, tendance retirée.
        base = y - (slope * x if trending else 0)
        history = base[:-1]
        med = float(np.median(history))
        mad = float(np.median(np.abs(history - med))) * 1.4826
        if mad > 0 and abs(base[-1] - med) / mad >= 3.5:
            up = base[-1] > med
            expected = med + (slope * x[-1] if trending else 0)
            out.append(
                _insight(
                    "inhabituel", name, f"« {label} » anormalement {'élevé' if up else 'bas'} : {values[-1][0].label}",
                    f"La valeur est de {_n(y[-1])}, alors que l'historique laissait attendre environ {_n(expected)}.",
                    1.9, run, result, "Vérifiez d'abord qu'il ne s'agit pas de données manquantes ou en double.",
                )
            )
        forecast = _forecast(name, label, unit, values, x, y, trending, additive, run)
        if forecast:
            out.append(forecast)
    return out


def _forecast(name: str, label: str, unit: str, values: list[tuple[Point, float]], x: np.ndarray, y: np.ndarray, trending: bool, additive: bool, plan: dict[str, Any]) -> dict[str, Any] | None:
    """Prévision des 3 prochaines périodes, seulement si l'historique permet une fourchette utile."""
    n = len(y)
    if n < 12 or not additive:
        return None
    if trending:
        fit = stats.linregress(x, y)
        residuals, df = y - (fit.intercept + fit.slope * x), n - 2
        spread = float(np.sum((x - x.mean()) ** 2))
    else:
        residuals, df, spread = y - y.mean(), n - 1, 0.0
    sigma = float(np.sqrt(np.sum(residuals**2) / df))
    t = float(stats.t.ppf(0.9, df))  # fourchette à 80 %
    rng = values[-1][0].range
    ahead = []
    for h in range(1, 4):
        rng = next_bucket(rng, unit)
        xh = n - 1 + h
        mid = float(fit.intercept + fit.slope * xh) if trending else float(y.mean())
        half = t * sigma * float(np.sqrt(1 + 1 / n + ((xh - x.mean()) ** 2 / spread if spread else 0)))
        ahead.append((bucket_label(unit, bucket_key(rng, unit)), max(0.0, mid), max(0.0, mid - half), mid + half))
    first = ahead[0]
    if first[1] <= 0 or (first[3] - first[2]) / 2 / first[1] > 0.5:
        return None
    rows: list[dict[str, Any]] = [{"d0": p.label, "reel": v} for p, v in values]
    # Les courbes se rejoignent sur la dernière valeur connue.
    rows[-1] |= {"prevu": y[-1], "bas": y[-1], "haut": y[-1]}
    rows += [{"d0": lab, "prevu": m, "bas": lo, "haut": hi} for lab, m, lo, hi in ahead]
    columns = [{"key": "d0", "label": "Période", "role": "dimension", "type": "period"}] + [
        {"key": k, "label": lab, "role": "measure", "type": "number"}
        for k, lab in (("reel", "Constaté"), ("prevu", "Prévision"), ("bas", "Fourchette basse"), ("haut", "Fourchette haute"))
    ]
    rows = [{c["key"]: r.get(c["key"]) for c in columns} for r in rows]
    result = {"title": f"Prévision — {label}", "columns": columns, "rows": rows, "row_count": len(rows), "chart": "line", "plan": plan}
    how = "en prolongeant la tendance" if trending else "à partir du niveau moyen, faute de tendance nette"
    return _insight(
        "prevision", name, f"« {label} » : environ {_n(first[1])} attendu pour {first[0]}",
        f"Fourchette probable (8 chances sur 10) : entre {_n(first[2])} et {_n(first[3])}. Estimation faite {how}, sur {n} {UNITS[unit][0]} d'historique.",
        1.2, plan, result,
        "Une prévision suppose que le passé se prolonge : elle ignore les événements exceptionnels et les effets de saison.",
    )


# --------------------------------------------------------------------------- répartition


def _concentration(path: Path, category: str, distinct: int, value: dict[str, Any] | None, today: dt.date) -> dict[str, Any] | None:
    if distinct < 5:
        return None
    label = f"{value['name']} (total)" if value else "Nombre de lignes"
    plan = _plan(value["name"] if value else None, "sum" if value else "count", label, dimensions=[{"column": category}], filters=[{"column": category, "op": "not_empty"}], sort=[{"by": "valeur", "direction": "desc"}], chart="horizontal_bar")
    result = run_plan(plan, path, today=today)
    amounts = np.array([r["valeur"] or 0 for r in result["rows"]], dtype=float)
    total = amounts.sum()
    if total <= 0 or (amounts < 0).any():
        return None
    k = int(np.searchsorted(np.cumsum(amounts) / total, 0.8 - 1e-9) + 1)
    if k / len(amounts) > 0.4:
        return None
    share = float(amounts[:k].sum() / total)
    names = [str(r["d0"]) for r in result["rows"][: min(k, 3)]]
    who = f"« {names[0]} »" if k == 1 else ", ".join(f"« {n} »" for n in names) + (f" et {k - 3} autre{'s' if k > 4 else ''}" if k > 3 else "")
    return _insight(
        "concentration", f"{category}|{label}", f"{k} « {category} » sur {len(amounts)} {'pèse' if k == 1 else 'pèsent'} {_pct(share)} de « {label} »",
        f"{who} : l'essentiel dépend de peu d'éléments. C'est à la fois un levier et un risque.",
        1.1 + (share - k / len(amounts)), plan, result,
    )


def _gap(path: Path, category: str, value: str, rng: np.random.Generator, today: dt.date) -> dict[str, Any] | None:
    """Écart net d'une valeur typique (médiane) entre catégories — test de Kruskal-Wallis."""
    groups = np.array(typed_column(path, category, "text").to_pylist(), dtype=object)
    y = _numbers(path, value)
    ok = np.array([g is not None for g in groups]) & np.isfinite(y)
    groups, y = groups[ok], y[ok]
    if len(y) > MAX_SAMPLE:
        pick = rng.choice(len(y), MAX_SAMPLE, replace=False)
        groups, y = groups[pick], y[pick]
    names, codes = np.unique(groups.astype(str), return_inverse=True)
    if len(names) > 60:
        return None
    samples = {str(n): y[codes == i] for i, n in enumerate(names)}
    samples = {k: v for k, v in samples.items() if len(v) >= 10}
    if len(samples) < 2 or np.ptp(np.concatenate(list(samples.values()))) == 0:
        return None
    h, p = stats.kruskal(*samples.values())
    size = sum(len(v) for v in samples.values())
    effect = h / (size - 1)
    medians = sorted(((float(np.median(v)), k) for k, v in samples.items()), reverse=True)
    (top, best), (low, worst) = medians[0], medians[-1]
    if p >= P_MAX / 10 or effect < 0.08 or top == low:
        return None
    ratio = f", soit {fmt_number(round(top / low, 1))} fois plus" if low > 0 and top / low >= 1.2 else ""
    plan = _plan(value, "median", f"{value} (médiane)", dimensions=[{"column": category}], filters=[{"column": category, "op": "not_empty"}], sort=[{"by": "valeur", "direction": "desc"}], limit=20, chart="horizontal_bar")
    return _insight(
        "ecart", f"{category}|{value}", f"« {value} » varie fortement selon « {category} »",
        f"La valeur typique est de {_n(top)} pour « {best} » contre {_n(low)} pour « {worst} »{ratio}.",
        0.9 + min(effect, 0.6), plan, run_plan(plan, path, today=today),
        "Groupes d'au moins 10 lignes comparés sur leur médiane, peu sensible aux valeurs extrêmes.",
    )


def _links(path: Path, numeric: list[dict[str, Any]], rng: np.random.Generator, today: dt.date) -> list[dict[str, Any]]:
    data = {c["name"]: _numbers(path, c["name"]) for c in numeric}
    names = list(data)
    out = []
    for i, a in enumerate(names):
        for b in names[i + 1 :]:
            ok = np.isfinite(data[a]) & np.isfinite(data[b])
            xa, xb = data[a][ok], data[b][ok]
            if len(xa) > MAX_SAMPLE:
                pick = rng.choice(len(xa), MAX_SAMPLE, replace=False)
                xa, xb = xa[pick], xb[pick]
            if len(xa) < MIN_ROWS or len(np.unique(xa)) < 5 or len(np.unique(xb)) < 5:
                continue
            rho, p = stats.spearmanr(xa, xb)
            if not np.isfinite(rho) or p >= P_MAX / 10 or abs(rho) < 0.5:
                continue
            edges = sorted({float(f"{q:.3g}") for q in np.quantile(xa, [0.2, 0.4, 0.6, 0.8])})
            plan = _plan(b, "median", f"{b} (médiane)", dimensions=[{"column": a, "bins": edges}], filters=[{"column": a, "op": "not_empty"}], chart="bar")
            force = "très étroitement" if abs(rho) >= 0.9 else "nettement"
            sense = f"plus « {a} » est élevé, plus « {b} » l'est aussi" if rho > 0 else f"plus « {a} » est élevé, plus « {b} » est bas"
            out.append(
                _insight(
                    "lien", f"{a}|{b}", f"« {a} » et « {b} » sont {force} liés",
                    f"Sur {fmt_number(int(ok.sum()))} lignes, {sense}.",
                    0.7 + abs(rho) / 2, plan, run_plan(plan, path, today=today),
                    "Une colonne est peut-être calculée à partir de l'autre." if abs(rho) >= 0.9 else "Un lien ne prouve pas que l'une est la cause de l'autre.",
                )
            )
    return out


# --------------------------------------------------------------------------- API


def discover(path: Path, columns: list[dict[str, Any]], *, today: dt.date | None = None) -> dict[str, Any]:
    """Découvertes classées par intérêt. ``columns`` : name, detected_type, semantic_role, is_sensitive."""
    today = today or dt.date.today()
    schema = schema_columns(path)
    cols = _usable(columns, schema)
    rows = len(typed_column(path, next(iter(schema)), "text")) if schema else 0
    base = {"rows": rows, "excluded": sorted(str(c["name"]) for c in columns if c.get("name") in schema and c not in cols)}
    if rows < MIN_ROWS:
        return {**base, "insights": [], "note": f"Il faut au moins {MIN_ROWS} lignes pour tirer des conclusions fiables."}
    rng = np.random.default_rng(0)
    numeric = _numeric(cols)
    categories = _categories(cols, path, rows)
    found: list[dict[str, Any]] = []

    def attempt(fn: Any, *args: Any) -> None:
        try:
            res = fn(*args)
        except PlanError:
            return
        found.extend(res if isinstance(res, list) else [res] if res else [])

    dates = [c for c in cols if c.get("detected_type") == "date" or c.get("semantic_role") == "date"]
    dates.sort(key=lambda c: c.get("semantic_role") != "date")
    if dates:
        attempt(_time_insights, path, dates[0]["name"], numeric, today)
    additive = next((c for c in numeric if c.get("semantic_role") in ADDITIVE), None)
    for name, distinct in categories:
        attempt(_concentration, path, name, distinct, additive, today)
        for c in numeric[:4]:
            attempt(_gap, path, name, c["name"], rng, today)
    attempt(_links, path, numeric, rng, today)

    found.sort(key=lambda i: -i["score"])
    kept: list[dict[str, Any]] = []
    per_kind: dict[str, int] = {}
    for i in found:
        # Variété : au plus 3 découvertes du même type.
        if per_kind.get(i["kind"], 0) < 3 and len(kept) < MAX_INSIGHTS:
            per_kind[i["kind"]] = per_kind.get(i["kind"], 0) + 1
            kept.append(i)
    note = None if kept else "Aucune tendance, concentration ou relation assez nette n'a été trouvée dans ces données."
    return {**base, "insights": kept, "note": note}


