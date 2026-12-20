"""INC — Incohérences d'écriture (INC-01 à INC-06)."""

from __future__ import annotations

import re
from collections import Counter

import ftfy
import numpy as np
from rapidfuzz import fuzz

from app.audit.checks.duplicates import fuzzy_groups
from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, value_counts_dict, with_effect
from app.profiling.column import ColumnData
from app.profiling.values import format_count, normalize_key, strip_accents

CATEGORY_ROLES = (
    "categorie",
    "region",
    "ville",
    "pays",
    "sexe",
    "statut",
    "departement",
    "poste",
    "produit",
    "employe",
    "fournisseur",
)
INVISIBLE_RE = re.compile("[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f­​-‏ -‮⁠-⁯﻿￾]")
MOJIBAKE_RE = re.compile("[ÃÂâ][\u0080-¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ©®¨ª«¬´¹º»¼½¾]|Ã.|â€|ï¿½|�")
SPACE_ISSUE_RE = re.compile(r"^\s|\s$|\s{2,}|[  ]")


def _categorical(t: AuditTable, c: ColumnData) -> bool:
    if not t.is_text_col(c) or c.distinct_count < 2:
        return False
    if t.role(c.name) in (
        "texte_libre",
        "email",
        "telephone",
        "identifiant",
        "nom_personne",
        "client",
    ):
        return False
    if t.role(c.name) in CATEGORY_ROLES:
        return c.distinct_count <= 1000
    ratio = c.distinct_count / max(1, c.present_count)
    return c.distinct_count <= 300 and ratio <= 0.5 and c.mean_length <= 40


def _is_subsequence(short: str, long: str) -> bool:
    it = iter(long)
    return all(ch in it for ch in short)


def _abbreviation_target(abbr: str, candidates: list[tuple[str, int]]) -> str | None:
    """« CKY » -> « Conakry » si une seule modalité fréquente
    commence par C et contient K puis Y."""
    a = normalize_key(abbr).replace(" ", "")
    if not (1 <= len(a) <= 4) or not abbr.strip().isupper() and len(a) > 1:
        return None
    matches = []
    for value, _ in candidates:
        v = normalize_key(value).replace(" ", "")
        if len(v) > len(a) + 1 and v[0] == a[0] and _is_subsequence(a, v):
            matches.append(value)
    return matches[0] if len(matches) == 1 else None


def check_inc01(t: AuditTable) -> list[Anomaly]:
    """Variantes d'une même modalité (« Conakry », « conakry », « CKY », « Conakri »)."""
    out = []
    for c in t.columns:
        if not _categorical(t, c):
            continue
        valid = np.nonzero(c.u_valid)[0]
        values = [c.uniques[i] for i in valid]
        counts = [int(c.counts[i]) for i in valid]
        groups, _ = fuzzy_groups(
            values, counts, threshold=85, max_uniques=1000, scorer=fuzz.ratio, min_length=5
        )
        grouped: dict[int, list[int]] = {}
        for gi, g in enumerate(groups):
            for i in g:
                grouped[i] = [gi]
        # Abréviations rares (« CKY ») rattachées à une modalité fréquente
        freq_sorted = sorted(range(len(values)), key=lambda i: -counts[i])
        total = sum(counts)
        frequent = [
            (values[i], counts[i]) for i in freq_sorted if counts[i] >= max(3, 0.02 * total)
        ]
        for i in range(len(values)):
            if i in grouped or counts[i] > 0.05 * total:
                continue
            target = _abbreviation_target(values[i], [f for f in frequent if f[0] != values[i]])
            if target is None:
                continue
            ti = values.index(target)
            if ti in grouped:
                groups[grouped[ti][0]].append(i)
                grouped[i] = grouped[ti]
            else:
                groups.append([ti, i])
                grouped[ti] = grouped[i] = [len(groups) - 1]
        groups = [g for g in groups if len(g) > 1]
        if not groups:
            continue
        mapping: dict[str, str] = {}
        payload = []
        flags = np.zeros(len(c.uniques), dtype=bool)
        for g in groups:
            spellings = [values[i] for i in g]
            target = max(
                g,
                key=lambda i: (
                    counts[i],
                    values[i] == values[i].strip() and not values[i].isupper(),
                ),
            )
            members = [values[i] for i in g if i != target]
            for m in members:
                mapping[m] = values[target]
            for i in g:
                if i != target:
                    flags[valid[i]] = True
            payload.append(
                {
                    "target": values[target],
                    "members": [{"value": values[i], "count": counts[i]} for i in g if i != target],
                    "target_count": counts[target],
                    "spellings": spellings,
                }
            )
        rows = c.rows_where(flags)
        out.append(
            t.anomaly(
                "INC-01",
                "Variantes d'une même modalité",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » contient {format_count(len(groups))} groupe(s) d'écritures qui "
                "désignent "
                f"vraisemblablement la même chose (ex. « {payload[0]['target']} » écrit aussi "
                f"{', '.join('« ' + m['value'] + ' »' for m in payload[0]['members'][:3])}). "
                "Chaque écriture est "
                f"comptée à part : {n_lines(len(rows))} sont mal regroupées dans les tableaux et "
                "graphiques.",
                [
                    with_effect(
                        step("map_values", column=c.name, mapping=mapping),
                        f"{n_lines(len(rows))} seront regroupées sous l'écriture retenue",
                    )
                ],
                details={"groups": payload},
                suggestions={int(r): mapping.get(c.uniques[c.codes[r]]) for r in rows[:10]},
            )
        )
    return out


