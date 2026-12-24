"""MAN — Valeurs manquantes (MAN-01 à MAN-06)."""

from __future__ import annotations

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, value_counts_dict, with_effect
from app.profiling.values import format_count, format_pct

NUMERIC_SENTINELS = (99.0, 999.0, 9999.0, 99999.0, 98.0, 88.0, 888.0, -1.0, -9.0, -99.0, -999.0)
DATE_SENTINELS = (
    np.datetime64("1900-01-01", "D"),
    np.datetime64("1899-12-31", "D"),
    np.datetime64("1899-12-30", "D"),
)
ZERO_SENTINEL_ROLES = ("salaire", "prix_unitaire", "age")


def _impute_method(t: AuditTable, name: str) -> str:
    c = t.by_name[name]
    return "median" if t.is_measure(c) else "mode"


def check_man01(t: AuditTable) -> list[Anomaly]:
    """Cellules vides : taux par colonne (et par ligne dans les détails)."""
    out = []
    if t.n == 0:
        return out
    row_missing = np.zeros(t.n, dtype=np.int64)
    for c in t.columns:
        row_missing += c.null_mask
    rows_with_missing = int((row_missing > 0).sum())
    for c in t.columns:
        nulls = c.null_mask
        count = int(nulls.sum())
        rate = count / t.n
        missing_rate = float(c.missing_mask.sum()) / t.n
        if count == 0 or count == t.n or missing_rate > 0.5:
            continue
        measure = _impute_method(t, c.name) == "median"
        # On n'invente ni une date, ni un numéro : à compléter à la source ou à laisser vide.
        invented = not measure and (t.is_date_col(c) or t.is_code_col(c))
        fill = (
            step("impute", column=c.name, method="median")
            if measure
            else step("impute", column=c.name, method="constant", value="Non renseigné")
        )
        out.append(
            t.anomaly(
                "MAN-01",
                "Cellules vides",
                "importante" if rate >= 0.2 else "mineure",
                [c.name],
                np.nonzero(nulls)[0],
                f"« {c.name} » contient {format_count(count)} cellule(s) vide(s) "
                f"({format_pct(100 * rate)}). "
                "Les moyennes et les taux ne porteront que sur les lignes renseignées : si les "
                "vides ne "
                "sont pas répartis au hasard, les résultats seront biaisés.",
                []
                if invented
                else [
                    with_effect(
                        fill,
                        f"{format_count(count)} cellule(s) seront complétées par la médiane : "
                        "c'est une estimation, pas une donnée observée"
                        if measure
                        else f"{format_count(count)} cellule(s) porteront la mention "
                        "« Non renseigné »",
                    )
                ],
                details={
                    "missing_rate": round(rate, 4),
                    "rows_with_missing": rows_with_missing,
                    "rows_with_missing_pct": round(100 * rows_with_missing / t.n, 2),
                },
            )
        )
    return out


def check_man02(t: AuditTable) -> list[Anomaly]:
    """Faux vides : « NA », « N/A », « - », « néant », espaces seuls…"""
    out = []
    for c in t.columns:
        rows = np.nonzero(c.fake_mask)[0]
        if len(rows) == 0:
            continue
        values = sorted({c.stripped[i] for i in np.nonzero(c.u_fake_empty)[0]})
        out.append(
            t.anomaly(
                "MAN-02",
                "Faux vides",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent une valeur qui signifie « "
                "vide » "
                f"({', '.join('« ' + v + ' »' if v else 'espaces seuls' for v in values[:6])}). "
                "Elles sont "
                "comptées comme des réponses, ce qui fausse les taux de remplissage et les "
                "comptages.",
                [
                    with_effect(
                        step("standardize_missing", columns=[c.name], values=values),
                        f"{n_lines(len(rows))} seront transformées en vraies cellules vides",
                    )
                ],
                safe=True,
                details={"values": value_counts_dict(c, c.u_fake_empty)},
            )
        )
    return out


