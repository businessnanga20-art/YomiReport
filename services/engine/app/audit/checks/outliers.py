"""ABE — Valeurs aberrantes (ABE-01 à ABE-05)."""

from __future__ import annotations

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.profile import histogram
from app.profiling.values import fmt_num, format_count

# rôle -> (min, max, libellé)
ROLE_BOUNDS: dict[str, tuple[float | None, float | None, str]] = {
    "age": (0, 120, "un âge doit être compris entre 0 et 120 ans"),
    "pourcentage": (0, 100, "un pourcentage doit être compris entre 0 et 100"),
    "quantite": (0, None, "une quantité ne peut pas être négative"),
    "salaire": (0, None, "un salaire ne peut pas être négatif"),
    "montant": (0, None, "un montant de vente ou de dépense ne devrait pas être négatif"),
    "prix_unitaire": (0, None, "un prix unitaire ne peut pas être négatif"),
    "cible": (0, None, "une cible ne peut pas être négative"),
    "realise": (0, None, "une valeur réalisée ne peut pas être négative"),
}


def check_abe01(t: AuditTable) -> list[Anomaly]:
    """Valeurs hors bornes plausibles selon le rôle de la colonne."""
    out = []
    for c in t.columns:
        role = t.role(c.name)
        if role not in ROLE_BOUNDS or not t.is_measure(c, 0.6):
            continue
        lo, hi, rule = ROLE_BOUNDS[role]
        x = c.numbers
        if role == "pourcentage":
            finite = x[~np.isnan(x)]
            if len(finite) and np.nanmax(finite) <= 1.0:
                hi = 1.0  # pourcentages exprimés en fraction
                rule = "un taux exprimé en fraction doit être compris entre 0 et 1"
        with np.errstate(invalid="ignore"):
            below = (x < lo) if lo is not None else np.zeros(t.n, dtype=bool)
            above = (x > hi) if hi is not None else np.zeros(t.n, dtype=bool)
        rows = np.nonzero(below | above)[0]
        if len(rows) == 0:
            continue
        steps = []
        if below.any():
            steps.append(
                with_effect(
                    step("set_null_if", column=c.name, condition={"op": "lt", "value": lo}),
                    f"{n_lines(int(below.sum()))} deviendront vides",
                )
            )
        if above.any():
            steps.append(
                with_effect(
                    step("set_null_if", column=c.name, condition={"op": "gt", "value": hi}),
                    f"{n_lines(int(above.sum()))} deviendront vides",
                )
            )
        steps.append(
            with_effect(
                step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                f"{n_lines(len(rows))} seront marquées « à vérifier »",
            )
        )
        out.append(
            t.anomaly(
                "ABE-01",
                "Valeurs hors des bornes plausibles",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » contient {n_lines(len(rows))} avec des valeurs impossibles : "
                f"{rule}. Ces valeurs "
                "sont presque toujours des erreurs de saisie et faussent fortement les moyennes et "
                "les totaux.",
                steps,
                details={
                    "min": lo,
                    "max": hi,
                    "below": int(below.sum()),
                    "above": int(above.sum()),
                },
            )
        )
    return out


def check_abe02(t: AuditTable) -> list[Anomaly]:
    """Valeurs extrêmes statistiques (écart interquartile et score z robuste)."""
    out = []
    for c in t.columns:
        if not t.is_measure(c, 0.8) or c.present_count < 20:
            continue
        raw = t.measure_values(c)
        vals = raw[~np.isnan(raw)]
        if len(np.unique(vals)) < 10:
            continue
        positive = vals[vals > 0]
        log_scale = bool(
            len(positive) >= 0.95 * len(vals) and positive.max() / positive.min() > 100
        )
        with np.errstate(invalid="ignore", divide="ignore"):
            x = (
                np.where(raw > 0, np.log10(np.where(raw > 0, raw, 1.0)), np.nan)
                if log_scale
                else raw
            )
        vals = x[~np.isnan(x)]
        q1, med, q3 = np.percentile(vals, [25, 50, 75])
        iqr = q3 - q1
        mad = float(np.median(np.abs(vals - med)))
        if iqr <= 0 or mad <= 0:
            continue
        lower, upper = q1 - 3 * iqr, q3 + 3 * iqr
        with np.errstate(invalid="ignore"):
            robust_z = 0.6745 * (x - med) / mad
            flags = ((x < lower) | (x > upper)) & (np.abs(robust_z) > 3.5)
        # Une valeur fréquente (ex. prix d'un produit cher) est une modalité,
        # pas une valeur extrême.
        frequent = np.zeros(t.n, dtype=bool)
        if flags.any():
            values, counts = np.unique(raw[flags], return_counts=True)
            common = values[counts >= max(5, 0.01 * c.present_count)]
            frequent = np.isin(raw, common)
        rows = np.nonzero(flags & ~frequent)[0]
        if len(rows) == 0:
            continue
        back = (lambda v: float(10**v)) if log_scale else float  # retour à l'échelle d'origine
        q1_o, med_o, q3_o, lo_o, hi_o = (back(v) for v in (q1, med, q3, lower, upper))
        outlier_vals = raw[rows]
        order = np.argsort(-np.abs(x[rows] - med))
        hist = histogram(raw[~np.isnan(raw)])
        out.append(
            t.anomaly(
                "ABE-02",
                "Valeurs extrêmes",
                "mineure",
                [c.name],
                rows,
                f"« {c.name} » contient {n_lines(len(rows))} avec des valeurs très éloignées des "
                "autres "
                f"(médiane {fmt_num(med_o)}, valeurs habituelles entre {fmt_num(q1_o)} et "
                f"{fmt_num(q3_o)}). "
                "Ce ne sont pas forcément "
                "des erreurs, mais elles tirent les moyennes : vérifiez-les avant d'analyser.",
                [
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    ),
                    with_effect(
                        step("cap_values", column=c.name, min=lo_o, max=hi_o),
                        f"{n_lines(len(rows))} seront ramenées dans les bornes [{fmt_num(lo_o)} ; "
                        f"{fmt_num(hi_o)}]",
                    ),
                ],
                details={
                    "method": "écart interquartile (3 × IQR) et score z robuste > 3,5"
                    + (" sur l'échelle logarithmique" if log_scale else ""),
                    "log_scale": log_scale,
                    "chart": {
                        "q1": q1_o,
                        "median": med_o,
                        "q3": q3_o,
                        "lower_fence": lo_o,
                        "upper_fence": hi_o,
                        "histogram": hist.model_dump() if hist else None,
                        "outliers": [float(v) for v in outlier_vals[order][:50]],
                    },
                },
            )
        )
    return out


