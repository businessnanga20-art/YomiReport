"""PER — Données personnelles et sensibles (PER-01 à PER-03), avec alerte RGPD."""

from __future__ import annotations

import re

import numpy as np

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.column import ColumnData
from app.profiling.values import normalize_key

GDPR = (
    "Alerte RGPD : ces données permettent d'identifier des personnes. Ne les conservez que si "
    "elles sont "
    "nécessaires à l'analyse, limitez les accès et préférez la pseudonymisation pour les partages."
)

_IDENTITY_NAME = re.compile(
    r"(?:^|\s)(nom|noms|prenom|prenoms|name|first name|last name|full name|nom complet|"
    r"beneficiaire|"
    r"chef de menage|adresse|address|domicile|cni|nin|passeport|passport|identite|carte d identite|"
    r"numero d identite|piece d identite|numero cni|telephone|tel|phone|portable|mobile|"
    r"email|e mail|"
    r"courriel|mail|date de naissance|naissance|matricule cnss|cnss|iban|rib)(?:\s|$)"
)
_SENSITIVE_NAME = re.compile(
    r"(?:^|\s)(sante|maladie|maladies|vih|hiv|serologie|seropositif|seropositivite|religion|confession|"
    r"culte|ethnie|ethnique|tribu|handicap|handicape|invalidite|diagnostic|pathologie|traitement|"
    r"enceinte|grossesse|orientation sexuelle|sexualite|opinion politique|parti politique|syndicat|"
    r"syndical|casier|casier judiciaire|condamnation|tuberculose|statut vih|sida|drepanocytose|"
    r"handicaps|deficience|malnutrition)(?:\s|$)"
)
_RELIGION = {
    "musulman",
    "musulmane",
    "chretien",
    "chretienne",
    "catholique",
    "protestant",
    "protestante",
    "animiste",
    "islam",
    "christianisme",
    "evangelique",
    "juif",
    "juive",
    "bouddhiste",
    "athee",
}
_ETHNIC = {
    "peul",
    "peulh",
    "poular",
    "malinke",
    "soussou",
    "forestier",
    "kissi",
    "toma",
    "guerze",
    "kpelle",
    "baga",
    "nalou",
    "landouma",
    "diakhanke",
    "wolof",
    "bambara",
    "mandingue",
    "dioula",
    "haoussa",
    "yoruba",
    "fulani",
    "mossi",
    "serere",
}
_EMAIL_IN_TEXT = re.compile(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}")
_PHONE_IN_TEXT = re.compile(r"(?:\+|00)?\d(?:[\s.\-]?\d){7,13}")
_ID_IN_TEXT = re.compile(r"\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,}\b")
_TITLE_NAME = re.compile(r"\b(M\.|Mr|Mme|Mlle|Madame|Monsieur|Dr)\s+[A-ZÉ][a-zé]+")
_EMAIL_CONTENT = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")


def _first_present_rows(c: ColumnData, limit: int = 10) -> np.ndarray:
    return np.nonzero(~c.missing_mask)[0][:limit]


def _alternatives(name: str, *ops: str) -> list[dict]:
    labels = {
        "mask_column": "Masquer la colonne",
        "hash_column": "Pseudonymiser (hachage salé)",
        "drop_column": "Supprimer la colonne",
    }
    return [{"label": labels[op], "step": step(op, column=name)} for op in ops] + [
        {"label": "Garder en connaissance de cause", "step": None}
    ]


def _share(c: ColumnData, predicate) -> float:
    if not c.present_count:
        return 0.0
    return (
        sum(
            int(cnt)
            for s, ok, cnt in zip(c.stripped, c.u_valid, c.counts, strict=True)
            if ok and predicate(s)
        )
        / c.present_count
    )


