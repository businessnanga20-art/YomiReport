# ruff: noqa: E501
"""Conversion des soumissions KoboToolbox en tables.

* Libellés des questions (et non leurs codes) comme noms de colonnes.
* Libellés des choix pour les questions à choix unique ou multiple.
* Groupes aplatis : ``groupe/question`` devient le libellé de la question.
* Groupes répétés : une table par groupe répété, liée à la table principale par
  l'identifiant de soumission (``_id``) et à la répétition parente par une référence.

Toutes les cellules sont du texte (ou None), comme pour la lecture d'un fichier :
la détection des types se fait ensuite au profilage.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

import pandas as pd

SKIPPED_TYPES = {
    "note",
    "begin_group",
    "end_group",
    "begin group",
    "end group",
    "begin_repeat",
    "end_repeat",
    "begin repeat",
    "end repeat",
    "begin_kobomatrix",
    "end_kobomatrix",
}

META_LABELS = {
    "start": "Début de l'enquête",
    "end": "Fin de l'enquête",
    "today": "Date du jour",
    "deviceid": "Identifiant de l'appareil",
    "username": "Nom d'utilisateur",
    "phonenumber": "Numéro de téléphone",
    "simserial": "Numéro de carte SIM",
    "subscriberid": "Identifiant d'abonné",
    "audit": "Journal d'audit",
}

# Champs techniques ajoutés par Kobo, jamais exportés.
IGNORED_KEYS = {
    "formhub/uuid",
    "meta/instanceID",
    "meta/rootUuid",
    "meta/deprecatedID",
    "meta/instanceName",
    "__version__",
}

ID_COL = "ID de soumission"
REF_COL = "Réf. ligne"
PARENT_REF_COL = "Réf. ligne parente"
INDEX_COL = "N° de répétition"


@dataclass
class Field:
    xpath: str
    name: str
    label: str
    type: str
    list_name: str | None
    repeat: str | None  # xpath du groupe répété le plus proche (None = table principale)
    group_label: str | None


@dataclass
class RepeatDef:
    xpath: str
    label: str
    parent: str | None


@dataclass
class FormSchema:
    fields: list[Field] = field(default_factory=list)
    repeats: dict[str, RepeatDef] = field(default_factory=dict)
    choices: dict[str, dict[str, str]] = field(default_factory=dict)


@dataclass
class KoboTable:
    repeat_path: str | None
    label: str
    df: pd.DataFrame


def _label(value: Any, index: int = 0) -> str | None:
    if isinstance(value, list):
        if 0 <= index < len(value) and value[index]:
            return str(value[index]).strip() or None
        for v in value:
            if v:
                return str(v).strip() or None
        return None
    if isinstance(value, str):
        return value.strip() or None
    return None


def _strip_markup(text: str) -> str:
    # Les libellés Kobo peuvent contenir du Markdown léger ou du HTML simple.
    out = text.replace("**", "").replace("__", "")
    while "<" in out and ">" in out.split("<", 1)[1]:
        before, rest = out.split("<", 1)
        out = before + rest.split(">", 1)[1]
    return " ".join(out.split())[:200]


def parse_form(content: dict[str, Any]) -> FormSchema:
    """Lit le contenu XLSForm (``asset.content``) et en tire champs, groupes et choix."""
    schema = FormSchema()
    lang = 0  # la langue par défaut est la première traduction du contenu Kobo

    for choice in content.get("choices") or []:
        if not isinstance(choice, dict):
            continue
        list_name = choice.get("list_name")
        code = choice.get("name", choice.get("$autovalue"))
        if not list_name or code is None:
            continue
        label = _label(choice.get("label"), lang)
        schema.choices.setdefault(str(list_name), {})[str(code)] = (
            _strip_markup(label) if label else str(code)
        )

    stack: list[tuple[str, str, str | None]] = []  # (kind, name, label)
    for row in content.get("survey") or []:
        if not isinstance(row, dict):
            continue
        raw_type = str(row.get("type") or "").strip()
        kind = raw_type.replace(" ", "_")
        name = str(row.get("name") or row.get("$autoname") or "").strip()
        if kind in ("end_group", "end_repeat", "end_kobomatrix"):
            if stack:
                stack.pop()
            continue
        if kind in ("begin_group", "begin_repeat", "begin_kobomatrix"):
            label = _label(row.get("label"), lang)
            stack.append(("repeat" if kind == "begin_repeat" else "group", name, label))
            if kind == "begin_repeat":
                xpath = "/".join(n for _, n, _ in stack if n)
                parent = _repeat_of(stack[:-1])
                schema.repeats[xpath] = RepeatDef(
                    xpath=xpath,
                    label=_strip_markup(label) if label else name,
                    parent=parent,
                )
            continue
        if kind in SKIPPED_TYPES or not name:
            continue

        base_type, _, inline_list = raw_type.partition(" ")
        list_name = row.get("select_from_list_name") or (inline_list.split(" ")[0] or None)
        xpath = "/".join([n for _, n, _ in stack if n] + [name])
        label = _label(row.get("label"), lang)
        group_label = next((lbl for _, _, lbl in reversed(stack) if lbl), None)
        schema.fields.append(
            Field(
                xpath=xpath,
                name=name,
                label=_strip_markup(label) if label else META_LABELS.get(base_type, name),
                type=base_type,
                list_name=str(list_name) if list_name and base_type.startswith("select_") else None,
                repeat=_repeat_of(stack),
                group_label=_strip_markup(group_label) if group_label else None,
            )
        )
    return schema


def _repeat_of(stack: list[tuple[str, str, str | None]]) -> str | None:
    for i in range(len(stack) - 1, -1, -1):
        if stack[i][0] == "repeat":
            return "/".join(n for _, n, _ in stack[: i + 1] if n)
    return None


def _to_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        return value if value.strip() != "" else None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    return json.dumps(value, ensure_ascii=False)


class _Columns:
    """Noms de colonnes uniques pour une table, dans l'ordre d'apparition."""

    def __init__(self, reserved: list[str]) -> None:
        self.order: list[str] = list(reserved)
        self.used = {c.casefold() for c in reserved}
        self.by_key: dict[str, str] = {}

    def add(self, key: str, label: str, alt: list[str]) -> str:
        if key in self.by_key:
            return self.by_key[key]
        candidates = [label, *alt]
        chosen = next((c for c in candidates if c and c.casefold() not in self.used), None)
        if chosen is None:
            n = 2
            while f"{label} ({n})".casefold() in self.used:
                n += 1
            chosen = f"{label} ({n})"
        self.used.add(chosen.casefold())
        self.by_key[key] = chosen
        self.order.append(chosen)
        return chosen


class _TableBuilder:
    def __init__(self, reserved: list[str]) -> None:
        self.columns = _Columns(reserved)
        self.rows: list[dict[str, str | None]] = []

    def column_for(self, f: Field) -> str:
        alt = []
        if f.group_label:
            alt.append(f"{f.group_label} — {f.label}")
        alt.append(f"{f.label} ({f.name})")
        return self.columns.add(f.xpath, f.label, alt)

    def frame(self) -> pd.DataFrame:
        df = pd.DataFrame(self.rows, columns=self.columns.order, dtype=object)
        return df.astype(object).where(pd.notna(df), None)


def build_tables(
    content: dict[str, Any], submissions: list[dict[str, Any]], form_name: str
) -> list[KoboTable]:
    """Table principale + une table par groupe répété (dans l'ordre du formulaire)."""
    schema = parse_form(content)
    by_xpath = {f.xpath: f for f in schema.fields}
    by_name: dict[str, Field | None] = {}
    for f in schema.fields:
        by_name[f.name] = None if f.name in by_name else f  # nom ambigu → pas de repli

    main = _TableBuilder([ID_COL])
    repeats = {
        path: _TableBuilder([ID_COL, REF_COL, *([PARENT_REF_COL] if r.parent else []), INDEX_COL])
        for path, r in schema.repeats.items()
    }
    # Colonnes déclarées dans l'ordre du formulaire, même si aucune réponse.
    for f in schema.fields:
        (repeats[f.repeat] if f.repeat in repeats else main).column_for(f)

    def resolve(key: str) -> Field | None:
        if key in by_xpath:
            return by_xpath[key]
        return by_name.get(key.rsplit("/", 1)[-1])

    def value_for(f: Field, raw: Any) -> str | None:
        text = _to_text(raw)
        if text is None or not f.list_name:
            return text
        labels = schema.choices.get(f.list_name, {})
        if f.type == "select_multiple":
            return "; ".join(labels.get(code, code) for code in text.split())
        return labels.get(text, text)

    def fill(
        record: dict[str, Any],
        builder: _TableBuilder,
        row: dict[str, str | None],
        sub_id: str | None,
        ref: str | None,
    ) -> None:
        for key, raw in record.items():
            if key in IGNORED_KEYS:
                continue
            repeat_path = _repeat_key(key, raw, schema)
            if repeat_path is not None:
                child = repeats.setdefault(
                    repeat_path, _TableBuilder([ID_COL, REF_COL, PARENT_REF_COL, INDEX_COL])
                )
                if repeat_path not in schema.repeats:
                    schema.repeats[repeat_path] = RepeatDef(
                        repeat_path, repeat_path.rsplit("/", 1)[-1], None
                    )
                parent_def = schema.repeats[repeat_path].parent
                for i, item in enumerate(raw, start=1):
                    if not isinstance(item, dict):
                        continue
                    child_ref = f"{ref}.{i}" if ref else f"{sub_id}.{i}"
                    child_row: dict[str, str | None] = {
                        ID_COL: sub_id,
                        REF_COL: child_ref,
                        INDEX_COL: str(i),
                    }
                    if parent_def or PARENT_REF_COL in child.columns.order:
                        child_row[PARENT_REF_COL] = ref
                    fill(item, child, child_row, sub_id, child_ref)
                    child.rows.append(child_row)
                continue
            if key.startswith("_"):
                continue  # champs système traités à part (table principale)
            f = resolve(key)
            if f is not None:
                row[builder.column_for(f)] = value_for(f, raw)
            else:
                col = builder.columns.add(key, key, [])
                row[col] = _to_text(raw)

    for sub in submissions:
        sub_id = _to_text(sub.get("_id"))
        row: dict[str, str | None] = {ID_COL: sub_id}
        fill(sub, main, row, sub_id, None)
        validation = sub.get("_validation_status")
        system = {
            "Date de soumission": _to_text(sub.get("_submission_time")),
            "Soumis par": _to_text(sub.get("_submitted_by")),
            "Statut de validation": _to_text(validation.get("label"))
            if isinstance(validation, dict)
            else None,
            "UUID de soumission": _to_text(sub.get("_uuid")),
        }
        for label, value in system.items():
            row[main.columns.add(f"_sys/{label}", label, [f"{label} (Kobo)"])] = value
        main.rows.append(row)

    tables = [KoboTable(None, form_name, main.frame())]
    for path, builder in repeats.items():
        rdef = schema.repeats.get(path)
        label = rdef.label if rdef else path
        tables.append(KoboTable(path, label, builder.frame()))
    return tables


def _repeat_key(key: str, raw: Any, schema: FormSchema) -> str | None:
    """Renvoie le chemin du groupe répété si ``key`` contient des répétitions."""
    if not isinstance(raw, list):
        return None
    if key in schema.repeats:
        return key
    if raw and all(isinstance(item, dict) for item in raw):
        # Groupe répété absent de la définition (formulaire modifié depuis) : on le garde.
        last = key.rsplit("/", 1)[-1]
        for path in schema.repeats:
            if path.rsplit("/", 1)[-1] == last:
                return path
        return key
    return None