def check_abe03(t: AuditTable) -> list[Anomaly]:
    """Lignes atypiques sur plusieurs colonnes à la fois (Isolation Forest)."""
    from sklearn.ensemble import IsolationForest

    cols = [
        c
        for c in t.columns
        if t.is_measure(c, 0.9)
        and c.present_count >= 0.7 * t.n
        and len(np.unique(c.u_number_values[~np.isnan(c.u_number_values)])) >= 5
    ]
    if len(cols) < 2 or t.n < 100:
        return []
    matrix = np.column_stack([c.numbers for c in cols])
    med = np.nanmedian(matrix, axis=0)
    q1, q3 = np.nanpercentile(matrix, [25, 75], axis=0)
    scale = np.where((q3 - q1) > 0, q3 - q1, 1.0)
    matrix = np.where(np.isnan(matrix), med, matrix)
    matrix = (matrix - med) / scale
    fit_rows = matrix
    sampled = t.n > t.context.sample_threshold
    if sampled:
        idx = t.rng.choice(t.n, size=t.context.sample_threshold, replace=False)
        fit_rows = matrix[idx]
        t.sampled = True
    model = IsolationForest(
        n_estimators=100, contamination=0.01, random_state=t.context.random_seed, n_jobs=1
    )
    model.fit(fit_rows)
    pred = model.predict(matrix)
    rows = np.nonzero(pred == -1)[0]
    if len(rows) == 0:
        return []
    scores = model.score_samples(matrix[rows])
    rows = rows[np.argsort(scores)]
    names = [c.name for c in cols]
    return [
        t.anomaly(
            "ABE-03",
            "Lignes atypiques sur plusieurs colonnes",
            "mineure",
            names,
            rows,
            f"{n_lines(len(rows))} présentent une combinaison de valeurs inhabituelle sur "
            f"{len(cols)} colonnes numériques "
            f"({', '.join(names[:4])}{'…' if len(names) > 4 else ''}), même si "
            "chaque valeur prise isolément paraît normale. Elles sont signalées « à vérifier » : "
            "aucune "
            "correction automatique n'est proposée.",
            [
                with_effect(
                    step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                    f"{n_lines(len(rows))} seront marquées « à vérifier »",
                )
            ],
            details={
                "method": "Isolation Forest (1 % des lignes les plus atypiques)",
                "columns": names,
                "sampled": sampled,
            },
            examples=t.examples(rows[:10], names),
        )
    ]