def check_inc02(t: AuditTable) -> list[Anomaly]:
    """Espaces en début, en fin, ou doubles."""
    out = []
    for c in t.columns:
        flags = np.array(
            [
                ok and bool(SPACE_ISSUE_RE.search(u))
                for u, ok in zip(c.uniques, c.u_valid, strict=True)
            ],
            dtype=bool,
        )
        if not flags.any():
            continue
        rows = c.rows_where(flags)
        out.append(
            t.anomaly(
                "INC-02",
                "Espaces en trop",
                "mineure",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent des espaces en début, en fin "
                "ou en double. "
                "Invisibles à l'écran, ils font que « Conakry » et « Conakry␣» sont comptés comme "
                "deux valeurs "
                "différentes et empêchent les correspondances entre tables.",
                [
                    with_effect(
                        step("trim", columns=[c.name]), f"{n_lines(len(rows))} seront nettoyées"
                    ),
                    step("collapse_spaces", columns=[c.name]),
                ],
                safe=True,
                suggestions={int(r): " ".join(c.uniques[c.codes[r]].split()) for r in rows[:10]},
            )
        )
    return out


def _case_style(s: str) -> str | None:
    letters = [ch for ch in s if ch.isalpha()]
    if len(letters) < 2:
        return None
    if all(ch.isupper() for ch in letters):
        return "upper"
    if all(ch.islower() for ch in letters):
        return "lower"
    words = [w for w in re.split(r"[\s\-']+", s) if w and w[0].isalpha()]
    if words and all(w[0].isupper() and (len(w) == 1 or w[1:].lower() == w[1:]) for w in words):
        return "title"
    if s[0].isupper() and s[1:].lower() == s[1:]:
        return "title"  # « Saint-louis » : forme phrase, assimilée
    return "mixed"


def check_inc03(t: AuditTable) -> list[Anomaly]:
    """Casse incohérente."""
    out = []
    for c in t.columns:
        if (
            not t.is_text_col(c)
            or t.role(c.name) in ("email", "texte_libre", "identifiant")
            or c.mean_length > 40
            or c.distinct_count > 20_000
        ):
            continue
        valid = np.nonzero(c.u_valid)[0]
        styles = {}
        style_counts: Counter[str] = Counter()
        lower_variants: dict[str, set[str]] = {}
        for i in valid:
            s = c.stripped[i]
            st = _case_style(s)
            if st:
                styles[i] = st
                style_counts[st] += int(c.counts[i])
            lower_variants.setdefault(strip_accents(s).lower(), set()).add(s)
        if not style_counts:
            continue
        dominant, dom_count = style_counts.most_common(1)[0]
        if dominant == "mixed" or dom_count < 0.6 * sum(style_counts.values()):
            continue
        same_value_variants = any(len(v) > 1 for v in lower_variants.values())
        minority = sum(style_counts.values()) - dom_count
        if not same_value_variants and minority < 0.05 * sum(style_counts.values()):
            continue
        flags = np.zeros(len(c.uniques), dtype=bool)
        for i, st in styles.items():
            letters = sum(ch.isalpha() for ch in c.stripped[i])
            acronym = st == "upper" and letters <= 4
            if st != dominant and st != "mixed" and not acronym:
                flags[i] = True
        rows = c.rows_where(flags)
        if len(rows) == 0:
            continue
        mode = {"upper": "upper", "lower": "lower", "title": "title"}[dominant]
        label = {
            "upper": "MAJUSCULES",
            "lower": "minuscules",
            "title": "Première Lettre En Majuscule",
        }[dominant]
        out.append(
            t.anomaly(
                "INC-03",
                "Casse incohérente",
                "mineure",
                [c.name],
                rows,
                f"« {c.name} » mélange majuscules et minuscules : {n_lines(len(rows))} ne suivent "
                "pas l'écriture "
                f"principale ({label}). Les mêmes valeurs risquent d'être comptées séparément.",
                [
                    with_effect(
                        step("change_case", columns=[c.name], mode=mode),
                        f"{n_lines(len(rows))} seront réécrites en {label}",
                    )
                ],
                safe=True,
                details={"styles": dict(style_counts), "dominant": dominant},
            )
        )
    return out


