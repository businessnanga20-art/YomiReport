"""DOU — Doublons (DOU-01 à DOU-04)."""

from __future__ import annotations

import re
from collections import Counter, defaultdict

import numpy as np
import pandas as pd
from rapidfuzz import fuzz, process

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.values import format_count, normalize_key

_DIGITS = re.compile(r"\d+")
FUZZY_MAX_UNIQUES = 3000
FUZZY_THRESHOLD = 90
NAME_ROLES = ("nom_personne", "client", "fournisseur", "employe")


def _row_codes(t: AuditTable, normalized: bool = False) -> pd.DataFrame:
    data = {}
    for j, c in enumerate(t.columns):
        if normalized:
            keys = []
            for s, ok, p in zip(c.stripped, c.u_valid, c.u_numbers, strict=True):
                if not ok:
                    keys.append("")
                elif p is not None:
                    keys.append(f"#{p.value:.10g}")
                else:
                    keys.append(normalize_key(s))
            k_codes, _ = pd.factorize(pd.Series(keys + [""], dtype=object))
            data[j] = k_codes[c.codes]  # -1 (None) -> dernier élément ("")
        else:
            codes = c.codes.copy()
            # "" et None sont équivalents
            empty = np.array([u == "" for u in c.uniques] + [True], dtype=bool)
            codes[empty[c.codes]] = -1
            data[j] = codes
    return pd.DataFrame(data)


def _non_blank_rows(t: AuditTable) -> np.ndarray:
    mask = np.zeros(t.n, dtype=bool)
    for c in t.columns:
        mask |= ~t.blank_masks[c.name]
    return mask


def _exact_dup(t: AuditTable) -> tuple[np.ndarray, np.ndarray]:
    """(doublons après la première occurrence, toutes les lignes concernées)."""
    if t.n == 0 or not t.columns:
        return np.zeros(t.n, dtype=bool), np.zeros(t.n, dtype=bool)
    key = "_exact_dup"
    if key in t.__dict__:
        return t.__dict__[key]
    codes = _row_codes(t)
    later = codes.duplicated(keep="first").to_numpy() & _non_blank_rows(t)
    allrows = codes.duplicated(keep=False).to_numpy() & _non_blank_rows(t)
    t.__dict__[key] = (later, allrows)
    return later, allrows


def check_dou01(t: AuditTable) -> list[Anomaly]:
    later, allrows = _exact_dup(t)
    rows = np.nonzero(later)[0]
    if len(rows) == 0:
        return []
    groups = int(allrows.sum() - later.sum())
    return [
        t.anomaly(
            "DOU-01",
            "Lignes strictement identiques",
            "importante",
            [],
            rows,
            f"{n_lines(len(rows))} sont la copie exacte d'une ligne précédente "
            f"({format_count(groups)} groupe(s) "
            "de doublons). Elles gonflent les totaux et les effectifs.",
            [
                with_effect(
                    step("drop_exact_duplicates"),
                    f"{n_lines(len(rows))} seront supprimées (la première "
                    "occurrence est conservée)",
                )
            ],
            details={"groups": groups},
            examples=t.examples(rows[:10], [c.name for c in t.columns][:6]),
        )
    ]


def _id_columns(t: AuditTable) -> list:
    out = []
    for c in t.columns:
        if c.present_count < 5:
            continue
        uniq = c.distinct_count / c.present_count
        if t.role(c.name) == "identifiant" and uniq >= 0.8:
            out.append(c)
        elif t.is_code_col(c) and uniq >= 0.9 and t.role(c.name) not in ("telephone", "email"):
            out.append(c)
    return out


