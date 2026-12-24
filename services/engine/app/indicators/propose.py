# ruff: noqa: E501
"""Proposition automatique d'indicateurs (sections 7.1 et 7.2)."""

from __future__ import annotations

from typing import Any

from app.analysis.plan import PlanError, parse_plan
from app.indicators.catalog import DOMAIN_LABELS, LIBRARIES
from app.indicators.models import IndicatorTemplate

NUMERIC_ROLES = (
    "montant",
    "salaire",
    "quantite",
    "prix_unitaire",
    "realise",
    "cible",
    "pourcentage",
    "age",
)
SUMMABLE = {"montant", "salaire", "quantite", "realise", "cible"}
CATEGORY_ROLES = (
    "categorie",
    "region",
    "departement",
    "sexe",
    "statut",
    "produit",
    "poste",
    "ville",
    "pays",
    "client",
    "fournisseur",
    "employe",
)
SMALL_CATEGORY_ROLES = {"sexe", "statut"}
MAX_DISTINCT_FOR_SPLIT = 60


def _generic(columns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Indicateurs génériques construits à partir des rôles présents."""
    out: list[dict[str, Any]] = []

    def add(
        key: str,
        name: str,
        desc: str,
        theme: str,
        plan: dict[str, Any],
        fmt: str = "nombre",
        unit: str | None = None,
    ) -> None:
        plan.setdefault("title", name)
        first = next(m for m in plan["measures"] if not m.get("hidden"))
        first.setdefault("label", name)
        out.append(
            {
                "key": f"generique.{key}",
                "name": name,
                "description": desc,
                "domain": "generique",
                "theme": theme,
                "format": fmt,
                "unit": unit,
                "direction": "higher_is_better",
                "plan": plan,
            }
        )

    add(
        "nb_lignes",
        "Nombre de lignes",
        "Nombre total d'enregistrements.",
        "Chiffres clés",
        {"measures": [{"id": "n", "agg": "count"}], "chart": "kpi"},
    )

    numeric = [c for c in columns if c.get("role") in NUMERIC_ROLES][:4]
    for c in numeric:
        name, role = c["name"], c["role"]
        fmt = (
            "monnaie"
            if role in {"montant", "salaire", "prix_unitaire"}
            else ("pourcentage" if role == "pourcentage" else "nombre")
        )
        slug = _slug(name)
        if role in SUMMABLE:
            add(
                f"somme_{slug}",
                f"{name} : total",
                f"Somme de « {name} ».",
                "Chiffres clés",
                {"measures": [{"id": "v", "agg": "sum", "column": name}], "chart": "kpi"},
                fmt,
            )
        add(
            f"moyenne_{slug}",
            f"{name} : moyenne",
            f"Moyenne de « {name} ».",
            "Statistiques",
            {"measures": [{"id": "v", "agg": "mean", "column": name}], "chart": "kpi"},
            fmt,
        )
        add(
            f"mediane_{slug}",
            f"{name} : médiane",
            f"Valeur centrale de « {name} ».",
            "Statistiques",
            {"measures": [{"id": "v", "agg": "median", "column": name}], "chart": "kpi"},
            fmt,
        )
        add(
            f"min_max_{slug}",
            f"{name} : minimum et maximum",
            f"Plus petite et plus grande valeur de « {name} ».",
            "Statistiques",
            {
                "measures": [
                    {"id": "min", "agg": "min", "column": name, "label": "Minimum"},
                    {"id": "max", "agg": "max", "column": name, "label": "Maximum"},
                ],
                "chart": "table",
            },
            fmt,
        )

    cats = [
        c
        for c in columns
        if c.get("role") in CATEGORY_ROLES
        and (
            c.get("distinct") is None
            or 1 < int(c["distinct"]) <= MAX_DISTINCT_FOR_SPLIT
            or c.get("role") in {"produit", "client", "employe", "fournisseur"}
        )
    ][:6]
    for c in cats:
        name, role = c["name"], c["role"]
        slug = _slug(name)
        if role in SMALL_CATEGORY_ROLES:
            add(
                f"part_{slug}",
                f"Répartition par {name}",
                f"Part de chaque valeur de « {name} ».",
                "Répartitions",
                {
                    "measures": [{"id": "p", "agg": "percent_of_total"}],
                    "dimensions": [{"column": name}],
                    "chart": "donut",
                },
                "pourcentage",
            )
        else:
            add(
                f"repartition_{slug}",
                f"Nombre par {name}",
                f"Nombre de lignes pour chaque « {name} ».",
                "Répartitions",
                {
                    "measures": [{"id": "n", "agg": "count"}],
                    "dimensions": [{"column": name}],
                    "sort": [{"by": "n", "direction": "desc"}],
                    "limit": 20,
                    **({"chart": "map"} if role == "pays" else {}),
                },
            )

    dates = [c for c in columns if c.get("role") == "date"][:1]
    for d in dates:
        add(
            "evolution_mensuelle",
            "Évolution mensuelle du nombre de lignes",
            "Nombre d'enregistrements par mois.",
            "Évolution",
            {
                "measures": [{"id": "n", "agg": "count"}],
                "dimensions": [{"column": d["name"], "bucket": "month"}],
                "chart": "line",
            },
        )
        add(
            "croissance",
            "Taux de croissance mensuel",
            "Enregistrements du dernier mois comparés au mois précédent.",
            "Évolution",
            {
                "measures": [{"id": "n", "agg": "count"}],
                "period": {"column": d["name"], "relative": "this_month"},
                "comparison": {"type": "previous_period"},
                "chart": "kpi",
            },
        )
        summable = next((c for c in numeric if c["role"] in SUMMABLE), None)
        if summable:
            fmt = "monnaie" if summable["role"] in {"montant", "salaire"} else "nombre"
            add(
                "evolution_somme",
                f"{summable['name']} : évolution mensuelle",
                f"Somme de « {summable['name']} » par mois.",
                "Évolution",
                {
                    "measures": [{"id": "v", "agg": "sum", "column": summable["name"]}],
                    "dimensions": [{"column": d["name"], "bucket": "month"}],
                    "chart": "area",
                },
                fmt,
            )
    _crossed(add, numeric, cats, dates)
    return out


def _crossed(
    add: Any,
    numeric: list[dict[str, Any]],
    cats: list[dict[str, Any]],
    dates: list[dict[str, Any]],
) -> None:
    """Lectures croisées : distribution, concentration, évolution par catégorie, lien entre deux mesures."""
    value = next((c for c in numeric if c["role"] in SUMMABLE), None)
    measure = {"id": "v", "agg": "sum", "column": value["name"]} if value else {"id": "v", "agg": "count"}
    what = value["name"] if value else "Nombre de lignes"
    fmt = "monnaie" if value and value["role"] in {"montant", "salaire"} else "nombre"
    small = [c for c in cats if 1 < int(c.get("distinct") or 0) <= 8]
    wide = next((c for c in cats if int(c.get("distinct") or 0) >= 6 and c.get("role") in {"produit", "client", "fournisseur", "ville", "region"}), None)

    if numeric:
        name = numeric[0]["name"]
        add(
            f"distribution_{_slug(name)}",
            f"{name} : répartition des valeurs",
            f"Combien de lignes pour chaque niveau de « {name} ».",
            "Distributions",
            {
                "measures": [{"id": "n", "agg": "count", "label": "Nombre de lignes"}],
                "dimensions": [{"column": name, "auto_bins": True}],
                "filters": [{"column": name, "op": "not_empty"}],
            },
        )
    if wide:
        add(
            f"concentration_{_slug(wide['name'])}",
            f"{what} : concentration par {wide['name'].lower()}",
            f"Les « {wide['name']} » qui font l'essentiel du total.",
            "Répartitions",
            {
                "measures": [dict(measure)],
                "dimensions": [{"column": wide["name"]}],
                "sort": [{"by": "v", "direction": "desc"}],
                "limit": 25,
            },
            fmt,
        )
    if dates and small:
        c, d = small[0]["name"], dates[0]["name"]
        add(
            f"evolution_par_{_slug(c)}",
            f"{what} : évolution par {c.lower()}",
            f"{what}, mois par mois, pour chaque « {c} ».",
            "Évolution",
            {"measures": [dict(measure)], "dimensions": [{"column": d, "bucket": "month"}, {"column": c}]},
            fmt,
        )
    if len(small) >= 2:
        a, b = small[0]["name"], small[1]["name"]
        add(
            f"croisement_{_slug(a)}_{_slug(b)}",
            f"{what} par {a.lower()} et {b.lower()}",
            f"{what} pour chaque « {a} », détaillé par « {b} ».",
            "Croisements",
            {"measures": [dict(measure)], "dimensions": [{"column": a}, {"column": b}]},
            fmt,
        )
    entity = next((c for c in cats if c.get("role") in {"produit", "client", "employe", "ville"} and int(c.get("distinct") or 0) >= 6), None)
    if entity and len(numeric) >= 2:
        x, y = numeric[0]["name"], numeric[1]["name"]
        add(
            f"lien_{_slug(x)}_{_slug(y)}",
            f"Lien entre {x} et {y} par {entity['name']}",
            f"Moyennes de « {x} » et « {y} » pour chaque « {entity['name']} ».",
            "Croisements",
            {
                "measures": [
                    {"id": "x", "agg": "mean", "column": x, "label": x},
                    {"id": "y", "agg": "mean", "column": y, "label": y},
                ],
                "dimensions": [{"column": entity["name"]}],
                "limit": 60,
            },
        )


# Choix neutres des modèles : le graphique est décidé au vu du résultat (app.analysis.charting).
NEUTRAL_CHARTS = {"bar", "horizontal_bar", "stacked_bar"}


def _shape(plan: dict[str, Any]) -> str:
    """Signature d'un calcul (sans libellés) pour éviter les doublons génériques."""
    measures = [
        (m["agg"], m.get("column"), str(m.get("where")))
        for m in plan["measures"]
        if not m.get("hidden")
    ]
    dims = [(d["column"], d.get("bucket")) for d in plan.get("dimensions", [])]
    return repr((measures, dims, plan.get("period") is not None))


def _slug(name: str) -> str:
    from app.profiling.values import normalize_name

    return normalize_name(name).replace(" ", "_")[:40] or "colonne"


def _from_template(
    t: IndicatorTemplate, cols: list[tuple[str, str | None]]
) -> dict[str, Any] | None:
    binding = t.resolve(cols)
    if binding is None:
        return None
    plan = t.instantiate(binding)
    try:
        parse_plan(plan)
    except PlanError:
        return None
    return {
        "key": t.key,
        "name": t.name,
        "description": t.description,
        "domain": t.domain,
        "theme": t.theme,
        "format": t.format,
        "unit": t.unit,
        "direction": t.direction,
        "plan": plan,
        "columns": sorted(set(binding.values())),
    }


def propose_indicators(
    columns_with_roles: list[dict[str, Any]], domain: str | None
) -> list[dict[str, Any]]:
    """Indicateurs pertinents pour ces colonnes : bibliothèque du domaine d'abord, puis génériques.

    ``columns_with_roles`` : ``[{"name": ..., "role": ..., "distinct": int | None}]``.
    Si le domaine est inconnu (« autre »), toutes les bibliothèques sont parcourues.
    """
    cols = [(str(c["name"]), c.get("role")) for c in columns_with_roles if c.get("name")]
    domains = [domain] if domain in LIBRARIES else list(LIBRARIES)
    out: list[dict[str, Any]] = []
    for d in domains:
        for t in LIBRARIES[d]:
            item = _from_template(t, cols)
            if item:
                out.append(item)
    seen_names = {i["name"] for i in out}
    seen_shapes = {_shape(i["plan"]) for i in out}
    for g in _generic(columns_with_roles):
        if g["name"] not in seen_names and _shape(g["plan"]) not in seen_shapes:
            parse_plan(g["plan"])
            out.append(g)
    countries = {c["name"] for c in columns_with_roles if c.get("role") == "pays"}
    for i in out:
        dims = i["plan"].get("dimensions") or []
        on_countries = len(dims) == 1 and dims[0]["column"] in countries
        if dims and (i["plan"].get("chart") in NEUTRAL_CHARTS or (i["plan"].get("chart") == "map" and not on_countries)):
            i["plan"].pop("chart")
        i["domain_label"] = DOMAIN_LABELS.get(i["domain"], i["domain"])
    _feature(out, columns_with_roles)
    return out


FEATURED = 6


def _feature(items: list[dict[str, Any]], columns: list[dict[str, Any]]) -> None:
    """Marque la sélection par défaut d'un tableau de bord : des lectures différentes, pas six fois des barres.

    Les listes de personnes en sont exclues : elles sont masquées à la diffusion et n'aident pas à décider.
    """
    from app.privacy.masking import is_sensitive_role

    distinct = {c["name"]: int(c.get("distinct") or 0) for c in columns}
    people = {c["name"] for c in columns if is_sensitive_role(c.get("role")) or c.get("role") in {"client", "employe"}}

    def dims(i: dict[str, Any]) -> list[dict[str, Any]]:
        return i["plan"].get("dimensions") or []

    def reading(i: dict[str, Any]) -> str:
        d = dims(i)
        if d[0].get("auto_bins"):
            return "distribution"
        if len(i["plan"]["measures"]) > 1:
            return "lien" if len(d) == 1 and i["key"].startswith("lien_") else "autre"
        if len(d) > 1:
            return "evolution_croisee" if d[0].get("bucket") else "croisement"
        if d[0].get("bucket"):
            return "evolution"
        return "part" if 2 <= distinct.get(d[0]["column"], 0) <= 6 else "classement"

    usable = [i for i in items if dims(i) and i["plan"].get("chart") != "table" and not {d["column"] for d in dims(i)} & people]
    chosen: list[dict[str, Any]] = []
    for kind in ("evolution", "part", "classement", "croisement", "distribution", "lien", "evolution_croisee"):
        found = next((i for i in usable if reading(i) == kind), None)
        if found:
            chosen.append(found)
    used = {dims(i)[0]["column"] for i in chosen if len(dims(i)) == 1}
    for i in usable:
        if i not in chosen and len(dims(i)) == 1 and dims(i)[0]["column"] not in used:
            used.add(dims(i)[0]["column"])
            chosen.append(i)
    for rank, i in enumerate(chosen[:FEATURED], 1):
        i["featured"] = rank


RHYTHMS = {
    "day": {"mensuelles": "quotidiennes", "mensuelle": "quotidienne", "mensuels": "quotidiens", "mensuel": "quotidien", "mois par mois": "jour par jour", "par mois": "par jour"},
    "week": {"mensuelles": "hebdomadaires", "mensuelle": "hebdomadaire", "mensuels": "hebdomadaires", "mensuel": "hebdomadaire", "mois par mois": "semaine par semaine", "par mois": "par semaine"},
}


def adapt_rhythm(items: list[dict[str, Any]], spans: dict[str, int]) -> list[dict[str, Any]]:
    """Évolutions au jour ou à la semaine quand les données couvrent peu de mois (``spans`` : jours par colonne)."""
    out = []
    for i in items:
        bucketed = [d for d in i["plan"].get("dimensions") or [] if d.get("bucket") == "month" and d["column"] in spans]
        if bucketed:
            span = min(spans[d["column"]] for d in bucketed)
            unit = "day" if span <= 62 else "week" if span <= 240 else None
            if unit:
                for d in bucketed:
                    d["bucket"] = unit
                for key in ("name", "description"):
                    for a, b in RHYTHMS[unit].items():
                        i[key] = str(i.get(key) or "").replace(a, b).replace(a.capitalize(), b.capitalize())
                for m in i["plan"]["measures"]:
                    for a, b in RHYTHMS[unit].items():
                        m["label"] = m["label"].replace(a, b) if m.get("label") else None
                    if not m["label"]:
                        del m["label"]
        out.append(i)
    return out
