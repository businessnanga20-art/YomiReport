"""Le script Python exporté reproduit exactement la recette de la plateforme (section 6.6)."""

import os
import shutil
import subprocess
import sys

import openpyxl
import pandas as pd
import pytest

from app.transforms import apply_recipe, read_raw_file, to_python_script, to_r_script
from tests.test_transforms_engine import assert_balanced_r

RAW_CSV = """Rapport des ventes 2024 - Région de Conakry;;;;;;;;
Code client;Nom;Ville;Montant;Date vente;Téléphone;Email;Poids;Statut
00123; Awa  Diallo ;conakry;1.250,50;12/03/2024;622 12 34 56; AWA@Exemple.com ;3,5 kg;Oui
00124;Mamadou Camara;CONAKRY ;45 000 GNF;2024-01-05;00224622123457;mamadou@exemple;500 g;non
00125;PÃ©pÃ© Soumah;Cky;N/A;1er janvier 2024;+33 6 12 34 56 78;pepe@exemple.org;2 t;O
00125;PÃ©pÃ© Soumah;Cky;999;15/02/2024;622123458;pepe@exemple.org;1200 g;N
;;;;;;;;
00126;Fatoumata​ Bah;Kindia;-12;05/06/2024;123;;12;oui
00127;Ibrahima Sow;kindia;  ;néant;-;-;-;-
00127;Ibrahima Sow;kindia;  ;néant;-;-;-;-
Total;;;98 000;;;;;
"""

CSV_RECIPE = [
    {"op": "remove_total_rows", "params": {"column": "Code client"}},
    {"op": "drop_empty_rows", "params": {}},
    {"op": "drop_exact_duplicates", "params": {}},
    {"op": "standardize_missing", "params": {}},
    {"op": "remove_invisible_chars", "params": {}},
    {"op": "trim", "params": {}},
    {"op": "collapse_spaces", "params": {}},
    {"op": "fix_encoding", "params": {"columns": ["Nom"]}},
    {"op": "change_case", "params": {"columns": ["Ville"], "mode": "title"}},
    {"op": "map_values", "params": {"column": "Ville", "mapping": {"cky": "Conakry"}}},
    {"op": "to_text_keep_zeros", "params": {"column": "Code client", "width": 6}},
    {"op": "replace_sentinel", "params": {"column": "Montant", "values": [999]}},
    {"op": "to_number", "params": {"column": "Montant"}},
    {"op": "set_null_if", "params": {"column": "Montant", "condition": {"op": "lt", "value": 0}}},
    {"op": "to_date", "params": {"column": "Date vente", "dayfirst": True}},
    {"op": "normalize_phone", "params": {"column": "Téléphone", "region": "GN"}},
    {"op": "normalize_email", "params": {"column": "Email", "on_invalid": "flag"}},
    {
        "op": "convert_units",
        "params": {"column": "Poids", "target_unit": "kg", "source_unit": "kg"},
    },
    {"op": "to_boolean", "params": {"column": "Statut"}},
    {
        "op": "resolve_id_duplicates",
        "params": {
            "id_column": "Code client",
            "strategy": "most_recent",
            "date_column": "Date vente",
        },
    },
    {"op": "flag_missing", "params": {"column": "Montant"}},
    {"op": "impute", "params": {"column": "Montant", "method": "median"}},
    {
        "op": "flag_rows",
        "params": {
            "condition": {"column": "Montant", "op": "gt", "value": 10000},
            "label": "montant élevé",
        },
    },
    {
        "op": "split_column",
        "params": {"column": "Nom", "separator": " ", "into": ["Prénom", "Nom de famille"]},
    },
    {
        "op": "derive_column",
        "params": {"into": "Mois", "expression": {"fn": "month", "column": "Date vente"}},
    },
    {
        "op": "derive_column",
        "params": {
            "into": "Catégorie",
            "expression": {
                "fn": "if",
                "cond": {"left": {"col": "Poids"}, "op": "ge", "right": {"value": 1}},
                "then": {"value": "lourd"},
                "else": {"value": "léger"},
            },
        },
    },
    {
        "op": "recompute_column",
        "params": {"target": "Montant (milliers)", "left": "Montant", "op": "/", "right": 1000},
    },
    {"op": "hash_column", "params": {"column": "Email", "salt": "sel-de-test-organisation"}},
    {"op": "mask_column", "params": {"column": "Téléphone", "keep_last": 2}},
    {"op": "rename_columns", "params": {"mapping": {"Code client": "Code"}}},
    {"op": "to_number", "params": {"column": "Colonne introuvable"}},
]

XLSX_RECIPE = [
    {"op": "drop_columns", "params": {"columns": ["Remarque"]}},
    {"op": "excel_serial_to_date", "params": {"column": "Date"}},
    {"op": "pad_codes", "params": {"column": "Code", "width": 5}},
    {"op": "fix_scientific_notation", "params": {"column": "Téléphone"}},
    {"op": "to_number", "params": {"column": "Janvier", "decimal": "."}},
    {"op": "to_number", "params": {"column": "Février", "decimal": "."}},
    {"op": "fill_down_merged", "params": {"columns": ["Région"]}},
    {
        "op": "derive_column",
        "params": {
            "into": "Total",
            "expression": {
                "fn": "arith",
                "op": "+",
                "left": {"col": "Janvier"},
                "right": {"col": "Février"},
            },
        },
    },
    {
        "op": "convert_currency",
        "params": {
            "column": "Prix",
            "target": "GNF",
            "rates": {"USD": 8600},
            "source_currency": "GNF",
        },
    },
    {"op": "cap_values", "params": {"column": "Total", "max": 300}},
    {
        "op": "derive_column",
        "params": {"into": "Trimestre", "expression": {"fn": "quarter", "column": "Date"}},
    },
    {
        "op": "unpivot",
        "params": {
            "id_columns": ["Code", "Région", "Date"],
            "value_columns": ["Janvier", "Février"],
            "var_name": "Mois",
            "value_name": "Ventes",
        },
    },
    {
        "op": "pivot",
        "params": {
            "index": ["Code", "Région"],
            "columns": "Mois",
            "values": "Ventes",
            "aggfunc": "sum",
        },
    },
]


