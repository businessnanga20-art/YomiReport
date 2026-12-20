"""Analyse des valeurs brutes (texte) : nombres, dates, booléens, faux vides.

Toutes les cellules sont conservées en texte à la lecture ; ce module sait
interpréter une valeur isolée. Les décisions « au niveau de la colonne »
(ordre jour/mois, séparateur décimal dominant…) sont prises dans
``app.profiling.column``.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime

# ---------------------------------------------------------------------------
# Normalisation de texte
# ---------------------------------------------------------------------------

_SPACE_CHARS = "    "
_NON_ALNUM = re.compile(r"[^0-9a-z]+")


def strip_accents(text: str) -> str:
    """Retire les accents (« Nzérékoré » -> « Nzerekore »)."""
    if text.isascii():
        return text
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def normalize_key(text: str) -> str:
    """Clé de comparaison : minuscules, sans accents, ponctuation et espaces réduits."""
    return _NON_ALNUM.sub(" ", strip_accents(text).lower()).strip()


def normalize_name(name: str) -> str:
    """Normalise un nom de colonne pour la reconnaissance de rôles."""
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", str(name))
    text = text.replace("°", "o ")
    return " ".join(normalize_key(text).split())


def to_plain_spaces(text: str) -> str:
    for ch in _SPACE_CHARS:
        text = text.replace(ch, " ")
    return text


# ---------------------------------------------------------------------------
# Faux vides et booléens
# ---------------------------------------------------------------------------

FAKE_EMPTY_TOKENS: frozenset[str] = frozenset(
    {
        "na",
        "n/a",
        "n.a.",
        "n.a",
        "#n/a",
        "nan",
        "null",
        "none",
        "nil",
        "-",
        "--",
        "---",
        "?",
        "??",
        "néant",
        "neant",
        "aucun",
        "aucune",
        "inconnu",
        "inconnue",
        "nd",
        "n.d.",
        "n/d",
        "nr",
        "n/r",
        "vide",
        ".",
    }
)


def is_blank(value: str | None) -> bool:
    return value is None or to_plain_spaces(value).strip() == ""


def is_fake_empty(value: str | None) -> bool:
    """Vrai pour « NA », « N/A », « - », « néant »… (mais pas pour une cellule vide)."""
    if value is None:
        return False
    stripped = to_plain_spaces(value).strip()
    if stripped == "":
        # Espaces seuls : faux vide (la cellule « paraît » remplie).
        return value != ""
    return stripped.lower() in FAKE_EMPTY_TOKENS


TRUE_TOKENS = frozenset({"oui", "o", "yes", "y", "vrai", "true", "v", "1", "ok", "x"})
FALSE_TOKENS = frozenset({"non", "n", "no", "faux", "false", "f", "0"})


def bool_token(value: str) -> bool | None:
    key = strip_accents(value.strip()).lower()
    if key in TRUE_TOKENS:
        return True
    if key in FALSE_TOKENS:
        return False
    return None


# ---------------------------------------------------------------------------
# Nombres
# ---------------------------------------------------------------------------

CURRENCY_TOKENS: dict[str, str] = {
    "gnf": "GNF",
    "fg": "GNF",
    "fgn": "GNF",
    "fcfa": "XOF",
    "cfa": "XOF",
    "xof": "XOF",
    "f cfa": "XOF",
    "xaf": "XAF",
    "usd": "USD",
    "$": "USD",
    "us$": "USD",
    "dollars": "USD",
    "dollar": "USD",
    "eur": "EUR",
    "€": "EUR",
    "euro": "EUR",
    "euros": "EUR",
    "£": "GBP",
    "gbp": "GBP",
}

# unité -> (dimension, unité canonique, facteur vers l'unité de base de la dimension)
UNIT_TOKENS: dict[str, tuple[str, str, float]] = {
    "mg": ("masse", "mg", 0.001),
    "g": ("masse", "g", 1.0),
    "gr": ("masse", "g", 1.0),
    "grammes": ("masse", "g", 1.0),
    "kg": ("masse", "kg", 1000.0),
    "kgs": ("masse", "kg", 1000.0),
    "kilo": ("masse", "kg", 1000.0),
    "kilos": ("masse", "kg", 1000.0),
    "t": ("masse", "t", 1_000_000.0),
    "tonne": ("masse", "t", 1_000_000.0),
    "tonnes": ("masse", "t", 1_000_000.0),
    "ml": ("volume", "ml", 0.001),
    "cl": ("volume", "cl", 0.01),
    "l": ("volume", "l", 1.0),
    "litre": ("volume", "l", 1.0),
    "litres": ("volume", "l", 1.0),
    "mm": ("longueur", "mm", 0.001),
    "cm": ("longueur", "cm", 0.01),
    "m": ("longueur", "m", 1.0),
    "km": ("longueur", "km", 1000.0),
    "%": ("pourcentage", "%", 1.0),
    "an": ("duree", "an", 1.0),
    "ans": ("duree", "an", 1.0),
}

_SYMBOL_RE = r"[A-Za-z$€£%µ]{1,6}(?:\s?[A-Za-z]{1,4})?\.?"
_NUMBER_RE = re.compile(
    r"^(?P<sign>[-+]?)\s*(?:(?P<pre>[$€£]|USD|EUR|GNF|US\$)\s*)?(?P<sign2>[-+]?)"
    r"(?P<num>\d(?:[\d\s.,']*\d)?)\s*(?P<suf>" + _SYMBOL_RE + r")?$"
)
_SCI_RE = re.compile(r"^[-+]?\d+(?:[.,]\d+)?[eE][-+]?\d+$")
PLAIN_NUMBER_RE = re.compile(r"^-?\d+(?:\.\d+)?$")
_THOUSANDS_GROUP_RE = re.compile(r"^\d{1,3}(?:[ .,']\d{3})+$")


@dataclass(frozen=True, slots=True)
class NumberParse:
    """Résultat de l'interprétation d'une valeur numérique écrite en texte."""

    value: float
    decimal: str | None  # "," / "." / None (entier) / "?" (ambigu, ex. « 1,250 »)
    thousands: str | None  # " ", ".", ",", "'" ou None
    plain: bool  # déjà lisible tel quel (ex. « 1250.5 »)
    scientific: bool
    symbol: str | None  # symbole brut collé (« GNF », « % », « kg »)
    currency: str | None
    unit: tuple[str, str, float] | None
    is_integer: bool
    leading_zero: bool


def _lookup_symbol(sym: str) -> tuple[str | None, tuple[str, str, float] | None] | None:
    key = sym.strip().rstrip(".").lower()
    key = " ".join(key.split())
    if key in CURRENCY_TOKENS:
        return CURRENCY_TOKENS[key], None
    if key in UNIT_TOKENS:
        return None, UNIT_TOKENS[key]
    return None


def parse_number(value: str | None) -> NumberParse | None:
    """Interprète « 1 250 000 GNF », « 1.250,50 », « 12,5 % », « 6.22E+08 »…

    Retourne ``None`` si la valeur n'est pas un nombre.
    """
    if value is None:
        return None
    text = to_plain_spaces(value).strip()
    if not text or len(text) > 40:
        return None
    if text.startswith("'"):
        text = text[1:].strip()
    if _SCI_RE.match(text):
        try:
            number = float(text.replace(",", "."))
        except ValueError:
            return None
        return NumberParse(
            number, None, None, False, True, None, None, None, number.is_integer(), False
        )
    m = _NUMBER_RE.match(text)
    if not m:
        return None
    pre, suf = m.group("pre"), m.group("suf")
    symbol = pre or suf or None
    currency = None
    unit = None
    if pre:
        found = _lookup_symbol(pre)
        if found is None:
            return None
        currency, unit = found
    if suf:
        found = _lookup_symbol(suf)
        if found is None:
            return None
        currency = currency or found[0]
        unit = unit or found[1]
    negative = "-" in (m.group("sign") + m.group("sign2"))
    num = m.group("num")
    thousands: str | None = None
    decimal: str | None = None
    if " " in num or "'" in num:
        sep = " " if " " in num else "'"
        int_part = num
        rest = ""
        # partie décimale éventuelle après le dernier , ou .
        last = max(num.rfind(","), num.rfind("."))
        if last != -1:
            int_part, rest = num[:last], num[last + 1 :]
            if not rest.isdigit() or (
                len(rest) == 3 and sep == " " and num[last] == "." and "," not in num
            ):
                # « 1 250.000 » : improbable, on refuse
                return None
            decimal = num[last]
        if (
            not _THOUSANDS_GROUP_RE.match(int_part.replace(sep, " ").replace("'", " "))
            and not int_part.isdigit()
        ):
            return None
        thousands = sep
        digits = int_part.replace(" ", "").replace("'", "")
        number_text = digits + ("." + rest if rest else "")
    else:
        n_dot, n_comma = num.count("."), num.count(",")
        if n_dot and n_comma:
            last_dot, last_comma = num.rfind("."), num.rfind(",")
            decimal = "." if last_dot > last_comma else ","
            thousands = "," if decimal == "." else "."
            int_part, _, frac = num.rpartition(decimal)
            if thousands in frac or not _THOUSANDS_GROUP_RE.match(int_part):
                return None
            number_text = int_part.replace(thousands, "") + "." + frac
        elif n_dot > 1 or n_comma > 1:
            sep = "." if n_dot else ","
            if not _THOUSANDS_GROUP_RE.match(num):
                return None
            thousands = sep
            number_text = num.replace(sep, "")
        elif n_dot == 1 or n_comma == 1:
            sep = "." if n_dot else ","
            int_part, frac = num.split(sep)
            if not int_part.isdigit() or not frac.isdigit():
                return None
            if len(frac) == 3 and int_part != "0" and not int_part.startswith("0"):
                decimal = "?"
            else:
                decimal = sep
            number_text = int_part + "." + frac
        else:
            number_text = num
    try:
        number = float(number_text)
    except ValueError:
        return None
    if negative:
        number = -number
    plain = bool(PLAIN_NUMBER_RE.match(text)) and symbol is None
    int_digits = number_text.split(".")[0]
    leading_zero = len(int_digits) > 1 and int_digits.startswith("0")
    return NumberParse(
        number,
        decimal,
        thousands,
        plain,
        False,
        symbol,
        currency,
        unit,
        number.is_integer(),
        leading_zero,
    )


def decimal_family(parse: NumberParse) -> str | None:
    """Famille d'écriture : « virgule » (1.250,50 / 12,5) ou « point » (1,250.50 / 12.5)."""
    if parse.decimal == ",":
        return "virgule"
    if parse.decimal == ".":
        return "point"
    if parse.decimal is None and parse.thousands in (".",):
        return "virgule"
    if parse.decimal is None and parse.thousands in (",",):
        return "point"
    return None


