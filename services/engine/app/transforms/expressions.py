"""Formule guidée de ``derive_column`` : validation, description et traduction R.

Une formule est un arbre JSON (jamais une chaîne évaluée). Nœuds acceptés :

- ``{"col": "Quantité"}`` : valeur d'une colonne ;
- ``{"value": 3}`` : constante (nombre, texte, booléen ou null) ;
- ``{"fn": "arith", "op": "+|-|*|/", "left": <nœud>, "right": <nœud>}`` ;
- ``{"fn": "if", "cond": <condition>, "then": <nœud>, "else": <nœud>}`` ;
- ``{"fn": "age", "column": "Date de naissance", "reference_date": "2026-01-01"}`` ;
- ``{"fn": "year" | "month" | "quarter", "column": "Date"}`` ;
- ``{"fn": "bins", "column": "Age", "edges": [0, 18, 35], "labels": ["0-17", "18-34"]}``
  (ou ``"value": <nœud>`` à la place de ``column``) ; intervalles [borne, borne suivante[ ;
- ``{"fn": "round", "value": <nœud>, "digits": 0}``.

Condition : ``{"left": <nœud>, "op": "eq|ne|lt|le|gt|ge|is_null|not_null", "right": <nœud>}``,
ou ``{"all": [...]}``, ``{"any": [...]}``, ``{"not": <condition>}``.
"""

from __future__ import annotations

import datetime
from typing import Any

from .rcode import r_str, r_value

MAX_DEPTH = 20
ARITH_OPS = {"+": "+", "-": "−", "*": "×", "/": "÷"}
COND_OPS = {"eq": "=", "ne": "≠", "lt": "<", "le": "≤", "gt": ">", "ge": "≥"}
NODE_KEYS = {
    "arith": {"fn", "op", "left", "right"},
    "if": {"fn", "cond", "then", "else"},
    "age": {"fn", "column", "reference_date"},
    "year": {"fn", "column"},
    "month": {"fn", "column"},
    "quarter": {"fn", "column"},
    "bins": {"fn", "column", "value", "edges", "labels"},
    "round": {"fn", "value", "digits"},
}


def _fail(message: str) -> None:
    raise ValueError(f"formule invalide : {message}")


def normalize_expression(expr: Any, depth: int = 0) -> dict[str, Any]:
    """Valide la formule et renvoie une copie complétée (date de référence de l'âge)."""
    if depth > MAX_DEPTH:
        _fail("formule trop imbriquée")
    if not isinstance(expr, dict):
        _fail("chaque élément doit être un objet")
    fn = expr.get("fn")
    if fn is None:
        if set(expr) == {"col"} and isinstance(expr["col"], str) and expr["col"]:
            return {"col": expr["col"]}
        if set(expr) == {"value"} and (
            expr["value"] is None or isinstance(expr["value"], (str, int, float, bool))
        ):
            return {"value": expr["value"]}
        _fail(
            'un élément doit être une colonne {"col": …}, une constante {"value": …} '
            'ou une fonction {"fn": …}'
        )
    if fn not in NODE_KEYS:
        _fail(f"fonction inconnue « {fn} »")
    unknown = set(expr) - NODE_KEYS[fn]
    if unknown:
        _fail(f"paramètre(s) non reconnu(s) pour « {fn} » : {', '.join(sorted(unknown))}")
    if fn == "arith":
        if expr.get("op") not in ARITH_OPS:
            _fail("l'opération doit être +, -, * ou /")
        return {
            "fn": "arith",
            "op": expr["op"],
            "left": normalize_expression(expr.get("left"), depth + 1),
            "right": normalize_expression(expr.get("right"), depth + 1),
        }
    if fn == "if":
        node = {
            "fn": "if",
            "cond": normalize_condition(expr.get("cond"), depth + 1),
            "then": normalize_expression(expr.get("then"), depth + 1),
        }
        node["else"] = normalize_expression(expr.get("else", {"value": None}), depth + 1)
        return node
    if fn in ("age", "year", "month", "quarter"):
        column = expr.get("column")
        if not isinstance(column, str) or not column:
            _fail(f"« {fn} » demande une colonne de date (column)")
        node = {"fn": fn, "column": column}
        if fn == "age":
            reference = expr.get("reference_date") or datetime.date.today().isoformat()
            try:
                datetime.date.fromisoformat(str(reference)[:10])
            except ValueError:
                _fail("la date de référence doit être au format AAAA-MM-JJ")
            node["reference_date"] = str(reference)[:10]
        return node
    if fn == "bins":
        edges = expr.get("edges")
        labels = expr.get("labels")
        if (
            not isinstance(edges, list)
            or len(edges) < 2
            or not all(isinstance(e, (int, float)) and not isinstance(e, bool) for e in edges)
        ):
            _fail("les bornes des tranches (edges) doivent être au moins deux nombres")
        if any(b <= a for a, b in zip(edges, edges[1:], strict=False)):
            _fail("les bornes des tranches doivent être croissantes")
        if (
            not isinstance(labels, list)
            or len(labels) != len(edges) - 1
            or not all(isinstance(label, str) for label in labels)
        ):
            _fail("il faut un libellé (texte) par tranche, soit une de moins que de bornes")
        node = {"fn": "bins", "edges": list(edges), "labels": list(labels)}
        if "value" in expr:
            node["value"] = normalize_expression(expr["value"], depth + 1)
        elif isinstance(expr.get("column"), str) and expr["column"]:
            node["column"] = expr["column"]
        else:
            _fail("les tranches demandent une colonne (column) ou une valeur (value)")
        return node
    digits = expr.get("digits", 0)
    if not isinstance(digits, int) or isinstance(digits, bool) or not 0 <= digits <= 10:
        _fail("le nombre de décimales doit être un entier entre 0 et 10")
    return {
        "fn": "round",
        "value": normalize_expression(expr.get("value"), depth + 1),
        "digits": digits,
    }


