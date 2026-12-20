"""Bibliothèques d'indicateurs par domaine (section 7.2).

Chaque indicateur déclare les colonnes dont il a besoin, par rôle sémantique
(``app/profiling/roles.py``) et éventuellement par motif de nom normalisé
(« categorie~type|nature » = une colonne de rôle catégorie dont le nom contient
« type » ou « nature »). Il n'est proposé que si ces colonnes existent.
Les plans utilisent « @clé » pour désigner la colonne trouvée.
"""

from __future__ import annotations

from typing import Any

from app.indicators.models import IndicatorTemplate

AGE_BINS = [25, 35, 45, 55]
YOUTH_BINS = [5, 15, 25, 50]
SENIORITY_BINS = [1, 3, 5, 10]

RECETTE = ["recette", "entree", "encaissement", "credit", "produit", "vente"]
DEPENSE = ["depense", "sortie", "decaissement", "debit", "charge", "achat"]


def m(id: str, agg: str, column: str | None = None, **kw: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"id": id, "agg": agg}
    if column:
        out["column"] = column
    out.update(kw)
    return out


def f(column: str, op: str, value: Any = None) -> dict[str, Any]:
    out: dict[str, Any] = {"column": column, "op": op}
    if value is not None:
        out["value"] = value
    return out


def by(column: str, **kw: Any) -> dict[str, Any]:
    return {"column": column, **kw}


def plan(*measures: dict[str, Any], **kw: Any) -> dict[str, Any]:
    return {"measures": list(measures), **kw}


def top(
    column: str, measure: dict[str, Any], n: int = 10, chart: str = "horizontal_bar"
) -> dict[str, Any]:
    return plan(
        measure,
        dimensions=[by(column)],
        sort=[{"by": measure["id"], "direction": "desc"}],
        limit=n,
        chart=chart,
    )


def monthly(date: str, *measures: dict[str, Any], chart: str = "line") -> dict[str, Any]:
    return plan(*measures, dimensions=[by(date, bucket="month")], chart=chart)


def growth(date: str, measure: dict[str, Any]) -> dict[str, Any]:
    return plan(
        measure,
        period={"column": date, "relative": "this_month"},
        comparison={"type": "previous_period"},
        chart="kpi",
    )


def T(
    domain: str,
    theme: str,
    key: str,
    name: str,
    description: str,
    bindings: dict[str, str],
    plan_: dict[str, Any],
    fmt: str = "nombre",
    unit: str | None = None,
    direction: str = "higher_is_better",
) -> IndicatorTemplate:
    return IndicatorTemplate(
        key=f"{domain}.{key}",
        name=name,
        description=description,
        domain=domain,
        theme=theme,
        bindings=bindings,
        plan=plan_,
        format=fmt,  # type: ignore[arg-type]
        unit=unit,
        direction=direction,  # type: ignore[arg-type]
    )


# --------------------------------------------------------------------------- ventes

