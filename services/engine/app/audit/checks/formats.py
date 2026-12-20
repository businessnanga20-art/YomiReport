"""FMT — Formats invalides (FMT-01 à FMT-05)."""

from __future__ import annotations

import re
from collections import Counter

import numpy as np
import phonenumbers
from email_validator import EmailNotValidError, validate_email

from app.audit.models import Anomaly
from app.audit.table import AuditTable, n_lines, step, with_effect
from app.profiling.column import ColumnData
from app.profiling.values import format_count, parse_number

_EMAIL_HINT = re.compile(r"@")
_SIMPLE_EMAIL = re.compile(
    r"^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$"
)
_E164 = re.compile(r"^\+\d{8,15}$")
_POSTAL_NAME = re.compile(
    r"(?:^|\s)(code postal|cp|zip|postal|zip code|postcode|boite postale|bp)(?:\s|$)"
)
_COUNTRY_NAME = re.compile(
    r"(?:^|\s)(code pays|pays|country|country code|iso pays|nationalite)(?:\s|$)"
)
_REGION_CODE_NAME = re.compile(
    r"(?:^|\s)code (region|prefecture|province|commune|district|zone)(?:\s|$)"
)
_GPS_NAME = re.compile(
    r"(?:^|\s)(gps|geopoint|coordonnees|coordonnees gps|localisation|location|geo)(?:\s|$)"
)

ISO_ALPHA3 = frozenset(
    """
AFG ALB DZA ASM AND AGO AIA ATA ATG ARG ARM ABW AUS AUT AZE BHS BHR BGD BRB BLR BEL BLZ BEN BMU
BTN BOL BES BIH BWA BVT BRA IOT BRN BGR BFA BDI CPV KHM CMR CAN CYM CAF TCD CHL CHN CXR CCK COL
COM COD COG COK CRI CIV HRV CUB CUW CYP CZE DNK DJI DMA DOM ECU EGY SLV GNQ ERI EST SWZ ETH FLK
FRO FJI FIN FRA GUF PYF ATF GAB GMB GEO DEU GHA GIB GRC GRL GRD GLP GUM GTM GGY GIN GNB GUY HTI
HMD VAT HND HKG HUN ISL IND IDN IRN IRQ IRL IMN ISR ITA JAM JPN JEY JOR KAZ KEN KIR PRK KOR KWT
KGZ LAO LVA LBN LSO LBR LBY LIE LTU LUX MAC MDG MWI MYS MDV MLI MLT MHL MTQ MRT MUS MYT MEX FSM
MDA MCO MNG MNE MSR MAR MOZ MMR NAM NRU NPL NLD NCL NZL NIC NER NGA NIU NFK MKD MNP NOR OMN PAK
PLW PSE PAN PNG PRY PER PHL PCN POL PRT PRI QAT REU ROU RUS RWA BLM SHN KNA LCA MAF SPM VCT WSM
SMR STP SAU SEN SRB SYC SLE SGP SXM SVK SVN SLB SOM ZAF SGS SSD ESP LKA SDN SUR SJM SWE CHE SYR
TWN TJK TZA THA TLS TGO TKL TON TTO TUN TUR TKM TCA TUV UGA UKR ARE GBR USA UMI URY UZB VUT VEN
VNM VGB VIR WLF ESH YEM ZMB ZWE XKX
""".split()
)


def _phone_columns(t: AuditTable) -> list[ColumnData]:
    return [c for c in t.columns if t.role(c.name) == "telephone" and c.present_count > 0]


