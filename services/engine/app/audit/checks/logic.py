"""LOG — Règles logiques (LOG-01 à LOG-06)."""

from __future__ import annotations

import re
from itertools import combinations
from typing import Any

import numpy as np

from app.audit.models import SEVERITIES, Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.column import ColumnData
from app.profiling.values import bool_token, format_count, normalize_key

_START = re.compile(
    r"(?:^|\s)(debut|start|entree|embauche|ouverture|commande|depart|from|du|de debut|"
    r"emission|demarrage|naissance)(?:\s|$)"
)
_END = re.compile(
    r"(?:^|\s)(fin|end|sortie|cloture|fermeture|livraison|retour|arrivee|to|au|echeance|"
    r"achevement|termine|terminaison)(?:\s|$)"
)
_TOTAL = re.compile(r"(?:^|\s)(total|totaux|somme|ensemble|ttc|global|cumul)(?:\s|$)")
MALE = {"m", "h", "homme", "masculin", "male", "garcon", "hommes", "man"}
PREGNANT_NAME = re.compile(
    r"(?:^|\s)(enceinte|grossesse|enceintes|pregnant|allaitante|allaitement)(?:\s|$)"
)
MARITAL_NAME = re.compile(
    r"(?:^|\s)(matrimonial|matrimoniale|marital|civil|etat civil|situation familiale|"
    r"situation matrimoniale|marie)(?:\s|$)"
)
MARRIED_VALUES = re.compile(
    r"^(marie|mariee|maries|married|veuf|veuve|divorce|divorcee|polygame|"
    r"monogame|union libre|separe|separee)"
)


def _date_rows(c: ColumnData) -> np.ndarray:
    return c.date_analysis(include_serials=True).rows_dates


def _date_cols(t: AuditTable) -> list[ColumnData]:
    return [
        c
        for c in t.columns
        if t.is_date_col(c)
        and c.present_count > 0
        and c.date_analysis(include_serials=True).parsed_count >= 0.5 * c.present_count
    ]


def _date_pairs(t: AuditTable) -> list[tuple[ColumnData, ColumnData, str]]:
    cols = _date_cols(t)
    pairs: list[tuple[ColumnData, ColumnData, str]] = []
    by_role = {t.role(c.name): c for c in cols}
    if "date_embauche" in by_role and "date_sortie" in by_role:
        pairs.append((by_role["date_embauche"], by_role["date_sortie"], "sortie avant embauche"))
    if "date_naissance" in by_role and "date_embauche" in by_role:
        pairs.append(
            (by_role["date_naissance"], by_role["date_embauche"], "embauche avant la naissance")
        )
    starts = [
        c for c in cols if _START.search(t.name_key(c)) and t.role(c.name) != "date_naissance"
    ]
    ends = [c for c in cols if _END.search(t.name_key(c))]
    used = {(a.name, b.name) for a, b, _ in pairs}
    for s in starts:
        best = None
        for e in ends:
            if e.name == s.name or (s.name, e.name) in used:
                continue
            common = set(t.name_key(s).split()) & set(t.name_key(e).split())
            score = len(common) - abs(s.position - e.position) / 100
            if best is None or score > best[0]:
                best = (score, e)
        if best is not None:
            pairs.append((s, best[1], "fin avant début"))
            used.add((s.name, best[1].name))
    return pairs


def check_log01(t: AuditTable) -> list[Anomaly]:
    """Date de fin antérieure à la date de début (ou sortie avant embauche)."""
    out = []
    for start, end, label in _date_pairs(t):
        a, b = _date_rows(start), _date_rows(end)
        ok = ~np.isnat(a) & ~np.isnat(b)
        bad = ok & (b < a)
        rows = np.nonzero(bad)[0]
        if len(rows) == 0:
            continue
        out.append(
            t.anomaly(
                "LOG-01",
                f"Dates incohérentes ({label})",
                "importante",
                [start.name, end.name],
                rows,
                f"Sur {n_lines(len(rows))}, « {end.name} » est antérieure à « {start.name} ». "
                "C'est impossible : "
                "les durées (ancienneté, délais) calculées sur ces lignes seront négatives. Il "
                "s'agit souvent "
                "d'une inversion entre les deux dates ou d'une erreur d'année.",
                [
                    with_effect(
                        step("fix_swapped_dates", start=start.name, end=end.name),
                        f"{n_lines(len(rows))} verront leurs deux dates interverties",
                    ),
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    ),
                ],
            )
        )
    return out