def normalize_condition(cond: Any, depth: int = 0) -> dict[str, Any]:
    if depth > MAX_DEPTH:
        _fail("condition trop imbriquée")
    if not isinstance(cond, dict):
        _fail("la condition doit être un objet")
    for key in ("all", "any"):
        if key in cond:
            if set(cond) != {key} or not isinstance(cond[key], list) or not cond[key]:
                _fail(f"« {key} » doit contenir une liste non vide de conditions")
            return {key: [normalize_condition(c, depth + 1) for c in cond[key]]}
    if "not" in cond:
        if set(cond) != {"not"}:
            _fail("« not » doit être seul dans sa condition")
        return {"not": normalize_condition(cond["not"], depth + 1)}
    op = cond.get("op")
    if op in ("is_null", "not_null"):
        if set(cond) - {"left", "op"}:
            _fail("« is_null » et « not_null » n'acceptent qu'un élément (left)")
        return {"left": normalize_expression(cond.get("left"), depth + 1), "op": op}
    if op not in COND_OPS:
        _fail("l'opérateur de condition doit être eq, ne, lt, le, gt, ge, is_null ou not_null")
    if set(cond) - {"left", "op", "right"}:
        _fail("une condition contient left, op et right")
    return {
        "left": normalize_expression(cond.get("left"), depth + 1),
        "op": op,
        "right": normalize_expression(cond.get("right"), depth + 1),
    }


def expression_columns(expr: dict[str, Any]) -> list[str]:
    """Colonnes utilisées par une formule (déjà normalisée)."""
    found: list[str] = []

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            if "col" in node and "fn" not in node:
                found.append(node["col"])
            if node.get("fn") in ("age", "year", "month", "quarter", "bins") and "column" in node:
                found.append(node["column"])
            for key, value in node.items():
                if key in ("left", "right", "then", "else", "cond", "not", "value") or key in (
                    "all",
                    "any",
                ):
                    if isinstance(value, list):
                        for item in value:
                            walk(item)
                    else:
                        walk(value)

    walk(expr)
    return list(dict.fromkeys(found))


# ---------------------------------------------------------------------------
# Description en français
# ---------------------------------------------------------------------------


