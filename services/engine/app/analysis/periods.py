"""Résolution des périodes (relatives, précédentes) et libellés français."""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass

MONTHS_FR = (
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
)
MONTHS_SHORT_FR = (
    "janv.",
    "févr.",
    "mars",
    "avr.",
    "mai",
    "juin",
    "juil.",
    "août",
    "sept.",
    "oct.",
    "nov.",
    "déc.",
)


@dataclass(frozen=True)
class DateRange:
    start: dt.date
    end: dt.date  # inclus

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def to_dict(self) -> dict[str, str]:
        return {"start": self.start.isoformat(), "end": self.end.isoformat(), "label": label(self)}


def fmt_date(d: dt.date) -> str:
    return f"{d.day} {MONTHS_SHORT_FR[d.month - 1]} {d.year}"


def _month_end(year: int, month: int) -> dt.date:
    if month == 12:
        return dt.date(year, 12, 31)
    return dt.date(year, month + 1, 1) - dt.timedelta(days=1)


def _add_months(d: dt.date, months: int) -> dt.date:
    idx = d.year * 12 + d.month - 1 + months
    year, month = divmod(idx, 12)
    month += 1
    return dt.date(year, month, min(d.day, _month_end(year, month).day))


def unit_range(d: dt.date, unit: str) -> DateRange:
    """Mois / trimestre / semestre / année calendaire contenant ``d``."""
    if unit == "month":
        return DateRange(dt.date(d.year, d.month, 1), _month_end(d.year, d.month))
    if unit == "quarter":
        m0 = 3 * ((d.month - 1) // 3) + 1
        return DateRange(dt.date(d.year, m0, 1), _month_end(d.year, m0 + 2))
    if unit == "semester":
        m0 = 1 if d.month <= 6 else 7
        return DateRange(dt.date(d.year, m0, 1), _month_end(d.year, m0 + 5))
    if unit == "year":
        return DateRange(dt.date(d.year, 1, 1), dt.date(d.year, 12, 31))
    raise ValueError(unit)


_UNIT_MONTHS = {"month": 1, "quarter": 3, "semester": 6, "year": 12}


def calendar_unit(r: DateRange) -> str | None:
    """Unité calendaire exacte couverte par la plage (sinon None)."""
    for unit in ("month", "quarter", "semester", "year"):
        if unit_range(r.start, unit) == r:
            return unit
    return None


def resolve_relative(relative: str, anchor: dt.date) -> DateRange:
    if relative.startswith("last_") and relative.endswith("_days"):
        n = int(relative.split("_")[1])
        return DateRange(anchor - dt.timedelta(days=n - 1), anchor)
    if relative == "last_12_months":
        start = _add_months(anchor, -12) + dt.timedelta(days=1)
        return DateRange(start, anchor)
    kind, unit = relative.split("_", 1)
    current = unit_range(anchor, unit)
    if kind == "this":
        return current
    return previous_range(current)


def previous_range(r: DateRange) -> DateRange:
    unit = calendar_unit(r)
    if unit:
        return unit_range(_add_months(r.start, -_UNIT_MONTHS[unit]), unit)
    end = r.start - dt.timedelta(days=1)
    return DateRange(end - dt.timedelta(days=r.days - 1), end)


def same_period_last_year(r: DateRange) -> DateRange:
    def shift(d: dt.date) -> dt.date:
        try:
            return d.replace(year=d.year - 1)
        except ValueError:  # 29 février
            return d.replace(year=d.year - 1, day=28)

    unit = calendar_unit(r)
    if unit:
        return unit_range(shift(r.start), unit)
    return DateRange(shift(r.start), shift(r.end))


def label(r: DateRange) -> str:
    unit = calendar_unit(r)
    if unit == "month":
        return f"{MONTHS_FR[r.start.month - 1]} {r.start.year}"
    if unit == "quarter":
        return f"T{(r.start.month - 1) // 3 + 1} {r.start.year}"
    if unit == "semester":
        return f"S{1 if r.start.month == 1 else 2} {r.start.year}"
    if unit == "year":
        return str(r.start.year)
    if r.start == r.end:
        return fmt_date(r.start)
    return f"du {fmt_date(r.start)} au {fmt_date(r.end)}"


def bucket_label(bucket: str, key: str | None) -> str | None:
    """Libellé français d'une clé de regroupement temporel (« 2026-03 » → « mars 2026 »)."""
    if key is None:
        return None
    try:
        if bucket == "month":
            y, m = key.split("-")
            return f"{MONTHS_SHORT_FR[int(m) - 1]} {y}"
        if bucket == "quarter":
            y, q = key.split("-T")
            return f"T{q} {y}"
        if bucket == "semester":
            y, s = key.split("-S")
            return f"S{s} {y}"
        if bucket == "week":
            y, w = key.split("-W")
            return f"sem. {int(w)} {y}"
        if bucket == "day":
            return fmt_date(dt.date.fromisoformat(key))
    except (ValueError, IndexError):
        return key
    return key


# --------------------------------------------------------------------------- séries temporelles


def bucket_range(d: dt.date, unit: str) -> DateRange:
    """Jour, semaine (lundi–dimanche), mois, trimestre… contenant ``d``."""
    if unit == "day":
        return DateRange(d, d)
    if unit == "week":
        monday = d - dt.timedelta(days=d.weekday())
        return DateRange(monday, monday + dt.timedelta(days=6))
    return unit_range(d, unit)


def bucket_key(r: DateRange, unit: str) -> str:
    d = r.start
    if unit == "day":
        return d.isoformat()
    if unit == "week":
        iso = d.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"
    if unit == "month":
        return f"{d.year}-{d.month:02d}"
    if unit == "quarter":
        return f"{d.year}-T{(d.month - 1) // 3 + 1}"
    if unit == "semester":
        return f"{d.year}-S{1 if d.month <= 6 else 2}"
    return str(d.year)


def next_bucket(r: DateRange, unit: str) -> DateRange:
    return bucket_range(r.end + dt.timedelta(days=1), unit)


def previous_bucket(r: DateRange, unit: str) -> DateRange:
    return bucket_range(r.start - dt.timedelta(days=1), unit)
