# ruff: noqa: E501
"""Assistant « mission » : décisions de l'IA (simulée), validation, nouvel essai, confidentialité.

Aucun appel réseau : le client Anthropic est remplacé par un faux client qui enregistre
chaque prompt envoyé et renvoie des réponses préparées.
"""

from __future__ import annotations

import datetime as dt
import json
from types import SimpleNamespace
from typing import Any

import pandas as pd
import pyarrow.parquet as pq
import pytest

from app.ai import assistant as assistant_mod
from app.ai import client as client_mod
from app.ai.assistant import MissionInput, mask_result_rows, run_mission, validate_steps
from app.datastore import frame_to_table
from app.profiling import guess_roles, profile_dataframe

ORG = "11111111-1111-1111-1111-111111111111"

NAMES = ["Mamadou Diallo", "Aissatou Barry", "Fatoumata Camara", "Ibrahima Sow", "Mariama Bah", "Ousmane Keita"]
PHONES = ["+224 622 45 67 89", "+224 664 12 34 56", "+224 655 98 76 54", "+224 621 11 22 33", "+224 628 44 55 66", "+224 669 77 88 99"]
EMAILS = ["mamadou.diallo@gmail.com", "aissatou.barry@yahoo.fr", "fatoumata.camara@orange.gn", "ibrahima.sow@gmail.com", "mariama.bah@outlook.com", "ousmane.keita@gmail.com"]

ROWS = [
    (NAMES[0], PHONES[0], EMAILS[0], "Conakry", "M", "15/04/2026", "1000"),
    (NAMES[1], PHONES[1], EMAILS[1], "Kindia", "F", "20/05/2026", "2000"),
    (NAMES[2], PHONES[2], EMAILS[2], "Conakry", "F", "10/07/2026", "3000"),
    (NAMES[3], PHONES[3], EMAILS[3], "Labé", "M", "05/08/2026", "4000"),
    (NAMES[4], PHONES[4], EMAILS[4], "Kindia", "F", "18/08/2026", "5000"),
    (NAMES[5], PHONES[5], EMAILS[5], "Conakry", "M", "30/09/2026", "6000"),
]
COLS = ["Nom complet", "Téléphone", "Email", "Région", "Sexe", "Date", "Montant"]


@pytest.fixture
def dataset(tmp_path):
    df = pd.DataFrame(ROWS, columns=COLS)
    path = tmp_path / "v1.parquet"
    pq.write_table(frame_to_table(df), path)
    profiles = profile_dataframe(df)
    roles = guess_roles(df, profiles)
    columns = [
        {
            "name": p.name,
            "detected_type": p.detected_type,
            "semantic_role": roles.get(p.name),
            "is_sensitive": p.is_sensitive,
            "profile": json.loads(p.model_dump_json()),
        }
        for p in profiles
    ]
    return path, columns