def describe_expression(expr: dict[str, Any]) -> str:
    if "col" in expr and "fn" not in expr:
        return f"« {expr['col']} »"
    if "value" in expr and "fn" not in expr:
        value = expr["value"]
        return (
            "vide" if value is None else (f"« {value} »" if isinstance(value, str) else str(value))
        )
    fn = expr["fn"]
    if fn == "arith":
        left, right = describe_expression(expr["left"]), describe_expression(expr["right"])
        return f"({left} {ARITH_OPS[expr['op']]} {right})"
    if fn == "if":
        return (
            f"si {describe_condition(expr['cond'])} alors {describe_expression(expr['then'])} "
            f"sinon {describe_expression(expr['else'])}"
        )
    if fn == "age":
        return f"âge au {expr['reference_date']} d'après « {expr['column']} »"
    if fn in ("year", "month", "quarter"):
        label = {"year": "année", "month": "mois", "quarter": "trimestre"}[fn]
        return f"{label} de « {expr['column']} »"
    if fn == "bins":
        source = f"« {expr['column']} »" if "column" in expr else describe_expression(expr["value"])
        return f"tranches de {source} ({', '.join(expr['labels'])})"
    return f"arrondi de {describe_expression(expr['value'])} à {expr['digits']} décimale(s)"


def describe_condition(cond: dict[str, Any]) -> str:
    if "all" in cond:
        return " et ".join(describe_condition(c) for c in cond["all"])
    if "any" in cond:
        return " ou ".join(describe_condition(c) for c in cond["any"])
    if "not" in cond:
        return f"non ({describe_condition(cond['not'])})"
    if cond["op"] == "is_null":
        return f"{describe_expression(cond['left'])} est vide"
    if cond["op"] == "not_null":
        return f"{describe_expression(cond['left'])} n'est pas vide"
    left, right = describe_expression(cond["left"]), describe_expression(cond["right"])
    return f"{left} {COND_OPS[cond['op']]} {right}"


# ---------------------------------------------------------------------------
# Traduction R
# ---------------------------------------------------------------------------


def expression_to_r(expr: dict[str, Any]) -> str:
    if "col" in expr and "fn" not in expr:
        return f"df[[{r_str(expr['col'])}]]"
    if "value" in expr and "fn" not in expr:
        return "NA" if expr["value"] is None else r_value(expr["value"])
    fn = expr["fn"]
    if fn == "arith":
        raw = f"({expression_to_r(expr['left'])} {expr['op']} {expression_to_r(expr['right'])})"
        return f"ifelse(is.finite({raw}), {raw}, NA)" if expr["op"] == "/" else raw
    if fn == "if":
        return (
            f"ifelse({condition_to_r(expr['cond'])}, {expression_to_r(expr['then'])}, "
            f"{expression_to_r(expr['else'])})"
        )
    column = f"df[[{r_str(expr['column'])}]]" if "column" in expr else None
    if fn == "age":
        return (
            f"as.integer(floor(time_length(interval(as.Date({column}), "
            f'as.Date({r_str(expr["reference_date"])})), "years")))'
        )
    if fn in ("year", "month", "quarter"):
        return f"as.integer({fn}({column}))"
    if fn == "bins":
        source = column or expression_to_r(expr["value"])
        return (
            f"as.character(cut(as.numeric({source}), "
            f"breaks = {r_value([float(e) for e in expr['edges']])}, "
            f"labels = {r_value(expr['labels'])}, right = FALSE))"
        )
    return f"round({expression_to_r(expr['value'])}, {expr['digits']})"


def condition_to_r(cond: dict[str, Any]) -> str:
    if "all" in cond:
        return "(" + " & ".join(condition_to_r(c) for c in cond["all"]) + ")"
    if "any" in cond:
        return "(" + " | ".join(condition_to_r(c) for c in cond["any"]) + ")"
    if "not" in cond:
        return f"!({condition_to_r(cond['not'])})"
    left = expression_to_r(cond["left"])
    if cond["op"] == "is_null":
        return f"yr_vide({left})"
    if cond["op"] == "not_null":
        return f"!yr_vide({left})"
    symbol = {"eq": "==", "ne": "!=", "lt": "<", "le": "<=", "gt": ">", "ge": ">="}[cond["op"]]
    right = expression_to_r(cond["right"])
    return f"(!is.na({left}) & !is.na({right}) & ({left} {symbol} {right}))"
