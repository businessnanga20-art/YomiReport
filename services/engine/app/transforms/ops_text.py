# ruff: noqa: E501  (gabarits de code R et descriptions en français)
"""Enrichissement de textes libres, calculé sur place : aucun texte n'est envoyé à l'extérieur."""

from __future__ import annotations

from typing import Literal

from pydantic import Field, field_validator

from . import kernels as k
from .base import Operation, Params, register
from .rcode import r_col, r_str

_R_WORDS = (
    'yr_mots <- function(x) { x <- iconv(tolower(enc2utf8(x)), "UTF-8", "ASCII//TRANSLIT"); '
    'regmatches(x, gregexpr("[a-z]+", gsub("[\'`^~\\"]", "", x)))[[1]] }\n'
)


def _r_vector(words: frozenset[str]) -> str:
    return "c(" + ", ".join(r_str(w) for w in sorted(words)) + ")"


def _new_column(before, after, params) -> tuple[list[str], str]:
    filled = int(after[params.into].notna().sum())
    return [], f"{filled} valeur(s) écrite(s) dans la nouvelle colonne « {params.into} »."


class _TextParams(Params):
    column: str
    into: str = Field(min_length=1, max_length=200)


class SentimentParams(_TextParams):
    into: str = Field(default="Avis", min_length=1, max_length=200)


def _sentiment_r(p: SentimentParams) -> str:
    return (
        f"{_R_WORDS}"
        f"mots_positifs <- {_r_vector(k._sentiment_words()[0])}\n"
        f"mots_negatifs <- {_r_vector(k._sentiment_words()[1])}\n"
        f"negations <- {_r_vector(k._sentiment_words()[2])}\n"
        "yr_avis <- function(x) { if (is.na(x) || !nzchar(trimws(x))) return(NA_character_); m <- yr_mots(x); s <- 0; "
        "for (i in seq_along(m)) { v <- (m[i] %in% mots_positifs) - (m[i] %in% mots_negatifs); "
        "if (v != 0 && i > 1 && any(m[max(1, i - 3):(i - 1)] %in% negations)) v <- -v; s <- s + v }; "
        'if (s > 0) "Positif" else if (s < 0) "Négatif" else "Neutre" }\n'
        f"df[[{r_str(p.into)}]] <- vapply(yr_texte({r_col(p.column)}), yr_avis, character(1), USE.NAMES = FALSE)"
    )


register(
    Operation(
        name="classify_sentiment",
        family="text",
        label="Analyser le sentiment d'un texte (positif, négatif, neutre)",
        params_model=SentimentParams,
        kernel=k.op_classify_sentiment,
        columns=lambda p: [p.column],
        post=lambda before, after, p: (
            [
                "Classement d'après les mots employés : l'ironie et les tournures rares peuvent être mal lues."
            ],
            _new_column(before, after, p)[1],
        ),
        describe=lambda p: f"Sentiment des textes de « {p.column} » dans « {p.into} »",
        to_r=_sentiment_r,
    )
)

KIND_LABELS = {
    "email": "adresse e-mail",
    "phone": "numéro de téléphone",
    "url": "adresse de site web",
    "date": "date",
    "number": "nombre",
    "hashtag": "mot-dièse",
}


class ExtractKnownParams(_TextParams):
    kind: Literal["email", "phone", "url", "date", "number", "hashtag"]


register(
    Operation(
        name="extract_known",
        family="text",
        label="Extraire une information d'un texte (téléphone, e-mail, date…)",
        params_model=ExtractKnownParams,
        kernel=k.op_extract_known,
        columns=lambda p: [p.column],
        post=_new_column,
        describe=lambda p: (
            f"Extraction ({KIND_LABELS[p.kind]}) de « {p.column} » vers « {p.into} »"
        ),
        to_r=lambda p: (
            f"motif <- {r_str(k._extract_patterns()[p.kind])}\n"
            f"textes <- yr_texte({r_col(p.column)})\n"
            "trouve <- regexpr(motif, textes, perl = TRUE)\n"
            f"df[[{r_str(p.into)}]] <- ifelse(is.na(trouve) | trouve < 0, NA, "
            'sub("[.,;:!?)]+$", "", substring(textes, trouve, trouve + attr(trouve, "match.length") - 1)))'
        ),
    )
)


class KeywordParams(_TextParams):
    into: str = Field(default="Thème", min_length=1, max_length=200)
    rules: list[str] = Field(min_length=1, max_length=40)
    other: str = Field(default="Autre", max_length=100)

    @field_validator("rules")
    @classmethod
    def _valid(cls, rules: list[str]) -> list[str]:
        for rule in rules:
            name, _, words = rule.partition(":")
            if not name.strip() or not any(k._plain_words(w) for w in words.split(",")):
                raise ValueError(
                    "chaque ligne s'écrit « Thème : mot, autre mot », par exemple « Livraison : retard, colis »"
                )
        return rules


def _keywords_r(p: KeywordParams) -> str:
    items = []
    for rule in p.rules:
        name, _, words = rule.partition(":")
        keys = [" ".join(k._plain_words(w)) for w in words.split(",")]
        items.append(
            f"{r_str(name.strip())} = c({', '.join(r_str(f' {key} ') for key in keys if key)})"
        )
    return (
        f"{_R_WORDS}"
        f"themes <- list({', '.join(items)})\n"
        "yr_theme <- function(x) { if (is.na(x) || !nzchar(trimws(x))) return(NA_character_); "
        'texte <- paste0(" ", paste(yr_mots(x), collapse = " "), " "); '
        "for (n in names(themes)) if (any(vapply(themes[[n]], grepl, logical(1), x = texte, fixed = TRUE))) return(n); "
        f"{r_str(p.other)} }}\n"
        f"df[[{r_str(p.into)}]] <- vapply(yr_texte({r_col(p.column)}), yr_theme, character(1), USE.NAMES = FALSE)"
    )


register(
    Operation(
        name="classify_keywords",
        family="text",
        label="Classer des textes par thème (mots-clés)",
        params_model=KeywordParams,
        kernel=k.op_classify_keywords,
        columns=lambda p: [p.column],
        post=_new_column,
        describe=lambda p: (
            f"Classement des textes de « {p.column} » en {len(p.rules)} thème(s) dans « {p.into} »"
        ),
        to_r=_keywords_r,
    )
)