V = "ventes"
VENTES = [
    T(
        V,
        "Chiffres clés",
        "ca",
        "Chiffre d'affaires",
        "Somme des montants de vente.",
        {"montant": "montant"},
        plan(m("ca", "sum", "@montant"), chart="kpi"),
        "monnaie",
    ),
    T(
        V,
        "Chiffres clés",
        "nb_ventes",
        "Nombre de ventes",
        "Nombre de factures ou de lignes de vente distinctes.",
        {"id": "identifiant"},
        plan(m("n", "count_distinct", "@id"), chart="kpi"),
    ),
    T(
        V,
        "Chiffres clés",
        "panier_moyen",
        "Panier moyen",
        "Chiffre d'affaires divisé par le nombre de ventes.",
        {"montant": "montant", "id": "identifiant"},
        plan(
            m("ca", "sum", "@montant", hidden=True),
            m("n", "count_distinct", "@id", hidden=True),
            m("panier", "ratio", of=["ca", "n"]),
            chart="kpi",
        ),
        "monnaie",
    ),
    T(
        V,
        "Chiffres clés",
        "quantites",
        "Quantités vendues",
        "Somme des quantités vendues.",
        {"qte": "quantite"},
        plan(m("q", "sum", "@qte"), chart="kpi"),
    ),
    T(
        V,
        "Chiffres clés",
        "clients_actifs",
        "Clients actifs",
        "Nombre de clients différents ayant acheté.",
        {"client": "client"},
        plan(m("n", "count_distinct", "@client"), chart="kpi"),
    ),
    T(
        V,
        "Répartitions",
        "ca_produit",
        "Chiffre d'affaires par produit",
        "Classement des produits par chiffre d'affaires.",
        {"montant": "montant", "produit": "produit"},
        top("@produit", m("ca", "sum", "@montant"), 15),
        "monnaie",
    ),
    T(
        V,
        "Répartitions",
        "ca_client",
        "Chiffre d'affaires par client",
        "Classement des clients par chiffre d'affaires.",
        {"montant": "montant", "client": "client"},
        top("@client", m("ca", "sum", "@montant"), 15),
        "monnaie",
    ),
    T(
        V,
        "Répartitions",
        "ca_region",
        "Chiffre d'affaires par région",
        "Répartition géographique du chiffre d'affaires.",
        {"montant": "montant", "region": "region"},
        plan(m("ca", "sum", "@montant"), dimensions=[by("@region")], chart="map"),
        "monnaie",
    ),
    T(
        V,
        "Répartitions",
        "ca_vendeur",
        "Chiffre d'affaires par vendeur",
        "Performance commerciale de chaque vendeur.",
        {"montant": "montant", "vendeur": "employe"},
        top("@vendeur", m("ca", "sum", "@montant"), 20),
        "monnaie",
    ),
    T(
        V,
        "Classements",
        "top_produits",
        "Top 10 des produits",
        "Les 10 produits qui rapportent le plus.",
        {"montant": "montant", "produit": "produit"},
        top("@produit", m("ca", "sum", "@montant"), 10),
        "monnaie",
    ),
    T(
        V,
        "Classements",
        "top_clients",
        "Top 10 des clients",
        "Les 10 clients qui achètent le plus.",
        {"montant": "montant", "client": "client"},
        top("@client", m("ca", "sum", "@montant"), 10),
        "monnaie",
    ),
    T(
        V,
        "Évolution",
        "ca_mensuel",
        "Évolution mensuelle du chiffre d'affaires",
        "Chiffre d'affaires mois par mois.",
        {"montant": "montant", "date": "date"},
        monthly("@date", m("ca", "sum", "@montant"), chart="area"),
        "monnaie",
    ),
    T(
        V,
        "Évolution",
        "croissance",
        "Croissance mensuelle du chiffre d'affaires",
        "Chiffre d'affaires du dernier mois comparé au mois précédent.",
        {"montant": "montant", "date": "date"},
        growth("@date", m("ca", "sum", "@montant")),
        "monnaie",
    ),
    T(
        V,
        "Répartitions",
        "part_categorie",
        "Part de chaque catégorie",
        "Poids de chaque catégorie dans le chiffre d'affaires.",
        {"montant": "montant", "categorie": "categorie~categorie|famille|gamme|rayon|type"},
        plan(
            m("part", "percent_of_total", "@montant"), dimensions=[by("@categorie")], chart="donut"
        ),
        "pourcentage",
    ),
    T(
        V,
        "Objectifs",
        "realisation_objectifs",
        "Taux de réalisation des objectifs",
        "Réalisé divisé par l'objectif.",
        {"realise": "realise,montant", "cible": "cible"},
        plan(
            m("r", "sum", "@realise", hidden=True),
            m("c", "sum", "@cible", hidden=True),
            m("taux", "ratio", of=["r", "c"]),
            chart="gauge",
        ),
        "pourcentage",
    ),
]

# --------------------------------------------------------------------------- RH

