"""Rôles sémantiques des colonnes (section 5.4) et domaine du jeu de données.

Heuristiques simples, explicables : nom de colonne (français / anglais, sans
accents) puis contenu. L'utilisateur confirme ou corrige ensuite.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import TYPE_CHECKING

import numpy as np
import pandas as pd

from app.profiling.column import ColumnData
from app.profiling.values import normalize_name

if TYPE_CHECKING:
    from app.profiling.profile import ColumnProfile

ROLES: tuple[str, ...] = (
    "identifiant",
    "date",
    "montant",
    "quantite",
    "prix_unitaire",
    "pourcentage",
    "categorie",
    "region",
    "ville",
    "pays",
    "sexe",
    "age",
    "date_naissance",
    "telephone",
    "email",
    "nom_personne",
    "produit",
    "client",
    "fournisseur",
    "employe",
    "departement",
    "poste",
    "salaire",
    "date_embauche",
    "date_sortie",
    "statut",
    "cible",
    "realise",
    "latitude",
    "longitude",
    "texte_libre",
    "autre",
)

DOMAINS: tuple[str, ...] = (
    "ventes",
    "rh",
    "finance",
    "stocks",
    "clients",
    "suivi_evaluation",
    "sante",
    "education",
    "production",
    "autre",
)

_EMAIL_CONTENT = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
_PHONE_CONTENT = re.compile(r"^\+?[\d\s().\-]{8,20}$")
_SEX_VALUES = {
    "m",
    "f",
    "h",
    "homme",
    "femme",
    "masculin",
    "feminin",
    "male",
    "female",
    "garcon",
    "fille",
    "hommes",
    "femmes",
}


def _w(pattern: str) -> re.Pattern[str]:
    """Expression sur les mots du nom normalisé."""
    return re.compile(r"(?:^|\s)(?:" + pattern + r")(?:\s|$)")


def _is_dateish(c: ColumnData) -> bool:
    if c.present_count == 0:
        return True
    if c.date_share >= 0.5:
        return True
    serial = c.u_number_values
    ok = ~np.isnan(serial) & (serial >= 10000) & (serial <= 80000)
    return float(c.counts[ok].sum()) / c.present_count >= 0.5


def _numeric(c: ColumnData, min_share: float = 0.6) -> bool:
    return c.present_count == 0 or c.numeric_share >= min_share


def _uniqueness(c: ColumnData) -> float:
    return c.distinct_count / c.present_count if c.present_count else 0.0


def _content_share(c: ColumnData, predicate: Callable[[str], bool]) -> float:
    if not c.present_count:
        return 0.0
    total = 0
    for u, ok, cnt in zip(c.stripped, c.u_valid, c.counts, strict=True):
        if ok and predicate(u):
            total += int(cnt)
    return total / c.present_count


def _age_like(c: ColumnData) -> bool:
    vals = c.u_number_values[~np.isnan(c.u_number_values)]
    return c.numeric_share >= 0.6 and len(vals) > 0 and float(np.nanmedian(vals)) < 130


# (rôle, motif du nom, condition sur le contenu)
_NAME_RULES: list[tuple[str, re.Pattern[str], Callable[[ColumnData], bool]]] = [
    ("email", _w(r"e ?mail|courriel|mail|adresse mail|adresse electronique"), lambda c: True),
    (
        "telephone",
        _w(r"tel|telephone|phone|portable|mobile|gsm|cellulaire|numero de telephone|contact tel"),
        lambda c: True,
    ),
    (
        "date_naissance",
        _w(r"naissance|birth|dob|date de naissance|ne le|ne e le|date nais"),
        _is_dateish,
    ),
    (
        "date_embauche",
        _w(r"embauche|recrutement|hire|hiring|entree en service|date d entree|date entree"),
        _is_dateish,
    ),
    (
        "date_sortie",
        _w(r"sortie|depart|fin de contrat|termination|date de fin de contrat|licenciement"),
        _is_dateish,
    ),
    ("latitude", _w(r"lat|latitude|gps latitude"), lambda c: _numeric(c)),
    ("longitude", _w(r"lon|lng|long|longitude|gps longitude"), lambda c: _numeric(c)),
    ("age", _w(r"age|ages|age du repondant|age repondant|age chef"), _age_like),
    ("sexe", _w(r"sexe|genre|gender|sex"), lambda c: True),
    ("pourcentage", _w(r"pourcentage|percent|pct|taux|ratio|%|part"), lambda c: _numeric(c)),
    (
        "salaire",
        _w(
            r"salaire|salaires|salary|remuneration|paie|salaire brut|salaire net|traitement mensuel"
        ),
        lambda c: _numeric(c),
    ),
    (
        "prix_unitaire",
        _w(r"prix unitaire|pu|unit price|prix|price|tarif|cout unitaire"),
        lambda c: _numeric(c),
    ),
    (
        "quantite",
        _w(r"quantite|qte|qty|quantity|quantites|nombre|nb|nbre|volume|effectif|poids"),
        lambda c: _numeric(c, 0.5),
    ),
    (
        "cible",
        _w(r"cible|objectif|objectifs|target|prevu|prevision|previsions"),
        lambda c: _numeric(c),
    ),
    ("realise", _w(r"realise|realisation|actual|atteint|reel|realises"), lambda c: _numeric(c)),
    (
        "montant",
        _w(
            r"montant|amount|total|chiffre d affaires|ca|valeur|cout|depense|depenses|recette|"
            r"recettes|budget|ttc|ht|revenu|revenus|solde|debit|credit|vente|ventes"
        ),
        lambda c: _numeric(c, 0.5),
    ),
    (
        "identifiant",
        _w(
            r"id|identifiant|matricule|uuid|n|no|num|numero|ref|reference|code|cle|key|"
            r"facture|n facture|no facture|instance id"
        ),
        lambda c: _uniqueness(c) >= 0.9 and c.present_count >= 2,
    ),
    (
        "produit",
        _w(r"produit|produits|article|articles|item|product|sku|designation|libelle article"),
        lambda c: True,
    ),
    ("client", _w(r"client|clients|customer|acheteur|beneficiaire client"), lambda c: True),
    ("fournisseur", _w(r"fournisseur|fournisseurs|supplier|prestataire"), lambda c: True),
    (
        "employe",
        _w(
            r"employe|employes|vendeur|vendeurs|agent|commercial|salarie|personnel|enqueteur|"
            r"enqueteurs|collaborateur"
        ),
        lambda c: True,
    ),
    (
        "departement",
        _w(r"departement|service|direction|dept|division|unite organisationnelle"),
        lambda c: True,
    ),
    ("poste", _w(r"poste|fonction|job|titre|grade|emploi|position"), lambda c: True),
    ("region", _w(r"region|regions|province|prefecture|zone|district|wilaya"), lambda c: True),
    (
        "ville",
        _w(r"ville|city|commune|localite|village|quartier|town|sous prefecture"),
        lambda c: True,
    ),
    ("pays", _w(r"pays|country|nationalite|nation"), lambda c: True),
    ("statut", _w(r"statut|status|etat|situation|state"), lambda c: True),
    (
        "nom_personne",
        _w(
            r"nom|prenom|prenoms|name|first name|last name|nom complet|full name|"
            r"beneficiaire|chef de menage|responsable|repondant|patient|eleve"
        ),
        lambda c: c.numeric_share < 0.5,
    ),
    (
        "date",
        _w(r"date|jour|day|periode|datetime|horodatage|timestamp|today|start|end|debut|fin"),
        _is_dateish,
    ),
    (
        "texte_libre",
        _w(
            r"commentaire|commentaires|observation|observations|remarque|remarques|note|"
            r"notes|description|details|precision|precisions|adresse|motif|libre"
        ),
        lambda c: True,
    ),
    (
        "categorie",
        _w(
            r"categorie|categories|type|famille|classe|groupe|segment|category|mode|canal|"
            r"source|niveau"
        ),
        lambda c: True,
    ),
]


def _content_role(c: ColumnData) -> str:
    if c.present_count == 0:
        return "autre"
    if _content_share(c, lambda u: bool(_EMAIL_CONTENT.match(u))) >= 0.6:
        return "email"
    if c.date_share >= 0.8:
        return "date"
    if _content_share(c, lambda u: u.lower() in _SEX_VALUES) >= 0.9 and c.distinct_count <= 8:
        return "sexe"
    phone_share = _content_share(
        c, lambda u: bool(_PHONE_CONTENT.match(u)) and sum(ch.isdigit() for ch in u) >= 8
    )
    if phone_share >= 0.6 and c.numeric_share < 1.0:
        return "telephone"
    if c.numeric_share >= 0.8:
        return "autre"
    if c.mean_length >= 40 and _uniqueness(c) >= 0.5:
        return "texte_libre"
    if _uniqueness(c) >= 0.98 and c.present_count >= 20 and c.mean_length <= 40:
        return "identifiant"
    if c.distinct_count <= 50 and _uniqueness(c) <= 0.5:
        return "categorie"
    return "autre"


def guess_role(c: ColumnData) -> str:
    name = normalize_name(c.name)
    for role, pattern, condition in _NAME_RULES:
        if pattern.search(name) and condition(c):
            return role
    return _content_role(c)


def guess_roles(df: pd.DataFrame, profiles: list[ColumnProfile] | None = None) -> dict[str, str]:
    """Propose un rôle sémantique pour chaque colonne (clés françaises de la section 5.4)."""
    del (
        profiles
    )  # les profils ne sont pas nécessaires : l'analyse est refaite à partir des colonnes
    return {
        str(name): guess_role(ColumnData.from_series(df[name], i))
        for i, name in enumerate(df.columns)
    }


def guess_roles_from_columns(columns: list[ColumnData]) -> dict[str, str]:
    return {c.name: guess_role(c) for c in columns}


_DOMAIN_KEYWORDS: dict[str, dict[str, float]] = {
    "ventes": {
        "vente": 3,
        "ventes": 3,
        "facture": 3,
        "client": 1.5,
        "produit": 1.5,
        "vendeur": 2,
        "chiffre": 2,
        "remise": 2,
        "commande": 2,
        "prix": 1.5,
        "montant": 1,
        "paiement": 1,
    },
    "rh": {
        "employe": 3,
        "matricule": 3,
        "salaire": 3,
        "embauche": 3,
        "poste": 2,
        "departement": 2,
        "contrat": 2,
        "conge": 2,
        "anciennete": 2,
        "sortie": 0.5,
    },
    "finance": {
        "budget": 3,
        "depense": 3,
        "depenses": 3,
        "recette": 2,
        "compte": 2,
        "debit": 3,
        "credit": 3,
        "solde": 3,
        "bilan": 3,
        "tresorerie": 3,
        "ecriture": 2,
        "journal": 1,
    },
    "stocks": {
        "stock": 3,
        "stocks": 3,
        "article": 2,
        "mouvement": 3,
        "magasin": 2,
        "entrepot": 3,
        "inventaire": 3,
        "unite": 1.5,
        "reapprovisionnement": 3,
        "designation": 1,
    },
    "clients": {
        "client": 2,
        "clients": 2,
        "segment": 2,
        "fidelite": 3,
        "abonnement": 2,
        "satisfaction": 2,
        "prospect": 3,
    },
    "suivi_evaluation": {
        "menage": 3,
        "menages": 3,
        "beneficiaire": 3,
        "enquete": 3,
        "enqueteur": 3,
        "indicateur": 2,
        "activite": 1.5,
        "projet": 1.5,
        "uuid": 2,
        "submission": 3,
        "gps": 2,
        "village": 1.5,
        "repondant": 3,
        "cible": 1,
        "realise": 1,
    },
    "sante": {
        "patient": 3,
        "consultation": 3,
        "vaccin": 3,
        "vaccination": 3,
        "diagnostic": 3,
        "maladie": 3,
        "enceinte": 2,
        "grossesse": 2,
        "paludisme": 3,
        "vih": 3,
        "poids": 1,
        "taille": 0.5,
        "sante": 2,
        "centre de sante": 2,
    },
    "education": {
        "eleve": 3,
        "eleves": 3,
        "ecole": 3,
        "classe": 2,
        "enseignant": 3,
        "examen": 3,
        "inscription": 2,
        "note": 1,
        "moyenne": 1.5,
        "scolaire": 3,
    },
    "production": {
        "production": 3,
        "rendement": 3,
        "machine": 3,
        "lot": 2,
        "recolte": 3,
        "rebut": 3,
        "atelier": 3,
        "heures": 1,
        "usine": 3,
        "ligne": 0.5,
    },
}

_ROLE_DOMAIN_HINTS: dict[str, dict[str, float]] = {
    "salaire": {"rh": 3},
    "date_embauche": {"rh": 3},
    "date_sortie": {"rh": 2},
    "poste": {"rh": 1},
    "departement": {"rh": 1},
    "employe": {"rh": 0.5, "ventes": 0.5},
    "prix_unitaire": {"ventes": 1.5, "stocks": 0.5},
    "client": {"ventes": 1.5, "clients": 1},
    "produit": {"ventes": 1, "stocks": 1},
    "montant": {"ventes": 0.5, "finance": 0.5},
    "latitude": {"suivi_evaluation": 1.5},
    "longitude": {"suivi_evaluation": 1.5},
    "cible": {"suivi_evaluation": 1},
    "realise": {"suivi_evaluation": 1},
}


def guess_domain(columns: list[str], roles: dict[str, str] | None = None) -> str:
    """Propose le domaine du jeu de données à partir des noms de colonnes et des rôles."""
    scores: dict[str, float] = dict.fromkeys(DOMAINS, 0.0)
    for col in columns:
        name = " " + normalize_name(col) + " "
        for domain, keywords in _DOMAIN_KEYWORDS.items():
            for kw, weight in keywords.items():
                if f" {kw} " in name:
                    scores[domain] += weight
    for role in (roles or {}).values():
        for domain, weight in _ROLE_DOMAIN_HINTS.get(role, {}).items():
            scores[domain] += weight
    best = max(scores, key=lambda d: scores[d])
    return best if scores[best] >= 3 else "autre"