class FakeMessages:
    def __init__(self, responses: list[dict[str, Any]]) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    def parse(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if not self.responses:
            raise AssertionError("Appel IA inattendu")
        data = self.responses.pop(0)
        parsed = kwargs["output_format"].model_validate(data)
        return SimpleNamespace(
            stop_reason="end_turn",
            parsed_output=parsed,
            content=[],
            usage=SimpleNamespace(input_tokens=1000, output_tokens=200),
        )

    def create(self, **kwargs: Any) -> Any:  # pragma: no cover - non utilisé
        raise AssertionError("complete_text n'est pas utilisé par l'assistant")


@pytest.fixture
def fake_ai(monkeypatch):
    def install(responses: list[dict[str, Any]]) -> FakeMessages:
        messages = FakeMessages(responses)
        monkeypatch.setattr(client_mod, "_client", lambda: SimpleNamespace(messages=messages))
        monkeypatch.setattr(assistant_mod, "ai_available", lambda: True)
        return messages

    return install


def _inp(dataset, question: str, **kw: Any) -> MissionInput:
    path, columns = dataset
    return MissionInput(
        question=question,
        columns=columns,
        path=path,
        organization_id=ORG,
        row_count=len(ROWS),
        domain="ventes",
        dataset_name="Ventes 2026",
        today=dt.date(2026, 12, 1),
        **kw,
    )


def _all_prompts(messages: FakeMessages) -> str:
    return "\n".join(c["system"] + "\n" + json.dumps(c["messages"], ensure_ascii=False) for c in messages.calls)


PLAN_BY_REGION = {
    "title": "Montant par région",
    "measures": [{"id": "total", "label": "Montant total", "agg": "sum", "column": "Montant"}],
    "dimensions": [{"column": "Région"}],
    "sort": [{"by": "total", "direction": "desc"}],
    "chart": "bar",
}


def test_ai_not_configured_gives_french_error(dataset, monkeypatch):
    monkeypatch.setattr(assistant_mod, "ai_available", lambda: False)
    out = run_mission(_inp(dataset, "Montant par région ?"))
    assert out.status == "echoue"
    assert "pas encore configuré" in out.answer_text
    assert out.usage.calls == 0


def test_analysis_path_runs_plan_and_writes_answer(dataset, fake_ai):
    messages = fake_ai(
        [
            {"kind": "analysis", "title": "Montant par région", "plan_json": json.dumps(PLAN_BY_REGION)},
            {"answer": "Conakry arrive en tête avec 10 000.", "explanation": "Somme du montant par région."},
        ]
    )
    out = run_mission(_inp(dataset, "Quel est le montant par région ?"))
    assert out.status == "termine" and out.kind == "analysis"
    assert out.answer_text == "Conakry arrive en tête avec 10 000."
    result = out.summary["result"]
    assert result["rows"][0] == {"d0": "Conakry", "total": 10000.0}
    assert "python" in result["code"] and "sql" in result["code"]
    assert result["method"]
    assert out.plan and out.plan["measures"][0]["agg"] == "sum"
    assert out.usage.calls == 2 and out.usage.tokens_in == 2000
    # Le second appel ne reçoit que l'agrégat.
    assert "10000" in json.dumps(messages.calls[1]["messages"], ensure_ascii=False)


def test_invalid_plan_is_retried_once_with_error(dataset, fake_ai):
    bad = {"measures": [{"id": "total", "agg": "sum", "column": "Chiffre d'affaires"}]}
    messages = fake_ai(
        [
            {"kind": "analysis", "plan_json": json.dumps(bad)},
            {"kind": "analysis", "plan_json": json.dumps(PLAN_BY_REGION)},
            {"answer": "OK.", "explanation": "OK."},
        ]
    )
    out = run_mission(_inp(dataset, "Chiffre d'affaires par région"))
    assert out.status == "termine"
    retry_prompt = json.dumps(messages.calls[1]["messages"], ensure_ascii=False)
    assert "refusée par le moteur" in retry_prompt
    assert "n'existe pas" in retry_prompt


def test_schema_error_is_retried_then_fails_cleanly(dataset, fake_ai):
    bad = {"measures": []}
    fake_ai(
        [
            {"kind": "analysis", "plan_json": json.dumps(bad)},
            {"kind": "analysis", "plan_json": "pas du json"},
        ]
    )
    out = run_mission(_inp(dataset, "Montant ?"))
    assert out.status == "echoue"
    assert "analyse valide" in out.answer_text
    assert out.usage.calls == 2


def test_clarification_path(dataset, fake_ai):
    fake_ai(
        [
            {
                "kind": "clarification",
                "clarification_question": "Quel indicateur voulez-vous suivre ?",
                "choices": ["Montant total", "Nombre de ventes", "Montant moyen"],
            }
        ]
    )
    out = run_mission(_inp(dataset, "Comment ça va ?"))
    assert out.status == "precision_requise"
    assert out.summary["clarification"]["choices"] == ["Montant total", "Nombre de ventes", "Montant moyen"]
    assert out.answer_text == "Quel indicateur voulez-vous suivre ?"


def test_clarification_answer_includes_previous_turn(dataset, fake_ai):
    messages = fake_ai(
        [
            {"kind": "analysis", "plan_json": json.dumps(PLAN_BY_REGION)},
            {"answer": "OK.", "explanation": "OK."},
        ]
    )
    previous = {"mission_id": None, "question": "Comment ça va ?", "clarification": "Quel indicateur voulez-vous suivre ?"}
    out = run_mission(_inp(dataset, "Montant total", previous=previous))
    assert out.status == "termine"
    prompt = json.dumps(messages.calls[0]["messages"], ensure_ascii=False)
    assert "Question de précision posée" in prompt and "Comment ça va ?" in prompt


def test_clarification_without_choices_fails(dataset, fake_ai):
    fake_ai([{"kind": "clarification", "clarification_question": "Laquelle ?", "choices": ["Une seule"]}])
    out = run_mission(_inp(dataset, "?"))
    assert out.status == "echoue"


def test_cleaning_path_validates_steps_and_retries(dataset, fake_ai):
    first = [
        {"op": "trim", "params": {"columns": ["Région"]}},
        {"op": "to_number", "params": {"column": "Prix"}},  # colonne inconnue
        {"op": "merge_fuzzy_duplicates", "params": {"column": "Région", "groups": []}},  # choix humain
    ]
    second = [
        {"op": "trim", "params": {"columns": ["Région"]}},
        {"op": "to_number", "params": {"column": "Montant"}},
        {"op": "to_date", "params": {"column": "Date", "dayfirst": True}},
        {"op": "hash_column", "params": {"column": "Téléphone"}},
    ]
    messages = fake_ai(
        [
            {"kind": "cleaning", "title": "Préparation"},
            {"steps_json": json.dumps(first), "summary": "Première proposition."},
            {"steps_json": json.dumps(second), "summary": "Recette en 4 étapes."},
        ]
    )
    out = run_mission(_inp(dataset, "Prépare ce fichier pour l'analyse"))
    assert out.status == "termine" and out.kind == "cleaning"
    steps = out.summary["recipe"]["steps"]
    assert [s["step"]["op"] for s in steps] == ["trim", "to_number", "to_date", "hash_column"]
    assert all(s["description"] for s in steps)
    # Le sel de l'organisation n'est jamais stocké dans la recette.
    assert "salt" not in steps[3]["step"]["params"]
    retry = json.dumps(messages.calls[2]["messages"], ensure_ascii=False)
    assert "Prix" in retry and "choix humain" in retry


def test_validate_steps_tracks_created_columns():
    steps, errors = validate_steps(
        [
            {"op": "split_column", "params": {"column": "Nom", "separator": " ", "into": ["Prénom", "Nom2"]}},
            {"op": "trim", "params": {"columns": ["Prénom"]}},
            {"op": "unknown_op", "params": {}},
        ],
        ["Nom"],
        ORG,
    )
    assert [s["op"] for s in steps] == ["split_column", "trim"]
    assert len(errors) == 1


def test_mask_result_rows_masks_sensitive_dimensions():
    result = {
        "columns": [
            {"key": "d0", "label": "Nom", "role": "dimension", "column": "Nom complet"},
            {"key": "n", "label": "Nombre", "role": "measure", "column": None, "agg": "count"},
        ],
        "rows": [{"d0": "Mamadou Diallo", "n": 3}],
    }
    rows = mask_result_rows(result, {"Nom complet": "nom_personne"})
    assert rows == [{"d0": "M***** D*****", "n": 3}]


def test_no_personal_values_reach_the_model(dataset, fake_ai):
    """Même quand l'analyse regroupe par une colonne personnelle, l'IA ne voit aucune valeur brute."""
    path, columns = dataset
    roles = {c["name"]: (c["semantic_role"], c["is_sensitive"]) for c in columns}
    # Le profilage doit avoir repéré les colonnes personnelles.
    assert roles["Téléphone"][1] and roles["Email"][1] and roles["Nom complet"][1]

    plan_by_person = {
        "measures": [
            {"id": "total", "agg": "sum", "column": "Montant"},
            {"id": "tel", "agg": "max", "column": "Téléphone"},
        ],
        "dimensions": [{"column": "Nom complet"}],
        "chart": "table",
    }
    messages = fake_ai(
        [
            {"kind": "analysis", "plan_json": json.dumps(plan_by_person)},
            {"answer": "OK.", "explanation": "OK."},
            {"kind": "cleaning"},
            {"steps_json": json.dumps([{"op": "trim", "params": {}}]), "summary": "OK."},
        ]
    )
    out = run_mission(_inp(dataset, "Montant par client"))
    assert out.status == "termine"
    out2 = run_mission(_inp(dataset, "Prépare ce fichier pour l'analyse"))
    assert out2.status == "termine"

    sent = _all_prompts(messages)
    assert len(messages.calls) == 4
    for raw in NAMES + PHONES + EMAILS:
        assert raw not in sent, f"Valeur personnelle envoyée à l'IA : {raw}"
        for part in raw.split():
            if len(part) > 3 and not part.startswith("+"):
                assert part not in sent, f"Fragment personnel envoyé à l'IA : {part}"
    for email in EMAILS:
        assert email.split("@")[0] not in sent
    # Les chiffres des téléphones n'apparaissent pas non plus.
    for phone in PHONES:
        assert phone.replace(" ", "") not in sent.replace(" ", "")
    # Le résultat affiché à l'utilisateur, lui, contient bien ses propres données.
    assert any(r.get("d0") == NAMES[0] for r in out.summary["result"]["rows"])
