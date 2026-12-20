"""STR — Structure du tableau (STR-01 à STR-10)."""

from __future__ import annotations

import re
from itertools import combinations

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.values import (
    format_count,
    is_blank,
    normalize_key,
    parse_date_token,
    parse_number,
)

GENERIC_NAME = re.compile(r"^(colonne_\d+|unnamed: ?\d+|column\d*|col\d+|\d+)$", re.IGNORECASE)
SPECIAL_CHARS = re.compile(r"[^\w\s\-'’().%/°#&+,:]")
MAX_NAME_LENGTH = 60


def _is_text_cell(v: str | None) -> bool:
    return not is_blank(v) and parse_number(v) is None and parse_date_token(v) is None


# ---------------------------------------------------------------------------
def check_str01(t: AuditTable) -> list[Anomaly]:
    """En-tête absent, décalé ou réparti sur plusieurs lignes."""
    out: list[Anomaly] = []
    names = [c.name for c in t.columns]
    meta = t.meta
    if meta is not None and not meta.header_detected:
        out.append(_header_missing(t, names))
    elif meta is None and names and all(GENERIC_NAME.match(n) for n in names):
        out.append(_header_missing(t, names))
    if meta is not None and meta.header_row and meta.header_row > 0 and meta.rows_above_header:
        above = [[v for v in r if not is_blank(v)] for r in meta.rows_above_header]
        above = [r for r in above if r]
        if above and not meta.header_multirow:
            out.append(
                t.anomaly(
                    "STR-01",
                    "Ligne d'en-tête décalée",
                    "mineure",
                    [],
                    None,
                    "La ligne d'en-tête ne se trouve pas en première ligne mais en ligne "
                    f"{meta.header_row + 1}. "
                    f"Les {meta.header_row} ligne(s) au-dessus (titre, date, notes) ont été "
                    "écartées pour que "
                    "chaque colonne porte un nom correct. Vérifiez que ce choix est le bon.",
                    details={"header_row": meta.header_row, "rows_above": above[:5]},
                    examples=[
                        {"row": None, "values": {"ligne_ignoree": " | ".join(r)}} for r in above[:5]
                    ],
                )
            )
    if meta is not None and meta.header_multirow:
        groups = _group_labels(
            meta.rows_above_header[-1] if meta.rows_above_header else [], len(names)
        )
        mapping = {
            n: f"{g} - {n}"
            for n, g in zip(names, groups, strict=False)
            if g and g.strip() != n.strip()
        }
        out.append(
            t.anomaly(
                "STR-01",
                "En-tête réparti sur plusieurs lignes",
                "importante",
                list(mapping) or names,
                None,
                "Les noms de colonnes sont répartis sur deux lignes (par exemple un titre de "
                "groupe au-dessus "
                "de « Quantité » et « Montant »). Seule la ligne la plus détaillée a été retenue : "
                "les noms "
                "risquent d'être ambigus. Nous proposons de combiner les deux niveaux.",
                [
                    with_effect(
                        step("rename_columns", mapping=mapping),
                        f"{format_count(len(mapping))} colonne(s) seront renommées",
                    )
                ]
                if mapping
                else [],
                details={"group_labels": groups},
            )
        )
    elif meta is None and t.n >= 3 and names:
        first = [t.by_name[n].value_at(0) for n in names]
        text_share = sum(_is_text_cell(v) for v in first) / max(
            1, sum(not is_blank(v) for v in first)
        )
        numeric_cols = [n for n in names if t.by_name[n].numeric_share >= 0.8]
        if all(GENERIC_NAME.match(n) for n in names) and text_share >= 0.8:
            out[-1:] = [
                t.anomaly(
                    "STR-01",
                    "Ligne d'en-tête décalée",
                    "bloquante",
                    names,
                    [0],
                    "La première ligne des données contient visiblement les noms des colonnes. "
                    "Elle doit "
                    "devenir la ligne d'en-tête.",
                    [
                        with_effect(
                            step("set_header_row", row=0), "La ligne 1 deviendra la ligne d'en-tête"
                        )
                    ],
                )
            ]
        elif (
            numeric_cols
            and all(_is_text_cell(t.by_name[n].value_at(0)) for n in numeric_cols)
            and text_share >= 0.9
        ):
            out.append(
                t.anomaly(
                    "STR-01",
                    "En-tête réparti sur plusieurs lignes",
                    "importante",
                    names,
                    [0],
                    "La première ligne de données contient du texte dans des colonnes numériques : "
                    "il s'agit "
                    "probablement d'une seconde ligne d'en-tête.",
                    [
                        with_effect(
                            step("set_header_row", row=0), "La ligne 1 deviendra la ligne d'en-tête"
                        )
                    ],
                )
            )
    return out


