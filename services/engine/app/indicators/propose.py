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
                f"Total — {name}",
                f"Somme de « {name} ».",
                "Chiffres clés",
                {"measures": [{"id": "v", "agg": "sum", "column": name}], "chart": "kpi"},
                fmt,
            )
        add(
            f"moyenne_{slug}",
            f"Moyenne — {name}",
            f"Moyenne de « {name} ».",
            "Statistiques",
            {"measures": [{"id": "v", "agg": "mean", "column": name}], "chart": "kpi"},
            fmt,
        )
        add(
            f"mediane_{slug}",
            f"Médiane — {name}",
            f"Valeur centrale de « {name} ».",
            "Statistiques",
            {"measures": [{"id": "v", "agg": "median", "column": name}], "chart": "kpi"},
            fmt,
        )
        add(
            f"min_max_{slug}",
            f"Minimum et maximum — {name}",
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
                    "chart": "map" if role == "region" else "horizontal_bar",
                },
            )

    dates = [c for c in columns if c.get("role") == "date"][:1]
    for d in dates:
        add(
            "evolution_mensuelle",
            f"Évolution mensuelle — {d['name']}",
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
                f"Évolution mensuelle — {summable['name']}",
                f"Somme de « {summable['name']} » par mois.",
                "Évolution",
                {
                    "measures": [{"id": "v", "agg": "sum", "column": summable["name"]}],
                    "dimensions": [{"column": d["name"], "bucket": "month"}],
                    "chart": "area",
                },
                fmt,
            )
    return out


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
    for i in out:
        i["domain_label"] = DOMAIN_LABELS.get(i["domain"], i["domain"])
    return out