# ---------------------------------------------------------------------------
# Dates
# ---------------------------------------------------------------------------

MONTHS: dict[str, int] = {
    "janvier": 1,
    "janv": 1,
    "jan": 1,
    "january": 1,
    "fevrier": 2,
    "fevr": 2,
    "fev": 2,
    "feb": 2,
    "february": 2,
    "mars": 3,
    "mar": 3,
    "march": 3,
    "avril": 4,
    "avr": 4,
    "apr": 4,
    "april": 4,
    "mai": 5,
    "may": 5,
    "juin": 6,
    "jun": 6,
    "june": 6,
    "juillet": 7,
    "juil": 7,
    "jul": 7,
    "july": 7,
    "aout": 8,
    "aou": 8,
    "aug": 8,
    "august": 8,
    "septembre": 9,
    "sept": 9,
    "sep": 9,
    "september": 9,
    "octobre": 10,
    "oct": 10,
    "october": 10,
    "novembre": 11,
    "nov": 11,
    "november": 11,
    "decembre": 12,
    "dec": 12,
    "december": 12,
}

_TIME = r"(?:[ T](?P<time>\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(?:Z|[+-]\d{2}:?\d{2})?)?"
_ISO_RE = re.compile(
    r"^(?P<y>\d{4})(?P<sep>[-/.])(?P<m>\d{1,2})(?P=sep)(?P<d>\d{1,2})" + _TIME + "$"
)
_DMY_RE = re.compile(
    r"^(?P<a>\d{1,2})(?P<sep>[/.\-])(?P<b>\d{1,2})(?P=sep)(?P<y>\d{4}|\d{2})" + _TIME + "$"
)
_TEXT_DMY_RE = re.compile(
    r"^(?P<d>\d{1,2})(?:er)?[\s\-./]+(?P<mon>[a-zéèûô]+)\.?[\s\-./,]+(?P<y>\d{4}|\d{2})"
    + _TIME
    + "$",
    re.IGNORECASE,
)
_TEXT_MDY_RE = re.compile(
    r"^(?P<mon>[a-zéèûô]+)\.?\s+(?P<d>\d{1,2}),?\s+(?P<y>\d{4})" + _TIME + "$", re.IGNORECASE
)


