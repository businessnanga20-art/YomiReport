"""Export de la recette en script Python (pandas) et R (tidyverse) — section 6.6.

Le script Python recopie le code source exact des noyaux utilisés
(``kernels.py``) : exécuté sur le fichier brut, il produit exactement le même
résultat que la plateforme.
"""

from __future__ import annotations

import ast
import datetime
import inspect
import pathlib
from typing import Any

from . import kernels
from .base import validate_step
from .rcode import R_PRELUDE, r_str, r_value

PYTHON_IMPORTS = """import collections
import datetime
import decimal
import hashlib
import math
import re
import sys
import unicodedata

import numpy as np
import pandas as pd"""

_OPTIONAL_PACKAGES = {
    "op_fix_encoding": "ftfy",
    "_phone_e164": "phonenumbers",
    "_email_is_valid": "email-validator",
}


def normalize_read_options(
    source_filename: str, read_options: dict[str, Any] | None
) -> dict[str, Any]:
    options = dict(read_options or {})
    suffix = pathlib.PurePath(source_filename).suffix.lower()
    fmt = options.get("format") or ("xlsx" if suffix in (".xlsx", ".xlsm", ".xls") else "csv")
    return {
        "format": fmt,
        "sheet": options.get("sheet"),
        "header_row": options.get("header_row", 0),
        "encoding": options.get("encoding") or "utf-8",
        "delimiter": options.get("delimiter") or ",",
    }


def _kernel_dependencies(roots: list[str]) -> list[str]:
    """Fonctions de ``kernels`` nécessaires (dépendances transitives), dans l'ordre du fichier."""
    namespace = vars(kernels)
    needed: set[str] = set()
    pending = list(roots)
    while pending:
        name = pending.pop()
        if name in needed:
            continue
        needed.add(name)
        tree = ast.parse(inspect.getsource(namespace[name]))
        for node in ast.walk(tree):
            if isinstance(node, ast.Name) and node.id != name:
                target = namespace.get(node.id)
                if inspect.isfunction(target) and target.__module__ == kernels.__name__:
                    pending.append(node.id)
    return sorted(needed, key=lambda n: inspect.getsourcelines(namespace[n])[1])


def _call(function: str, kwargs: dict[str, Any]) -> str:
    args = ", ".join(f"{key}={value!r}" for key, value in kwargs.items())
    line = f"    df = {function}(df, {args})" if args else f"    df = {function}(df)"
    if len(line) <= 100:
        return line
    inner = "".join(f"        {key}={value!r},\n" for key, value in kwargs.items())
    return f"    df = {function}(\n        df,\n{inner}    )"


def _validated(steps: list[dict[str, Any]]) -> list[tuple[Any, Any]]:
    return [validate_step(step) for step in steps]


def to_python_script(
    steps: list[dict[str, Any]], source_filename: str, read_options: dict[str, Any] | None = None
) -> str:
    """Script Python autonome (pandas) qui reproduit la recette depuis le fichier brut."""
    validated = _validated(steps)
    options = normalize_read_options(source_filename, read_options)
    functions = _kernel_dependencies(
        ["read_raw_file"] + [operation.kernel.__name__ for operation, _ in validated]
    )
    packages = ["pandas", "pyarrow"]
    if options["format"] != "csv":
        packages.append("openpyxl")
    packages += [pkg for fn, pkg in _OPTIONAL_PACKAGES.items() if fn in functions]
    stem = pathlib.PurePath(source_filename).stem or "donnees"
    today = datetime.date.today().isoformat()

    header = [
        "# -*- coding: utf-8 -*-",
        '"""Script de nettoyage généré par YomiReport.',
        "",
        f"Fichier source : {source_filename}",
        f"Généré le : {today}",
        f"Nombre d'étapes : {len(validated)}",
        "",
        "Ce script reproduit exactement la recette appliquée sur la plateforme, à partir",
        "du fichier brut (toutes les cellules sont lues comme du texte).",
        "",
        f"Prérequis : pip install {' '.join(packages)}",
        f"Utilisation : python {stem}_nettoyage.py [fichier_brut] [fichier_de_sortie]",
        "  - le fichier de sortie peut être un .csv (séparateur « ; »), un .xlsx ou un .parquet.",
        "",
        "Étapes de la recette :",
    ]
    for number, (operation, params) in enumerate(validated, start=1):
        header.append(
            f"  {number}. {operation.describe(params)}".replace("\\", "\\\\").replace('"""', "'''")
        )
    header.append('"""')

    lines = header + ["", PYTHON_IMPORTS, "", ""]
    lines += [
        f"FICHIER_SOURCE = {source_filename!r}",
        f"FICHIER_SORTIE = {stem + '_propre.csv'!r}",
        f"OPTIONS_LECTURE = {options!r}",
        "",
        "",
        "# " + "=" * 75,
        "# Fonctions utilitaires (identiques à celles du moteur YomiReport)",
        "# " + "=" * 75,
        "",
    ]
    for name in functions:
        lines.append("")
        lines.append(inspect.getsource(getattr(kernels, name)).rstrip())
        lines.append("")
    lines += [
        "",
        "def save_output(df, path):",
        '    """Enregistre le résultat (CSV « ; » compatible Excel, XLSX ou Parquet)."""',
        "    lower = str(path).lower()",
        '    if lower.endswith(".parquet"):',
        "        df.to_parquet(path, index=False)",
        '    elif lower.endswith(".xlsx"):',
        "        df.to_excel(path, index=False)",
        "    else:",
        '        df.to_csv(path, sep=";", index=False, encoding="utf-8-sig")',
        "",
        "",
        "# " + "=" * 75,
        "# Recette de nettoyage",
        "# " + "=" * 75,
        "",
        "",
        "def main(source=FICHIER_SOURCE, sortie=FICHIER_SORTIE):",
        "    # Lecture du fichier brut : toutes les cellules restent du texte.",
        "    df = read_raw_file(source, **OPTIONS_LECTURE)",
    ]
    for number, (operation, params) in enumerate(validated, start=1):
        lines.append("")
        lines.append(f"    # Étape {number} : {operation.describe(params)}")
        if operation.name == "impute":
            lines.append(
                "    # Attention : l'imputation est une hypothèse "
                "(valeurs estimées, pas observées)."
            )
        if operation.name == "hash_column":
            lines.append(
                "    # Le sel est confidentiel : ne diffusez pas ce script "
                "hors de votre organisation."
            )
        lines.append(_call(operation.kernel.__name__, operation.kwargs(params)))
    lines += [
        "",
        "    df = df.reset_index(drop=True)",
        "    if sortie:",
        "        save_output(df, sortie)",
        '        print(f"Données nettoyées enregistrées dans {sortie} ({len(df)} lignes).")',
        "    return df",
        "",
        "",
        'if __name__ == "__main__":',
        "    main(*sys.argv[1:3])",
        "",
    ]
    return "\n".join(lines)