def check_man03(t: AuditTable) -> list[Anomaly]:
    """Codes spéciaux de non-réponse : 99, 999, -1, 0, 01/01/1900…"""
    out = []
    for c in t.columns:
        if c.present_count < 10:
            continue
        role = t.role(c.name)
        if t.is_measure(c, 0.8):
            vals = c.u_number_values
            plain = np.array([p is not None and p.symbol is None for p in c.u_numbers], dtype=bool)
            candidates = set(NUMERIC_SENTINELS)
            if role in ZERO_SENTINEL_ROLES and role != "age":
                candidates.add(0.0)
            is_cand = plain & np.isin(vals, list(candidates))
            others = vals[~is_cand & ~np.isnan(vals)]
            other_counts = c.counts[~is_cand & ~np.isnan(vals)]
            if other_counts.sum() < 5:
                continue
            lo, hi = float(others.min()), float(others.max())
            spread = max(hi - lo, 1.0)
            found = []
            for s in sorted(candidates):
                hit = is_cand & (vals == s)
                if not hit.any():
                    continue
                if s > 0 and s > hi and (s - hi) >= 0.05 * spread:
                    found.append(s)
                elif s < 0 and lo >= 0:
                    found.append(s)
                elif s == 0 and lo > 0:
                    found.append(s)
            if not found:
                continue
            flags = is_cand & np.isin(vals, found)
            rows = c.rows_where(flags)
            shown = [int(s) if float(s).is_integer() else s for s in found]
            out.append(
                t.anomaly(
                    "MAN-03",
                    "Codes spéciaux utilisés comme non-réponse",
                    "importante",
                    [c.name],
                    rows,
                    f"« {c.name} » contient {n_lines(len(rows))} avec la valeur "
                    f"{', '.join(map(str, shown))}, très "
                    f"éloignée des autres valeurs (de {lo:g} à {hi:g}). Il s'agit probablement "
                    "d'un code de "
                    "non-réponse : laissé tel quel, il gonfle fortement les moyennes "
                    "et les totaux.",
                    [
                        with_effect(
                            step("replace_sentinel", column=c.name, values=shown),
                            f"{n_lines(len(rows))} seront transformées en cellules vides",
                        )
                    ],
                    details={"sentinels": shown, "other_min": lo, "other_max": hi},
                )
            )
        elif t.is_date_col(c):
            da = c.date_analysis(include_serials=True)
            flags = np.isin(da.rows_dates, DATE_SENTINELS)
            rows = np.nonzero(flags)[0]
            if len(rows) == 0:
                continue
            raw_values = sorted({c.stripped[c.codes[r]] for r in rows})
            out.append(
                t.anomaly(
                    "MAN-03",
                    "Dates « 01/01/1900 » utilisées comme non-réponse",
                    "importante",
                    [c.name],
                    rows,
                    f"« {c.name} » contient {n_lines(len(rows))} avec une date du 1er janvier 1900 "
                    "(ou proche). "
                    "C'est la valeur par défaut des tableurs : elle signifie « date inconnue » et "
                    "fausse les "
                    "âges, anciennetés et durées.",
                    [
                        with_effect(
                            step("replace_sentinel", column=c.name, values=raw_values),
                            f"{n_lines(len(rows))} seront transformées en cellules vides",
                        )
                    ],
                    details={"sentinels": raw_values},
                )
            )
    return out


def check_man04(t: AuditTable) -> list[Anomaly]:
    """Colonne majoritairement vide (> 50 %)."""
    out = []
    if t.n == 0:
        return out
    for c in t.columns:
        missing = c.missing_mask
        count = int(missing.sum())
        rate = count / t.n
        if rate <= 0.5 or t.blank_masks[c.name].all():
            continue
        out.append(
            t.anomaly(
                "MAN-04",
                "Colonne majoritairement vide",
                "importante",
                [c.name],
                np.nonzero(missing)[0],
                f"« {c.name} » est vide à {format_pct(100 * rate)}. Les statistiques calculées sur "
                "cette colonne "
                "ne portent que sur une minorité de lignes et ne sont pas représentatives. Si le "
                "vide est "
                "normal (question conditionnelle, date de sortie pour les personnes encore "
                "présentes), gardez "
                "la colonne ; sinon, envisagez de la retirer.",
                [with_effect(step("drop_columns", columns=[c.name]), "1 colonne sera supprimée")],
                details={"missing_rate": round(rate, 4)},
            )
        )
    return out