def check_fmt01(t: AuditTable) -> list[Anomaly]:
    """Téléphones invalides ou non normalisés."""
    out = []
    region = t.context.default_phone_region
    for c in _phone_columns(t):
        invalid = np.zeros(len(c.uniques), dtype=bool)
        not_norm = np.zeros(len(c.uniques), dtype=bool)
        normalized: dict[int, str] = {}
        verdicts: dict[tuple[str, int], bool] = {}
        for i, (s, ok) in enumerate(zip(c.stripped, c.u_valid, strict=True)):
            if not ok:
                continue
            candidate = s
            if s.startswith("00"):
                candidate = "+" + s[2:]
            # Numéros E.164 : la validité dépend de l'indicatif, du préfixe et de la longueur.
            cache_key = (s[:8], len(s)) if _E164.match(s) else None
            if cache_key is not None and cache_key in verdicts:
                if verdicts[cache_key]:
                    normalized[i] = s
                else:
                    invalid[i] = True
                continue
            try:
                num = phonenumbers.parse(candidate, region)
                valid = phonenumbers.is_valid_number(num)
            except phonenumbers.NumberParseException:
                valid = False
            if cache_key is not None:
                verdicts[cache_key] = valid
            if not valid:
                invalid[i] = True
                continue
            e164 = phonenumbers.format_number(num, phonenumbers.PhoneNumberFormat.E164)
            normalized[i] = e164
            if s != e164:
                not_norm[i] = True
        rows_invalid = c.rows_where(invalid)
        rows_norm = c.rows_where(not_norm)
        if len(rows_invalid) == 0 and len(rows_norm) == 0:
            continue
        rows = np.union1d(rows_invalid, rows_norm)
        parts = []
        if len(rows_invalid):
            parts.append(
                f"{n_lines(len(rows_invalid))} avec un numéro invalide (trop court, trop long, "
                "indicatif inconnu ou caractères parasites)"
            )
        if len(rows_norm):
            parts.append(
                f"{n_lines(len(rows_norm))} avec un numéro valide mais écrit de façon non standard"
            )
        out.append(
            t.anomaly(
                "FMT-01",
                "Téléphones invalides ou non normalisés",
                "importante" if len(rows_invalid) else "mineure",
                [c.name],
                rows,
                f"« {c.name} » contient {' et '.join(parts)}. Un format unique (+224 6XX XX XX XX "
                "→ +2246XXXXXXXX) "
                "est nécessaire pour dédoublonner, joindre des tables ou envoyer des messages. Les "
                "numéros "
                "invalides doivent être vérifiés à la source.",
                [
                    with_effect(
                        step("normalize_phone", column=c.name, region=region),
                        f"{n_lines(len(rows_norm))} seront normalisées, "
                        f"{format_count(len(rows_invalid))} resteront à vérifier",
                    )
                ],
                safe=False,
                details={
                    "invalid_count": int(len(rows_invalid)),
                    "not_normalized_count": int(len(rows_norm)),
                    "default_region": region,
                    "invalid_rows": [int(r) for r in rows_invalid[:10_000]],
                },
                suggestions={int(r): normalized.get(int(c.codes[r])) for r in rows[:10]},
            )
        )
    return out


def _email_columns(t: AuditTable) -> list[ColumnData]:
    cols = []
    for c in t.columns:
        if c.present_count == 0:
            continue
        if t.role(c.name) == "email":
            cols.append(c)
            continue
        share = (
            sum(
                int(cnt)
                for s, ok, cnt in zip(c.stripped, c.u_valid, c.counts, strict=True)
                if ok and _EMAIL_HINT.search(s)
            )
            / c.present_count
        )
        if share >= 0.5 and t.role(c.name) != "texte_libre":
            cols.append(c)
    return cols