R = "rh"
RH = [
    T(
        R,
        "Effectifs",
        "effectif_total",
        "Effectif total",
        "Nombre de personnes enregistrées.",
        {"id": "identifiant,employe,nom_personne"},
        plan(m("n", "count_distinct", "@id"), chart="kpi"),
    ),
    T(
        R,
        "Effectifs",
        "effectif_actif",
        "Effectif actif",
        "Personnes sans date de sortie.",
        {"sortie": "date_sortie"},
        plan(m("n", "count", where=[f("@sortie", "is_empty")]), chart="kpi"),
    ),
    T(
        R,
        "Effectifs",
        "effectif_departement",
        "Effectif par département",
        "Répartition des effectifs par département.",
        {"dep": "departement"},
        plan(m("n", "count"), dimensions=[by("@dep")], chart="horizontal_bar"),
    ),
    T(
        R,
        "Effectifs",
        "effectif_poste",
        "Effectif par poste",
        "Répartition des effectifs par poste.",
        {"poste": "poste"},
        top("@poste", m("n", "count"), 20),
    ),
    T(
        R,
        "Effectifs",
        "effectif_sexe",
        "Effectif par sexe",
        "Répartition femmes / hommes.",
        {"sexe": "sexe"},
        plan(m("part", "percent_of_total"), dimensions=[by("@sexe")], chart="donut"),
        "pourcentage",
    ),
    T(
        R,
        "Effectifs",
        "part_femmes",
        "Part des femmes",
        "Proportion de femmes dans l'effectif.",
        {"sexe": "sexe"},
        plan(m("part", "share", where=[f("@sexe", "female")]), chart="kpi"),
        "pourcentage",
    ),
    T(
        R,
        "Effectifs",
        "pyramide_ages",
        "Effectif par tranche d'âge et sexe",
        "Pyramide des âges simplifiée.",
        {"age": "age", "sexe": "sexe"},
        plan(
            m("n", "count"),
            dimensions=[by("@age", bins=AGE_BINS), by("@sexe")],
            chart="stacked_bar",
        ),
    ),
    T(
        R,
        "Effectifs",
        "tranches_age",
        "Effectif par tranche d'âge",
        "Âge calculé à partir de la date de naissance.",
        {"naissance": "date_naissance"},
        plan(
            m("n", "count"),
            dimensions=[
                by("@naissance", bins=AGE_BINS, transform="years_since", label="Tranche d'âge")
            ],
            chart="bar",
        ),
    ),
    T(
        R,
        "Ancienneté",
        "anciennete_moyenne",
        "Ancienneté moyenne",
        "Années écoulées depuis l'embauche, en moyenne.",
        {"embauche": "date_embauche"},
        plan(m("anc", "mean", "@embauche", transform="years_since"), chart="kpi"),
        unit="ans",
    ),
    T(
        R,
        "Ancienneté",
        "anciennete_tranches",
        "Effectif par ancienneté",
        "Répartition par tranche d'ancienneté.",
        {"embauche": "date_embauche"},
        plan(
            m("n", "count"),
            dimensions=[
                by(
                    "@embauche",
                    bins=SENIORITY_BINS,
                    transform="years_since",
                    label="Ancienneté (années)",
                )
            ],
            chart="bar",
        ),
    ),
    T(
        R,
        "Mouvements",
        "embauches",
        "Embauches par année",
        "Nombre d'embauches par année.",
        {"embauche": "date_embauche"},
        plan(m("n", "count"), dimensions=[by("@embauche", bucket="year")], chart="bar"),
    ),
    T(
        R,
        "Mouvements",
        "departs",
        "Départs par année",
        "Nombre de départs par année.",
        {"sortie": "date_sortie"},
        plan(
            m("n", "count"),
            dimensions=[by("@sortie", bucket="year")],
            filters=[f("@sortie", "not_empty")],
            chart="bar",
        ),
        direction="lower_is_better",
    ),
    T(
        R,
        "Mouvements",
        "taux_rotation",
        "Taux de rotation",
        "Part des personnes sorties dans l'effectif enregistré.",
        {"sortie": "date_sortie"},
        plan(m("t", "share", where=[f("@sortie", "not_empty")]), chart="kpi"),
        "pourcentage",
        direction="lower_is_better",
    ),
    T(
        R,
        "Rémunération",
        "masse_salariale",
        "Masse salariale",
        "Somme des salaires.",
        {"salaire": "salaire"},
        plan(m("s", "sum", "@salaire"), chart="kpi"),
        "monnaie",
    ),
    T(
        R,
        "Rémunération",
        "salaire_moyen",
        "Salaire moyen",
        "Moyenne des salaires.",
        {"salaire": "salaire"},
        plan(m("s", "mean", "@salaire"), chart="kpi"),
        "monnaie",
    ),
    T(
        R,
        "Rémunération",
        "salaire_median",
        "Salaire médian",
        "La moitié des personnes gagne moins que ce montant.",
        {"salaire": "salaire"},
        plan(m("s", "median", "@salaire"), chart="kpi"),
        "monnaie",
    ),
    T(
        R,
        "Rémunération",
        "salaire_departement",
        "Salaire moyen par département",
        "Comparaison des salaires moyens.",
        {"salaire": "salaire", "dep": "departement"},
        plan(m("s", "mean", "@salaire"), dimensions=[by("@dep")], chart="horizontal_bar"),
        "monnaie",
    ),
    T(
        R,
        "Rémunération",
        "ecart_salarial",
        "Écart salarial hommes-femmes",
        "(Salaire moyen des hommes − salaire moyen des femmes) ÷ salaire moyen des hommes.",
        {"salaire": "salaire", "sexe": "sexe"},
        plan(
            m("h", "mean", "@salaire", where=[f("@sexe", "male")], hidden=True),
            m("fe", "mean", "@salaire", where=[f("@sexe", "female")], hidden=True),
            m("d", "difference", of=["h", "fe"], hidden=True),
            m("ecart", "ratio", of=["d", "h"]),
            chart="kpi",
        ),
        "pourcentage",
        direction="lower_is_better",
    ),
    T(
        R,
        "Absences",
        "absenteisme",
        "Jours d'absence moyens par personne",
        "Moyenne des jours d'absence déclarés.",
        {"absence": "*~absen"},
        plan(m("a", "mean", "@absence"), chart="kpi"),
        unit="jours",
        direction="lower_is_better",
    ),
]