def _group_labels(row: list[str | None], width: int) -> list[str | None]:
    labels: list[str | None] = []
    current = None
    for j in range(width):
        v = row[j] if j < len(row) else None
        if not is_blank(v):
            current = v.strip()
        labels.append(current)
    return labels


def _header_missing(t: AuditTable, names: list[str]) -> Anomaly:
    return t.anomaly(
        "STR-01",
        "Ligne d'en-tête absente",
        "bloquante",
        names,
        None,
        "Aucune ligne ne contient de noms de colonnes : les colonnes ont été nommées "
        "automatiquement "
        "(« Colonne_1 », « Colonne_2 »…). Sans noms explicites, les rôles des colonnes et les "
        "indicateurs ne peuvent pas être proposés correctement.",
        [
            with_effect(
                step("rename_columns", mapping={n: n for n in names}),
                "Saisissez un nom pour chaque colonne",
            )
        ],
    )


# ---------------------------------------------------------------------------
def _clean_name(name: str) -> str:
    text = " ".join(name.replace("\n", " ").replace("\r", " ").split())
    text = SPECIAL_CHARS.sub("", text).strip()
    return text[:MAX_NAME_LENGTH].strip()


def check_str02(t: AuditTable) -> list[Anomaly]:
    """Noms de colonnes vides, dupliqués, trop longs, caractères spéciaux, espaces."""
    names = [c.name for c in t.columns]
    raw = (
        list(t.meta.header_raw)
        if t.meta is not None and len(t.meta.header_raw) == len(names)
        else None
    )
    if t.meta is not None and not t.meta.header_detected:
        return []
    issues = []
    seen: dict[str, int] = {}
    proposed: dict[str, str] = {}
    for j, name in enumerate(names):
        original = raw[j] if raw is not None else name
        problems: list[str] = []
        if (
            original is None
            or str(original).strip() == ""
            or (raw is None and GENERIC_NAME.match(name))
        ):
            problems.append("nom vide")
        text = "" if original is None else str(original)
        if text and text != text.strip():
            problems.append("espaces en début ou en fin")
        if "\n" in text or "\r" in text or "  " in text.strip():
            problems.append("retours à la ligne ou espaces doubles")
        if len(text.strip()) > MAX_NAME_LENGTH:
            problems.append(f"nom trop long ({len(text.strip())} caractères)")
        if SPECIAL_CHARS.search(text):
            problems.append("caractères spéciaux")
        key = normalize_key(text) if text.strip() else f"__vide_{j}"
        if key in seen:
            problems.append("nom en double")
        seen.setdefault(key, j)
        if problems:
            new = _clean_name(text) or f"Colonne_{j + 1}"
            issues.append({"column": name, "problems": problems, "proposed": new})
            proposed[name] = new
    if not issues:
        return []
    # Dédoublonnage des noms proposés
    final_names = [proposed.get(n, n) for n in names]
    used: dict[str, int] = {}
    for j, n in enumerate(final_names):
        k = normalize_key(n)
        if k in used:
            used[k] += 1
            final_names[j] = f"{n}_{used[k]}"
            proposed[names[j]] = final_names[j]
        else:
            used[k] = 1
    mapping = {k: v for k, v in proposed.items() if k != v}
    serious = any(p in ("nom vide", "nom en double") for i in issues for p in i["problems"])
    only_spaces = all(
        set(i["problems"])
        <= {"espaces en début ou en fin", "retours à la ligne ou espaces doubles"}
        for i in issues
    )
    cols = [i["column"] for i in issues]
    return [
        t.anomaly(
            "STR-02",
            "Noms de colonnes à corriger",
            "importante" if serious else "mineure",
            cols,
            None,
            f"{format_count(len(issues))} nom(s) de colonne posent problème (vides, en double, "
            "trop longs, "
            "caractères spéciaux ou espaces parasites). Des noms clairs et uniques évitent les "
            "confusions "
            "dans les indicateurs, les formules et les exports.",
            [
                with_effect(
                    step("rename_columns", mapping=mapping),
                    f"{format_count(len(mapping))} colonne(s) seront renommées",
                )
            ]
            if mapping
            else [],
            safe=only_spaces,
            details={"issues": issues},
            examples=[
                {
                    "row": None,
                    "values": {"colonne": i["column"]},
                    "suggestion": i["proposed"],
                    "note": ", ".join(i["problems"]),
                }
                for i in issues[:10]
            ],
        )
    ]


