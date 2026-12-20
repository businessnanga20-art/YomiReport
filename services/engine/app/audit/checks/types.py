"""TYP — Types de données (TYP-01 à TYP-09)."""

from __future__ import annotations

import re
from collections import Counter

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import DATE_ROLES, AuditTable, n_lines, step, value_counts_dict, with_effect
from app.profiling.column import ColumnData
from app.profiling.values import (
    EXCEL_SERIAL_MAX,
    EXCEL_SERIAL_MIN,
    PLAIN_NUMBER_RE,
    decimal_family,
    excel_serial_to_date,
    format_count,
    strftime_for,
)

_NON_NUMERIC_ROLES = frozenset({"telephone", "identifiant", "email"}) | DATE_ROLES
_SCI_RE = re.compile(r"^\s*[-+]?\d+(?:[.,]\d+)?[eE][-+]?\d+\s*$")


def _dominant_separators(c: ColumnData) -> tuple[str, str]:
    """Séparateur décimal et de milliers les plus fréquents dans la colonne."""
    dec: Counter[str] = Counter()
    thou: Counter[str] = Counter()
    for p, cnt in zip(c.u_numbers, c.counts, strict=True):
        if p is None:
            continue
        if p.decimal in (",", "."):
            dec[p.decimal] += int(cnt)
        if p.thousands:
            thou[p.thousands] += int(cnt)
    decimal = dec.most_common(1)[0][0] if dec else "."
    thousands = thou.most_common(1)[0][0] if thou else (" " if decimal == "," else ",")
    if thousands == decimal:
        thousands = " " if decimal == "," else ","
    return decimal, thousands


def _numeric_candidate(t: AuditTable, c: ColumnData, min_share: float = 0.8) -> bool:
    if c.present_count == 0 or t.role(c.name) in _NON_NUMERIC_ROLES:
        return False
    if c.date_share >= 0.5:
        return False
    return c.numeric_share >= min_share