# --------------------------------------------------------------------------- finance

F = "finance"
_type_fin = "categorie,statut,autre~type|nature|sens|operation|mouvement|flux"
FINANCE = [
    T(
        F,
        "Chiffres clés",
        "recettes",
        "Recettes",
        "Somme des montants identifiés comme recettes.",
        {"montant": "montant", "type": _type_fin},
        plan(m("r", "sum", "@montant", where=[f("@type", "contains", RECETTE)]), chart="kpi"),
        "monnaie",
    ),
    T(
        F,
        "Chiffres clés",
        "depenses",
        "Dépenses",
        "Somme des montants identifiés comme dépenses.",
        {"montant": "montant", "type": _type_fin},
        plan(m("d", "sum", "@montant", where=[f("@type", "contains", DEPENSE)]), chart="kpi"),
        "monnaie",
        direction="lower_is_better",
    ),
    T(
        F,
        "Chiffres clés",
        "solde",
        "Solde",
        "Recettes moins dépenses.",
        {"montant": "montant", "type": _type_fin},
        plan(
            m("r", "sum", "@montant", where=[f("@type", "contains", RECETTE)], hidden=True),
            m("d", "sum", "@montant", where=[f("@type", "contains", DEPENSE)], hidden=True),
            m("solde", "difference", of=["r", "d"]),
            chart="kpi",
        ),
        "monnaie",
    ),
    T(
        F,
        "Chiffres clés",
        "marge",
        "Marge",
        "Solde rapporté aux recettes.",
        {"montant": "montant", "type": _type_fin},
        plan(
            m("r", "sum", "@montant", where=[f("@type", "contains", RECETTE)], hidden=True),
            m("d", "sum", "@montant", where=[f("@type", "contains", DEPENSE)], hidden=True),
            m("s", "difference", of=["r", "d"], hidden=True),
            m("marge", "ratio", of=["s", "r"]),
            chart="kpi",
        ),
        "pourcentage",
    ),
    T(
        F,
        "Dépenses",
        "depenses_poste",
        "Dépenses par poste",
        "Répartition des montants par poste budgétaire.",
        {
            "montant": "montant",
            "poste": "categorie,poste~poste|rubrique|compte|ligne|categorie|nature",
        },
        top("@poste", m("d", "sum", "@montant"), 20),
        "monnaie",
    ),
    T(
        F,
        "Évolution",
        "montants_mensuels",
        "Montants par mois",
        "Évolution mensuelle des montants.",
        {"montant": "montant", "date": "date"},
        monthly("@date", m("s", "sum", "@montant"), chart="bar"),
        "monnaie",
    ),
    T(
        F,
        "Budget",
        "budget_realise",
        "Budget et réalisé",
        "Montants prévus et réalisés.",
        {"realise": "realise", "cible": "cible"},
        plan(
            m("budget", "sum", "@cible", label="Budget"),
            m("realise", "sum", "@realise", label="Réalisé"),
            chart="bar",
        ),
        "monnaie",
    ),
    T(
        F,
        "Budget",
        "execution_budgetaire",
        "Taux d'exécution budgétaire",
        "Réalisé divisé par le budget.",
        {"realise": "realise,montant", "cible": "cible"},
        plan(
            m("r", "sum", "@realise", hidden=True),
            m("c", "sum", "@cible", hidden=True),
            m("taux", "ratio", of=["r", "c"]),
            chart="gauge",
        ),
        "pourcentage",
    ),
    T(
        F,
        "Créances",
        "retards_paiement",
        "Part des paiements en retard",
        "Part des lignes au statut « retard » ou « impayé ».",
        {"statut": "statut"},
        plan(
            m(
                "t",
                "share",
                where=[f("@statut", "contains", ["retard", "impaye", "en attente", "echu"])],
            ),
            chart="kpi",
        ),
        "pourcentage",
        direction="lower_is_better",
    ),
    T(
        F,
        "Créances",
        "creances",
        "Créances en cours",
        "Montants non encore payés.",
        {"montant": "montant", "statut": "statut"},
        plan(
            m(
                "c",
                "sum",
                "@montant",
                where=[f("@statut", "contains", ["retard", "impaye", "en attente", "du", "echu"])],
            ),
            chart="kpi",
        ),
        "monnaie",
        direction="lower_is_better",
    ),
]