def _normalize(df: pd.DataFrame, path) -> pd.DataFrame:
    df.reset_index(drop=True).to_parquet(path, index=False)
    return pd.read_parquet(path)


def _run_script(script: str, source, output, cwd) -> None:
    script_path = cwd / "nettoyage.py"
    script_path.write_text(script, encoding="utf-8")
    completed = subprocess.run(
        [sys.executable, str(script_path), str(source), str(output)],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=600,
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
    )
    assert completed.returncode == 0, completed.stderr


def _check_equivalence(tmp_path, source, read_options, recipe):
    raw = read_raw_file(source, **read_options)
    platform = apply_recipe(raw, recipe)
    script = to_python_script(platform_steps(recipe, platform), source.name, read_options)
    output = tmp_path / "sortie_script.parquet"
    _run_script(script, source, output, tmp_path)
    expected = _normalize(platform.df, tmp_path / "sortie_plateforme.parquet")
    actual = pd.read_parquet(output)
    pd.testing.assert_frame_equal(actual, expected)
    return platform, expected


def platform_steps(recipe, platform):
    """Le script exporte les étapes réellement appliquées (les échecs sont exclus)."""
    applied = {a["index"] for a in platform.applied}
    return [step for i, step in enumerate(recipe) if i in applied]


def test_python_script_reproduces_csv_recipe(tmp_path):
    source = tmp_path / "ventes_brutes.csv"
    source.write_text(RAW_CSV, encoding="utf-8")
    options = {"format": "csv", "header_row": 1, "encoding": "utf-8", "delimiter": ";"}
    platform, result = _check_equivalence(tmp_path, source, options, CSV_RECIPE)

    assert len(platform.applied) >= 30
    assert platform.failed == [
        {
            "index": 30,
            "op": "to_number",
            "reason": "La colonne « Colonne introuvable » est introuvable.",
        }
    ]
    assert result["Code"].tolist() == ["000123", "000124", "000125", "000126", "000127"]
    assert result["Ville"].tolist() == ["Conakry", "Conakry", "Conakry", "Kindia", "Kindia"]
    assert result["Prénom"].tolist()[2] == "Pépé"
    assert result["Date vente"].tolist()[2] == pd.Timestamp("2024-02-15")
    assert result["Poids"].tolist()[:3] == [3.5, 0.5, 1.2]
    assert result["Statut"].tolist()[:3] == [True, False, False]
    assert str(result["Montant"].dtype) == "Float64"
    assert result["Montant manquant"].tolist() == [False, False, True, True, True]
    assert result["a_verifier"].tolist()[1] == "montant élevé"


def test_python_script_reproduces_xlsx_recipe(tmp_path):
    source = tmp_path / "ventes.xlsx"
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = "Ventes"
    sheet.append(["Code", "Région", "Date", "Téléphone", "Janvier", "Février", "Prix", "Remarque"])
    sheet.append([123, "Kindia", 45321, "6.22E+08", 100.5, 20, "10 USD", "ok"])
    sheet.append([45, None, 45352, "622123456", 150, 200, "5000", None])
    sheet.append(["00099", "Labé", "45383", None, 30, None, "12 000 GNF", "x"])
    other = workbook.create_sheet("Autre")
    other.append(["rien"])
    workbook.save(source)
    options = {"format": "xlsx", "sheet": "Ventes", "header_row": 0}
    platform, result = _check_equivalence(tmp_path, source, options, XLSX_RECIPE)

    assert platform.failed == []
    assert list(result.columns) == ["Code", "Région", "Février", "Janvier"]
    assert result["Code"].tolist() == ["00045", "00099", "00123"]
    assert result["Région"].tolist() == ["Kindia", "Labé", "Kindia"]


def test_r_script_is_generated(tmp_path):
    script = to_r_script(
        CSV_RECIPE[:-1], "ventes_brutes.csv", {"format": "csv", "header_row": 1, "delimiter": ";"}
    )
    assert "library(dplyr)" in script and "library(tidyr)" in script
    assert 'read_delim(fichier_source, delim = ";"' in script
    assert script.count("# Étape ") == len(CSV_RECIPE) - 1
    assert "Conversion de la colonne Montant en nombre" in script
    assert "digest::digest" in script
    assert_balanced_r(script)
    xlsx = to_r_script(XLSX_RECIPE, "ventes.xlsx", {"format": "xlsx", "sheet": "Ventes"})
    assert 'read_excel(fichier_source, sheet = "Ventes"' in xlsx
    assert "pivot_longer" in xlsx and "pivot_wider" in xlsx
    assert_balanced_r(xlsx)

    rscript = shutil.which("Rscript")
    if rscript is None:
        pytest.skip("R n'est pas installé : seule la génération du script R est vérifiée.")
    path = tmp_path / "nettoyage.R"
    path.write_text(script, encoding="utf-8")
    completed = subprocess.run(
        [rscript, "-e", f"invisible(parse(file = '{path.as_posix()}'))"],
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert completed.returncode == 0, completed.stderr