def check_inc04(t: AuditTable) -> list[Anomaly]:
    """Problèmes d'encodage et accents cassés (« Ã© » au lieu de « é »)."""
    out = []
    for c in t.columns:
        flags = np.zeros(len(c.uniques), dtype=bool)
        fixes = {}
        for i, (u, ok) in enumerate(zip(c.uniques, c.u_valid, strict=True)):
            if not ok or not MOJIBAKE_RE.search(u):
                continue
            fixed = ftfy.fix_encoding(u)
            if fixed != u or "�" in u:
                flags[i] = True
                fixes[u] = fixed
        if not flags.any():
            continue
        rows = c.rows_where(flags)
        out.append(
            t.anomaly(
                "INC-04",
                "Accents cassés (problème d'encodage)",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent des caractères abîmés (« Ã© "
                "» au lieu de "
                "« é », « â€™ » au lieu d'une apostrophe). Le fichier a été enregistré puis relu "
                "avec un mauvais "
                "encodage : ces valeurs ne correspondent plus à leurs équivalents bien écrits.",
                [
                    with_effect(
                        step("fix_encoding", columns=[c.name]),
                        f"{n_lines(len(rows))} seront réparées",
                    )
                ],
                safe=True,
                details={"fixes": dict(list(fixes.items())[:20])},
                suggestions={int(r): fixes.get(c.uniques[c.codes[r]]) for r in rows[:10]},
            )
        )
    return out


def check_inc05(t: AuditTable) -> list[Anomaly]:
    """Caractères invisibles ou non imprimables."""
    out = []
    for c in t.columns:
        flags = np.array(
            [
                ok and bool(INVISIBLE_RE.search(u))
                for u, ok in zip(c.uniques, c.u_valid, strict=True)
            ],
            dtype=bool,
        )
        if not flags.any():
            continue
        rows = c.rows_where(flags)
        out.append(
            t.anomaly(
                "INC-05",
                "Caractères invisibles",
                "mineure",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent des caractères invisibles "
                "(espace de largeur "
                "nulle, caractère de contrôle…), souvent hérités d'un copier-coller. Deux valeurs "
                "identiques à "
                "l'écran ne sont alors plus reconnues comme égales.",
                [
                    with_effect(
                        step("remove_invisible_chars", columns=[c.name]),
                        f"{n_lines(len(rows))} seront nettoyées",
                    )
                ],
                safe=True,
                suggestions={
                    int(r): INVISIBLE_RE.sub("", c.uniques[c.codes[r]]) for r in rows[:10]
                },
            )
        )
    return out


def check_inc06(t: AuditTable) -> list[Anomaly]:
    """Libellés et codes mélangés dans une même colonne (« 1 » et « Masculin »)."""
    out = []
    for c in t.columns:
        if (
            c.present_count < 5
            or c.distinct_count > 50
            or t.role(c.name) in ("identifiant", "telephone")
        ):
            continue
        valid = np.nonzero(c.u_valid)[0]
        codes_i = [i for i in valid if c.stripped[i].isdigit() and len(c.stripped[i]) <= 2]
        labels_i = [
            i for i in valid if c.u_numbers[i] is None and any(ch.isalpha() for ch in c.stripped[i])
        ]
        if not codes_i or not labels_i:
            continue
        code_count = int(sum(c.counts[i] for i in codes_i))
        label_count = int(sum(c.counts[i] for i in labels_i))
        if code_count + label_count < 0.9 * c.present_count:
            continue
        flags = np.zeros(len(c.uniques), dtype=bool)
        minority = codes_i if code_count <= label_count else labels_i
        flags[minority] = True
        rows = c.rows_where(flags)
        codes = sorted({c.stripped[i] for i in codes_i}, key=lambda s: int(s))
        labels = sorted({c.stripped[i] for i in labels_i})
        out.append(
            t.anomaly(
                "INC-06",
                "Libellés et codes mélangés",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » mélange des codes ({', '.join(codes[:6])}) et des libellés "
                f"({', '.join(labels[:6])}). Une même réponse peut ainsi être comptée sous deux "
                "formes. Indiquez "
                "le libellé correspondant à chaque code pour uniformiser la colonne.",
                [
                    with_effect(
                        step("map_values", column=c.name, mapping=dict.fromkeys(codes, "")),
                        f"{n_lines(code_count)} codées seront remplacées par leur libellé (à "
                        "compléter)",
                    )
                ],
                details={
                    "codes": value_counts_dict(c, np.isin(np.arange(len(c.uniques)), codes_i)),
                    "labels": value_counts_dict(c, np.isin(np.arange(len(c.uniques)), labels_i)),
                },
            )
        )
    return out