# --------------------------------------------------------------------------- stocks

S = "stocks"
_mvt = "categorie,statut,autre~mouvement|type|sens|operation"
_site = "categorie,ville,region~magasin|site|depot|entrepot|stock|agence|boutique"
_in = [f("@mvt", "contains", ["entree", "reception", "achat", "approvision"])]
_out = [f("@mvt", "contains", ["sortie", "vente", "livraison", "consommation"])]
STOCKS = [
    T(
        S,
        "Mouvements",
        "entrees",
        "Entrées en stock",
        "Quantités entrées.",
        {"qte": "quantite", "mvt": _mvt},
        plan(m("e", "sum", "@qte", where=_in), chart="kpi"),
    ),
    T(
        S,
        "Mouvements",
        "sorties",
        "Sorties de stock",
        "Quantités sorties.",
        {"qte": "quantite", "mvt": _mvt},
        plan(m("s", "sum", "@qte", where=_out), chart="kpi"),
    ),
    T(
        S,
        "Mouvements",
        "entrees_sorties_mois",
        "Entrées et sorties par mois",
        "Flux mensuels.",
        {"qte": "quantite", "mvt": _mvt, "date": "date"},
        monthly(
            "@date",
            m("e", "sum", "@qte", where=_in, label="Entrées"),
            m("s", "sum", "@qte", where=_out, label="Sorties"),
            chart="bar",
        ),
    ),
    T(
        S,
        "Niveaux",
        "stock_article",
        "Stock par article",
        "Entrées moins sorties pour chaque article.",
        {"qte": "quantite", "mvt": _mvt, "article": "produit"},
        plan(
            m("e", "sum", "@qte", where=_in, hidden=True),
            m("s", "sum", "@qte", where=_out, hidden=True),
            m("stock", "difference", of=["e", "s"]),
            dimensions=[by("@article")],
            sort=[{"by": "stock", "direction": "desc"}],
            chart="horizontal_bar",
        ),
    ),
    T(
        S,
        "Niveaux",
        "stock_site",
        "Stock par site",
        "Entrées moins sorties pour chaque site.",
        {"qte": "quantite", "mvt": _mvt, "site": _site},
        plan(
            m("e", "sum", "@qte", where=_in, hidden=True),
            m("s", "sum", "@qte", where=_out, hidden=True),
            m("stock", "difference", of=["e", "s"]),
            dimensions=[by("@site")],
            chart="bar",
        ),
    ),
    T(
        S,
        "Niveaux",
        "ruptures",
        "Articles en rupture",
        "Nombre d'articles dont le stock calculé est nul ou négatif.",
        {"qte": "quantite", "mvt": _mvt, "article": "produit"},
        plan(
            m("e", "sum", "@qte", where=_in, hidden=True),
            m("s", "sum", "@qte", where=_out, hidden=True),
            m("stock", "difference", of=["e", "s"]),
            dimensions=[by("@article")],
            having=[{"measure": "stock", "op": "lte", "value": 0}],
            count_groups=True,
            chart="kpi",
        ),
        direction="lower_is_better",
    ),
    T(
        S,
        "Niveaux",
        "rotation",
        "Rotation des stocks",
        "Sorties rapportées au stock net (entrées − sorties).",
        {"qte": "quantite", "mvt": _mvt},
        plan(
            m("e", "sum", "@qte", where=_in, hidden=True),
            m("s", "sum", "@qte", where=_out, hidden=True),
            m("net", "difference", of=["e", "s"], hidden=True),
            m("rot", "ratio", of=["s", "net"]),
            chart="kpi",
        ),
    ),
    T(
        S,
        "Valeur",
        "valeur_mouvements",
        "Valeur des mouvements",
        "Somme des montants des mouvements de stock.",
        {"montant": "montant"},
        plan(m("v", "sum", "@montant"), chart="kpi"),
        "monnaie",
    ),
    T(
        S,
        "Délais",
        "delai_livraison",
        "Délai moyen de livraison",
        "Moyenne des délais déclarés.",
        {"delai": "*~delai|duree"},
        plan(m("d", "mean", "@delai"), chart="kpi"),
        unit="jours",
        direction="lower_is_better",
    ),
]

# --------------------------------------------------------------------------- clients