def check_dou02(t: AuditTable) -> list[Anomaly]:
    """Doublons sur l'identifiant : même ID, contenus différents."""
    out = []
    ids = _id_columns(t)
    if not ids:
        return out
    codes = _row_codes(t)
    row_hash = pd.util.hash_pandas_object(codes, index=False).to_numpy()
    for c in ids:
        dup_u = (c.counts > 1) & c.u_valid
        if not dup_u.any():
            continue
        mask = c.mask_from_uniques(dup_u)
        idx = np.nonzero(mask)[0]
        frame = pd.DataFrame({"id": c.codes[idx], "h": row_hash[idx], "row": idx})
        nunique = frame.groupby("id")["h"].nunique()
        conflict_ids = set(nunique[nunique > 1].index)
        if not conflict_ids:
            continue
        rows = frame.loc[frame["id"].isin(conflict_ids), "row"].to_numpy()
        sample_ids = [c.uniques[i] for i in list(conflict_ids)[:10]]
        out.append(
            t.anomaly(
                "DOU-02",
                "Identifiants en double avec des contenus différents",
                "bloquante",
                [c.name],
                rows,
                f"{format_count(len(conflict_ids))} identifiant(s) de « {c.name} » apparaissent "
                "sur plusieurs "
                f"lignes dont le contenu diffère ({n_lines(len(rows))} concernées). Un identifiant "
                "doit être "
                "unique : il faut décider quelle ligne est la bonne (la plus récente, la plus "
                "complète…).",
                [
                    with_effect(
                        step("resolve_id_duplicates", id_column=c.name, strategy="most_complete"),
                        f"{format_count(len(rows) - len(conflict_ids))} ligne(s) seront retirées, "
                        "la plus complète étant conservée pour chaque identifiant",
                    )
                ],
                details={"duplicated_ids": sample_ids, "duplicated_id_count": len(conflict_ids)},
            )
        )
    return out


# ---------------------------------------------------------------------------
class _UnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)


def fuzzy_groups(
    values: list[str],
    counts: list[int],
    threshold: int = FUZZY_THRESHOLD,
    max_uniques: int = FUZZY_MAX_UNIQUES,
    scorer=fuzz.token_sort_ratio,
    min_length: int = 5,
) -> tuple[list[list[int]], bool]:
    """Regroupe les écritures proches. Retourne (groupes d'indices, échantillonné ?)."""
    keys = [" ".join(sorted(normalize_key(v).split())) for v in values]
    order = sorted(range(len(values)), key=lambda i: -counts[i])
    sampled = len(order) > max_uniques
    order = order[:max_uniques]
    uf = _UnionFind(len(values))
    by_key: dict[str, int] = {}
    for i in order:
        k = keys[i]
        if not k:
            continue
        if k in by_key:
            uf.union(by_key[k], i)
        else:
            by_key[k] = i
    reps = list(by_key.values())
    rep_keys = [keys[i] for i in reps]
    if 1 < len(reps):
        matrix = process.cdist(
            rep_keys, rep_keys, scorer=scorer, score_cutoff=threshold, dtype=np.uint8, workers=-1
        )
        a_idx, b_idx = np.nonzero(np.triu(matrix, k=1))
        for a, b in zip(a_idx, b_idx, strict=True):
            ka, kb = rep_keys[a], rep_keys[b]
            if (
                len(ka) >= min_length
                and len(kb) >= min_length
                and _DIGITS.findall(ka) == _DIGITS.findall(kb)
            ):
                uf.union(reps[a], reps[b])
    groups: dict[int, list[int]] = defaultdict(list)
    for i in order:
        if keys[i]:
            groups[uf.find(i)].append(i)
    return [g for g in groups.values() if len(g) > 1], sampled


def _pick_target(spellings: list[str], counts: list[int]) -> str:
    def quality(i: int) -> tuple:
        s = spellings[i]
        title_like = s == s.strip() and not s.isupper() and not s.islower()
        return (counts[i], title_like, len(s))

    return spellings[max(range(len(spellings)), key=quality)]