def _r_read(source_filename: str, options: dict[str, Any]) -> str:
    header_row = options["header_row"]
    if options["format"] == "csv":
        read = (
            "brut <- read_delim(fichier_source, delim = {delim}, col_names = FALSE,\n"
            "                   col_types = cols(.default = col_character()),\n"
            "                   locale = locale(encoding = {enc}), na = character(),\n"
            "                   trim_ws = FALSE, skip_empty_rows = FALSE)"
        ).format(delim=r_str(options["delimiter"]), enc=r_str(options["encoding"]))
    else:
        sheet = r_value(options["sheet"]) if options["sheet"] is not None else "1"
        read = (
            f"brut <- read_excel(fichier_source, sheet = {sheet}, col_names = FALSE,\n"
            '                   col_types = "text", na = character(), trim_ws = FALSE)'
        )
    lines = [read, 'brut <- brut %>% mutate(across(everything(), ~ na_if(.x, "")))']
    if header_row is None:
        lines.append('df <- brut\nnames(df) <- paste("Colonne", seq_len(ncol(df)))')
    else:
        lines.append(f"entetes <- unlist(brut[{header_row + 1}, ], use.names = FALSE)")
        lines.append(f"df <- brut[-seq_len({header_row + 1}), ]")
        lines.append("names(df) <- yr_noms_uniques(entetes)")
    return "\n".join(lines)


def to_r_script(
    steps: list[dict[str, Any]], source_filename: str, read_options: dict[str, Any] | None = None
) -> str:
    """Script R (tidyverse) commenté en français qui reproduit la recette."""
    validated = _validated(steps)
    options = normalize_read_options(source_filename, read_options)
    stem = pathlib.PurePath(source_filename).stem or "donnees"
    needs_digest = any(op.name == "hash_column" for op, _ in validated)
    lines = [
        "# Script de nettoyage généré par YomiReport",
        f"# Fichier source : {source_filename}",
        f"# Généré le : {datetime.date.today().isoformat()}",
        "#",
        "# Ce script reproduit la recette appliquée sur la plateforme à partir du fichier brut.",
        "# Quelques opérations (réparation d'encodage, téléphones) utilisent un équivalent",
        "# approché en R : vérifiez le résultat sur un échantillon.",
        "#",
        '# Prérequis : install.packages(c("dplyr", "tidyr", "stringr", "readr", "readxl", '
        '"lubridate"' + (', "digest"' if needs_digest else "") + "))",
        f"# Utilisation : Rscript {stem}_nettoyage.R [fichier_brut] [fichier_de_sortie.csv]",
        "",
        "suppressPackageStartupMessages({",
        "  library(dplyr)",
        "  library(tidyr)",
        "  library(stringr)",
        "  library(readr)",
        "  library(readxl)",
        "  library(lubridate)",
        "})",
        "",
        "arguments <- commandArgs(trailingOnly = TRUE)",
        f"fichier_source <- if (length(arguments) >= 1) arguments[1] else {r_str(source_filename)}",
        "fichier_sortie <- if (length(arguments) >= 2) arguments[2] else "
        + r_str(stem + "_propre.csv"),
        R_PRELUDE.strip("\n").replace("\r\n", "\n"),
        "",
        "# ---------------------------------------------------------------------------",
        "# Lecture du fichier brut (toutes les cellules restent du texte)",
        "# ---------------------------------------------------------------------------",
        _r_read(source_filename, options),
    ]
    for number, (operation, params) in enumerate(validated, start=1):
        lines.append("")
        lines.append(f"# Étape {number} : {operation.describe(params)}")
        lines.append(operation.to_r(params))
    lines += [
        "",
        "# ---------------------------------------------------------------------------",
        "# Enregistrement du résultat (CSV « ; » en UTF-8, lisible par Excel)",
        "# ---------------------------------------------------------------------------",
        'write_excel_csv2(df, fichier_sortie, na = "")',
        'message("Données nettoyées enregistrées dans ", fichier_sortie, '
        '" (", nrow(df), " lignes).")',
        "",
    ]
    return "\n".join(lines)