@dataclass(frozen=True, slots=True)
class DateToken:
    """Date reconnue mais pas encore résolue (l'ordre jour/mois peut dépendre de la colonne).

    ``kind`` : ``iso`` (AAAA-MM-JJ), ``numeric`` (a/b/aaaa à résoudre), ``text`` (mois en lettres).
    """

    kind: str
    a: int  # iso/text : jour ; numeric : premier nombre
    b: int  # iso/text : mois ; numeric : second nombre
    year: int
    sep: str
    has_time: bool
    short_year: bool

    @property
    def label(self) -> str:
        if self.kind == "iso":
            return "AAAA" + self.sep + "MM" + self.sep + "JJ"
        if self.kind == "text":
            return "texte (ex. 12 janv. 2026)"
        y = "AA" if self.short_year else "AAAA"
        return f"JJ{self.sep}MM{self.sep}{y}"

    @property
    def dayfirst_only(self) -> bool:
        return self.kind == "numeric" and self.a > 12 >= self.b

    @property
    def monthfirst_only(self) -> bool:
        return self.kind == "numeric" and self.b > 12 >= self.a

    @property
    def ambiguous(self) -> bool:
        return self.kind == "numeric" and self.a <= 12 and self.b <= 12 and self.a != self.b

    def resolve(self, dayfirst: bool = True) -> date | None:
        if self.kind == "numeric":
            day, month = (self.a, self.b) if dayfirst else (self.b, self.a)
            if self.a > 12 >= self.b:
                day, month = self.a, self.b
            elif self.b > 12 >= self.a:
                day, month = self.b, self.a
        else:
            day, month = self.a, self.b
        try:
            return date(self.year, month, day)
        except ValueError:
            return None