def _numeric_cols(t: AuditTable) -> list[ColumnData]:
    return [c for c in t.columns if t.is_measure(c, 0.8) and c.present_count >= 5]


def _close(a: np.ndarray, b: np.ndarray, rel: float = 0.0005, abs_tol: float = 1.0) -> np.ndarray:
    return np.abs(a - b) <= np.maximum(abs_tol, rel * np.abs(b))


def check_log02(t: AuditTable) -> list[Anomaly]:
    """Total différent de la somme de ses parties."""
    out = []
    numeric = _numeric_cols(t)
    totals = [c for c in numeric if _TOTAL.search(t.name_key(c))]
    for total in totals:
        parts = [c for c in numeric if c.name != total.name and c not in totals][:14]
        if len(parts) < 2:
            continue
        y = total.numbers
        best = None
        subsets: list[tuple[ColumnData, ...]] = [tuple(parts)]
        for k in (2, 3, 4):
            if len(parts) > k:
                subsets.extend(combinations(parts, k))
        for subset in subsets[:2000]:
            mat = np.column_stack([c.numbers for c in subset])
            ok = ~np.isnan(y) & ~np.isnan(mat).any(axis=1)
            if ok.sum() < 5:
                continue
            s = mat.sum(axis=1)
            match = _close(s[ok], y[ok]).mean()
            if best is None or match > best[0] or (match == best[0] and len(subset) < len(best[1])):
                best = (match, subset, s, ok)
        if best is None or best[0] < 0.8 or best[0] == 1.0:
            continue
        match, subset, s, ok = best
        bad = ok & ~_close(s, y)
        rows = np.nonzero(bad)[0]
        names = [c.name for c in subset]
        params: dict[str, Any] = {"target": total.name}
        if len(names) == 2:
            params.update(left=names[0], op="+", right=names[1])
        else:
            params.update(op="sum", columns=names)
        out.append(
            t.anomaly(
                "LOG-02",
                "Total différent de la somme de ses parties",
                "importante",
                [total.name, *names],
                rows,
                f"« {total.name} » est égal à la somme de "
                f"{', '.join('« ' + n + ' »' for n in names)} sur "
                f"{format_count(int(ok.sum() - len(rows)))} lignes, mais pas sur "
                f"{n_lines(len(rows))}. Ces totaux "
                "faux faussent tous les cumuls et les comparaisons.",
                [
                    with_effect(
                        {"op": "recompute_column", "params": params},
                        f"{n_lines(len(rows))} seront recalculées",
                    )
                ],
                details={"parts": names, "match_rate": round(float(match), 4)},
                suggestions={int(r): float(s[r]) for r in rows[:10]},
            )
        )
    return out


def _find_role_or_name(t: AuditTable, role: str, pattern: str) -> ColumnData | None:
    for c in t.with_role(role):
        if t.is_measure(c, 0.8):
            return c
    regex = re.compile(pattern)
    for c in t.columns:
        if regex.search(t.name_key(c)) and t.is_measure(c, 0.8):
            return c
    return None


def check_log04(t: AuditTable) -> list[Anomaly]:
    """Montant ≠ quantité × prix unitaire."""
    q = _find_role_or_name(t, "quantite", r"(?:^|\s)(quantite|qte|qty)(?:\s|$)")
    p = _find_role_or_name(t, "prix_unitaire", r"(?:^|\s)(prix unitaire|pu|prix)(?:\s|$)")
    if q is None or p is None:
        return []
    candidates = [c for c in t.columns if t.role(c.name) == "montant" and t.is_measure(c, 0.8)]
    out = []
    for m in candidates:
        x = q.numbers * p.numbers
        y = m.numbers
        ok = ~np.isnan(x) & ~np.isnan(y)
        if ok.sum() < 3:
            continue
        good = _close(x[ok], y[ok])
        if good.mean() < 0.5:
            continue  # la relation ne semble pas exister (remises, taxes…)
        bad = ok & ~_close(x, y)
        rows = np.nonzero(bad)[0]
        if len(rows) == 0:
            continue
        out.append(
            t.anomaly(
                "LOG-04",
                "Montant différent de quantité × prix unitaire",
                "importante",
                [m.name, q.name, p.name],
                rows,
                f"Sur {n_lines(len(rows))}, « {m.name} » ne correspond pas à « {q.name} » × « "
                f"{p.name} » (alors que "
                f"c'est le cas sur {format_count(int(good.sum()))} lignes). Les chiffres "
                "d'affaires et totaux "
                "calculés à partir de ces lignes sont faux.",
                [
                    with_effect(
                        step("recompute_column", target=m.name, left=q.name, op="*", right=p.name),
                        f"{n_lines(len(rows))} seront recalculées",
                    )
                ],
                details={"match_rate": round(float(good.mean()), 4)},
                suggestions={int(r): float(x[r]) for r in rows[:10]},
            )
        )
    return out