# ---------------------------------------------------------------------------
def check_str03(t: AuditTable) -> list[Anomaly]:
    """Cellules fusionnées (Excel)."""
    if t.meta is None or not t.meta.merged_ranges:
        return []
    data_ranges = [m for m in t.meta.merged_ranges if m.data_rows]
    rows = sorted({r for m in data_ranges for r in m.data_rows})
    cols = []
    for m in data_ranges:
        for c in m.columns:
            if c not in cols:
                cols.append(c)
    in_data = bool(data_ranges)
    return [
        t.anomaly(
            "STR-03",
            "Cellules fusionnées",
            "importante" if in_data else "mineure",
            cols,
            rows,
            f"La feuille contient {len(t.meta.merged_ranges)} plage(s) de cellules fusionnées. "
            "Seule la "
            "première cellule de chaque plage contient la valeur : les autres lignes paraissent "
            "vides, ce "
            "qui fausse les comptages et les regroupements."
            + (
                ""
                if in_data
                else " Les fusions se trouvent dans l'en-tête et n'affectent pas les données."
            ),
            [
                with_effect(
                    step("fill_down_merged", columns=cols),
                    f"{n_lines(len(rows))} recevront la valeur de la cellule fusionnée",
                )
            ]
            if in_data
            else [],
            details={"ranges": [m.model_dump() for m in t.meta.merged_ranges[:200]]},
        )
    ]


# ---------------------------------------------------------------------------
def _empty_rows(t: AuditTable) -> np.ndarray:
    if not t.columns:
        return np.empty(0, dtype=np.int64)
    mask = np.ones(t.n, dtype=bool)
    for c in t.columns:
        mask &= t.blank_masks[c.name]
    return np.nonzero(mask)[0]


def check_str04(t: AuditTable) -> list[Anomaly]:
    rows = _empty_rows(t)
    if len(rows) == 0:
        return []
    return [
        t.anomaly(
            "STR-04",
            "Lignes entièrement vides",
            "mineure",
            [],
            rows,
            f"{n_lines(len(rows))} ne contiennent aucune valeur. Elles faussent le nombre de "
            "lignes et "
            "peuvent séparer artificiellement le tableau.",
            [with_effect(step("drop_empty_rows"), f"{n_lines(len(rows))} seront supprimées")],
            safe=True,
        )
    ]


def check_str05(t: AuditTable) -> list[Anomaly]:
    if t.n == 0:
        return []
    cols = [c.name for c in t.columns if t.blank_masks[c.name].all()]
    if not cols:
        return []
    return [
        t.anomaly(
            "STR-05",
            "Colonnes entièrement vides",
            "mineure",
            cols,
            None,
            f"{format_count(len(cols))} colonne(s) ne contiennent aucune valeur. Elles n'apportent "
            "aucune "
            "information et encombrent l'analyse.",
            [
                with_effect(
                    step("drop_columns", columns=cols),
                    f"{format_count(len(cols))} colonne(s) seront supprimées",
                )
            ],
            affected=t.n,
            examples=[{"row": None, "values": {"colonne": c}} for c in cols[:10]],
        )
    ]