def _full_year(two_digits: int) -> int:
    return 2000 + two_digits if two_digits <= (datetime.now().year % 100) + 5 else 1900 + two_digits


def parse_date_token(value: str | None) -> DateToken | None:
    """Reconnaît une date écrite en texte (sans les numéros de série Excel)."""
    if value is None:
        return None
    text = to_plain_spaces(value).strip()
    if len(text) < 6 or len(text) > 40 or not text[0].isalnum():
        return None
    m = _ISO_RE.match(text)
    if m:
        tok = DateToken(
            "iso", int(m["d"]), int(m["m"]), int(m["y"]), m["sep"], bool(m["time"]), False
        )
        return tok if tok.resolve() else None
    m = _DMY_RE.match(text)
    if m:
        year = int(m["y"])
        short = len(m["y"]) == 2
        if short:
            year = _full_year(year)
        tok = DateToken("numeric", int(m["a"]), int(m["b"]), year, m["sep"], bool(m["time"]), short)
        if tok.a == 0 or tok.b == 0 or (tok.a > 12 and tok.b > 12):
            return None
        return tok if tok.resolve(True) or tok.resolve(False) else None
    for regex in (_TEXT_DMY_RE, _TEXT_MDY_RE):
        m = regex.match(text)
        if m:
            month = MONTHS.get(strip_accents(m["mon"]).lower().rstrip("."))
            if month is None:
                return None
            year = int(m["y"])
            if len(m["y"]) == 2:
                year = _full_year(year)
            tok = DateToken("text", int(m["d"]), month, year, " ", bool(m["time"]), False)
            return tok if tok.resolve() else None
    return None


EXCEL_EPOCH = date(1899, 12, 30)
EXCEL_SERIAL_MIN = 10_000  # 1927
EXCEL_SERIAL_MAX = 80_000  # 2119


def excel_serial_to_date(serial: float) -> date | None:
    from datetime import timedelta

    if not (1 <= serial <= 2_958_465):
        return None
    return EXCEL_EPOCH + timedelta(days=int(serial))


# Correspondance libellé -> format strftime pour l'étape « to_date ».
STRFTIME_BY_LABEL = {
    "AAAA-MM-JJ": "%Y-%m-%d",
    "AAAA/MM/JJ": "%Y/%m/%d",
    "AAAA.MM.JJ": "%Y.%m.%d",
    "JJ/MM/AAAA": "%d/%m/%Y",
    "JJ-MM-AAAA": "%d-%m-%Y",
    "JJ.MM.AAAA": "%d.%m.%Y",
    "JJ/MM/AA": "%d/%m/%y",
    "JJ-MM-AA": "%d-%m-%y",
    "JJ.MM.AA": "%d.%m.%y",
    "texte (ex. 12 janv. 2026)": "%d %b %Y",
}


def strftime_for(label: str, dayfirst: bool) -> str:
    fmt = STRFTIME_BY_LABEL.get(label, "%Y-%m-%d")
    if not dayfirst and fmt.startswith("%d") and fmt[2] in "/-." and fmt[3:5] == "%m":
        fmt = "%m" + fmt[2] + "%d" + fmt[5:]
    return fmt


def format_count(n: int) -> str:
    """Formate un entier à la française : 1248 -> « 1 248 »."""
    return f"{n:,}".replace(",", " ")


def format_pct(p: float) -> str:
    return f"{p:.1f}".replace(".", ",") + " %"


def fmt_num(x: float) -> str:
    """Nombre lisible à la française : 1250000 -> « 1 250 000 », 12.5 -> « 12,5 »."""
    if x != x:
        return "—"
    if abs(x) >= 1000:
        return ("-" if x < 0 else "") + format_count(int(round(abs(x))))
    text = f"{x:.4g}"
    if "e" in text:
        text = f"{x:.4f}".rstrip("0").rstrip(".")
    return text.replace(".", ",")
