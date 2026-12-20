"""Registre des contrôles du catalogue 5.3 (un module par famille)."""

from __future__ import annotations

from collections.abc import Callable

from app.audit.checks import (
    consistency,
    duplicates,
    formats,
    logic,
    missing,
    outliers,
    personal,
    relations,
    structure,
    types,
    units,
)
from app.audit.models import Anomaly

CheckFn = Callable[..., list[Anomaly]]

FAMILY_STEPS: dict[str, str] = {
    "STR": "Contrôle de la structure du tableau…",
    "TYP": "Vérification des types de données…",
    "MAN": "Analyse des valeurs manquantes…",
    "INC": "Contrôle des incohérences d'écriture…",
    "DOU": "Détection des doublons…",
    "ABE": "Recherche des valeurs aberrantes…",
    "FMT": "Vérification des formats…",
    "LOG": "Contrôle des règles logiques…",
    "REL": "Vérification des liens entre tables…",
    "UNI": "Contrôle des unités et des monnaies…",
    "PER": "Détection des données personnelles…",
}

REGISTRY: list[tuple[str, CheckFn]] = [
    ("STR-01", structure.check_str01),
    ("STR-02", structure.check_str02),
    ("STR-03", structure.check_str03),
    ("STR-04", structure.check_str04),
    ("STR-05", structure.check_str05),
    ("STR-06", structure.check_str06),
    ("STR-07", structure.check_str07),
    ("STR-08", structure.check_str08),
    ("STR-09", structure.check_str09),
    ("STR-10", structure.check_str10),
    ("TYP-01", types.check_typ01),
    ("TYP-02", types.check_typ02),
    ("TYP-03", types.check_typ03),
    ("TYP-04", types.check_typ04),
    ("TYP-05", types.check_typ05),
    ("TYP-06", types.check_typ06),
    ("TYP-07", types.check_typ07),
    ("TYP-08", types.check_typ08),
    ("TYP-09", types.check_typ09),
    ("MAN-01", missing.check_man01),
    ("MAN-02", missing.check_man02),
    ("MAN-03", missing.check_man03),
    ("MAN-04", missing.check_man04),
    ("MAN-05", missing.check_man05),
    ("MAN-06", missing.check_man06),
    ("INC-01", consistency.check_inc01),
    ("INC-02", consistency.check_inc02),
    ("INC-03", consistency.check_inc03),
    ("INC-04", consistency.check_inc04),
    ("INC-05", consistency.check_inc05),
    ("INC-06", consistency.check_inc06),
    ("DOU-01", duplicates.check_dou01),
    ("DOU-02", duplicates.check_dou02),
    ("DOU-03", duplicates.check_dou03),
    ("DOU-04", duplicates.check_dou04),
    ("ABE-01", outliers.check_abe01),
    ("ABE-02", outliers.check_abe02),
    ("ABE-03", outliers.check_abe03),
    ("ABE-04", outliers.check_abe04),
    ("ABE-05", outliers.check_abe05),
    ("FMT-01", formats.check_fmt01),
    ("FMT-02", formats.check_fmt02),
    ("FMT-03", formats.check_fmt03),
    ("FMT-04", formats.check_fmt04),
    ("FMT-05", formats.check_fmt05),
    ("LOG-01", logic.check_log01),
    ("LOG-02", logic.check_log02),
    ("LOG-03", logic.check_log03),
    ("LOG-04", logic.check_log04),
    ("LOG-05", logic.check_log05),
    ("LOG-06", logic.check_log06),
    ("REL-01", relations.check_rel01),
    ("REL-02", relations.check_rel02),
    ("REL-03", relations.check_rel03),
    ("UNI-01", units.check_uni01),
    ("UNI-02", units.check_uni02),
    ("UNI-03", units.check_uni03),
    ("PER-01", personal.check_per01),
    ("PER-02", personal.check_per02),
    ("PER-03", personal.check_per03),
]

CATALOG: tuple[str, ...] = tuple(code for code, _ in REGISTRY)

__all__ = ["CATALOG", "FAMILY_STEPS", "REGISTRY"]
