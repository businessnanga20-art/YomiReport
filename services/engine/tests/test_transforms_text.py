"""Sentiment, extraction et classement de textes libres."""

import subprocess
import sys

import pandas as pd
import pytest

from app.transforms import TransformError, apply_step, to_python_script


def run(values, op, **params):
    df = pd.DataFrame({"t": values}, dtype=object)
    result = apply_step(df, {"op": op, "params": {"column": "t", **params}}).df
    return result.iloc[:, -1].where(result.iloc[:, -1].notna(), None).tolist()


def test_sentiment():
    texts = [
        "Très bon service, merci !",
        "Livraison en retard et colis abîmé",
        "Je ne suis pas satisfait",
        "Aucun problème",
        "Reçu le 12 mars",
        "The staff was friendly",
        "",
        None,
    ]
    assert run(texts, "classify_sentiment") == [
        "Positif", "Négatif", "Négatif", "Positif", "Neutre", "Positif", None, None,
    ]  # fmt: skip


@pytest.mark.parametrize(
    ("kind", "text", "expected"),
    [
        ("email", "écrire à awa@exemple.com.", "awa@exemple.com"),
        ("phone", "Tel : +224 622 12 34 56, merci", "+224 622 12 34 56"),
        ("phone", "facture 1234", None),
        ("url", "voir https://exemple.com/a?b=1).", "https://exemple.com/a?b=1"),
        ("date", "le 05/03/2026 à midi", "05/03/2026"),
        ("number", "payé 1 250 000,50 GNF", "1 250 000,50"),
        ("hashtag", "merci #conakry", "#conakry"),
    ],
)
def test_extract(kind, text, expected):
    assert run([text, None], "extract_known", kind=kind, into="x") == [expected, None]


def test_keywords_whole_words_and_order():
    rules = ["Livraison : retard, colis", "Prix : trop cher, tarif"]
    texts = ["Colis en RETARD", "C'est trop cher", "colisée", "", "Tarif du colis"]
    assert run(texts, "classify_keywords", rules=rules) == [
        "Livraison", "Prix", "Autre", None, "Livraison",
    ]  # fmt: skip


def test_keywords_rule_is_explained():
    with pytest.raises(TransformError, match="Thème"):
        run(["a"], "classify_keywords", rules=["sans deux-points"])


def test_exported_script_gives_the_same_result(tmp_path):
    steps = [
        {"op": "classify_sentiment", "params": {"column": "Commentaire"}},
        {
            "op": "extract_known",
            "params": {"column": "Commentaire", "kind": "phone", "into": "Tel"},
        },
        {"op": "classify_keywords", "params": {"column": "Commentaire", "rules": ["Prix : cher"]}},
    ]
    source, output = tmp_path / "brut.csv", tmp_path / "propre.csv"
    source.write_text("Commentaire\nTrop cher ! 622 12 34 56\nMerci\n", encoding="utf-8")
    script = tmp_path / "s.py"
    options = {"format": "csv", "delimiter": ";", "encoding": "utf-8"}
    script.write_text(to_python_script(steps, "brut.csv", options), encoding="utf-8")
    done = subprocess.run(
        [sys.executable, "-X", "utf8", str(script), str(source), str(output)],
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )  # fmt: skip
    assert done.returncode == 0, done.stderr
    text = output.read_text(encoding="utf-8-sig")
    assert "Négatif" in text and "622 12 34 56" in text and "Prix" in text and "Autre" in text