def _sex_column(t: AuditTable) -> ColumnData | None:
    cols = t.with_role("sexe")
    return cols[0] if cols else None


def check_log03(t: AuditTable) -> list[Anomaly]:
    """Incohérence entre colonnes liées (homme enceinte, enfant marié…)."""
    out = []
    sex = _sex_column(t)
    if sex is not None:
        male_u = np.array(
            [
                ok and normalize_key(s) in MALE
                for s, ok in zip(sex.stripped, sex.u_valid, strict=True)
            ],
            dtype=bool,
        )
        male = sex.mask_from_uniques(male_u)
        for c in t.columns:
            if c.name == sex.name or not PREGNANT_NAME.search(t.name_key(c)):
                continue
            yes_u = np.array(
                [ok and bool_token(s) is True for s, ok in zip(c.stripped, c.u_valid, strict=True)],
                dtype=bool,
            )
            rows = np.nonzero(male & c.mask_from_uniques(yes_u))[0]
            if len(rows) == 0:
                continue
            out.append(
                t.anomaly(
                    "LOG-03",
                    "Incohérence entre colonnes liées (sexe / grossesse)",
                    "importante",
                    [sex.name, c.name],
                    rows,
                    f"Sur {n_lines(len(rows))}, « {sex.name} » indique un homme alors que « "
                    f"{c.name} » vaut « oui ». "
                    "L'une des deux réponses est forcément fausse : ces lignes faussent les "
                    "indicateurs de santé.",
                    [
                        with_effect(
                            step(
                                "flag_rows",
                                rows=[int(r) for r in rows[:10_000]],
                                label="à vérifier",
                            ),
                            f"{n_lines(len(rows))} seront marquées « à vérifier »",
                        )
                    ],
                    details={"rule": "sexe = homme ⇒ grossesse ≠ oui"},
                )
            )
    ages = [c for c in t.with_role("age") if t.is_measure(c, 0.6)]
    if ages:
        age = ages[0]
        for c in t.columns:
            if c.name == age.name or not (
                MARITAL_NAME.search(t.name_key(c)) or t.role(c.name) == "statut"
            ):
                continue
            married_u = np.array(
                [
                    ok and bool(MARRIED_VALUES.match(normalize_key(s)))
                    for s, ok in zip(c.stripped, c.u_valid, strict=True)
                ],
                dtype=bool,
            )
            if not married_u.any():
                continue
            with np.errstate(invalid="ignore"):
                young = age.numbers < 12
            rows = np.nonzero(young & c.mask_from_uniques(married_u))[0]
            if len(rows) == 0:
                continue
            out.append(
                t.anomaly(
                    "LOG-03",
                    "Incohérence entre colonnes liées (âge / situation matrimoniale)",
                    "importante",
                    [age.name, c.name],
                    rows,
                    f"Sur {n_lines(len(rows))}, « {age.name} » est inférieur à 12 ans alors que « "
                    f"{c.name} » indique "
                    "une personne mariée, veuve ou divorcée. L'âge ou la situation est erroné.",
                    [
                        with_effect(
                            step(
                                "flag_rows",
                                rows=[int(r) for r in rows[:10_000]],
                                label="à vérifier",
                            ),
                            f"{n_lines(len(rows))} seront marquées « à vérifier »",
                        )
                    ],
                    details={"rule": "âge < 12 ⇒ situation ≠ marié(e)"},
                )
            )
    return out