def check_per01(t: AuditTable) -> list[Anomaly]:
    """Colonnes contenant des noms, téléphones, e-mails, adresses, numéros d'identité."""
    out = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        role = t.role(c.name)
        key = t.name_key(c)
        kind = None
        if role in ("nom_personne", "telephone", "email", "date_naissance"):
            kind = {
                "nom_personne": "noms de personnes",
                "telephone": "numéros de téléphone",
                "email": "adresses e-mail",
                "date_naissance": "dates de naissance",
            }[role]
        elif _IDENTITY_NAME.search(key) and role not in (
            "produit",
            "region",
            "ville",
            "pays",
            "departement",
            "poste",
            "categorie",
            "fournisseur",
        ):
            kind = "données d'identification"
        elif _share(c, lambda s: bool(_EMAIL_CONTENT.match(s))) >= 0.5:
            kind = "adresses e-mail"
        if kind is None:
            continue
        hashing = role in ("telephone", "email") or re.search(
            r"cni|nin|passeport|identite|cnss|iban|rib", key
        )
        primary = "hash_column" if hashing else "mask_column"
        others = [op for op in ("hash_column", "mask_column", "drop_column") if op != primary]
        rows = _first_present_rows(c)
        out.append(
            t.anomaly(
                "PER-01",
                "Données personnelles identifiantes",
                "importante",
                [c.name],
                None,
                f"« {c.name} » contient des {kind} "
                f"({n_lines(c.present_count, 'valeur renseignée', 'valeurs renseignées')}). "
                + GDPR,
                [
                    with_effect(
                        step(primary, column=c.name),
                        "La colonne sera " + ("pseudonymisée" if hashing else "masquée"),
                    )
                ],
                affected=c.present_count,
                examples=t.examples(rows, [c.name]),
                details={
                    "kind": kind,
                    "alternatives": _alternatives(c.name, primary, *others),
                    "gdpr_alert": True,
                },
            )
        )
    return out


def check_per02(t: AuditTable) -> list[Anomaly]:
    """Données sensibles (santé, religion, ethnie, statut VIH, handicap…)."""
    out = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        key = t.name_key(c)
        reason = None
        if _SENSITIVE_NAME.search(key):
            reason = (
                "le nom de la colonne évoque une donnée sensible "
                "(santé, religion, origine, handicap…)"
            )
        elif c.distinct_count > 200:
            continue
        elif _share(c, lambda s: normalize_key(s) in _RELIGION) >= 0.5:
            reason = "les valeurs correspondent à des religions"
        elif _share(c, lambda s: normalize_key(s) in _ETHNIC) >= 0.5:
            reason = "les valeurs correspondent à des appartenances ethniques"
        if reason is None:
            continue
        rows = _first_present_rows(c)
        out.append(
            t.anomaly(
                "PER-02",
                "Données sensibles",
                "importante",
                [c.name],
                None,
                f"« {c.name} » contient des données sensibles au sens du RGPD : {reason}. Leur "
                "traitement exige "
                "une justification, un consentement ou une base légale, et une protection "
                "renforcée. " + GDPR,
                [with_effect(step("drop_column", column=c.name), "La colonne sera supprimée")],
                affected=c.present_count,
                examples=t.examples(rows, [c.name]),
                details={
                    "reason": reason,
                    "alternatives": _alternatives(
                        c.name, "drop_column", "mask_column", "hash_column"
                    ),
                    "gdpr_alert": True,
                },
            )
        )
    return out


def check_per03(t: AuditTable) -> list[Anomaly]:
    """Texte libre pouvant contenir des informations personnelles."""
    out = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        spaced = (
            sum(
                int(cnt)
                for s, ok, cnt in zip(c.stripped, c.u_valid, c.counts, strict=True)
                if ok and " " in s
            )
            / c.present_count
        )
        free = t.role(c.name) == "texte_libre" or (
            t.is_text_col(c)
            and c.mean_length >= 30
            and c.distinct_count / c.present_count >= 0.3
            and spaced >= 0.5
        )
        if not free or t.role(c.name) in ("email", "nom_personne", "identifiant"):
            continue
        flags = np.array(
            [
                ok
                and bool(
                    _EMAIL_IN_TEXT.search(u)
                    or _PHONE_IN_TEXT.search(u)
                    or _ID_IN_TEXT.search(u)
                    or _TITLE_NAME.search(u)
                )
                for u, ok in zip(c.uniques, c.u_valid, strict=True)
            ],
            dtype=bool,
        )
        rows = c.rows_where(flags)
        found = len(rows) > 0
        out.append(
            t.anomaly(
                "PER-03",
                "Texte libre pouvant contenir des données personnelles",
                "importante" if found else "mineure",
                [c.name],
                rows,
                (
                    f"« {c.name} » est un champ de texte libre et {n_lines(len(rows))} contiennent "
                    "un e-mail, un "
                    "numéro de téléphone, un identifiant ou un nom de personne. "
                    if found
                    else f"« {c.name} » est un champ de texte libre : il peut contenir des noms, "
                    "des numéros ou des "
                    "informations de santé saisis librement. "
                )
                + GDPR,
                [with_effect(step("mask_column", column=c.name), "La colonne sera masquée")],
                affected=len(rows) if found else c.present_count,
                examples=t.examples(rows[:10] if found else _first_present_rows(c), [c.name]),
                details={
                    "pii_found": found,
                    "alternatives": _alternatives(c.name, "mask_column", "drop_column"),
                    "gdpr_alert": True,
                },
            )
        )
    return out