C = "clients"
CLIENTS = [
    T(
        C,
        "Clients",
        "clients_actifs",
        "Clients actifs",
        "Nombre de clients différents.",
        {"client": "client"},
        plan(m("n", "count_distinct", "@client"), chart="kpi"),
    ),
    T(
        C,
        "Clients",
        "clients_mois",
        "Clients actifs par mois",
        "Clients différents ayant acheté chaque mois.",
        {"client": "client", "date": "date"},
        monthly("@date", m("n", "count_distinct", "@client"), chart="bar"),
    ),
    T(
        C,
        "Clients",
        "clients_recurrents",
        "Clients récurrents",
        "Clients ayant au moins deux achats.",
        {"client": "client"},
        plan(
            m("n", "count"),
            dimensions=[by("@client")],
            having=[{"measure": "n", "op": "gte", "value": 2}],
            count_groups=True,
            chart="kpi",
        ),
    ),
    T(
        C,
        "Comportement",
        "frequence_achat",
        "Fréquence d'achat",
        "Nombre moyen d'achats par client.",
        {"client": "client"},
        plan(
            m("n", "count", hidden=True),
            m("c", "count_distinct", "@client", hidden=True),
            m("freq", "ratio", of=["n", "c"]),
            chart="kpi",
        ),
        unit="achats",
    ),
    T(
        C,
        "Comportement",
        "montant_client",
        "Montant moyen par client",
        "Chiffre d'affaires divisé par le nombre de clients.",
        {"montant": "montant", "client": "client"},
        plan(
            m("ca", "sum", "@montant", hidden=True),
            m("c", "count_distinct", "@client", hidden=True),
            m("moy", "ratio", of=["ca", "c"]),
            chart="kpi",
        ),
        "monnaie",
    ),
    T(
        C,
        "Segmentation",
        "segmentation_montant",
        "Segmentation par montant (top clients)",
        "Clients classés par montant total et nombre d'achats (fréquence, montant).",
        {"montant": "montant", "client": "client"},
        plan(
            m("ca", "sum", "@montant", label="Montant"),
            m("n", "count", label="Achats"),
            dimensions=[by("@client")],
            sort=[{"by": "ca", "direction": "desc"}],
            limit=50,
            chart="table",
        ),
        "monnaie",
    ),
    T(
        C,
        "Géographie",
        "clients_region",
        "Clients par région",
        "Répartition géographique des clients.",
        {"client": "client", "region": "region,ville,pays"},
        plan(m("n", "count_distinct", "@client"), dimensions=[by("@region")], chart="map"),
    ),
]

# --------------------------------------------------------------------------- suivi-évaluation

SE = "suivi_evaluation"
_benef = "identifiant,nom_personne"
SUIVI = [
    T(
        SE,
        "Bénéficiaires",
        "beneficiaires",
        "Bénéficiaires atteints",
        "Nombre de bénéficiaires distincts.",
        {"id": _benef},
        plan(m("n", "count_distinct", "@id"), chart="kpi"),
    ),
    T(
        SE,
        "Bénéficiaires",
        "beneficiaires_sexe",
        "Bénéficiaires par sexe",
        "Désagrégation par sexe.",
        {"sexe": "sexe"},
        plan(m("n", "count"), dimensions=[by("@sexe")], chart="donut"),
    ),
    T(
        SE,
        "Bénéficiaires",
        "part_femmes",
        "Part des femmes parmi les bénéficiaires",
        "Proportion de femmes touchées.",
        {"sexe": "sexe"},
        plan(m("t", "share", where=[f("@sexe", "female")]), chart="kpi"),
        "pourcentage",
    ),
    T(
        SE,
        "Bénéficiaires",
        "beneficiaires_age_sexe",
        "Bénéficiaires par âge et sexe",
        "Désagrégation âge × sexe.",
        {"age": "age", "sexe": "sexe"},
        plan(
            m("n", "count"),
            dimensions=[by("@age", bins=[15, 25, 50, 65]), by("@sexe")],
            chart="stacked_bar",
        ),
    ),
    T(
        SE,
        "Bénéficiaires",
        "beneficiaires_region",
        "Bénéficiaires par région",
        "Désagrégation géographique.",
        {"region": "region"},
        plan(m("n", "count"), dimensions=[by("@region")], chart="map"),
    ),
    T(
        SE,
        "Résultats",
        "cible_realise",
        "Cible et réalisé",
        "Valeurs cibles et réalisées.",
        {"realise": "realise", "cible": "cible"},
        plan(
            m("cible", "sum", "@cible", label="Cible"),
            m("realise", "sum", "@realise", label="Réalisé"),
            chart="bar",
        ),
    ),
    T(
        SE,
        "Résultats",
        "taux_realisation",
        "Taux de réalisation",
        "Réalisé divisé par la cible.",
        {"realise": "realise", "cible": "cible"},
        plan(
            m("r", "sum", "@realise", hidden=True),
            m("c", "sum", "@cible", hidden=True),
            m("taux", "ratio", of=["r", "c"]),
            chart="gauge",
        ),
        "pourcentage",
    ),
    T(
        SE,
        "Résultats",
        "taux_couverture",
        "Taux de couverture",
        "Bénéficiaires atteints rapportés à la population cible.",
        {"population": "*~population|cible|eligible", "realise": "realise,quantite"},
        plan(
            m("r", "sum", "@realise", hidden=True),
            m("p", "sum", "@population", hidden=True),
            m("taux", "ratio", of=["r", "p"]),
            chart="gauge",
        ),
        "pourcentage",
    ),
    T(
        SE,
        "Activités",
        "activites_realisees",
        "Activités réalisées",
        "Lignes au statut « réalisé » ou « terminé ».",
        {"statut": "statut"},
        plan(
            m(
                "n",
                "count",
                where=[f("@statut", "contains", ["realis", "termin", "fait", "acheve"])],
            ),
            chart="kpi",
        ),
    ),
    T(
        SE,
        "Activités",
        "progression",
        "Progression par mois",
        "Collectes ou activités enregistrées chaque mois.",
        {"date": "date"},
        monthly("@date", m("n", "count"), chart="area"),
    ),
    T(
        SE,
        "Ménages",
        "acces_eau",
        "Accès à l'eau potable",
        "Part des réponses « oui » à la question sur l'eau potable.",
        {"eau": "*~eau"},
        plan(m("t", "share", where=[f("@eau", "yes")]), chart="kpi"),
        "pourcentage",
    ),
    T(
        SE,
        "Ménages",
        "revenu_moyen",
        "Revenu mensuel moyen",
        "Moyenne des revenus déclarés.",
        {"revenu": "montant~revenu"},
        plan(m("r", "mean", "@revenu"), chart="kpi"),
        "monnaie",
    ),
]