def check_log05(t: AuditTable) -> list[Anomaly]:
    """Âge calculé (depuis la date de naissance) différent de l'âge déclaré."""
    ages = [c for c in t.with_role("age") if t.is_measure(c, 0.6)]
    births = [c for c in t.with_role("date_naissance") if c.present_count > 0]
    if not ages or not births:
        return []
    age, birth = ages[0], births[0]
    d = _date_rows(birth)
    ref = np.datetime64(t.context.reference_date, "D")
    ok = ~np.isnat(d) & ~np.isnan(age.numbers)
    if ok.sum() < 5:
        return []
    computed = np.full(t.n, np.nan)
    computed[ok] = (ref - d[ok]).astype("timedelta64[D]").astype(float) / 365.25
    diff = age.numbers - computed
    offset = float(
        np.round(np.median(diff[ok]))
    )  # décalage systématique (données collectées plus tôt)
    if abs(offset) > 10:
        offset = 0.0
    with np.errstate(invalid="ignore"):
        bad = ok & (np.abs(diff - offset) > 1.5)
    rows = np.nonzero(bad)[0]
    if len(rows) == 0:
        return []
    sugg = {int(r): int(np.floor(computed[r] + offset)) for r in rows[:10]}
    return [
        t.anomaly(
            "LOG-05",
            "Âge déclaré différent de l'âge calculé",
            "importante",
            [age.name, birth.name],
            rows,
            f"Sur {n_lines(len(rows))}, l'âge déclaré dans « {age.name} » ne correspond pas à "
            "l'âge calculé à partir "
            f"de « {birth.name} » (écart de plus d'un an). L'une des deux informations est erronée "
            "; la date de "
            "naissance est en général plus fiable.",
            [
                with_effect(
                    step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                    f"{n_lines(len(rows))} seront marquées « à vérifier »",
                )
            ],
            details={
                "reference_date": t.context.reference_date.isoformat(),
                "systematic_offset_years": offset,
            },
            suggestions=sugg,
        )
    ]


# ---------------------------------------------------------------------------
_OPS = {
    ">": np.greater,
    ">=": np.greater_equal,
    "<": np.less,
    "<=": np.less_equal,
    "==": np.equal,
    "=": np.equal,
    "!=": np.not_equal,
}


def _values_for_compare(t: AuditTable, c: ColumnData) -> np.ndarray:
    if t.is_date_col(c) and c.numeric_share < 0.5:
        d = _date_rows(c)
        out = np.full(t.n, np.nan)
        ok = ~np.isnat(d)
        out[ok] = d[ok].astype("datetime64[D]").astype(float)
        return out
    return c.numbers


def _equals_mask(c: ColumnData, expected: Any) -> np.ndarray:
    target = normalize_key(str(expected))
    flags = np.array(
        [ok and normalize_key(s) == target for s, ok in zip(c.stripped, c.u_valid, strict=True)],
        dtype=bool,
    )
    b = bool_token(str(expected))
    if b is not None:
        flags |= np.array(
            [ok and bool_token(s) is b for s, ok in zip(c.stripped, c.u_valid, strict=True)],
            dtype=bool,
        )
    return c.mask_from_uniques(flags)