def check_dou03(t: AuditTable) -> list[Anomaly]:
    """Quasi-doublons : noms inversés, fautes de frappe, majuscules."""
    out = []
    name_cols = [c for c in t.columns if t.role(c.name) in NAME_ROLES and t.is_text_col(c)]
    person_cols = [c for c in name_cols if t.role(c.name) == "nom_personne"]
    targets: list[tuple[str, list[str], np.ndarray | None]] = []
    if len(person_cols) >= 2:
        combined = np.empty(t.n, dtype=object)
        parts = [
            np.array([c.stripped[k] if k >= 0 else "" for k in c.codes], dtype=object)
            for c in person_cols
        ]
        for r in range(t.n):
            combined[r] = " ".join(p[r] for p in parts if p[r]).strip() or None
        targets.append(
            (" + ".join(c.name for c in person_cols), [c.name for c in person_cols], combined)
        )
        name_cols = [c for c in name_cols if c not in person_cols]
    for c in name_cols:
        targets.append((c.name, [c.name], None))
    for label, cols, values in targets:
        if values is not None:
            codes, uniques = pd.factorize(pd.Series(values, dtype=object), use_na_sentinel=True)
            uniques = [str(u) for u in uniques]
            counts = np.bincount(codes[codes >= 0], minlength=len(uniques))
        else:
            c = t.by_name[cols[0]]
            valid = np.nonzero(c.u_valid)[0]
            codes = c.codes
            uniques_all = c.uniques
            uniques = [uniques_all[i] for i in valid]
            counts = c.counts[valid]
            remap = np.full(len(uniques_all) + 1, -1, dtype=np.int64)
            remap[valid] = np.arange(len(valid))
            codes = remap[codes]
        if len(uniques) < 2:
            continue
        groups, sampled = fuzzy_groups(uniques, [int(x) for x in counts])
        t.sampled = t.sampled or sampled
        if not groups:
            continue
        member_flags = np.zeros(len(uniques), dtype=bool)
        group_payload = []
        for g in groups:
            spellings = [uniques[i] for i in g]
            target = _pick_target(spellings, [int(counts[i]) for i in g])
            members = [s for s in spellings if s != target]
            group_payload.append(
                {
                    "target": target,
                    "members": members,
                    "counts": {uniques[i]: int(counts[i]) for i in g},
                }
            )
            member_flags[g] = True
        rows = np.nonzero(np.append(member_flags, False)[codes])[0]
        if len(cols) == 1:
            steps = [
                with_effect(
                    step(
                        "merge_fuzzy_duplicates",
                        column=cols[0],
                        groups=[
                            {"target": g["target"], "members": g["members"]} for g in group_payload
                        ],
                    ),
                    f"{format_count(sum(len(g['members']) for g in group_payload))} écriture(s) "
                    "seront remplacées par l'écriture retenue",
                )
            ]
        else:
            steps = [
                with_effect(
                    step(
                        "flag_rows", rows=[int(r) for r in rows[:10_000]], label="doublon possible"
                    ),
                    f"{n_lines(len(rows))} seront marquées « doublon possible »",
                )
            ]
        out.append(
            t.anomaly(
                "DOU-03",
                "Quasi-doublons (noms proches)",
                "importante",
                cols,
                rows,
                f"{format_count(len(groups))} groupe(s) d'écritures très proches ont été trouvés "
                f"dans « {label} » "
                "(noms inversés, fautes de frappe, majuscules), par exemple « "
                f"{group_payload[0]['target']} » / « {group_payload[0]['members'][0]} ». Il s'agit "
                "probablement "
                "des mêmes personnes ou entités, comptées plusieurs fois. Validez chaque groupe "
                "avant fusion.",
                steps,
                details={
                    "groups": group_payload[:200],
                    "group_count": len(groups),
                    "sampled": sampled,
                },
            )
        )
    return out


def check_dou04(t: AuditTable) -> list[Anomaly]:
    """Doublons apparaissant après normalisation (espaces, accents, casse)."""
    if t.n == 0 or not t.columns:
        return []
    later_exact, all_exact = _exact_dup(t)
    codes = _row_codes(t, normalized=True)
    later = codes.duplicated(keep="first").to_numpy() & _non_blank_rows(t) & ~all_exact
    rows = np.nonzero(later)[0]
    if len(rows) == 0:
        return []
    return [
        t.anomaly(
            "DOU-04",
            "Doublons après normalisation",
            "importante",
            [],
            rows,
            f"{n_lines(len(rows))} deviennent identiques à une autre ligne dès qu'on ignore les "
            "espaces, les "
            "accents et les majuscules (« Conakry » / « CONAKRY  »). Ce sont des doublons déguisés "
            "qui "
            "gonflent les effectifs.",
            [
                with_effect(
                    step("drop_exact_duplicates", normalize=True),
                    f"{n_lines(len(rows))} seront supprimées après normalisation",
                )
            ],
            details={"normalization": ["espaces", "accents", "casse", "écriture des nombres"]},
            examples=t.examples(rows[:10], [c.name for c in t.columns][:6]),
        )
    ]


__all__ = ["check_dou01", "check_dou02", "check_dou03", "check_dou04", "fuzzy_groups", "Counter"]