# ---------------------------------------------------------------------------
def check_str06(t: AuditTable) -> list[Anomaly]:
    """Plusieurs tableaux sur la même feuille (blocs séparés, en-têtes répétés)."""
    out: list[Anomaly] = []
    names = [c.name for c in t.columns]
    # En-têtes répétés au milieu des données
    if names and t.n:
        keys = {c.name: normalize_key(c.name) for c in t.columns}
        hits = np.zeros(t.n, dtype=np.int64)
        for c in t.columns:
            target = keys[c.name]
            if not target:
                continue
            flags = np.array(
                [len(u) <= len(c.name) + 4 and normalize_key(u) == target for u in c.uniques],
                dtype=bool,
            )
            if flags.any():
                hits += c.mask_from_uniques(flags)
        repeated = np.nonzero(hits >= max(2, int(0.6 * len(names))))[0]
    else:
        repeated = np.empty(0, dtype=np.int64)
    blocks = t.meta.table_blocks if t.meta is not None else []
    multi = len(blocks) >= 2 and (
        any(b.start_col > 0 for b in blocks) or any(b.header_like for b in blocks[1:])
    )
    if not multi and t.meta is None and t.n:
        from app.io.reader import _detect_blocks  # détection directe sur le DataFrame

        rows = [[c.value_at(i) for c in t.columns] for i in range(t.n)] if t.n <= 50_000 else []
        blocks = _detect_blocks(rows, names, True, names) if rows else []
        multi = len(blocks) >= 2 and (
            any(b.start_col > 0 for b in blocks) or any(b.header_like for b in blocks[1:])
        )
    if multi:
        extra = [b for b in blocks[1:]]
        rows = (
            sorted({r for b in extra for r in range(b.start_row, b.end_row + 1)})
            if any(b.start_col == 0 for b in extra)
            else []
        )
        cols = sorted(
            {names[j] for b in extra for j in range(b.start_col, b.end_col + 1) if j < len(names)},
            key=names.index,
        )
        out.append(
            t.anomaly(
                "STR-06",
                "Plusieurs tableaux sur une même feuille",
                "bloquante",
                cols,
                rows,
                f"La feuille semble contenir {len(blocks)} tableaux distincts (séparés par des "
                "lignes ou "
                "des colonnes vides). Analysés ensemble, ils mélangent des données de nature "
                "différente : "
                "il faut les séparer en jeux de données distincts.",
                [
                    with_effect(
                        step("split_tables", blocks=[b.model_dump() for b in blocks]),
                        f"{len(blocks)} jeux de données seront créés",
                    )
                ],
                details={"blocks": [b.model_dump() for b in blocks]},
            )
        )
    if len(repeated):
        out.append(
            t.anomaly(
                "STR-06",
                "Lignes d'en-tête répétées dans les données",
                "importante",
                names,
                repeated,
                f"{n_lines(len(repeated))} reprennent les noms des colonnes : plusieurs tableaux "
                "ont "
                "probablement été copiés les uns sous les autres. "
                "Ces lignes doivent être retirées.",
                [
                    with_effect(
                        step("drop_rows", rows=[int(r) for r in repeated]),
                        f"{n_lines(len(repeated))} seront supprimées",
                    )
                ],
            )
        )
    return out


# ---------------------------------------------------------------------------
TOTAL_RE = re.compile(
    r"^\s*(sous[\s-]?totaux|sous[\s-]?total|grand[\s-]total|total\s+general|totaux|total|somme|"
    r"moyenne|cumul|ensemble|n\.?b\.?\s*:|note\s*:|notes\s*:|source\s*:|remarque\s*:)(?:\b|\s|:|$)",
    re.IGNORECASE,
)


_TOTAL_INITIALS = set("tsgmcenr")