def evaluate_rule(
    t: AuditTable, rule: dict[str, Any]
) -> tuple[np.ndarray, list[str], list[dict], str]:
    """Évalue une règle personnalisée.

    Retourne (lignes en infraction, colonnes, étapes, description).
    """
    kind = rule.get("type")
    missing = [col for col in _rule_columns(rule) if col not in t.by_name]
    if missing:
        raise KeyError(", ".join(missing))
    if kind == "range":
        c = t.by_name[rule["column"]]
        x = c.numbers
        bad = np.zeros(t.n, dtype=bool)
        with np.errstate(invalid="ignore"):
            if rule.get("min") is not None:
                bad |= x < float(rule["min"])
            if rule.get("max") is not None:
                bad |= x > float(rule["max"])
            # valeur renseignée mais non numérique : infraction
            bad |= np.isnan(x) & ~c.missing_mask
        rows = np.nonzero(bad)[0]
        desc = f"« {c.name} » doit être entre {rule.get('min', '-∞')} et {rule.get('max', '+∞')}"
        return rows, [c.name], [], desc
    if kind == "implies":
        cond, then = rule["if"], rule["then"]
        a, b = t.by_name[cond["column"]], t.by_name[then["column"]]
        bad = _equals_mask(a, cond["equals"]) & ~_equals_mask(b, then["equals"]) & ~b.missing_mask
        desc = f"si « {a.name} » = « {cond['equals']} » alors « {b.name} » = « {then['equals']} »"
        return np.nonzero(bad)[0], [a.name, b.name], [], desc
    if kind == "equation":
        target, left, right = (t.by_name[rule[k]] for k in ("target", "left", "right"))
        op = rule.get("op", "*")
        x, y = left.numbers, right.numbers
        expected = {
            "*": x * y,
            "+": x + y,
            "-": x - y,
            "/": np.divide(x, y, where=y != 0, out=np.full(t.n, np.nan)),
        }[op]
        tol = float(rule.get("tolerance", 0.01))
        ok = ~np.isnan(expected) & ~np.isnan(target.numbers)
        bad = ok & ~_close(target.numbers, expected, rel=tol, abs_tol=tol)
        steps = [
            step("recompute_column", target=target.name, left=left.name, op=op, right=right.name)
        ]
        desc = f"« {target.name} » = « {left.name} » {op} « {right.name} »"
        return np.nonzero(bad)[0], [target.name, left.name, right.name], steps, desc
    if kind == "pattern":
        c = t.by_name[rule["column"]]
        regex = re.compile(rule["regex"])
        flags = np.array(
            [ok and not regex.fullmatch(s) for s, ok in zip(c.stripped, c.u_valid, strict=True)],
            dtype=bool,
        )
        desc = f"« {c.name} » doit suivre le motif {rule['regex']}"
        return c.rows_where(flags), [c.name], [], desc
    if kind == "compare":
        a, b = t.by_name[rule["left"]], t.by_name[rule["right"]]
        op = rule.get("op", ">=")
        x, y = _values_for_compare(t, a), _values_for_compare(t, b)
        ok = ~np.isnan(x) & ~np.isnan(y)
        bad = ok & ~_OPS[op](x, y)
        desc = f"« {a.name} » {op} « {b.name} »"
        return np.nonzero(bad)[0], [a.name, b.name], [], desc
    raise ValueError(kind)


def _rule_columns(rule: dict[str, Any]) -> list[str]:
    kind = rule.get("type")
    if kind in ("range", "pattern"):
        return [rule.get("column", "")]
    if kind == "implies":
        return [rule.get("if", {}).get("column", ""), rule.get("then", {}).get("column", "")]
    if kind == "equation":
        return [rule.get("target", ""), rule.get("left", ""), rule.get("right", "")]
    if kind == "compare":
        return [rule.get("left", ""), rule.get("right", "")]
    return []


def check_log06(t: AuditTable) -> list[Anomaly]:
    """Règles personnalisées créées par l'utilisateur (section 5.6)."""
    out = []
    for rule in t.context.custom_rules:
        name = rule.get("name") or "Règle personnalisée"
        try:
            rows, cols, steps, desc = evaluate_rule(t, rule)
        except KeyError as exc:
            out.append(
                t.anomaly(
                    "LOG-06",
                    f"Règle « {name} » non applicable",
                    "mineure",
                    [],
                    None,
                    f"La règle « {name} » fait référence à des colonnes absentes de ce jeu de "
                    f"données ({exc.args[0]}). "
                    "Vérifiez le nom des colonnes ou désactivez la règle.",
                    details={"rule": rule, "error": "colonnes absentes"},
                )
            )
            continue
        except (ValueError, re.error, TypeError):
            out.append(
                t.anomaly(
                    "LOG-06",
                    f"Règle « {name} » invalide",
                    "mineure",
                    [],
                    None,
                    f"La règle « {name} » est mal définie et n'a pas pu être évaluée. Modifiez-la "
                    "dans l'éditeur "
                    "de règles.",
                    details={"rule": rule, "error": "règle invalide"},
                )
            )
            continue
        if len(rows) == 0:
            continue
        steps = [with_effect(s, f"{n_lines(len(rows))} seront recalculées") for s in steps]
        steps.append(
            with_effect(
                step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                f"{n_lines(len(rows))} seront marquées « à vérifier »",
            )
        )
        out.append(
            t.anomaly(
                "LOG-06",
                f"Règle personnalisée non respectée : {name}",
                rule.get("severity") if rule.get("severity") in SEVERITIES else "importante",
                cols,
                rows,
                f"{n_lines(len(rows))} ne respectent pas la règle « {name} » ({desc}).",
                steps,
                details={"rule": rule},
            )
        )
    return out
