"""REL — Liens entre tables du même projet (REL-01 à REL-03)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.column import ColumnData
from app.profiling.profile import build_columns
from app.profiling.values import format_count, normalize_name


@dataclass
class KeyLink:
    column: ColumnData
    table: str
    ref: ColumnData
    by_name: bool


def _norm(s: str) -> str:
    return s.strip().upper()


def _ref_columns(t: AuditTable) -> dict[str, list[ColumnData]]:
    key = "_ref_columns"
    if key not in t.__dict__:
        t.__dict__[key] = {
            name: build_columns(df.reset_index(drop=True))
            for name, (df, _roles) in t.context.related_tables.items()
        }
    return t.__dict__[key]


def _value_set(c: ColumnData) -> set[str]:
    return {_norm(s) for s, ok in zip(c.stripped, c.u_valid, strict=True) if ok}


def _links(t: AuditTable) -> list[KeyLink]:
    key = "_rel_links"
    if key in t.__dict__:
        return t.__dict__[key]
    links: list[KeyLink] = []
    refs = _ref_columns(t)
    for c in t.columns:
        if (
            c.present_count == 0
            or c.date_share >= 0.5
            or t.role(c.name) in ("texte_libre", "email")
        ):
            continue
        cname = normalize_name(c.name)
        values = None
        best: KeyLink | None = None
        best_score = 0.0
        for tname, rcols in refs.items():
            for r in rcols:
                if r.present_count == 0:
                    continue
                uniq = r.distinct_count / r.present_count
                if uniq < 0.8 or r.distinct_count < 3:
                    continue
                same_name = normalize_name(r.name) == cname
                if values is None:
                    values = _value_set(c)
                overlap = len(values & _value_set(r)) / max(1, len(values))
                score = overlap + (1.0 if same_name else 0.0)
                if (same_name or overlap >= 0.8) and score > best_score:
                    best, best_score = KeyLink(c, tname, r, same_name), score
        if best is not None:
            links.append(best)
    t.__dict__[key] = links
    return links


def _kind(c: ColumnData) -> str:
    valid = np.nonzero(c.u_valid)[0]
    if len(valid) == 0:
        return "vide"
    digits = sum(int(c.counts[i]) for i in valid if c.stripped[i].isdigit())
    leading = sum(
        int(c.counts[i])
        for i in valid
        if c.stripped[i].isdigit() and c.stripped[i].startswith("0") and len(c.stripped[i]) > 1
    )
    total = c.present_count
    if digits >= 0.95 * total:
        return "texte à zéros" if leading > 0 else "nombre"
    if digits <= 0.5 * total:
        return "texte"
    return "mixte"


def check_rel03(t: AuditTable) -> list[Anomaly]:
    """Types de clés différents entre deux tables (texte d'un côté, nombre de l'autre)."""
    out = []
    for link in _links(t):
        k1, k2 = _kind(link.column), _kind(link.ref)
        if k1 == k2 or "vide" in (k1, k2) or {k1, k2} <= {"texte", "mixte"}:
            continue
        width = max((len(link.ref.stripped[i]) for i in np.nonzero(link.ref.u_valid)[0]), default=0)
        steps = []
        if k2 == "texte à zéros" and k1 == "nombre":
            steps.append(
                with_effect(
                    step("to_text_keep_zeros", column=link.column.name, width=int(width)),
                    "Les codes seront complétés par des zéros pour correspondre à la référence",
                )
            )
        out.append(
            t.anomaly(
                "REL-03",
                "Types de clés différents entre deux tables",
                "bloquante",
                [link.column.name],
                None,
                f"La clé « {link.column.name} » est de type « {k1} » alors que la clé "
                "correspondante "
                f"« {link.ref.name} » de la table « {link.table} » est de type « {k2} ». Les "
                "jointures entre les "
                "deux tables échoueront ou perdront des lignes tant que les types ne sont pas "
                "alignés.",
                steps,
                details={
                    "reference_table": link.table,
                    "reference_column": link.ref.name,
                    "type": k1,
                    "reference_type": k2,
                },
            )
        )
    return out


def check_rel01(t: AuditTable) -> list[Anomaly]:
    """Clé étrangère orpheline (code absent de la table de référence)."""
    out = []
    for link in _links(t):
        ref_values = _value_set(link.ref)
        flags = np.array(
            [
                ok and _norm(s) not in ref_values
                for s, ok in zip(link.column.stripped, link.column.u_valid, strict=True)
            ],
            dtype=bool,
        )
        rows = link.column.rows_where(flags)
        if len(rows) == 0:
            continue
        if len(rows) > 0.5 * link.column.present_count and not link.by_name:
            continue
        orphans = sorted({link.column.stripped[i] for i in np.nonzero(flags)[0]})
        out.append(
            t.anomaly(
                "REL-01",
                "Codes absents de la table de référence",
                "importante",
                [link.column.name],
                rows,
                f"{n_lines(len(rows))} de « {link.column.name} » contiennent un code "
                f"({format_count(len(orphans))} "
                f"code(s) distinct(s), ex. « {orphans[0]} ») introuvable dans « {link.ref.name} » "
                "de la table "
                f"« {link.table} ». Ces lignes perdront leurs informations de référence "
                "(désignation, prix, "
                "région…) lors des analyses croisées.",
                [
                    with_effect(
                        step(
                            "flag_rows", rows=[int(r) for r in rows[:10_000]], label="code inconnu"
                        ),
                        f"{n_lines(len(rows))} seront marquées « code inconnu »",
                    )
                ],
                details={
                    "reference_table": link.table,
                    "reference_column": link.ref.name,
                    "orphan_values": orphans[:200],
                    "orphan_count": len(orphans),
                },
            )
        )
    return out


def check_rel02(t: AuditTable) -> list[Anomaly]:
    """Clé de jointure non unique dans la table de référence."""
    out = []
    for link in _links(t):
        r = link.ref
        norm_counts: dict[str, int] = {}
        for s, ok, cnt in zip(r.stripped, r.u_valid, r.counts, strict=True):
            if ok:
                norm_counts[_norm(s)] = norm_counts.get(_norm(s), 0) + int(cnt)
        dups = {k for k, v in norm_counts.items() if v > 1}
        if not dups:
            continue
        flags = np.array(
            [
                ok and _norm(s) in dups
                for s, ok in zip(link.column.stripped, link.column.u_valid, strict=True)
            ],
            dtype=bool,
        )
        rows = link.column.rows_where(flags)
        out.append(
            t.anomaly(
                "REL-02",
                "Clé non unique dans la table de référence",
                "bloquante",
                [link.column.name],
                rows,
                f"Dans la table « {link.table} », {format_count(len(dups))} valeur(s) de « "
                f"{r.name} » apparaissent "
                f"plusieurs fois (ex. « {sorted(dups)[0]} »). Une jointure dupliquerait les "
                f"{n_lines(len(rows))} "
                "concernées de ce jeu de données et gonflerait les totaux. Corrigez d'abord la "
                "table de référence.",
                [],
                details={
                    "reference_table": link.table,
                    "reference_column": r.name,
                    "duplicated_keys": sorted(dups)[:200],
                },
            )
        )
    return out