def check_fmt02(t: AuditTable) -> list[Anomaly]:
    """E-mails invalides."""
    out = []
    for c in _email_columns(t):
        invalid = np.zeros(len(c.uniques), dtype=bool)
        not_norm = np.zeros(len(c.uniques), dtype=bool)
        fixes: dict[int, str] = {}
        for i, (u, ok) in enumerate(zip(c.uniques, c.u_valid, strict=True)):
            if not ok:
                continue
            s = u.strip()
            if u == s and _SIMPLE_EMAIL.match(s):
                continue  # adresse simple, déjà en minuscules : valide et normalisée
            try:
                info = validate_email(s, check_deliverability=False)
                norm = info.normalized.lower()
                fixes[i] = norm
                if u != norm:
                    not_norm[i] = True
            except EmailNotValidError:
                invalid[i] = True
        rows_invalid = c.rows_where(invalid)
        rows_norm = c.rows_where(not_norm)
        if len(rows_invalid) == 0 and len(rows_norm) == 0:
            continue
        rows = np.union1d(rows_invalid, rows_norm)
        out.append(
            t.anomaly(
                "FMT-02",
                "E-mails invalides",
                "importante" if len(rows_invalid) else "mineure",
                [c.name],
                rows,
                f"« {c.name} » contient {n_lines(len(rows_invalid))} avec une adresse e-mail "
                "invalide (arobase "
                f"manquante, domaine incomplet, espaces) et {n_lines(len(rows_norm))} à normaliser "
                "(majuscules, "
                "espaces). Ces adresses ne permettent pas de contacter les personnes ni de "
                "dédoublonner.",
                [
                    with_effect(
                        step("normalize_email", column=c.name),
                        f"{n_lines(len(rows_norm))} seront normalisées, "
                        f"{format_count(len(rows_invalid))} resteront à vérifier",
                    )
                ],
                details={
                    "invalid_count": int(len(rows_invalid)),
                    "not_normalized_count": int(len(rows_norm)),
                },
                suggestions={int(r): fixes.get(int(c.codes[r])) for r in rows[:10]},
            )
        )
    return out


_SHAPE_TABLE = str.maketrans(
    {
        **{
            ch: "A"
            for ch in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
            "àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ"
        },
        **{d: "9" for d in "0123456789"},
    }
)
_COLLAPSE = re.compile(r"(A|9)\1+")


def _shape(s: str, collapse: bool) -> str:
    shape = s.translate(_SHAPE_TABLE)
    return _COLLAPSE.sub(r"\1", shape) if collapse else shape


def _pattern_outliers(c: ColumnData, min_share: float = 0.8) -> tuple[np.ndarray, str | None]:
    valid = np.nonzero(c.u_valid)[0]
    if len(valid) == 0:
        return np.zeros(len(c.uniques), dtype=bool), None
    flags = np.zeros(len(c.uniques), dtype=bool)
    exact = Counter()
    loose = Counter()
    for i in valid:
        exact[_shape(c.stripped[i], False)] += int(c.counts[i])
        loose[_shape(c.stripped[i], True)] += int(c.counts[i])
    total = c.present_count
    dom_exact, n_exact = exact.most_common(1)[0]
    dom_loose, n_loose = loose.most_common(1)[0]
    pattern = None
    if n_exact >= min_share * total and len(dom_exact) >= 2:
        pattern = dom_exact
        for i in valid:
            if _shape(c.stripped[i], False) != dom_exact:
                flags[i] = True
    elif n_loose >= min_share * total and len(dom_loose) >= 2:
        pattern = dom_loose
        for i in valid:
            if _shape(c.stripped[i], True) != dom_loose:
                flags[i] = True
    return flags, pattern


def _describe_pattern(pattern: str) -> str:
    out = []
    for ch, run in [(m.group(0)[0], len(m.group(0))) for m in re.finditer(r"(.)\1*", pattern)]:
        if ch == "A":
            out.append(f"{run} lettre(s)")
        elif ch == "9":
            out.append(f"{run} chiffre(s)")
        else:
            out.append(f"« {ch} »")
    return " + ".join(out)