def check_man05(t: AuditTable) -> list[Anomaly]:
    """Lignes majoritairement vides."""
    ncols = len(t.columns)
    if ncols < 4 or t.n == 0:
        return []
    missing = np.zeros(t.n, dtype=np.int64)
    blank = np.zeros(t.n, dtype=np.int64)
    for c in t.columns:
        missing += c.missing_mask
        blank += t.blank_masks[c.name]
    # colonnes entièrement vides exclues du calcul (déjà relevées par STR-05)
    empty_cols = sum(1 for c in t.columns if t.blank_masks[c.name].all())
    effective = ncols - empty_cols
    if effective < 3:
        return []
    rows = np.nonzero(((missing - empty_cols) > 0.5 * effective) & (blank < ncols))[0]
    if len(rows) == 0:
        return []
    return [
        t.anomaly(
            "MAN-05",
            "Lignes majoritairement vides",
            "mineure",
            [],
            rows,
            f"{n_lines(len(rows))} sont vides à plus de 50 %. Ce sont souvent des saisies "
            "abandonnées ou des "
            "lignes de mise en forme : elles faussent les effectifs.",
            [
                with_effect(
                    step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                    f"{n_lines(len(rows))} seront marquées « à vérifier »",
                )
            ],
            examples=t.examples(rows[:10], [c.name for c in t.columns][:6]),
        )
    ]


def check_man06(t: AuditTable) -> list[Anomaly]:
    """Schéma de manques suspect : une colonne vide chaque fois qu'une autre a une valeur
    précise."""
    out = []
    if t.n < 20:
        return out
    cats = [c for c in t.columns if 2 <= c.distinct_count <= 20 and c.present_count >= 0.5 * t.n]
    for b in t.columns:
        miss = b.missing_mask
        total = int(miss.sum())
        if not (0.05 * t.n <= total <= 0.95 * t.n):
            continue
        best = None
        for a in cats:
            if a.name == b.name:
                continue
            valid = (a.codes >= 0) & ~a.missing_mask
            n_a = np.bincount(a.codes[valid], minlength=len(a.uniques))
            m_a = np.bincount(
                a.codes[valid], weights=miss[valid].astype(float), minlength=len(a.uniques)
            )
            for i in np.nonzero(n_a >= 5)[0]:
                p1 = m_a[i] / n_a[i]
                rest_n = t.n - n_a[i]
                p2 = (total - m_a[i]) / rest_n if rest_n else 0.0
                if p1 >= 0.95 and p2 <= 0.2 and m_a[i] >= 0.8 * total:
                    score = p1 - p2
                    if best is None or score > best[0]:
                        best = (score, a, int(i), p1, p2)
        if best is None:
            continue
        _, a, i, p1, p2 = best
        value = a.uniques[i]
        rows = np.nonzero((a.codes == i) & miss)[0]
        out.append(
            t.anomaly(
                "MAN-06",
                "Schéma de valeurs manquantes suspect",
                "mineure",
                [b.name, a.name],
                rows,
                f"« {b.name} » est vide dans {format_pct(100 * p1)} des lignes où « {a.name} » "
                f"vaut « {value} », "
                f"contre {format_pct(100 * p2)} ailleurs. C'est peut-être normal (question non "
                "posée, logique "
                "de saut d'un questionnaire) ou le signe d'un problème de collecte : à vérifier "
                "avant "
                "d'interpréter les taux.",
                [],
                details={
                    "empty_column": b.name,
                    "condition_column": a.name,
                    "condition_value": value,
                    "rate_when_condition": round(p1, 4),
                    "rate_otherwise": round(p2, 4),
                },
            )
        )
        if len(out) >= 10:
            break
    return out
