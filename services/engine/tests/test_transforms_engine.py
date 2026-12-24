"""Moteur des étapes : statistiques, aperçu, recettes, descriptions, sûreté du code exporté."""

import ast
import builtins
import inspect
import json

import pandas as pd
import pytest

from app.transforms import (
    OPERATIONS,
    SAFE_OPS,
    TransformError,
    apply_recipe,
    apply_step,
    describe_step,
    is_safe_step,
    kernels,
    list_operations,
    normalize_step,
    preview_step,
    to_python_script,
    to_r_script,
)
from app.transforms.scripts import PYTHON_IMPORTS, _kernel_dependencies

CATALOG = {
    "set_header_row",
    "rename_columns",
    "drop_rows",
    "drop_empty_rows",
    "drop_columns",
    "fill_down_merged",
    "split_tables",
    "remove_total_rows",
    "unpivot",
    "pivot",
    "to_number",
    "to_date",
    "excel_serial_to_date",
    "to_boolean",
    "to_text_keep_zeros",
    "fix_scientific_notation",
    "standardize_missing",
    "replace_sentinel",
    "impute",
    "flag_missing",
    "trim",
    "collapse_spaces",
    "change_case",
    "fix_encoding",
    "remove_invisible_chars",
    "map_values",
    "split_column",
    "merge_columns",
    "extract_pattern",
    "drop_exact_duplicates",
    "resolve_id_duplicates",
    "merge_fuzzy_duplicates",
    "flag_rows",
    "set_null_if",
    "cap_values",
    "fix_swapped_dates",
    "recompute_column",
    "normalize_phone",
    "normalize_email",
    "pad_codes",
    "convert_units",
    "convert_currency",
    "mask_column",
    "hash_column",
    "drop_column",
    "derive_column",
    "classify_sentiment",
    "extract_known",
    "classify_keywords",
    "drop_missing_rows",
}


def raw(**columns):
    return pd.DataFrame(columns, dtype=object)


def test_catalog_is_complete():
    assert set(OPERATIONS) == CATALOG


def test_safe_ops():
    assert SAFE_OPS == {
        "trim",
        "collapse_spaces",
        "change_case",
        "fix_encoding",
        "remove_invisible_chars",
        "standardize_missing",
        "to_date",
    }
    assert is_safe_step({"op": "trim", "params": {}})
    assert not is_safe_step({"op": "to_date", "params": {"column": "d"}})
    assert is_safe_step({"op": "to_date", "params": {"column": "d", "formats": ["%Y-%m-%d"]}})
    assert not is_safe_step({"op": "impute", "params": {"column": "a", "method": "mean"}})


def test_unknown_op_and_bad_step():
    with pytest.raises(TransformError, match="Opération inconnue"):
        apply_step(raw(a=["1"]), {"op": "rm_rf", "params": {}})
    with pytest.raises(TransformError, match="Étape invalide"):
        apply_step(raw(a=["1"]), "trim")
    with pytest.raises(TransformError, match="objet est attendu"):
        apply_step(raw(a=["1"]), {"op": "trim", "params": [1]})


def test_apply_step_never_mutates_input():
    df = raw(a=[" x ", None], b=["1", "2"])
    snapshot = df.copy()
    apply_step(df, {"op": "trim", "params": {}})
    apply_step(df, {"op": "to_number", "params": {"column": "b"}})
    apply_step(df, {"op": "drop_rows", "params": {"rows": [0]}})
    pd.testing.assert_frame_equal(df, snapshot)


def test_stats_on_update_filter_rename():
    df = raw(a=[" x ", "y", " z"], b=["1", "2", "3"])
    update = apply_step(df, {"op": "trim", "params": {}})
    assert (update.rows_affected, update.cells_changed) == (2, 2)
    assert update.affected_positions == [0, 2]
    filtered = apply_step(df, {"op": "drop_rows", "params": {"rows": [1]}})
    assert (filtered.rows_affected, filtered.cells_changed) == (1, 2)
    assert filtered.df.index.tolist() == [0, 1]
    renamed = apply_step(df, {"op": "rename_columns", "params": {"mapping": {"a": "A"}}})
    assert (renamed.rows_affected, renamed.cells_changed) == (0, 0)