def check_fmt03(t: AuditTable) -> list[Anomaly]:
    """Identifiants ou codes ne respectant pas le motif dominant de la colonne."""
    out = []
    for c in t.columns:
        if c.present_count < 10 or not t.is_code_col(c) or t.role(c.name) in ("telephone", "email"):
            continue
        if _POSTAL_NAME.search(t.name_key(c)) or _REGION_CODE_NAME.search(t.name_key(c)):
            continue  # traité par FMT-04
        if c.date_share >= 0.5:
            continue
        flags, pattern = _pattern_outliers(c)
        if pattern is None or not flags.any():
            continue
        rows = c.rows_where(flags)
        if len(rows) > 0.2 * c.present_count:
            continue
        out.append(
            t.anomaly(
                "FMT-03",
                "Codes ne respectant pas le motif habituel",
                "importante",
                [c.name],
                rows,
                f"La plupart des valeurs de « {c.name} » suivent le motif "
                f"{_describe_pattern(pattern)} (ex. "
                f"« {next(c.stripped[i] for i in np.nonzero(c.u_valid & ~flags)[0])} »), mais "
                f"{n_lines(len(rows))} s'en écartent. Ces codes mal formés ne retrouveront pas "
                "leur correspondance "
                "dans les autres tables.",
                [
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    )
                ],
                details={"pattern": pattern, "pattern_label": _describe_pattern(pattern)},
            )
        )
    return out


def check_fmt04(t: AuditTable) -> list[Anomaly]:
    """Codes postaux, codes pays ou codes région invalides."""
    out = []
    regions2 = set(phonenumbers.SUPPORTED_REGIONS)
    for c in t.columns:
        if c.present_count == 0:
            continue
        key = t.name_key(c)
        kind = None
        flags = np.zeros(len(c.uniques), dtype=bool)
        if _POSTAL_NAME.search(key):
            kind = "code postal"
            flags, pattern = _pattern_outliers(c, 0.7)
            if pattern is None:
                continue
            rule = f"le motif {_describe_pattern(pattern)}"
        elif _REGION_CODE_NAME.search(key):
            kind = "code région"
            flags, pattern = _pattern_outliers(c, 0.7)
            if pattern is None:
                continue
            rule = f"le motif {_describe_pattern(pattern)}"
        elif _COUNTRY_NAME.search(key):
            valid = np.nonzero(c.u_valid)[0]
            short = [i for i in valid if c.stripped[i].isalpha() and len(c.stripped[i]) in (2, 3)]
            if sum(int(c.counts[i]) for i in short) < 0.7 * c.present_count:
                continue
            kind = "code pays"
            lengths = Counter(len(c.stripped[i]) for i in short)
            width = lengths.most_common(1)[0][0]
            reference = regions2 if width == 2 else ISO_ALPHA3
            for i in valid:
                s = c.stripped[i].upper()
                if len(s) != width or s not in reference:
                    flags[i] = True
            rule = f"un code pays ISO à {width} lettres (ex. {'GN' if width == 2 else 'GIN'})"
        else:
            continue
        rows = c.rows_where(flags)
        if len(rows) == 0:
            continue
        out.append(
            t.anomaly(
                "FMT-04",
                f"Valeurs invalides ({kind})",
                "importante",
                [c.name],
                rows,
                f"« {c.name} » devrait contenir {rule}, mais {n_lines(len(rows))} ne le respectent "
                "pas. Ces codes "
                "invalides empêchent les regroupements géographiques et les jointures avec les "
                "référentiels.",
                [
                    with_effect(
                        step("flag_rows", rows=[int(r) for r in rows[:10_000]], label="à vérifier"),
                        f"{n_lines(len(rows))} seront marquées « à vérifier »",
                    )
                ],
                details={"kind": kind},
            )
        )
    return out