def check_str07(t: AuditTable) -> list[Anomaly]:
    """Lignes de totaux, sous-totaux ou de notes mélangées aux données."""
    from app.profiling.values import strip_accents

    flagged = np.zeros(t.n, dtype=bool)
    by_col: dict[str, set[str]] = {}
    col_rows: dict[str, int] = {}
    for c in t.columns:
        if t.role(c.name) == "texte_libre" or c.distinct_count == 0:
            continue
        flags = np.zeros(len(c.uniques), dtype=bool)
        for i, u in enumerate(c.uniques):
            if not c.u_valid[i] or len(u) > 60 or u.lstrip()[:1].lower() not in _TOTAL_INITIALS:
                continue
            m = TOTAL_RE.match(strip_accents(u))
            if m:
                flags[i] = True
                by_col.setdefault(c.name, set()).add(u.strip().split(":")[0].strip())
        if flags.any():
            # Une colonne où « total » est majoritaire est une vraie modalité,
            # pas une ligne de total.
            share = c.counts[flags].sum() / max(1, c.present_count)
            if share > 0.3:
                by_col.pop(c.name, None)
                continue
            rows_mask = c.mask_from_uniques(flags)
            col_rows[c.name] = int(rows_mask.sum())
            flagged |= rows_mask
    rows = np.nonzero(flagged)[0]
    if len(rows) == 0:
        return []
    main_col = max(col_rows, key=lambda k: col_rows[k])
    keywords = sorted(by_col.get(main_col, set()))
    return [
        t.anomaly(
            "STR-07",
            "Lignes de totaux ou de notes dans les données",
            "importante",
            list(by_col),
            rows,
            f"{n_lines(len(rows))} ressemblent à des totaux, sous-totaux ou notes (« "
            f"{', '.join(keywords[:3])} »). "
            "Laissées dans les données, elles sont comptées deux fois dans les sommes et faussent "
            "toutes les "
            "statistiques.",
            [
                with_effect(
                    step("remove_total_rows", column=main_col, keywords=keywords),
                    f"{n_lines(len(rows))} seront supprimées",
                )
            ],
            details={"keywords_by_column": {k: sorted(v) for k, v in by_col.items()}},
        )
    ]


# ---------------------------------------------------------------------------
_MONTH_NAME = re.compile(
    r"^(janv(ier)?|jan|fevr?(ier)?|fev|feb|mars?|avr(il)?|apr|mai|may|juin|jun|juil(let)?|jul|aout|aug|"
    r"sept?(embre)?|oct(obre)?|nov(embre)?|dec(embre)?|january|february|march|april|june|july|august|"
    r"september|october|november|december)( \d{2,4})?$"
)
_YEAR_NAME = re.compile(r"^(annee )?(19|20)\d{2}$")
_QUARTER_NAME = re.compile(r"^(t|q|trim|trimestre)\s?[1-4]( \d{2,4})?$")
_WEEK_NAME = re.compile(r"^(s|sem|semaine|week|w)\s?\d{1,2}( \d{2,4})?$")


def check_str08(t: AuditTable) -> list[Anomaly]:
    """Données « en largeur » (Janv, Févr, Mars… en colonnes) : proposition de pivot."""
    from app.profiling.values import normalize_name

    kinds = {
        "Mois": _MONTH_NAME,
        "Année": _YEAR_NAME,
        "Trimestre": _QUARTER_NAME,
        "Semaine": _WEEK_NAME,
    }
    for var_name, regex in kinds.items():
        cols = [c for c in t.columns if regex.match(normalize_name(c.name))]
        cols = [c for c in cols if c.present_count == 0 or c.numeric_share >= 0.5]
        if len(cols) >= 3:
            value_cols = [c.name for c in cols]
            id_cols = [c.name for c in t.columns if c.name not in value_cols]
            return [
                t.anomaly(
                    "STR-08",
                    "Données « en largeur » à remettre « en longueur »",
                    "mineure",
                    value_cols,
                    None,
                    f"Les colonnes {', '.join(value_cols[:4])}{'…' if len(value_cols) > 4 else ''} "
                    "représentent "
                    f"chacune un(e) {var_name.lower()} différent(e). Ce format « en largeur » "
                    "complique les "
                    "graphiques d'évolution et les filtres : il vaut mieux une colonne "
                    f"« {var_name} » et une colonne « Valeur ».",
                    [
                        with_effect(
                            step(
                                "unpivot",
                                id_columns=id_cols,
                                value_columns=value_cols,
                                var_name=var_name,
                                value_name="Valeur",
                            ),
                            f"Le tableau passera de {format_count(t.n)} à "
                            f"{format_count(t.n * len(value_cols))} lignes",
                        )
                    ],
                    details={"period_kind": var_name},
                )
            ]
    return []