def check_abe04(t: AuditTable) -> list[Anomaly]:
    """Dates futures ou trop anciennes pour le contexte."""
    out = []
    ref = np.datetime64(t.context.reference_date, "D")
    for c in t.columns:
        role = t.role(c.name)
        if not t.is_date_col(c) or c.present_count == 0:
            continue
        da = c.date_analysis(include_serials=True)
        d = da.rows_dates
        ok = ~np.isnat(d)
        if ok.sum() == 0:
            continue
        sentinel = np.isin(
            d,
            [
                np.datetime64("1900-01-01", "D"),
                np.datetime64("1899-12-31", "D"),
                np.datetime64("1899-12-30", "D"),
            ],
        )
        future = ok & (d > ref + np.timedelta64(1, "D"))
        if role in ("date_naissance",):
            oldest = ref - np.timedelta64(int(120 * 365.25), "D")
        elif role in ("date_embauche", "date_sortie"):
            oldest = np.datetime64("1950-01-01", "D")
        else:
            oldest = ref - np.timedelta64(int(100 * 365.25), "D")
        too_old = ok & (d < oldest) & ~sentinel
        flags = future | too_old
        if role == "date_sortie":
            flags = too_old  # une date de sortie future (fin de contrat prévue) est plausible
        rows = np.nonzero(flags)[0]
        if len(rows) == 0:
            continue
        parts = []
        if future[rows].any():
            parts.append(
                f"{format_count(int(future[rows].sum()))} date(s) dans le futur (après le "
                f"{t.context.reference_date.strftime('%d/%m/%Y')})"
            )
        if too_old[rows].any():
            parts.append(
                f"{format_count(int(too_old[rows].sum()))} date(s) antérieure(s) au "
                f"{str(oldest)[8:10]}/{str(oldest)[5:7]}/{str(oldest)[:4]}"
            )
        out.append(
            t.anomaly(
                "ABE-04",
                "Dates futures ou trop anciennes",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » contient {' et '.join(parts)}. Ces dates sont incompatibles avec le "
                "contexte et "
                "proviennent souvent d'une erreur de saisie "
                "(année mal tapée, inversion jour/mois).",
                [
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    )
                ],
                details={
                    "reference_date": t.context.reference_date.isoformat(),
                    "oldest_allowed": str(oldest),
                    "future": int(future[rows].sum()),
                    "too_old": int(too_old[rows].sum()),
                },
                suggestions={int(r): str(d[r]) for r in rows[:10]},
            )
        )
    return out


def check_abe05(t: AuditTable) -> list[Anomaly]:
    """Pics ou trous anormaux dans une série temporelle."""
    import pandas as pd

    date_cols = [
        c
        for c in t.columns
        if t.role(c.name) == "date"
        or (
            t.is_date_col(c)
            and t.role(c.name) not in ("date_naissance", "date_embauche", "date_sortie")
        )
    ]
    if not date_cols or t.n < 30:
        return []
    c = max(date_cols, key=lambda col: col.date_analysis(include_serials=True).parsed_count)
    d = c.date_analysis(include_serials=True).rows_dates
    ok = ~np.isnat(d)
    if ok.sum() < 30:
        return []
    series = pd.Series(d[ok])
    span = (series.max() - series.min()).days
    if span < 14:
        return []
    daily = span <= 120
    freq_label = "jour" if daily else "mois"
    periods = series.dt.to_period("D" if daily else "M")
    counts = periods.value_counts().sort_index()
    full = pd.period_range(counts.index.min(), counts.index.max(), freq="D" if daily else "M")
    counts = counts.reindex(full, fill_value=0)
    if len(counts) < 6:
        return []
    values = counts.to_numpy(dtype=float)
    med = float(np.median(values))
    mad = float(np.median(np.abs(values - med))) or max(1.0, 0.1 * med)
    if daily:
        weekday = np.array([p.day_of_week for p in counts.index])
        # les dimanches vides sont normaux dans beaucoup d'activités
        gap_flags = (values == 0) & (med >= 3) & (weekday != 6)
    else:
        gap_flags = (values == 0) & (med >= 1)
    spike_flags = (values - med) / (1.4826 * mad) > 6
    gaps = [str(p) for p, f in zip(counts.index, gap_flags, strict=True) if f]
    spikes = [str(p) for p, f in zip(counts.index, spike_flags, strict=True) if f]
    if not gaps and not spikes:
        return []
    spike_periods = set(spikes)
    rows = np.empty(0, dtype=np.int64)
    if spikes:
        all_periods = np.full(t.n, None, dtype=object)
        all_periods[np.nonzero(ok)[0]] = periods.astype(str).to_numpy()
        rows = np.nonzero(np.isin(all_periods.astype(str), list(spike_periods)))[0]
    parts = []
    if gaps:
        parts.append(
            f"{format_count(len(gaps))} {freq_label}(s) sans aucune donnée "
            f"({', '.join(gaps[:5])}{'…' if len(gaps) > 5 else ''})"
        )
    if spikes:
        parts.append(f"{format_count(len(spikes))} pic(s) anormal(aux) ({', '.join(spikes[:5])})")
    return [
        t.anomaly(
            "ABE-05",
            "Pics ou trous dans la série temporelle",
            "mineure",
            [c.name],
            rows,
            f"Selon « {c.name} », la série présente {' et '.join(parts)} par rapport à un volume "
            "habituel de "
            f"{med:g} ligne(s) par {freq_label}. Il peut s'agir de données manquantes (import "
            "incomplet) ou "
            "dupliquées : vérifiez avant de comparer des périodes.",
            [
                with_effect(
                    step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                    f"{n_lines(len(rows))} seront marquées « à vérifier »",
                )
            ]
            if len(rows)
            else [],
            details={
                "granularity": freq_label,
                "gaps": gaps[:200],
                "spikes": spikes[:200],
                "series": {
                    "periods": [str(p) for p in counts.index][:500],
                    "counts": [int(v) for v in values][:500],
                },
                "typical": med,
            },
        )
    ]