def _gps_pairs(t: AuditTable) -> list[tuple[str, str, np.ndarray, np.ndarray, list[str]]]:
    pairs = []
    lats = t.with_role("latitude")
    lons = t.with_role("longitude")
    for lat in lats:
        if not lons:
            pairs.append((lat.name, "", lat.numbers, np.full(t.n, np.nan), [lat.name]))
            continue
        lon = min(lons, key=lambda c: abs(c.position - lat.position))
        pairs.append((lat.name, lon.name, lat.numbers, lon.numbers, [lat.name, lon.name]))
    for lon in lons:
        if not lats:
            pairs.append(("", lon.name, np.full(t.n, np.nan), lon.numbers, [lon.name]))
    for c in t.columns:
        if t.role(c.name) in ("latitude", "longitude") or not _GPS_NAME.search(t.name_key(c)):
            continue
        lat_u = np.full(len(c.uniques), np.nan)
        lon_u = np.full(len(c.uniques), np.nan)
        ok_count = 0
        for i, (s, ok) in enumerate(zip(c.stripped, c.u_valid, strict=True)):
            if not ok:
                continue
            parts = [p for p in re.split(r"[\s;]+|,\s+", s) if p]
            nums = [parse_number(p) for p in parts]
            if len(nums) >= 2 and all(n is not None for n in nums[:2]):
                lat_u[i], lon_u[i] = nums[0].value, nums[1].value
                ok_count += int(c.counts[i])
        if ok_count >= 0.5 * max(1, c.present_count):
            pairs.append(
                (
                    c.name,
                    c.name,
                    c.per_row(lat_u, fill=np.nan),
                    c.per_row(lon_u, fill=np.nan),
                    [c.name],
                )
            )
    return pairs


def check_fmt05(t: AuditTable) -> list[Anomaly]:
    """Coordonnées GPS hors plage ou inversées (latitude / longitude)."""
    out = []
    for lat_name, lon_name, lat, lon, cols in _gps_pairs(t):
        with np.errstate(invalid="ignore"):
            out_lat = np.abs(lat) > 90
            out_lon = np.abs(lon) > 180
            both = ~np.isnan(lat) & ~np.isnan(lon)
            swapped = np.zeros(t.n, dtype=bool)
            if both.sum() >= 5:
                med_lat, med_lon = float(np.median(lat[both])), float(np.median(lon[both]))
                if abs(med_lat) > 90 and abs(med_lon) <= 90:
                    swapped = both.copy()  # colonnes entièrement inversées
                elif abs(med_lat - med_lon) > 5:
                    d_keep = np.abs(lat - med_lat) + np.abs(lon - med_lon)
                    d_swap = np.abs(lat - med_lon) + np.abs(lon - med_lat)
                    swapped = both & (d_swap < 0.5 * d_keep)
        rows_out = np.nonzero(out_lat | out_lon)[0]
        rows_swap = np.nonzero(swapped & ~out_lon)[0]
        rows = np.union1d(rows_out, rows_swap)
        if len(rows) == 0:
            continue
        parts = []
        if len(rows_swap):
            parts.append(f"{n_lines(len(rows_swap))} où latitude et longitude semblent inversées")
        if len(rows_out):
            parts.append(
                f"{n_lines(len(rows_out))} hors des plages possibles (latitude entre -90 et 90, "
                "longitude entre -180 et 180)"
            )
        steps = [
            with_effect(
                step(
                    "flag_rows",
                    rows=[int(r) for r in rows[:10_000]],
                    label="coordonnées à vérifier",
                ),
                f"{n_lines(len(rows))} seront marquées « coordonnées à vérifier »",
            )
        ]
        if len(rows_swap) == int(both.sum()) and lat_name and lon_name and lat_name != lon_name:
            steps.insert(
                0,
                with_effect(
                    step("rename_columns", mapping={lat_name: lon_name, lon_name: lat_name}),
                    "Les deux colonnes seront interverties",
                ),
            )
        out.append(
            t.anomaly(
                "FMT-05",
                "Coordonnées GPS hors plage ou inversées",
                "importante",
                cols,
                rows,
                f"Les coordonnées GPS contiennent {' et '.join(parts)}. Sur une carte, ces points "
                "apparaissent "
                "à des milliers de kilomètres de leur position réelle.",
                steps,
                details={
                    "swapped_rows": [int(r) for r in rows_swap[:10_000]],
                    "out_of_range_rows": [int(r) for r in rows_out[:10_000]],
                },
            )
        )
    return out