# ---------------------------------------------------------------------------
def check_typ01(t: AuditTable) -> list[Anomaly]:
    """Nombres stockés en texte (non lisibles directement comme nombres)."""
    out = []
    text_cells = t.meta.text_numeric_cells if t.meta is not None else {}
    for c in t.columns:
        if not _numeric_candidate(t, c, 0.8) or t.is_code_col(c):
            continue
        file_decimal = t.meta.decimal_separator if t.meta is not None else None
        flags = np.array(
            [
                p is not None
                and not p.plain
                and not p.scientific
                and p.symbol is None
                and not (
                    file_decimal is not None
                    and p.decimal == file_decimal
                    and p.thousands is None
                    and s == s.strip()
                )
                for p, s in zip(c.u_numbers, c.uniques, strict=True)
            ],
            dtype=bool,
        )
        # Zéros en tête : relevé par TYP-08, pas ici
        rows = c.rows_where(flags)
        excel_rows = np.asarray([r for r in text_cells.get(c.name, [])], dtype=np.int64)
        if len(excel_rows):
            # Excel : cellule texte contenant un nombre, dans une colonne majoritairement numérique.
            lz = np.array([p is not None and p.leading_zero for p in c.u_numbers], dtype=bool)
            excel_rows = excel_rows[~c.mask_from_uniques(lz)[excel_rows]]
            share = len(excel_rows) / max(1, c.present_count)
            if share < 0.98:  # si toute la colonne est en texte, c'est un choix de saisie
                rows = np.union1d(rows, excel_rows)
        if len(rows) == 0:
            continue
        decimal, thousands = _dominant_separators(c)
        out.append(
            t.anomaly(
                "TYP-01",
                "Nombres stockés en texte",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent des nombres écrits comme du "
                "texte "
                "(espaces, séparateurs de milliers, virgule décimale ou cellule au format texte). "
                "Ils ne "
                "seront pas pris en compte dans les sommes et moyennes tant qu'ils ne sont pas "
                "convertis.",
                [
                    with_effect(
                        step(
                            "to_number",
                            column=c.name,
                            decimal=decimal,
                            thousands=thousands,
                            strip_symbols=True,
                        ),
                        f"{n_lines(len(rows))} seront converties en nombres",
                    )
                ],
                details={"decimal": decimal, "thousands": thousands},
                suggestions={int(r): c.numbers[r] for r in rows[:10]},
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ02(t: AuditTable) -> list[Anomaly]:
    """Colonne au type mixte : nombres et texte mélangés."""
    out = []
    for c in t.columns:
        if c.present_count < 5 or t.role(c.name) in _NON_NUMERIC_ROLES:
            continue
        share = c.numeric_share
        if not (0.5 <= share < 1.0) or c.date_share >= 0.3:
            continue
        num_vals = c.u_number_values[~np.isnan(c.u_number_values)]
        if len(np.unique(num_vals)) <= 20 and c.distinct_count <= 50:
            continue  # colonne de codes : relevé par INC-06
        text_flags = c.u_valid & np.isnan(c.u_number_values)
        rows = c.rows_where(text_flags)
        if len(rows) == 0:
            continue
        decimal, thousands = _dominant_separators(c)
        out.append(
            t.anomaly(
                "TYP-02",
                "Colonne au type mixte",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » contient surtout des nombres, mais {n_lines(len(rows))} contiennent "
                "du texte. "
                "Une colonne doit avoir un seul type : ces valeurs empêchent les calculs ou seront "
                "ignorées sans prévenir.",
                [
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    ),
                    with_effect(
                        step(
                            "to_number",
                            column=c.name,
                            decimal=decimal,
                            thousands=thousands,
                            strip_symbols=True,
                        ),
                        f"{n_lines(len(rows))} non numériques deviendront vides",
                    ),
                ],
                details={"text_values": value_counts_dict(c, text_flags)},
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ03(t: AuditTable) -> list[Anomaly]:
    """Dates dans plusieurs formats, avec ambiguïtés jour/mois."""
    out = []
    for c in t.columns:
        if c.present_count == 0 or c.date_share < 0.5 and t.role(c.name) not in DATE_ROLES:
            continue
        if c.date_share < 0.2:
            continue
        da = c.date_analysis()
        formats = {k: v for k, v in da.format_counts.items()}
        if not formats:
            continue
        families = set(formats)
        ambiguous_rows = np.nonzero(da.rows_ambiguous)[0]
        if len(families) <= 1 and len(ambiguous_rows) == 0:
            continue
        dominant = da.dominant_format
        fmt_rows = np.array([f is not None and f != dominant for f in da.rows_format], dtype=bool)
        rows = np.union1d(np.nonzero(fmt_rows)[0], ambiguous_rows)
        convertible = int(da.parsed_count) - len(ambiguous_rows)
        unparsed = c.present_count - da.parsed_count
        to_check = len(ambiguous_rows) + unparsed
        strf = []
        for label in sorted(formats, key=lambda k: -formats[k]):
            f = strftime_for(
                label.replace("MM/JJ", "JJ/MM").replace("MM-JJ", "JJ-MM").replace("MM.JJ", "JJ.MM"),
                True,
            )
            if label.startswith("MM"):
                f = strftime_for(
                    label.replace("MM", "##").replace("JJ", "MM").replace("##", "JJ"), False
                )
            if f not in strf:
                strf.append(f)
        ambiguous = len(ambiguous_rows) > 0
        if ambiguous and da.mixed_order:
            amb_text = (
                f" De plus, {n_lines(len(ambiguous_rows))} sont ambiguës : la colonne mélange les "
                "ordres "
                "jour/mois et mois/jour, impossible de savoir si « 03/04 » est le 3 avril ou le 4 "
                "mars."
            )
        elif ambiguous:
            amb_text = (
                f" {n_lines(len(ambiguous_rows))} sont ambiguës (jour et mois tous deux ≤ 12) : "
                "choisissez l'ordre jour/mois de la colonne."
            )
        else:
            amb_text = ""
        effect = f"{format_count(max(convertible, 0))} dates seront converties"
        if to_check:
            effect += f", {format_count(to_check)} resteront à vérifier"
        title = (
            "Dates dans plusieurs formats"
            if len(families) > 1
            else "Dates ambiguës (ordre jour/mois)"
        )
        out.append(
            t.anomaly(
                "TYP-03",
                title,
                "importante",
                [c.name],
                rows,
                f"La colonne « {c.name} » mélange {len(families)} format(s) de date "
                f"({', '.join(sorted(families))}). Tant qu'elles ne sont pas uniformisées, les "
                "dates ne "
                "peuvent pas être triées, filtrées par période ni comparées." + amb_text,
                [
                    with_effect(
                        step("to_date", column=c.name, formats=strf, dayfirst=bool(da.dayfirst)),
                        effect,
                    )
                ],
                safe=not ambiguous and unparsed == 0,
                details={
                    "formats": formats,
                    "dominant_format": dominant,
                    "dayfirst": bool(da.dayfirst),
                    "dayfirst_evidence": da.dayfirst_evidence,
                    "monthfirst_evidence": da.monthfirst_evidence,
                    "ambiguous_count": int(len(ambiguous_rows)),
                    "mixed_order": da.mixed_order,
                    "unparsed_count": int(unparsed),
                    "ambiguous_examples": [c.value_at(int(r)) for r in ambiguous_rows[:5]],
                },
                suggestions={
                    int(r): (None if np.isnat(da.rows_dates[r]) else str(da.rows_dates[r]))
                    for r in rows[:10]
                },
            )
        )
    return out


# ---------------------------------------------------------------------------
def _serial_flags(c: ColumnData) -> np.ndarray:
    v = c.u_number_values
    plain = np.array(
        [p is not None and p.symbol is None and not p.scientific for p in c.u_numbers], dtype=bool
    )
    with np.errstate(invalid="ignore"):
        return plain & (v >= EXCEL_SERIAL_MIN) & (v <= EXCEL_SERIAL_MAX)


def check_typ04(t: AuditTable) -> list[Anomaly]:
    """Dates au format numéro de série Excel (ex. 45321)."""
    out = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        serial = _serial_flags(c)
        if not serial.any():
            continue
        serial_count = int(c.counts[serial].sum())
        date_named = t.role(c.name) in DATE_ROLES or "date" in t.name_key(c)
        if not (c.date_share >= 0.3 or date_named):
            continue
        if not date_named and serial_count / c.present_count > 0.5:
            continue
        rows = c.rows_where(serial)
        sugg = {int(r): str(excel_serial_to_date(c.numbers[r])) for r in rows[:10]}
        out.append(
            t.anomaly(
                "TYP-04",
                "Dates au format numéro de série Excel",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent un nombre comme « "
                f"{c.value_at(int(rows[0]))} » : "
                "c'est la façon dont Excel stocke une date (nombre de jours depuis 1900). Sans "
                "conversion, "
                "ces dates sont illisibles et exclues des analyses par période.",
                [
                    with_effect(
                        step("excel_serial_to_date", column=c.name),
                        f"{format_count(len(rows))} dates seront converties",
                    )
                ],
                safe=True,
                suggestions=sugg,
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ05(t: AuditTable) -> list[Anomaly]:
    """Séparateurs décimaux et de milliers incohérents."""
    out = []
    for c in t.columns:
        if not _numeric_candidate(t, c, 0.7):
            continue
        fam_u = np.array(
            [decimal_family(p) if p is not None else None for p in c.u_numbers], dtype=object
        )
        counts: Counter[str] = Counter()
        for f, cnt in zip(fam_u, c.counts, strict=True):
            if f:
                counts[f] += int(cnt)
        if len(counts) < 2:
            continue
        dominant = counts.most_common(1)[0][0]
        minority = np.array([f is not None and f != dominant for f in fam_u], dtype=bool)
        rows = c.rows_where(minority)
        decimal, thousands = _dominant_separators(c)
        out.append(
            t.anomaly(
                "TYP-05",
                "Séparateurs décimaux et de milliers incohérents",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » mélange deux écritures des nombres : décimale avec virgule "
                "(1.250,50 ; 1 250,50) "
                f"et décimale avec point (1,250.50). {n_lines(len(rows))} utilisent l'écriture "
                "minoritaire : "
                "mal interprétées, elles peuvent être multipliées ou divisées par 1 000.",
                [
                    with_effect(
                        step(
                            "to_number",
                            column=c.name,
                            decimal="auto",
                            thousands="auto",
                            strip_symbols=True,
                        ),
                        f"{n_lines(int(sum(counts.values())))} seront converties en tenant compte "
                        "de "
                        "l'écriture de chaque valeur",
                    )
                ],
                details={
                    "families": dict(counts),
                    "dominant": dominant,
                    "dominant_decimal": decimal,
                    "dominant_thousands": thousands,
                },
                suggestions={int(r): c.numbers[r] for r in rows[:10]},
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ06(t: AuditTable) -> list[Anomaly]:
    """Symboles collés aux nombres (GNF, FCFA, $, €, %, kg)."""
    out = []
    for c in t.columns:
        if not _numeric_candidate(t, c, 0.7):
            continue
        flags = np.array([p is not None and p.symbol is not None for p in c.u_numbers], dtype=bool)
        if not flags.any():
            continue
        rows = c.rows_where(flags)
        symbols = Counter()
        for p, cnt, f in zip(c.u_numbers, c.counts, flags, strict=True):
            if f:
                symbols[p.symbol.strip()] += int(cnt)
        decimal, thousands = _dominant_separators(c)
        out.append(
            t.anomaly(
                "TYP-06",
                "Symboles collés aux nombres",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} contiennent un symbole ou une unité "
                f"({', '.join(list(symbols)[:5])}) collé au nombre. Ces valeurs sont lues comme du "
                "texte : "
                "elles disparaissent des totaux et des moyennes.",
                [
                    with_effect(
                        step(
                            "to_number",
                            column=c.name,
                            decimal=decimal,
                            thousands=thousands,
                            strip_symbols=True,
                        ),
                        f"{n_lines(len(rows))} seront converties en nombres (symbole retiré)",
                    )
                ],
                details={"symbols": dict(symbols)},
                suggestions={int(r): c.numbers[r] for r in rows[:10]},
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ07(t: AuditTable) -> list[Anomaly]:
    """Booléens écrits de façons différentes."""
    out = []
    for c in t.columns:
        if c.present_count == 0 or c.distinct_count < 3:
            continue
        valid = np.nonzero(c.u_valid)[0]
        tokens = [c.u_bool[i] for i in valid]
        if any(b is None for b in tokens):
            continue
        spellings = {c.stripped[i] for i in valid}
        if spellings <= {"0", "1"}:
            continue
        true_vals = sorted({c.stripped[i] for i in valid if c.u_bool[i]})
        false_vals = sorted({c.stripped[i] for i in valid if c.u_bool[i] is False})
        if not true_vals or not false_vals:
            continue
        # écriture dominante pour vrai et pour faux
        best_true = max(
            true_vals, key=lambda v: sum(int(c.counts[i]) for i in valid if c.stripped[i] == v)
        )
        best_false = max(
            false_vals, key=lambda v: sum(int(c.counts[i]) for i in valid if c.stripped[i] == v)
        )
        minority = np.array(
            [ok and c.stripped[i] not in (best_true, best_false) for i, ok in enumerate(c.u_valid)],
            dtype=bool,
        )
        rows = c.rows_where(minority)
        if len(rows) == 0:
            continue
        out.append(
            t.anomaly(
                "TYP-07",
                "Booléens écrits de façons différentes",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » exprime oui/non de plusieurs façons "
                f"({', '.join(true_vals + false_vals)}). "
                f"Les comptages seront éclatés entre ces écritures : {n_lines(len(rows))} "
                "n'utilisent pas "
                f"l'écriture principale (« {best_true} » / « {best_false} »).",
                [
                    with_effect(
                        step(
                            "to_boolean",
                            column=c.name,
                            true_values=true_vals,
                            false_values=false_vals,
                        ),
                        f"{n_lines(c.present_count)} seront uniformisées en Oui / Non",
                    )
                ],
                details={"true_values": true_vals, "false_values": false_vals},
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ08(t: AuditTable) -> list[Anomaly]:
    """Identifiants ou codes dont les zéros en tête ont été perdus."""
    out = []
    for c in t.columns:
        if c.present_count < 5 or t.role(c.name) == "telephone":
            continue
        digits = np.array(
            [ok and s.isdigit() for s, ok in zip(c.stripped, c.u_valid, strict=True)], dtype=bool
        )
        if c.counts[digits].sum() < 0.8 * c.present_count:
            continue
        lengths = np.array([len(s) for s in c.stripped])
        len_counts = Counter()
        for i in np.nonzero(digits)[0]:
            len_counts[int(lengths[i])] += int(c.counts[i])
        width, freq = len_counts.most_common(1)[0]
        has_zero = any(
            c.stripped[i].startswith("0") and lengths[i] == width for i in np.nonzero(digits)[0]
        )
        code_like = t.is_code_col(c)
        if not has_zero and not code_like:
            continue
        if freq < 0.5 * c.present_count or width < 2:
            continue
        short = digits & (lengths < width)
        if not has_zero and short.sum() == 0:
            continue
        rows = c.rows_where(short)
        if len(rows) == 0:
            continue
        sugg = {int(r): c.stripped[c.codes[r]].zfill(width) for r in rows[:10]}
        out.append(
            t.anomaly(
                "TYP-08",
                "Zéros en tête perdus dans des codes",
                "importante",
                [c.name],
                rows,
                f"Les codes de « {c.name} » comptent normalement {width} chiffres (ex. « "
                f"{next(c.stripped[i] for i in np.nonzero(digits & (lengths == width))[0])} »), "
                "mais "
                f"{n_lines(len(rows))} sont plus courtes : les zéros en tête ont probablement été "
                "supprimés "
                "par un tableur. Ces codes ne correspondront plus aux tables de référence.",
                [
                    with_effect(
                        step("to_text_keep_zeros", column=c.name, width=int(width)),
                        f"{n_lines(len(rows))} seront complétées par des zéros",
                    )
                ],
                details={"width": int(width)},
                suggestions=sugg,
            )
        )
    return out


# ---------------------------------------------------------------------------
def check_typ09(t: AuditTable) -> list[Anomaly]:
    """Nombres en notation scientifique (ex. 6.22E+08)."""
    out = []
    for c in t.columns:
        flags = np.array(
            [ok and bool(_SCI_RE.match(u)) for u, ok in zip(c.uniques, c.u_valid, strict=True)],
            dtype=bool,
        )
        if not flags.any():
            continue
        rows = c.rows_where(flags)
        phone = t.role(c.name) in ("telephone", "identifiant")
        out.append(
            t.anomaly(
                "TYP-09",
                "Nombres en notation scientifique",
                "importante",
                [c.name],
                rows,
                f"Dans « {c.name} », {n_lines(len(rows))} sont écrites en notation scientifique "
                f"(ex. « {c.value_at(int(rows[0]))} »). "
                + (
                    "Pour un téléphone ou un identifiant, les derniers chiffres sont "
                    "définitivement perdus : "
                    "il faut les ressaisir depuis la source."
                    if phone
                    else "La valeur est arrondie et difficile à lire ; elle doit être convertie en "
                    "nombre complet."
                ),
                [
                    with_effect(
                        step("fix_scientific_notation", column=c.name),
                        f"{n_lines(len(rows))} seront converties en nombres complets",
                    )
                ],
                suggestions={
                    int(r): (
                        f"{c.numbers[r]:.0f}" if float(c.numbers[r]).is_integer() else c.numbers[r]
                    )
                    for r in rows[:10]
                },
            )
        )
    return out


__all__ = [
    "check_typ01",
    "check_typ02",
    "check_typ03",
    "check_typ04",
    "check_typ05",
    "check_typ06",
    "check_typ07",
    "check_typ08",
    "check_typ09",
    "PLAIN_NUMBER_RE",
]
