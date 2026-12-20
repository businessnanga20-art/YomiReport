"""UNI — Unités et monnaies (UNI-01 à UNI-03)."""

from __future__ import annotations

import re
from collections import Counter

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.column import ColumnData
from app.profiling.values import CURRENCY_TOKENS, UNIT_TOKENS, format_count

_UNIT_COL = re.compile(
    r"(?:^|\s)(unite|unites|unit|units|uom|unite de mesure|conditionnement)(?:\s|$)"
)
_CURRENCY_COL = re.compile(r"(?:^|\s)(devise|devises|monnaie|currency|ccy)(?:\s|$)")
_DIMENSION_LABELS = {"masse": "de masse", "volume": "de volume", "longueur": "de longueur"}


def _nearest_numeric(t: AuditTable, c: ColumnData) -> ColumnData | None:
    numeric = [x for x in t.columns if x.name != c.name and t.is_measure(x, 0.8)]
    if not numeric:
        return None
    return min(numeric, key=lambda x: abs(x.position - c.position))


def check_uni01(t: AuditTable) -> list[Anomaly]:
    """Unités mélangées dans une colonne (kg / g / tonnes ; m / km)."""
    out = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        unit_u: list[tuple[str, str] | None] = [None] * len(c.uniques)
        separate = False
        if c.numeric_share >= 0.6:
            for i, p in enumerate(c.u_numbers):
                if p is not None and p.unit is not None and p.unit[0] in _DIMENSION_LABELS:
                    unit_u[i] = (p.unit[0], p.unit[1])
        elif _UNIT_COL.search(t.name_key(c)):
            separate = True
            for i, (s, ok) in enumerate(zip(c.stripped, c.u_valid, strict=True)):
                tok = UNIT_TOKENS.get(s.lower().rstrip("."))
                if ok and tok is not None and tok[0] in _DIMENSION_LABELS:
                    unit_u[i] = (tok[0], tok[1])
        counts: dict[str, Counter[str]] = {}
        for u, cnt in zip(unit_u, c.counts, strict=True):
            if u is not None:
                counts.setdefault(u[0], Counter())[u[1]] += int(cnt)
        for dim, units in counts.items():
            if len(units) < 2:
                continue
            dominant = units.most_common(1)[0][0]
            flags = np.array(
                [u is not None and u[0] == dim and u[1] != dominant for u in unit_u], dtype=bool
            )
            rows = c.rows_where(flags)
            target_col = c
            params = {"column": c.name, "target_unit": dominant}
            cols = [c.name]
            if separate:
                qty = _nearest_numeric(t, c)
                if qty is not None:
                    params = {"column": qty.name, "unit_column": c.name, "target_unit": dominant}
                    cols = [qty.name, c.name]
                    target_col = qty
            out.append(
                t.anomaly(
                    "UNI-01",
                    "Unités mélangées",
                    "importante",
                    cols,
                    rows,
                    f"« {c.name} » mélange plusieurs unités {_DIMENSION_LABELS[dim]} "
                    f"({', '.join(f'{u} : {format_count(n)}' for u, n in units.most_common())}). "
                    "Additionner "
                    f"ou comparer ces valeurs sans conversion revient à mélanger des {dominant} et "
                    "des "
                    f"{', '.join(u for u in units if u != dominant)} : les totaux sont faux.",
                    [
                        with_effect(
                            step("convert_units", **params),
                            f"{n_lines(len(rows))} seront converties en {dominant}",
                        )
                    ],
                    details={
                        "dimension": dim,
                        "units": dict(units),
                        "dominant": dominant,
                        "value_column": target_col.name,
                    },
                )
            )
    return out


def check_uni02(t: AuditTable) -> list[Anomaly]:
    """Monnaies mélangées (GNF, FCFA, USD, EUR)."""
    out = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        cur_u: list[str | None] = [None] * len(c.uniques)
        separate = False
        if c.numeric_share >= 0.6:
            cur_u = [p.currency if p is not None else None for p in c.u_numbers]
        elif _CURRENCY_COL.search(t.name_key(c)):
            separate = True
            cur_u = [
                CURRENCY_TOKENS.get(s.lower()) if ok else None
                for s, ok in zip(c.stripped, c.u_valid, strict=True)
            ]
        counts: Counter[str] = Counter()
        for cur, cnt in zip(cur_u, c.counts, strict=True):
            if cur:
                counts[cur] += int(cnt)
        if len(counts) < 2:
            continue
        dominant = counts.most_common(1)[0][0]
        flags = np.array([cur is not None and cur != dominant for cur in cur_u], dtype=bool)
        rows = c.rows_where(flags)
        params = {
            "column": c.name,
            "target": dominant,
            "rates": {k: None for k in counts if k != dominant},
        }
        cols = [c.name]
        if separate:
            amount = _nearest_numeric(t, c)
            if amount is not None:
                params = {
                    "column": amount.name,
                    "currency_column": c.name,
                    "target": dominant,
                    "rates": {k: None for k in counts if k != dominant},
                }
                cols = [amount.name, c.name]
        out.append(
            t.anomaly(
                "UNI-02",
                "Monnaies mélangées",
                "bloquante",
                cols,
                rows,
                f"« {c.name} » mélange plusieurs monnaies "
                f"({', '.join(f'{k} : {format_count(v)}' for k, v in counts.most_common())}). "
                f"Additionner des {dominant} et des "
                f"{', '.join(k for k in counts if k != dominant)} n'a pas de sens : "
                "saisissez le taux de change à appliquer pour tout convertir dans une seule "
                "monnaie.",
                [
                    with_effect(
                        step("convert_currency", **params),
                        f"{n_lines(len(rows))} seront converties en {dominant} (taux à saisir)",
                    )
                ],
                details={"currencies": dict(counts), "dominant": dominant},
            )
        )
    return out


def check_uni03(t: AuditTable) -> list[Anomaly]:
    """Ordres de grandeur incohérents (valeurs ×1 000 suspectes)."""
    out = []
    for c in t.columns:
        if not t.is_measure(c, 0.8) or c.present_count < 20:
            continue
        units = {p.unit[1] for p in c.u_numbers if p is not None and p.unit is not None}
        if len(units) >= 2:
            continue  # unités mélangées : relevé par UNI-01
        x = c.numbers
        pos = ~np.isnan(x) & (x > 0)
        if pos.sum() < 20:
            continue
        logs = np.full(t.n, np.nan)
        logs[pos] = np.log10(x[pos])
        q10, med, q90 = np.nanpercentile(logs, [10, 50, 90])
        if q90 - q10 > 1.5:
            continue
        delta = logs - med
        with np.errstate(invalid="ignore"):
            flags = pos & (
                (np.abs(delta - 3) < 0.6)
                | (np.abs(delta + 3) < 0.6)
                | (np.abs(delta - 6) < 0.6)
                | (np.abs(delta + 6) < 0.6)
            )
        rows = np.nonzero(flags)[0]
        if len(rows) == 0 or len(rows) > 0.1 * pos.sum():
            continue
        factor = int(round(float(np.median(np.abs(delta[rows])))))
        out.append(
            t.anomaly(
                "UNI-03",
                "Ordres de grandeur incohérents",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} sont environ {format_count(10**factor)} "
                "fois plus "
                "grandes ou plus petites que les autres (valeur typique "
                f"{format_count(int(round(10**med)))}). "
                "Cela correspond souvent à une saisie dans une autre unité (milliers de GNF, "
                "grammes au lieu de "
                "kilogrammes) : à vérifier.",
                [
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    )
                ],
                details={"typical_value": float(10**med), "factor": 10**factor},
            )
        )
    return out
