"""Générateur des jeux de démonstration FICTIFS (section 16).

Quatre jeux, déterministes (graine fixe), chacun accompagné d'un manifeste JSON
listant les anomalies injectées (code, colonne, lignes) :

1. Ventes — « Distribution Démo SARL » : 5 000 ventes
   (.xlsx, feuilles « Ventes » et « Objectifs ») ;
2. RH — « Entreprise Démo » : 320 employés (.xlsx) ;
3. Suivi-évaluation — « ONG Démo Santé » : 2 000 ménages, export de type Kobo
   (.csv Windows-1252, séparateur « ; ») ;
4. Stocks : 1 200 mouvements (.csv UTF-8) + table de référence des articles.

Les numéros de lignes des manifestes sont des positions 0-based dans le tableau
de données (ligne d'en-tête exclue), c'est-à-dire les indices de ``RawTable.df``.

Usage : ``python -m demo.generate --out demo/output``
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import random
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

REFERENCE_DATE = date(2026, 6, 30)
DEFAULT_SEED = 2026

REGIONS: dict[str, list[str]] = {
    "Conakry": ["Conakry"],
    "Kindia": ["Kindia", "Coyah", "Dubréka", "Forécariah"],
    "Boké": ["Boké", "Kamsar", "Fria"],
    "Labé": ["Labé", "Pita"],
    "Mamou": ["Mamou", "Dalaba"],
    "Faranah": ["Faranah", "Kissidougou"],
    "Kankan": ["Kankan", "Siguiri", "Kouroussa"],
    "Nzérékoré": ["Nzérékoré", "Guéckédou", "Macenta"],
}
REGION_WEIGHTS = {
    "Conakry": 30,
    "Kindia": 14,
    "Boké": 10,
    "Labé": 9,
    "Mamou": 7,
    "Faranah": 7,
    "Kankan": 12,
    "Nzérékoré": 11,
}
FIRST_NAMES_M = [
    "Mamadou",
    "Alpha",
    "Ibrahima",
    "Ousmane",
    "Abdoulaye",
    "Mohamed",
    "Sékou",
    "Lansana",
    "Boubacar",
    "Thierno",
    "Saliou",
    "Moussa",
    "Karim",
    "Fodé",
    "Mory",
]
FIRST_NAMES_F = [
    "Fatoumata",
    "Mariama",
    "Aïssatou",
    "Kadiatou",
    "Hawa",
    "Aminata",
    "Djénabou",
    "Oumou",
    "Néné",
    "Hadja",
    "Saran",
    "Kankou",
    "Fanta",
    "Bintou",
    "Rouguiatou",
    "Maimouna",
]
LAST_NAMES = [
    "Diallo",
    "Barry",
    "Bah",
    "Camara",
    "Condé",
    "Keïta",
    "Kourouma",
    "Soumah",
    "Sylla",
    "Touré",
    "Traoré",
    "Cissé",
    "Kaba",
    "Doumbouya",
    "Sow",
    "Baldé",
    "Fofana",
    "Konaté",
    "Kanté",
    "Bangoura",
]
PRODUCTS: list[tuple[str, str, int]] = [
    ("Riz importé 50 kg", "Alimentation", 450_000),
    ("Huile végétale 20 L", "Alimentation", 320_000),
    ("Sucre 50 kg", "Alimentation", 520_000),
    ("Farine de blé 50 kg", "Alimentation", 380_000),
    ("Lait en poudre 400 g", "Alimentation", 45_000),
    ("Savon de ménage (carton)", "Hygiène", 95_000),
    ("Détergent 5 kg", "Hygiène", 110_000),
    ("Ciment 50 kg", "Construction", 85_000),
    ("Fer à béton 12 mm", "Construction", 75_000),
    ("Tôle ondulée", "Construction", 65_000),
    ("Téléphone portable", "Électronique", 850_000),
    ("Carte de recharge", "Électronique", 10_000),
    ("Lampe solaire", "Électronique", 250_000),
    ("Pagne wax", "Textile", 120_000),
    ("Chaussures en cuir", "Textile", 150_000),
    ("Eau minérale (pack)", "Boissons", 30_000),
    ("Jus de fruits (pack)", "Boissons", 55_000),
    ("Café moulu 1 kg", "Alimentation", 90_000),
    ("Thé vert (carton)", "Alimentation", 70_000),
    ("Concentré de tomate (carton)", "Alimentation", 160_000),
]
SELLERS = [
    "Alpha Diallo",
    "Fanta Camara",
    "Ibrahima Sow",
    "Hawa Kourouma",
    "Sékou Touré",
    "Mariama Bah",
    "Lansana Condé",
    "Aminata Sylla",
    "Moussa Keïta",
    "Kadiatou Barry",
    "Thierno Baldé",
    "Oumou Cissé",
]
PAYMENTS = ["Espèces", "Orange Money", "MTN MoMo", "Virement", "Chèque"]
MONTHS_FR = [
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
]


@dataclass
class Dataset:
    """Un jeu généré : en-tête, lignes (valeurs Python), manifeste."""

    key: str
    title: str
    columns: list[str]
    rows: list[list[Any]]
    anomalies: list[dict[str, Any]] = field(default_factory=list)
    cell_formats: dict[tuple[int, int], str] = field(
        default_factory=dict
    )  # (ligne, colonne) -> format Excel

    def add(self, code: str, column: str | None, rows: list[int], description: str) -> None:
        self.anomalies.append(
            {"code": code, "column": column, "rows": sorted(set(rows)), "description": description}
        )

    def manifest(self, filename: str, **extra: Any) -> dict[str, Any]:
        return {
            "dataset": self.key,
            "title": self.title,
            "file": filename,
            "reference_date": REFERENCE_DATE.isoformat(),
            "row_count": len(self.rows),
            "columns": self.columns,
            "anomalies": self.anomalies,
            **extra,
        }


def _person(rng: random.Random, sex: str | None = None) -> tuple[str, str, str]:
    sex = sex or rng.choice("MF")
    first = rng.choice(FIRST_NAMES_M if sex == "M" else FIRST_NAMES_F)
    return first, rng.choice(LAST_NAMES), sex


def _weighted_region(rng: random.Random) -> str:
    regions = list(REGION_WEIGHTS)
    return rng.choices(regions, weights=[REGION_WEIGHTS[r] for r in regions])[0]


def _gnf(amount: int) -> str:
    return f"{amount:,}".replace(",", " ") + " GNF"


def _fr_text_date(d: date) -> str:
    return f"{d.day} {MONTHS_FR[d.month - 1]} {d.year}"


# ---------------------------------------------------------------------------
# 1. Ventes
# ---------------------------------------------------------------------------


def generate_ventes(
    seed: int = DEFAULT_SEED, n: int = 5000, month: int = 1, year: int = 2026, clean: bool = False
) -> Dataset:
    """Ventes de « Distribution Démo SARL ». ``clean=True`` : même structure, sans anomalie."""
    rng = random.Random(seed + month)
    columns = [
        "N° Facture",
        "Date",
        "Client",
        "Produit",
        "Catégorie",
        "Région",
        "Ville",
        "Vendeur",
        "Quantité",
        "Prix unitaire",
        "Montant",
        "Mode de paiement",
    ]
    clients = sorted({f"{f} {ln}" for f, ln, _ in (_person(rng) for _ in range(600))})[:300]
    start = date(year, month, 1)
    days = ((date(year + (month == 12), month % 12 + 1, 1)) - start).days
    n_dups = 0 if clean else 40
    base = n - n_dups
    ds = Dataset("ventes", "Distribution Démo SARL — ventes", columns, [])
    dates: list[date] = []
    for i in range(base):
        d = start + timedelta(days=rng.randrange(days))
        dates.append(d)
        product, category, price = rng.choice(PRODUCTS)
        region = _weighted_region(rng)
        qty = rng.randint(1, 20)
        ds.rows.append(
            [
                f"FAC-{(month - 1) * 100_000 + i + 1:06d}",
                d.strftime("%d/%m/%Y"),
                rng.choice(clients),
                product,
                category,
                region,
                rng.choice(REGIONS[region]),
                rng.choice(SELLERS),
                qty,
                price,
                qty * price,
                rng.choice(PAYMENTS),
            ]
        )
    if clean:
        return ds
    col = {name: j for j, name in enumerate(columns)}
    order = list(range(base))
    rng.shuffle(order)
    pools = iter(order)

    def take(k: int) -> list[int]:
        return [next(pools) for _ in range(k)]

    # TYP-03 : trois formats de date
    iso_rows, text_rows = take(500), take(250)
    for r in iso_rows:
        ds.rows[r][col["Date"]] = dates[r].strftime("%Y-%m-%d")
    for r in text_rows:
        ds.rows[r][col["Date"]] = _fr_text_date(dates[r])
    ds.add(
        "TYP-03",
        "Date",
        iso_rows + text_rows,
        "Dates écrites en AAAA-MM-JJ et en texte (« 12 janv. 2026 ») au lieu de JJ/MM/AAAA",
    )
    # TYP-06 : montants en texte avec « GNF »
    gnf_rows = take(150)
    for r in gnf_rows:
        ds.rows[r][col["Montant"]] = _gnf(int(ds.rows[r][col["Montant"]]))
    ds.add("TYP-06", "Montant", gnf_rows, "Montants saisis en texte avec « GNF »")
    # INC-01 : variantes de villes
    conakry = [r for r in order if ds.rows[r][col["Ville"]] == "Conakry"]
    nzerekore = [r for r in order if ds.rows[r][col["Ville"]] == "Nzérékoré"]
    kankan = [r for r in order if ds.rows[r][col["Ville"]] == "Kankan"]
    variant_rows = []
    for k, r in enumerate(conakry[:120]):
        ds.rows[r][col["Ville"]] = ["conakry", "CONAKRY", "Conakri", "CKY"][k % 4]
        variant_rows.append(r)
    for r in nzerekore[:30]:
        ds.rows[r][col["Ville"]] = "Nzerekore"
        variant_rows.append(r)
    for r in kankan[:20]:
        ds.rows[r][col["Ville"]] = "kankan"
        variant_rows.append(r)
    ds.add(
        "INC-01",
        "Ville",
        variant_rows,
        "Variantes d'écriture des villes (conakry, CKY, Conakri, Nzerekore…)",
    )
    used = set(iso_rows + text_rows + gnf_rows + variant_rows)
    free = [r for r in order if r not in used]
    rng.shuffle(free)
    # LOG-04 : totaux faux (montant ≠ quantité × prix)
    wrong_rows = free[:80]
    for r in wrong_rows:
        qty, price = ds.rows[r][col["Quantité"]], ds.rows[r][col["Prix unitaire"]]
        factor = 1 + rng.choice([1, -1]) * rng.randint(5, 20) / 100
        ds.rows[r][col["Montant"]] = int(round(qty * price * factor, -3))
    ds.add("LOG-04", "Montant", wrong_rows, "Montant différent de Quantité × Prix unitaire")
    # ABE-01 : quantités négatives
    neg_rows = free[80:120]
    for r in neg_rows:
        ds.rows[r][col["Quantité"]] = -ds.rows[r][col["Quantité"]]
        ds.rows[r][col["Montant"]] = ds.rows[r][col["Quantité"]] * ds.rows[r][col["Prix unitaire"]]
    ds.add("ABE-01", "Quantité", neg_rows, "Quantités négatives")
    # DOU-02 : numéros de facture réutilisés pour des ventes différentes
    id_rows = free[120:135]
    sources = free[135:150]
    for r, s in zip(id_rows, sources, strict=True):
        ds.rows[r][col["N° Facture"]] = ds.rows[s][col["N° Facture"]]
    ds.add(
        "DOU-02",
        "N° Facture",
        id_rows + sources,
        "Même numéro de facture pour deux ventes différentes",
    )
    # DOU-01 : lignes copiées à l'identique (ajoutées en fin de tableau)
    copied = rng.sample(free[150:], n_dups)
    for s in copied:
        ds.rows.append(list(ds.rows[s]))
    ds.add("DOU-01", None, list(range(base, n)), "Lignes copiées deux fois")
    return ds


def generate_objectifs(seed: int = DEFAULT_SEED) -> Dataset:
    """Seconde feuille : objectifs mensuels par région, au format « en largeur »."""
    rng = random.Random(seed + 99)
    months = ["Janv", "Févr", "Mars", "Avr", "Mai", "Juin"]
    ds = Dataset("objectifs", "Objectifs mensuels par région", ["Région", *months], [])
    for region in REGIONS:
        ds.rows.append([region, *[rng.randint(40, 400) * 1_000_000 for _ in months]])
    return ds


# ---------------------------------------------------------------------------
# 2. RH
# ---------------------------------------------------------------------------

DEPARTMENTS = {
    "Direction générale": ["Directeur général", "Assistant de direction"],
    "Finances": ["Comptable", "Contrôleur de gestion", "Caissier"],
    "Ressources humaines": ["Chargé RH", "Gestionnaire de paie"],
    "Commercial": ["Commercial terrain", "Responsable des ventes", "Téléconseiller"],
    "Logistique": ["Magasinier", "Chauffeur", "Responsable logistique"],
    "Informatique": ["Développeur", "Technicien support"],
    "Production": ["Opérateur", "Chef d'équipe", "Technicien de maintenance"],
}


def _valid_phone(rng: random.Random) -> str:
    import phonenumbers

    while True:
        number = "+224" + rng.choice(["62", "65", "66", "61", "63"]) + f"{rng.randrange(10**7):07d}"
        if phonenumbers.is_valid_number(phonenumbers.parse(number, "GN")):
            return number


def _invalid_phone(rng: random.Random) -> str:
    import phonenumbers

    makers = [
        lambda: f"62{rng.randrange(10**3):03d}",
        lambda: f"+224 6{rng.randrange(10**3):03d}",
        lambda: f"6{rng.randrange(10**11):011d}",
        lambda: f"tel 62{rng.randrange(10**4):04d}",
        lambda: f"224{rng.randrange(10**4):04d}",
        lambda: "00000000",
    ]
    while True:
        value = rng.choice(makers)()
        try:
            ok = phonenumbers.is_valid_number(phonenumbers.parse(value, "GN"))
        except phonenumbers.NumberParseException:
            ok = False
        if not ok:
            return value


def _age(birth: date, ref: date = REFERENCE_DATE) -> int:
    return ref.year - birth.year - ((ref.month, ref.day) < (birth.month, birth.day))


def generate_rh(seed: int = DEFAULT_SEED, n: int = 320) -> Dataset:
    rng = random.Random(seed + 7)
    columns = [
        "Matricule",
        "Nom",
        "Prénom",
        "Sexe",
        "Date de naissance",
        "Âge",
        "Département",
        "Poste",
        "Date d'embauche",
        "Date de sortie",
        "Salaire (GNF)",
        "Téléphone",
        "Email",
    ]
    col = {name: j for j, name in enumerate(columns)}
    ds = Dataset("rh", "Entreprise Démo — personnel", columns, [])
    n_dup = 6
    base = n - n_dup
    seen_emails: set[str] = set()
    for i in range(base):
        first, last, sex = _person(rng)
        birth = date(rng.randint(1966, 2003), rng.randint(1, 12), rng.randint(1, 28))
        hire_min = max(date(2005, 1, 1), date(birth.year + 20, birth.month, birth.day))
        hire = hire_min + timedelta(days=rng.randrange(max(1, (date(2026, 5, 31) - hire_min).days)))
        exit_date = None
        if rng.random() < 0.15:
            exit_date = hire + timedelta(
                days=rng.randint(60, max(61, (date(2026, 6, 15) - hire).days))
            )
            if exit_date > date(2026, 6, 15):
                exit_date = date(2026, 6, 15)
        dept = rng.choice(list(DEPARTMENTS))
        email = f"{first}.{last}".lower()
        for a, b in (("é", "e"), ("è", "e"), ("ï", "i"), ("ë", "e")):
            email = email.replace(a, b)
        base_email = email
        k = 1
        while email in seen_emails:
            k += 1
            email = f"{base_email}{k}"
        seen_emails.add(email)
        ds.rows.append(
            [
                f"EMP{i + 1:04d}",
                last.upper(),
                first,
                sex,
                datetime(birth.year, birth.month, birth.day),
                _age(birth),
                dept,
                rng.choice(DEPARTMENTS[dept]),
                datetime(hire.year, hire.month, hire.day),
                datetime(exit_date.year, exit_date.month, exit_date.day) if exit_date else None,
                rng.randint(25, 250) * 100_000,
                _valid_phone(rng),
                f"{email}@entreprise-demo.gn",
            ]
        )
    order = list(range(base))
    rng.shuffle(order)
    # LOG-01 : sortie avant embauche
    log01 = order[:8]
    for r in log01:
        hire = ds.rows[r][col["Date d'embauche"]]
        ds.rows[r][col["Date de sortie"]] = hire - timedelta(days=rng.randint(30, 900))
    ds.add("LOG-01", "Date de sortie", log01, "Date de sortie antérieure à la date d'embauche")
    # LOG-05 : âges incohérents avec la date de naissance
    log05 = order[8:18]
    for r in log05:
        ds.rows[r][col["Âge"]] = ds.rows[r][col["Âge"]] + rng.choice([-1, 1]) * rng.randint(6, 15)
    ds.add("LOG-05", "Âge", log05, "Âge déclaré incohérent avec la date de naissance")
    # TYP-09 : salaires en notation scientifique
    typ09 = order[18:30]
    for r in typ09:
        ds.cell_formats[(r, col["Salaire (GNF)"])] = "0.00E+00"
    ds.add("TYP-09", "Salaire (GNF)", typ09, "Salaires affichés en notation scientifique")
    # FMT-01 : téléphones mal formés
    fmt01 = order[30:45]
    for r in fmt01:
        ds.rows[r][col["Téléphone"]] = _invalid_phone(rng)
    ds.add("FMT-01", "Téléphone", fmt01, "Numéros de téléphone mal formés")
    # DOU-02 : matricules en double (lignes ajoutées)
    sources = order[45 : 45 + n_dup]
    dup_rows = []
    for s in sources:
        row = list(ds.rows[s])
        row[col["Poste"]] = rng.choice(DEPARTMENTS[row[col["Département"]]])
        row[col["Salaire (GNF)"]] = row[col["Salaire (GNF)"]] + 500_000
        row[col["Téléphone"]] = _valid_phone(rng)
        ds.rows.append(row)
        dup_rows.append(len(ds.rows) - 1)
    ds.add(
        "DOU-02",
        "Matricule",
        dup_rows + sources,
        "Matricules en double avec des contenus différents",
    )
    return ds


# ---------------------------------------------------------------------------
# 3. Suivi-évaluation (type Kobo)
# ---------------------------------------------------------------------------

VILLAGES = [
    "Kolaboui",
    "Sangarédi",
    "Tanéné",
    "Bangouyah",
    "Wonkifong",
    "Maférinyah",
    "Kaback",
    "Sinta",
    "Linsan",
    "Bantignel",
    "Tougué",
    "Mafara",
    "Banko",
    "Baro",
    "Doko",
    "Komodou",
    "Bossou",
    "Gouécké",
    "Lola",
    "Yomou",
]
ENUMERATORS = [
    "Agent 01 - Bah",
    "Agent 02 - Camara",
    "Agent 03 - Kaba",
    "Agent 04 - Sylla",
    "Agent 05 - Soumah",
    "Agent 06 - Barry",
    "Agent 07 - Fofana",
    "Agent 08 - Kanté",
]


def _uuid(rng: random.Random) -> str:
    h = f"{rng.getrandbits(128):032x}"
    return f"{h[:8]}-{h[8:12]}-4{h[13:16]}-a{h[17:20]}-{h[20:32]}"


def _fr_decimal(x: float, digits: int = 6) -> str:
    return f"{x:.{digits}f}".replace(".", ",")


def generate_suivi(seed: int = DEFAULT_SEED, n: int = 2000) -> Dataset:
    rng = random.Random(seed + 13)
    columns = [
        "_uuid",
        "today",
        "enqueteur",
        "region",
        "prefecture",
        "village",
        "nom_beneficiaire",
        "sexe_repondant",
        "age_repondant",
        "statut_matrimonial",
        "enceinte",
        "taille_menage",
        "nb_enfants_moins_5",
        "revenu_mensuel_gnf",
        "acces_eau_potable",
        "source_eau",
        "_gps_latitude",
        "_gps_longitude",
        "autre_precision",
        "_notes",
        "_submission_time",
    ]
    col = {name: j for j, name in enumerate(columns)}
    ds = Dataset("suivi", "ONG Démo Santé — enquête ménages", columns, [])
    for _ in range(n):
        region = _weighted_region(rng)
        first, last, sex = _person(rng)
        age = rng.randint(18, 80)
        day = date(2026, 3, 1) + timedelta(days=rng.randrange(31))
        pregnant = None
        if sex == "F" and age <= 49:
            pregnant = "Oui" if rng.random() < 0.12 else "Non"
        sub = datetime(
            day.year, day.month, day.day, rng.randint(8, 18), rng.randrange(60), rng.randrange(60)
        )
        status = rng.choice(["Marié(e)", "Marié(e)", "Célibataire", "Veuf(ve)", "Divorcé(e)"])
        ds.rows.append(
            [
                _uuid(rng),
                day.isoformat(),
                rng.choice(ENUMERATORS),
                region,
                rng.choice(REGIONS[region]),
                rng.choice(VILLAGES),
                f"{first} {last}",
                "Homme" if sex == "M" else "Femme",
                str(age),
                status,
                pregnant,
                str(rng.randint(1, 15)),
                str(rng.randint(0, 6)),
                str(rng.randint(2, 60) * 50_000),
                rng.choice(["Oui", "Non"]),
                rng.choice(["Forage", "Puits", "Rivière", "Robinet"]),
                _fr_decimal(rng.uniform(7.6, 12.4)),
                _fr_decimal(rng.uniform(-14.8, -8.2)),
                None,
                None,
                sub.strftime("%Y-%m-%dT%H:%M:%S"),
            ]
        )
    order = list(range(n))
    rng.shuffle(order)
    # MAN-03 : 99 = non-réponse
    age99 = order[:60]
    for r in age99:
        ds.rows[r][col["age_repondant"]] = "99"
    ds.add("MAN-03", "age_repondant", age99, "Âge 99 utilisé comme code de non-réponse")
    kids99 = order[60:100]
    for r in kids99:
        ds.rows[r][col["nb_enfants_moins_5"]] = "99"
    ds.add("MAN-03", "nb_enfants_moins_5", kids99, "99 utilisé comme code de non-réponse")
    # MAN-02 : « NA »
    na_rows = order[100:200]
    for r in na_rows:
        ds.rows[r][col["revenu_mensuel_gnf"]] = "NA"
    ds.add("MAN-02", "revenu_mensuel_gnf", na_rows, "« NA » saisi à la place d'une cellule vide")
    # LOG-03 : hommes déclarés enceintes
    men = [r for r in order[200:] if ds.rows[r][col["sexe_repondant"]] == "Homme"]
    log03 = men[:12]
    for r in log03:
        ds.rows[r][col["enceinte"]] = "Oui"
    ds.add("LOG-03", "enceinte", log03, "Répondants hommes déclarés enceintes")
    # FMT-05 : GPS inversés
    used = set(log03)
    gps = [r for r in order[200:] if r not in used][:20]
    for r in gps:
        lat, lon = ds.rows[r][col["_gps_latitude"]], ds.rows[r][col["_gps_longitude"]]
        ds.rows[r][col["_gps_latitude"]], ds.rows[r][col["_gps_longitude"]] = lon, lat
    ds.add("FMT-05", "_gps_latitude", gps, "Latitude et longitude inversées")
    # STR-05 : colonnes vides ; PER-01 : noms des bénéficiaires
    ds.add("STR-05", "autre_precision", [], "Colonne entièrement vide")
    ds.add("STR-05", "_notes", [], "Colonne entièrement vide")
    ds.add("PER-01", "nom_beneficiaire", [], "Noms des bénéficiaires (données personnelles)")
    return ds


# ---------------------------------------------------------------------------
# 4. Stocks
# ---------------------------------------------------------------------------

ARTICLES = [
    "Riz brisé",
    "Riz parfumé",
    "Sucre en poudre",
    "Farine de blé",
    "Huile de palme",
    "Sel iodé",
    "Maïs grain",
    "Arachide décortiquée",
    "Haricot rouge",
    "Oignon",
    "Pomme de terre",
    "Lait en poudre",
    "Café robusta",
    "Cacao fèves",
    "Engrais NPK",
    "Urée",
    "Ciment gris",
    "Chaux",
    "Sable lavé",
    "Gravier",
]
STORES = ["Entrepôt Conakry Port", "Dépôt Kindia", "Dépôt Kankan", "Dépôt Labé"]


def generate_stocks(seed: int = DEFAULT_SEED, n: int = 1200) -> tuple[Dataset, Dataset]:
    rng = random.Random(seed + 21)
    ref = Dataset(
        "articles_reference",
        "Référentiel des articles",
        ["Code article", "Désignation", "Unité", "Prix unitaire (GNF)"],
        [],
    )
    articles = []
    for i in range(60):
        name = f"{ARTICLES[i % len(ARTICLES)]} lot {i // len(ARTICLES) + 1}"
        code = f"ART-{i + 1:03d}"
        articles.append((code, name))
        ref.rows.append([code, name, "kg", rng.randint(2, 90) * 1_000])
    columns = ["Date", "Code article", "Désignation", "Magasin", "Type de mouvement", "Quantité"]
    col = {name: j for j, name in enumerate(columns)}
    ds = Dataset("stocks", "Mouvements de stock", columns, [])
    for _ in range(n):
        code, name = rng.choice(articles)
        d = date(2026, 1, 1) + timedelta(days=rng.randrange(150))
        ds.rows.append(
            [
                d.isoformat(),
                code,
                name,
                rng.choice(STORES),
                rng.choice(["Entrée", "Sortie"]),
                f"{rng.randint(1, 80) * 25} kg",
            ]
        )
    order = list(range(n))
    rng.shuffle(order)
    grams = order[:60]
    for r in grams:
        ds.rows[r][col["Quantité"]] = f"{rng.randint(1, 19) * 50} g"
    tons = order[60:90]
    for r in tons:
        ds.rows[r][col["Quantité"]] = f"{rng.randint(11, 40) / 10:.1f} t"
    ds.add(
        "UNI-01",
        "Quantité",
        grams + tons,
        "Quantités en grammes et en tonnes au lieu de kilogrammes",
    )
    orphans = order[90:115]
    for k, r in enumerate(orphans):
        ds.rows[r][col["Code article"]] = f"ART-{900 + k % 7:03d}"
    ds.add("REL-01", "Code article", orphans, "Codes articles absents de la table de référence")
    return ds, ref


# ---------------------------------------------------------------------------
# Écriture des fichiers
# ---------------------------------------------------------------------------


def _write_xlsx(path: Path, sheets: list[Dataset]) -> None:
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell

    wb = Workbook(write_only=True)
    for ds in sheets:
        ws = wb.create_sheet(
            title=ds.title.split("—")[-1].strip()[:31]
            if ds.key == "rh"
            else (
                "Ventes" if ds.key == "ventes" else "Objectifs" if ds.key == "objectifs" else ds.key
            )
        )
        ws.append(ds.columns)
        for r, row in enumerate(ds.rows):
            cells = []
            for j, value in enumerate(row):
                cell = WriteOnlyCell(ws, value=value)
                if isinstance(value, datetime):
                    cell.number_format = "DD/MM/YYYY"
                fmt = ds.cell_formats.get((r, j))
                if fmt:
                    cell.number_format = fmt
                cells.append(cell)
            ws.append(cells)
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)


def _write_csv(path: Path, ds: Dataset, encoding: str, delimiter: str) -> None:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, delimiter=delimiter, lineterminator="\r\n")
    writer.writerow(ds.columns)
    for row in ds.rows:
        writer.writerow(["" if v is None else v for v in row])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(buffer.getvalue().encode(encoding))


def _write_manifest(path: Path, manifest: dict[str, Any]) -> None:
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


FILES = {
    "ventes": "ventes_distribution_demo.xlsx",
    "rh": "rh_entreprise_demo.xlsx",
    "suivi": "suivi_ong_demo_sante.csv",
    "stocks": "stocks_mouvements.csv",
    "articles_reference": "stocks_articles_reference.csv",
    "ventes_clean": "ventes_distribution_demo_fevrier_propre.xlsx",
}


def write_clean_ventes(out_dir: str | Path, seed: int = DEFAULT_SEED, month: int = 2) -> Path:
    """Variante « propre » des ventes (même structure, mois suivant) pour rejouer une recette."""
    out = Path(out_dir)
    clean = generate_ventes(seed, month=month, clean=True)
    path = out / FILES["ventes_clean"]
    _write_xlsx(path, [clean, generate_objectifs(seed)])
    return path


def generate_all(out_dir: str | Path, seed: int = DEFAULT_SEED) -> dict[str, Path]:
    """Écrit les 4 jeux, la table de référence, la variante propre et les manifestes."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    ventes = generate_ventes(seed)
    paths["ventes"] = out / FILES["ventes"]
    _write_xlsx(paths["ventes"], [ventes, generate_objectifs(seed)])
    _write_manifest(out / "ventes_manifest.json", ventes.manifest(FILES["ventes"], sheet="Ventes"))
    rh = generate_rh(seed)
    paths["rh"] = out / FILES["rh"]
    _write_xlsx(paths["rh"], [rh])
    _write_manifest(out / "rh_manifest.json", rh.manifest(FILES["rh"], sheet="personnel"))
    suivi = generate_suivi(seed)
    paths["suivi"] = out / FILES["suivi"]
    _write_csv(paths["suivi"], suivi, "cp1252", ";")
    _write_manifest(
        out / "suivi_manifest.json",
        suivi.manifest(FILES["suivi"], encoding="windows-1252", delimiter=";"),
    )
    stocks, ref = generate_stocks(seed)
    paths["stocks"] = out / FILES["stocks"]
    paths["articles_reference"] = out / FILES["articles_reference"]
    _write_csv(paths["stocks"], stocks, "utf-8", ",")
    _write_csv(paths["articles_reference"], ref, "utf-8", ",")
    _write_manifest(
        out / "stocks_manifest.json",
        stocks.manifest(
            FILES["stocks"], related_tables={"articles_reference": FILES["articles_reference"]}
        ),
    )
    paths["ventes_clean"] = write_clean_ventes(out, seed)
    (out / ".gitignore").write_text("*\n", encoding="utf-8")
    return paths


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Génère les jeux de démonstration fictifs de YomiReport."
    )
    parser.add_argument(
        "--out", default=str(Path(__file__).parent / "output"), help="Dossier de sortie"
    )
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help="Graine aléatoire")
    args = parser.parse_args(argv)
    paths = generate_all(args.out, args.seed)
    for key, path in paths.items():
        print(f"{key:20s} -> {path}")


if __name__ == "__main__":
    main()
