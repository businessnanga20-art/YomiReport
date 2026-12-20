"""Lecture des fichiers texte délimités (CSV, TSV, TXT)."""

from __future__ import annotations

import csv
import io
import re
from collections import Counter

from charset_normalizer import from_bytes

DELIMITERS = [";", ",", "\t", "|"]

_ENCODING_NAMES = {
    "utf_8": "utf-8",
    "utf-8": "utf-8",
    "ascii": "utf-8",
    "cp1252": "windows-1252",
    "windows-1252": "windows-1252",
    "latin_1": "iso-8859-1",
    "iso8859_1": "iso-8859-1",
    "iso-8859-1": "iso-8859-1",
    "iso8859_15": "iso-8859-15",
    "iso-8859-15": "iso-8859-15",
    "utf_16": "utf-16",
    "utf_16_le": "utf-16",
    "utf_16_be": "utf-16",
}
_CP1252_UNDEFINED = {0x81, 0x8D, 0x8F, 0x90, 0x9D}


def detect_encoding(data: bytes) -> str:
    """Détecte l'encodage : UTF-8 (avec ou sans BOM), UTF-16, Windows-1252, Latin-1."""
    if data.startswith(b"\xef\xbb\xbf"):
        return "utf-8-sig"
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16"
    try:
        data.decode("utf-8")
        return "utf-8"
    except UnicodeDecodeError:
        pass
    sample = data[:200_000]
    guess = None
    try:
        best = from_bytes(sample).best()
        if best is not None:
            guess = _ENCODING_NAMES.get(best.encoding.lower())
    except Exception:  # pragma: no cover - charset-normalizer est robuste, prudence quand même
        guess = None
    if guess in ("windows-1252", "iso-8859-1", "iso-8859-15"):
        # Les fichiers « Latin-1 » produits par Excel sous Windows sont presque toujours en
        # Windows-1252 (apostrophes typographiques, euro) : on préfère ce dernier s'il convient.
        if not any(b in _CP1252_UNDEFINED for b in sample):
            return "windows-1252"
        return "iso-8859-1"
    if guess == "utf-16":
        return guess
    if not any(b in _CP1252_UNDEFINED for b in sample):
        return "windows-1252"
    return "iso-8859-1"


def decode(data: bytes, encoding: str) -> str:
    text = data.decode(encoding, errors="replace")
    if text.startswith("﻿"):
        text = text[1:]
    return text


def detect_quote_char(text: str, delimiter: str) -> str:
    d = re.escape(delimiter)
    double = len(re.findall(rf'(?:^|{d})"', text[:100_000], flags=re.M))
    single = len(re.findall(rf"(?:^|{d})'[^'\n]*'(?={d}|$)", text[:100_000], flags=re.M))
    return "'" if single > double and single > 0 else '"'


def detect_delimiter(text: str) -> str:
    lines = [ln for ln in text.splitlines()[:60] if ln.strip()]
    if not lines:
        return ","
    best, best_score = ",", -1.0
    sample = "\n".join(lines)
    for delim in DELIMITERS:
        try:
            rows = list(csv.reader(io.StringIO(sample), delimiter=delim))
        except csv.Error:
            continue
        counts = [len(r) for r in rows if r]
        if not counts:
            continue
        mode, freq = Counter(counts).most_common(1)[0]
        if mode < 2:
            continue
        score = freq / len(counts) + min(mode, 50) / 1000
        if score > best_score + 1e-9:
            best, best_score = delim, score
    return best


_COMMA_DEC = re.compile(r"^-?\d{1,3}(?:[ . ]\d{3})*,\d+$|^-?\d+,\d{1,2}$")
_DOT_DEC = re.compile(r"^-?\d{1,3}(?:[ , ]\d{3})*\.\d+$|^-?\d+\.\d{1,2}$")


def detect_decimal(rows: list[list[str | None]]) -> str:
    comma = dot = 0
    for row in rows[:500]:
        for cell in row:
            if not cell:
                continue
            value = cell.strip()
            if _COMMA_DEC.match(value):
                comma += 1
            elif _DOT_DEC.match(value):
                dot += 1
    return "," if comma > dot else "."


def parse_rows(text: str, delimiter: str, quote_char: str) -> list[list[str | None]]:
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, quotechar=quote_char)
    rows: list[list[str | None]] = []
    for row in reader:
        rows.append([cell if cell != "" else None for cell in row])
    return rows
