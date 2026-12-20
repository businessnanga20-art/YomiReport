"""Représentation vectorisée d'une colonne brute.

Chaque colonne est « factorisée » : on interprète une seule fois chaque valeur
distincte (nombre, date, faux vide…) puis on projette le résultat sur les lignes
via les codes. C'est ce qui permet d'auditer 100 000 lignes en quelques secondes.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from functools import cached_property

import numpy as np
import pandas as pd

from app.profiling.values import (
    EXCEL_SERIAL_MAX,
    EXCEL_SERIAL_MIN,
    DateToken,
    NumberParse,
    bool_token,
    excel_serial_to_date,
    is_fake_empty,
    parse_date_token,
    parse_number,
    to_plain_spaces,
)

NAT = np.datetime64("NaT", "D")


def clean_series(series: pd.Series) -> np.ndarray:
    """Convertit une série en tableau objet de ``str`` ou ``None``."""
    out = series.to_numpy(dtype=object, na_value=None).copy()
    na = pd.isna(out)
    if na.any():
        out[na] = None
    if series.dtype == object:
        for i, v in enumerate(out):
            if v is not None and not isinstance(v, str):
                out[i] = str(v)
    elif not pd.api.types.is_string_dtype(series.dtype):
        for i, v in enumerate(out):
            if v is not None:
                out[i] = str(v)
    return out


@dataclass
class DateAnalysis:
    """Résultat de l'analyse des dates d'une colonne."""

    parsed_count: int
    non_missing: int
    format_counts: dict[str, int]
    dayfirst: bool
    dayfirst_evidence: int
    monthfirst_evidence: int
    ambiguous_count: int
    serial_count: int
    rows_dates: np.ndarray  # datetime64[D] par ligne (NaT si non interprétable)
    rows_format: np.ndarray  # libellé du format par ligne (objet, None si pas une date)
    rows_ambiguous: np.ndarray  # booléen par ligne : ordre jour/mois incertain
    rows_serial: np.ndarray  # booléen par ligne : numéro de série Excel
    dominant_format: str | None = None
    mixed_order: bool = False  # JJ/MM et MM/JJ certains coexistent

    @property
    def share(self) -> float:
        return self.parsed_count / self.non_missing if self.non_missing else 0.0


@dataclass
class ColumnData:
    name: str
    position: int
    raw: np.ndarray
    codes: np.ndarray = field(init=False)
    uniques: list[str] = field(init=False)
    counts: np.ndarray = field(init=False)

    def __post_init__(self) -> None:
        codes, uniques = pd.factorize(pd.Series(self.raw, dtype=object), use_na_sentinel=True)
        self.codes = codes.astype(np.int64)
        self.uniques = [str(u) for u in uniques]
        self.counts = np.bincount(self.codes[self.codes >= 0], minlength=len(self.uniques))

    @classmethod
    def from_series(cls, series: pd.Series, position: int = 0) -> ColumnData:
        return cls(str(series.name), position, clean_series(series))

    # -- outils ---------------------------------------------------------------
    @property
    def n(self) -> int:
        return len(self.raw)

    def per_row(self, per_unique: np.ndarray | list, fill=None) -> np.ndarray:
        """Projette un tableau « une valeur par valeur distincte » sur les lignes."""
        arr = (
            per_unique
            if isinstance(per_unique, np.ndarray)
            else np.asarray(per_unique, dtype=object)
        )
        ext = np.empty(len(arr) + 1, dtype=arr.dtype)
        ext[:-1] = arr
        if fill is None and arr.dtype != object:
            kind = arr.dtype.kind
            fill = np.nan if kind == "f" else (NAT if kind == "M" else 0)
        ext[-1] = fill
        return ext[self.codes]

    def mask_from_uniques(self, flags: np.ndarray | list) -> np.ndarray:
        flags = np.asarray(flags, dtype=bool)
        return np.append(flags, False)[self.codes]

    def rows_where(self, flags: np.ndarray | list) -> np.ndarray:
        return np.nonzero(self.mask_from_uniques(flags))[0]

    # -- manquants --------------------------------------------------------------
    @cached_property
    def u_true_empty(self) -> np.ndarray:
        return np.array([u == "" for u in self.uniques], dtype=bool)

    @cached_property
    def u_fake_empty(self) -> np.ndarray:
        return np.array([is_fake_empty(u) for u in self.uniques], dtype=bool)

    @cached_property
    def null_mask(self) -> np.ndarray:
        """Cellules réellement vides (None ou chaîne vide)."""
        return (self.codes < 0) | self.mask_from_uniques(self.u_true_empty)

    @cached_property
    def fake_mask(self) -> np.ndarray:
        return self.mask_from_uniques(self.u_fake_empty)

    @cached_property
    def missing_mask(self) -> np.ndarray:
        return self.null_mask | self.fake_mask

    @cached_property
    def u_valid(self) -> np.ndarray:
        """Valeur distincte « renseignée » (ni vide, ni faux vide)."""
        return ~(self.u_true_empty | self.u_fake_empty)

    @cached_property
    def present_count(self) -> int:
        return int(self.counts[self.u_valid].sum())

    @cached_property
    def distinct_count(self) -> int:
        return int(self.u_valid.sum())

    @cached_property
    def stripped(self) -> list[str]:
        return [" ".join(to_plain_spaces(u).split()) for u in self.uniques]

    # -- nombres -------------------------------------------------------------
    @cached_property
    def u_numbers(self) -> list[NumberParse | None]:
        return [
            parse_number(u) if ok else None
            for u, ok in zip(self.uniques, self.u_valid, strict=True)
        ]

    @cached_property
    def u_number_values(self) -> np.ndarray:
        return np.array([p.value if p is not None else np.nan for p in self.u_numbers], dtype=float)

    @cached_property
    def numbers(self) -> np.ndarray:
        """Valeur numérique par ligne (NaN si non numérique)."""
        return self.per_row(self.u_number_values, fill=np.nan)

    @cached_property
    def numeric_count(self) -> int:
        flags = ~np.isnan(self.u_number_values)
        return int(self.counts[flags].sum())

    @cached_property
    def numeric_share(self) -> float:
        return self.numeric_count / self.present_count if self.present_count else 0.0

    # -- booléens ------------------------------------------------------------
    @cached_property
    def u_bool(self) -> list[bool | None]:
        return [
            bool_token(u) if ok else None for u, ok in zip(self.uniques, self.u_valid, strict=True)
        ]

    # -- dates ---------------------------------------------------------------
    @cached_property
    def u_date_tokens(self) -> list[DateToken | None]:
        # Pré-filtre rapide sur un échantillon pour éviter d'analyser des colonnes non dates.
        valid = [u for u, ok in zip(self.uniques, self.u_valid, strict=True) if ok]
        sample = valid[:300]
        if sample and sum(parse_date_token(u) is not None for u in sample) == 0:
            return [None] * len(self.uniques)
        return [
            parse_date_token(u) if ok else None
            for u, ok in zip(self.uniques, self.u_valid, strict=True)
        ]

    @cached_property
    def date_share(self) -> float:
        if not self.present_count:
            return 0.0
        flags = np.array([t is not None for t in self.u_date_tokens], dtype=bool)
        return float(self.counts[flags].sum()) / self.present_count

    def date_analysis(self, include_serials: bool = False) -> DateAnalysis:
        key = "_date_analysis_serial" if include_serials else "_date_analysis"
        cached = self.__dict__.get(key)
        if cached is not None:
            return cached
        tokens = self.u_date_tokens
        dmy = sum(int(c) for t, c in zip(tokens, self.counts, strict=True) if t and t.dayfirst_only)
        mdy = sum(
            int(c) for t, c in zip(tokens, self.counts, strict=True) if t and t.monthfirst_only
        )
        dayfirst = dmy >= mdy
        mixed = dmy > 0 and mdy > 0
        no_evidence = dmy == 0 and mdy == 0
        u_dates = np.full(len(tokens), NAT, dtype="datetime64[D]")
        u_fmt = np.empty(len(tokens), dtype=object)
        u_amb = np.zeros(len(tokens), dtype=bool)
        u_serial = np.zeros(len(tokens), dtype=bool)
        fmt_counts: Counter[str] = Counter()
        for i, tok in enumerate(tokens):
            if tok is not None:
                if tok.kind == "numeric":
                    if tok.dayfirst_only:
                        label = tok.label
                    elif tok.monthfirst_only:
                        label = (
                            tok.label.replace("JJ", "##").replace("MM", "JJ").replace("##", "MM")
                        )
                    else:
                        label = (
                            tok.label
                            if dayfirst
                            else tok.label.replace("JJ", "##")
                            .replace("MM", "JJ")
                            .replace("##", "MM")
                        )
                        if tok.ambiguous and (mixed or no_evidence):
                            u_amb[i] = True
                else:
                    label = tok.label
                d = tok.resolve(dayfirst)
                if d is not None:
                    u_dates[i] = np.datetime64(d, "D")
                u_fmt[i] = label
                fmt_counts[label] += int(self.counts[i])
            elif include_serials and self.u_valid[i]:
                num = self.u_numbers[i]
                if (
                    num is not None
                    and not num.symbol
                    and EXCEL_SERIAL_MIN <= num.value <= EXCEL_SERIAL_MAX
                ):
                    d = excel_serial_to_date(num.value)
                    if d is not None:
                        u_dates[i] = np.datetime64(d, "D")
                        u_fmt[i] = "numéro de série Excel"
                        u_serial[i] = True
        parsed = int(self.counts[~np.isnat(u_dates)].sum())
        dominant = fmt_counts.most_common(1)[0][0] if fmt_counts else None
        result = DateAnalysis(
            parsed_count=parsed,
            non_missing=self.present_count,
            format_counts=dict(fmt_counts),
            dayfirst=dayfirst,
            dayfirst_evidence=dmy,
            monthfirst_evidence=mdy,
            ambiguous_count=int(self.counts[u_amb].sum()),
            serial_count=int(self.counts[u_serial].sum()),
            rows_dates=self.per_row(u_dates, fill=NAT),
            rows_format=self.per_row(u_fmt),
            rows_ambiguous=self.mask_from_uniques(u_amb),
            rows_serial=self.mask_from_uniques(u_serial),
            dominant_format=dominant,
            mixed_order=mixed,
        )
        self.__dict__[key] = result
        return result

    # -- type détecté --------------------------------------------------------
    @cached_property
    def detected_type(self) -> str:
        """Un des types : texte, entier, decimal, date, booleen, mixte, vide."""
        present = self.present_count
        if present == 0:
            return "vide"
        valid_idx = np.nonzero(self.u_valid)[0]
        bools = [self.u_bool[i] for i in valid_idx]
        if all(b is not None for b in bools):
            words = {self.stripped[i].lower() for i in valid_idx}
            if not words <= {"0", "1"} and len(words) >= 1 and any(not w.isdigit() for w in words):
                return "booleen"
        num_share = self.numeric_share
        if num_share >= 0.9:
            ints = [self.u_numbers[i] for i in valid_idx if self.u_numbers[i] is not None]
            if all(p.is_integer for p in ints):
                return "entier"
            return "decimal"
        if self.date_share >= 0.9 or (
            self.date_share + num_share >= 0.95 and self.date_share >= 0.5
        ):
            return "date"
        if 0.1 <= num_share < 0.9:
            return "mixte"
        return "texte"

    @cached_property
    def text_lengths(self) -> np.ndarray:
        return np.array([len(u) for u in self.uniques], dtype=float)

    @cached_property
    def mean_length(self) -> float:
        if not self.present_count:
            return 0.0
        mask = self.u_valid
        return float((self.text_lengths[mask] * self.counts[mask]).sum() / self.counts[mask].sum())

    def value_at(self, row: int) -> str | None:
        v = self.raw[row]
        return v if v is None else str(v)


def rows_to_dates(values: np.ndarray) -> list[date | None]:
    out: list[date | None] = []
    for v in values:
        out.append(None if np.isnat(v) else v.astype(object))
    return out