def test_preview_update_focuses_on_changed_rows():
    df = raw(v=["ok"] * 30 + [" Conakry "], n=[str(i) for i in range(31)])
    preview = preview_step(df, {"op": "trim", "params": {"columns": ["v"]}}, sample_size=5)
    assert preview["rows_affected"] == 1
    assert preview["row_positions"] == [30]
    assert preview["before"][0]["v"] == " Conakry " and preview["after"][0]["v"] == "Conakry"
    assert preview["changed_columns"] == ["v"]
    json.dumps(preview)


def test_preview_remove_and_types_are_json_safe():
    df = raw(d=["2024-01-05", None, "x"], n=["1", "2", "3"])
    df = apply_step(df, {"op": "to_date", "params": {"column": "d"}}).df
    preview = preview_step(
        df, {"op": "drop_rows", "params": {"condition": {"column": "d", "op": "is_null"}}}
    )
    assert preview["kind"] == "remove"
    assert preview["after"] == []
    assert [row["n"] for row in preview["before"]] == ["2", "3"]
    converted = preview_step(df, {"op": "to_number", "params": {"column": "n"}})
    assert converted["after"][0] == {"d": "2024-01-05", "n": 1}
    json.dumps(converted)


def test_apply_recipe_reports_failures_and_continues():
    df = raw(Ville=[" conakry ", "KINDIA"], Montant=["1 000", "2,5"])
    steps = [
        {"op": "trim", "params": {}},
        {"op": "to_number", "params": {"column": "Prix"}},
        {"op": "change_case", "params": {"columns": ["Ville"], "mode": "title"}},
        {"op": "inexistante", "params": {}},
        {"op": "to_number", "params": {"column": "Montant"}},
    ]
    result = apply_recipe(df, steps)
    assert [a["index"] for a in result.applied] == [0, 2, 4]
    assert result.failed == [
        {"index": 1, "op": "to_number", "reason": "La colonne « Prix » est introuvable."},
        {"index": 3, "op": "inexistante", "reason": "Opération inconnue : « inexistante »."},
    ]
    assert result.df["Ville"].tolist() == ["Conakry", "Kindia"]
    assert result.df["Montant"].tolist() == [1000.0, 2.5]


def test_describe_step():
    assert describe_step({"op": "to_number", "params": {"column": "Montant"}}) == (
        "Conversion de la colonne Montant en nombre"
    )
    assert "paramètres à vérifier" in describe_step({"op": "to_number", "params": {}})
    assert "inconnue" in describe_step({"op": "nope"})
    for name in OPERATIONS:
        assert isinstance(describe_step({"op": name, "params": {}}), str)


def test_normalize_step_fills_defaults():
    step = normalize_step({"op": "to_number", "params": {"column": "x"}})
    assert step == {
        "op": "to_number",
        "params": {"column": "x", "decimal": ",", "thousands": " ", "strip_symbols": True},
    }
    age = normalize_step(
        {"op": "derive_column", "params": {"into": "a", "expression": {"fn": "age", "column": "n"}}}
    )
    assert "reference_date" in age["params"]["expression"]


def test_list_operations_is_serializable():
    catalog = list_operations()
    assert len(catalog) == len(OPERATIONS)
    json.dumps(catalog)


def test_exported_kernels_only_use_script_imports():
    """Le script exporté ne recopie que des fonctions qui n'utilisent que ses propres imports."""
    allowed = set(dir(builtins))
    for line in PYTHON_IMPORTS.splitlines():
        if line.startswith("import "):
            allowed.add(line.split()[-1])
    kernel_functions = {
        n
        for n, f in vars(kernels).items()
        if inspect.isfunction(f) and f.__module__ == kernels.__name__
    }
    for name in kernel_functions:
        tree = ast.parse(inspect.getsource(getattr(kernels, name)))
        assigned = {
            n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)
        }
        assigned |= {
            a.arg
            for n in ast.walk(tree)
            if isinstance(n, ast.arguments)
            for a in n.args + n.kwonlyargs
        }
        assigned |= {
            alias.asname or alias.name.split(".")[0]
            for n in ast.walk(tree)
            if isinstance(n, (ast.Import, ast.ImportFrom))
            for alias in n.names
        }
        assigned |= {n.name for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)}
        for node in ast.walk(tree):
            if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
                assert node.id in allowed | assigned | kernel_functions, f"{name} utilise {node.id}"
    deps = _kernel_dependencies(["op_to_number"])
    assert "_parse_number" in deps and "op_to_number" in deps