# --------------------------------------------------------------------------- santé

SA = "sante"
_patho = "categorie,texte_libre,autre~patholog|maladie|diagnos|affection|motif"
SANTE = [
    T(
        SA,
        "Activité",
        "consultations",
        "Consultations",
        "Nombre de consultations enregistrées.",
        {"date": "date"},
        plan(m("n", "count"), chart="kpi"),
    ),
    T(
        SA,
        "Activité",
        "consultations_mois",
        "Consultations par mois",
        "Évolution des consultations.",
        {"date": "date"},
        monthly("@date", m("n", "count"), chart="line"),
    ),
    T(
        SA,
        "Cas",
        "cas_pathologie",
        "Cas par pathologie",
        "Répartition des cas par pathologie.",
        {"patho": _patho},
        top("@patho", m("n", "count"), 15),
    ),
    T(
        SA,
        "Cas",
        "evolution_cas",
        "Évolution des cas par semaine",
        "Nombre de cas semaine par semaine.",
        {"date": "date"},
        plan(m("n", "count"), dimensions=[by("@date", bucket="week")], chart="line"),
    ),
    T(
        SA,
        "Population",
        "age_sexe",
        "Répartition par âge et sexe",
        "Patients par tranche d'âge et sexe.",
        {"age": "age", "sexe": "sexe"},
        plan(
            m("n", "count"),
            dimensions=[by("@age", bins=YOUTH_BINS), by("@sexe")],
            chart="stacked_bar",
        ),
    ),
    T(
        SA,
        "Prévention",
        "couverture_vaccinale",
        "Taux de couverture vaccinale",
        "Part des personnes vaccinées.",
        {"vaccin": "*~vaccin|vacc"},
        plan(m("t", "share", where=[f("@vaccin", "yes")]), chart="gauge"),
        "pourcentage",
    ),
]

# --------------------------------------------------------------------------- éducation