# ---------------------------------------------------------------------------
def check_str09(t: AuditTable) -> list[Anomaly]:
    """Colonne constante."""
    out = []
    if t.n < 3:
        return out
    for c in t.columns:
        if c.distinct_count == 1 and c.present_count >= 2:
            value = c.uniques[int(np.nonzero(c.u_valid)[0][0])]
            out.append(
                t.anomaly(
                    "STR-09",
                    "Colonne constante",
                    "mineure",
                    [c.name],
                    None,
                    f"La colonne « {c.name} » contient toujours la même valeur (« {value} »). Elle "
                    "n'apporte "
                    "aucune information pour comparer les lignes ; elle peut être supprimée ou "
                    "servir "
                    "d'information générale du rapport.",
                    [
                        with_effect(
                            step("drop_columns", columns=[c.name]), "1 colonne sera supprimée"
                        )
                    ],
                    details={"value": value, "missing": int(c.missing_mask.sum())},
                    examples=[{"row": None, "values": {c.name: value}}],
                )
            )
    return out


# ---------------------------------------------------------------------------
def check_str10(t: AuditTable) -> list[Anomaly]:
    """Colonnes redondantes : identiques ou proportionnelles."""
    out: list[Anomaly] = []
    candidates = [c for c in t.columns if c.distinct_count >= 2]
    fingerprints: dict[int, list[str]] = {}
    for c in candidates:
        keys = np.array(
            [hash(s.casefold()) if ok else 0 for s, ok in zip(c.stripped, c.u_valid, strict=True)],
            dtype=np.int64,
        )
        per_row = c.per_row(keys, fill=0)
        fp = hash(per_row.tobytes())
        fingerprints.setdefault(fp, []).append(c.name)
    reported = set()
    for group in fingerprints.values():
        if len(group) >= 2:
            keep, *dups = group
            reported.update(group)
            out.append(
                t.anomaly(
                    "STR-10",
                    "Colonnes identiques",
                    "mineure",
                    group,
                    None,
                    f"Les colonnes {', '.join('« ' + g + ' »' for g in group)} contiennent "
                    "exactement les "
                    "mêmes valeurs. Garder une seule d'entre elles évite les doubles comptages et "
                    "allège "
                    "le tableau.",
                    [
                        with_effect(
                            step("drop_columns", columns=dups),
                            f"{len(dups)} colonne(s) seront supprimées",
                        )
                    ],
                    details={"kind": "identiques"},
                )
            )
    numeric = [
        c
        for c in candidates
        if c.name not in reported and t.is_measure(c, 0.95) and c.present_count >= 10
    ][:40]
    for a, b in combinations(numeric, 2):
        x, y = a.numbers, b.numbers
        ok = ~np.isnan(x) & ~np.isnan(y) & (x != 0)
        if ok.sum() < 10 or ok.sum() < 0.9 * min(a.present_count, b.present_count):
            continue
        ratio = y[ok] / x[ok]
        mean = float(np.mean(ratio))
        if mean == 0 or abs(mean - 1) < 1e-9:
            continue
        if float(np.std(ratio)) / abs(mean) < 1e-6:
            factor = round(mean, 6)
            out.append(
                t.anomaly(
                    "STR-10",
                    "Colonnes dérivées l'une de l'autre",
                    "mineure",
                    [a.name, b.name],
                    None,
                    f"La colonne « {b.name} » vaut toujours « {a.name} » × {factor:g}. L'une des "
                    "deux est "
                    "redondante : la conserver risque d'additionner deux fois la même information.",
                    [
                        with_effect(
                            step("drop_columns", columns=[b.name]), "1 colonne sera supprimée"
                        )
                    ],
                    details={"kind": "proportionnelles", "factor": factor},
                )
            )
    return out