def test_every_operation_generates_python_and_r_code():
    examples = {
        "set_header_row": {"row": 0},
        "rename_columns": {"mapping": {"a": "b"}},
        "drop_rows": {"rows": [0]},
        "drop_empty_rows": {},
        "drop_columns": {"columns": ["a"]},
        "fill_down_merged": {"columns": ["a"]},
        "split_tables": {"keep": 1},
        "remove_total_rows": {},
        "unpivot": {"id_columns": ["a"]},
        "pivot": {"index": ["a"], "columns": "b", "values": "c"},
        "to_number": {"column": "a"},
        "to_date": {"column": "a"},
        "excel_serial_to_date": {"column": "a"},
        "to_boolean": {"column": "a"},
        "to_text_keep_zeros": {"column": "a", "width": 4},
        "fix_scientific_notation": {"column": "a"},
        "standardize_missing": {},
        "replace_sentinel": {"column": "a", "values": [99]},
        "impute": {"column": "a", "method": "mode"},
        "flag_missing": {"column": "a"},
        "trim": {},
        "collapse_spaces": {},
        "change_case": {"mode": "title"},
        "fix_encoding": {},
        "remove_invisible_chars": {},
        "map_values": {"column": "a", "mapping": {"x": "y"}},
        "split_column": {"column": "a", "separator": ",", "into": ["b", "c"]},
        "merge_columns": {"columns": ["a", "b"], "into": "c"},
        "extract_pattern": {"column": "a", "regex": r"(\d+)", "into": "b"},
        "drop_exact_duplicates": {},
        "resolve_id_duplicates": {"id_column": "a"},
        "merge_fuzzy_duplicates": {"column": "a", "groups": [{"target": "x", "members": ["y"]}]},
        "flag_rows": {"condition": {"column": "a", "op": "is_null"}},
        "set_null_if": {"column": "a", "condition": {"op": "lt", "value": 0}},
        "cap_values": {"column": "a", "min": 0},
        "fix_swapped_dates": {"start": "a", "end": "b"},
        "recompute_column": {"target": "c", "left": "a", "op": "*", "right": "b"},
        "normalize_phone": {"column": "a"},
        "normalize_email": {"column": "a"},
        "pad_codes": {"column": "a", "width": 5},
        "convert_units": {"column": "a", "target_unit": "kg"},
        "convert_currency": {"column": "a", "target": "GNF", "rates": {"USD": 8600}},
        "mask_column": {"column": "a"},
        "hash_column": {"column": "a", "salt": "sel-secret"},
        "drop_column": {"column": "a"},
        "derive_column": {"into": "c", "expression": {"fn": "year", "column": "a"}},
        "classify_sentiment": {"column": "a"},
        "extract_known": {"column": "a", "kind": "phone", "into": "b"},
        "classify_keywords": {"column": "a", "rules": ["Livraison : retard, colis"]},
        "drop_missing_rows": {"columns": ["a"]},
    }
    assert set(examples) == set(OPERATIONS)
    steps = [{"op": op, "params": params} for op, params in examples.items()]
    python = to_python_script(steps, "brut.csv", {"format": "csv", "delimiter": ";"})
    compile(python, "script.py", "exec")
    r_code = to_r_script(steps, "brut.csv", {"format": "csv", "delimiter": ";"})
    assert r_code.count("# Étape ") == len(steps)
    assert_balanced_r(r_code)


def assert_balanced_r(code: str) -> None:
    """Parenthèses, crochets et accolades équilibrés (hors chaînes et commentaires)."""
    pairs = {")": "(", "]": "[", "}": "{"}
    stack = []
    for line_number, line in enumerate(code.splitlines(), start=1):
        quote = None
        escaped = False
        for ch in line:
            if quote:
                if escaped:
                    escaped = False
                elif ch == "\\":
                    escaped = True
                elif ch == quote:
                    quote = None
                continue
            if ch in "\"'`":
                quote = ch
            elif ch == "#":
                break
            elif ch in "([{":
                stack.append(ch)
            elif ch in pairs:
                assert stack and stack.pop() == pairs[ch], f"ligne {line_number} : {line}"
        assert quote is None, f"chaîne non fermée ligne {line_number} : {line}"
    assert not stack