E = "education"
_classe = "categorie,autre~classe|niveau|cycle|section"
EDUCATION = [
    T(
        E,
        "Effectifs",
        "effectif_total",
        "Effectif total",
        "Nombre d'élèves.",
        {"id": "identifiant,nom_personne"},
        plan(m("n", "count_distinct", "@id"), chart="kpi"),
    ),
    T(
        E,
        "Effectifs",
        "effectif_classe",
        "Effectif par classe",
        "Élèves par classe ou niveau.",
        {"classe": _classe},
        plan(m("n", "count"), dimensions=[by("@classe")], chart="bar"),
    ),
    T(
        E,
        "Effectifs",
        "effectif_classe_sexe",
        "Effectif par classe et sexe",
        "Élèves par classe, filles et garçons.",
        {"classe": _classe, "sexe": "sexe"},
        plan(m("n", "count"), dimensions=[by("@classe"), by("@sexe")], chart="stacked_bar"),
    ),
    T(
        E,
        "Résultats",
        "taux_reussite",
        "Taux de réussite",
        "Part des élèves admis.",
        {"res": "statut,categorie~resultat|decision|admis|statut"},
        plan(
            m("t", "share", where=[f("@res", "contains", ["admis", "reussi", "passe", "valide"])]),
            chart="gauge",
        ),
        "pourcentage",
    ),
    T(
        E,
        "Résultats",
        "moyenne_generale",
        "Moyenne générale",
        "Moyenne des notes.",
        {"note": "*~note|moyenne|score"},
        plan(m("moy", "mean", "@note"), chart="kpi"),
    ),
    T(
        E,
        "Résultats",
        "moyenne_classe",
        "Moyenne par classe",
        "Moyenne des notes par classe.",
        {"note": "*~note|moyenne|score", "classe": _classe},
        plan(m("moy", "mean", "@note"), dimensions=[by("@classe")], chart="bar"),
    ),
    T(
        E,
        "Assiduité",
        "taux_abandon",
        "Taux d'abandon",
        "Part des élèves au statut « abandon ».",
        {"statut": "statut"},
        plan(
            m("t", "share", where=[f("@statut", "contains", ["abandon", "exclu", "radie"])]),
            chart="kpi",
        ),
        "pourcentage",
        direction="lower_is_better",
    ),
    T(
        E,
        "Assiduité",
        "taux_presence",
        "Taux de présence",
        "Part des présences enregistrées.",
        {"presence": "*~presen|assidu"},
        plan(m("t", "share", where=[f("@presence", "yes")]), chart="gauge"),
        "pourcentage",
    ),
]

# --------------------------------------------------------------------------- production

P = "production"
_unite = "categorie,ville,region,departement~site|ligne|equipe|atelier|usine|machine|poste"
PRODUCTION = [
    T(
        P,
        "Volumes",
        "volume",
        "Volume produit",
        "Somme des quantités produites.",
        {"qte": "quantite,realise"},
        plan(m("v", "sum", "@qte"), chart="kpi"),
    ),
    T(
        P,
        "Volumes",
        "volume_mois",
        "Production par mois",
        "Évolution mensuelle des volumes.",
        {"qte": "quantite,realise", "date": "date"},
        monthly("@date", m("v", "sum", "@qte"), chart="area"),
    ),
    T(
        P,
        "Volumes",
        "volume_unite",
        "Production par site, ligne ou équipe",
        "Volumes par unité de production.",
        {"qte": "quantite,realise", "unite": _unite},
        plan(m("v", "sum", "@qte"), dimensions=[by("@unite")], chart="bar"),
    ),
    T(
        P,
        "Performance",
        "rendement",
        "Rendement",
        "Réalisé divisé par l'objectif de production.",
        {"realise": "realise,quantite", "cible": "cible"},
        plan(
            m("r", "sum", "@realise", hidden=True),
            m("c", "sum", "@cible", hidden=True),
            m("rdt", "ratio", of=["r", "c"]),
            chart="gauge",
        ),
        "pourcentage",
    ),
    T(
        P,
        "Qualité",
        "taux_rebut",
        "Taux de rebut",
        "Quantités rebutées divisées par les quantités produites.",
        {"rebut": "*~rebut|defaut|perte|rejet", "qte": "quantite,realise"},
        plan(
            m("r", "sum", "@rebut", hidden=True),
            m("q", "sum", "@qte", hidden=True),
            m("taux", "ratio", of=["r", "q"]),
            chart="kpi",
        ),
        "pourcentage",
        direction="lower_is_better",
    ),
]

LIBRARIES: dict[str, list[IndicatorTemplate]] = {
    "ventes": VENTES,
    "rh": RH,
    "finance": FINANCE,
    "stocks": STOCKS,
    "clients": CLIENTS,
    "suivi_evaluation": SUIVI,
    "sante": SANTE,
    "education": EDUCATION,
    "production": PRODUCTION,
}

DOMAIN_LABELS = {
    "ventes": "Ventes et commercial",
    "rh": "Ressources humaines",
    "finance": "Finance et comptabilité",
    "stocks": "Stocks et logistique",
    "clients": "Clients et marketing",
    "suivi_evaluation": "Suivi-évaluation",
    "sante": "Santé",
    "education": "Éducation",
    "production": "Production et opérations",
    "generique": "Indicateurs génériques",
}
