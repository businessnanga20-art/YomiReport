# ruff: noqa: E501
"""Présentation pour la direction : contexte, données, problèmes, solutions, messages clés.

Texte rédigé par règles à partir de faits mesurés (audit de départ, corrections
appliquées, analyses), sans IA. Aucune valeur de colonne personnelle n'est citée :
l'audit n'apporte ici que des nombres et des noms de colonnes.
"""

from __future__ import annotations

import datetime as dt
import re
from pathlib import Path
from typing import Any

import pyarrow.compute as pc

from app.analysis.charting import spoken
from app.analysis.columns import typed_column
from app.analysis.executor import fmt_number, run_plan
from app.analysis.plan import PlanError
from app.insights.discover import ADDITIVE, discover
from app.privacy.masking import is_sensitive_role

MONTHS = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")

# Domaine → (sujet, question à laquelle le document répond)
DOMAINS: dict[str, tuple[str, str]] = {
    "ventes": ("son activité commerciale", "combien vend-on, où, et sur quoi repose vraiment le résultat ?"),
    "rh": ("ses effectifs", "qui compose l'organisation, comment les équipes évoluent-elles et où sont les écarts ?"),
    "finance": ("ses finances", "d'où vient l'argent, où part-il et qu'est-ce qui change d'une période à l'autre ?"),
    "stocks": ("ses stocks", "qu'est-ce qui entre, qu'est-ce qui sort, et où se situent les risques de rupture ou de surstock ?"),
    "clients": ("sa clientèle", "qui sont les clients, lesquels comptent le plus et comment évoluent-ils ?"),
    "suivi_evaluation": ("l'avancement de ses activités", "les objectifs sont-ils tenus, auprès de qui et dans quelles zones ?"),
    "sante": ("ses activités de santé", "combien de personnes sont suivies, où, et quels signaux demandent une réaction ?"),
    "education": ("ses résultats éducatifs", "qui est accompagné, avec quels résultats et où sont les écarts ?"),
    "production": ("sa production", "que produit-on, à quel rythme et où perd-on en efficacité ?"),
}
DEFAULT_DOMAIN = ("ses données", "que disent les chiffres, et sur quoi peut-on s'appuyer pour décider ?")

COUNTED_ROLES = ("produit", "categorie", "region", "ville", "pays", "departement", "client", "fournisseur", "poste", "statut")


def plural(n: float, one: str, many: str | None = None) -> str:
    return one if abs(n) < 2 else (many or one + "s")


def label(column: str) -> str:
    """Nom technique rendu lisible : « revenu_mensuel_gnf » → « Revenu mensuel GNF »."""
    text = " ".join(column.replace("_", " ").split())
    text = re.sub(r"\b(gnf|xof|xaf|cfa|fcfa|eur|usd|mad|cdf)\b", lambda m: m.group().upper(), text)
    return text[:1].upper() + text[1:]


def _plural_word(w: str) -> str:
    if w.endswith(("eau", "eu")):
        return w + "x"
    if w.endswith("al"):
        return w[:-2] + "aux"
    return w if w.endswith(("s", "x", "z")) else w + "s"


def noun(column: str, n: int = 2) -> str:
    """Nom de colonne utilisé comme un mot : « Mode de paiement » → « modes de paiement »."""
    text = " ".join(column.replace("_", " ").split())
    if not re.fullmatch(r"[A-Za-zÀ-ÿ' -]{3,40}", text):
        return f"valeurs de « {column} »"
    words = text.lower().split()
    if n >= 2:
        words[0] = _plural_word(words[0])
        # « statut matrimonial » : l'adjectif s'accorde ; « mode de paiement » : non.
        if len(words) == 2 and re.search(r"(al|el|if|ique|é|ée|aire|ier)$", words[1]):
            words[1] = _plural_word(words[1])
    return " ".join(words)


def listed(names: list[str], limit: int = 3) -> str:
    """« A », « B » et 2 autres colonnes."""
    unique = list(dict.fromkeys(names))
    shown = [f"« {n} »" for n in unique[:limit]]
    rest = len(unique) - len(shown)
    if rest > 0:
        return ", ".join(shown) + f" et {rest} {plural(rest, 'autre colonne', 'autres colonnes')}"
    return " et ".join([", ".join(shown[:-1]), shown[-1]]) if len(shown) > 1 else "".join(shown)


def _day(d: dt.date) -> str:
    return f"{'1er' if d.day == 1 else d.day} {MONTHS[d.month - 1]} {d.year}"


def _count(n: float, one: str, many: str | None = None) -> str:
    return f"{fmt_number(round(n))} {plural(n, one, many)}"


# --------------------------------------------------------------------------- données


PERSONAL_DATES = re.compile(r"naissance|embauche|sortie|entr[ée]e|inscription|adh[ée]sion|contrat|[ée]ch[ée]ance", re.I)


def _period(path: Path, columns: list[dict[str, Any]], today: dt.date) -> tuple[dt.date, dt.date] | None:
    """Période d'activité couverte. Une date d'embauche ou de naissance n'en est pas une."""
    dates = [c for c in columns if c.get("detected_type") == "date" or c.get("semantic_role") == "date"]
    dates = [c for c in dates if not PERSONAL_DATES.search(c["name"])]
    dates.sort(key=lambda c: c.get("semantic_role") != "date")
    for c in dates[:1]:
        try:
            values = typed_column(path, c["name"], "date")
        except PlanError:
            return None
        values = values.filter(pc.less_equal(values, today))
        lo, hi = pc.min(values).as_py(), pc.max(values).as_py()
        if lo and hi:
            return lo, hi
    return None


def _data(dataset: dict[str, Any], columns: list[dict[str, Any]], period: tuple[dt.date, dt.date] | None) -> tuple[str, list[dict[str, str]]]:
    rows, cols = dataset.get("row_count") or 0, dataset.get("column_count") or len(columns)
    facts = [{"label": "Lignes", "value": fmt_number(rows)}, {"label": "Informations par ligne", "value": fmt_number(cols)}]
    text = f"Tout part du fichier « {dataset.get('name')} » : {_count(rows, 'ligne')}, avec {_count(cols, 'information')} pour chacune."
    if period:
        lo, hi = period
        text += f" Il couvre la période du {_day(lo).removesuffix(f' {hi.year}')} au {_day(hi)}." if lo != hi else f" Toutes les lignes datent du {_day(lo)}."
        months = (hi.year - lo.year) * 12 + hi.month - lo.month + 1
        facts.append({"label": "Période couverte", "value": f"{months} mois" if months > 1 else _count((hi - lo).days + 1, "jour")})
    counted = []
    for role in COUNTED_ROLES:
        for c in columns:
            n = int(c.get("distinct") or 0)
            if c.get("semantic_role") == role and 3 <= n < rows and not c.get("is_sensitive") and not is_sensitive_role(role):
                counted.append((c["name"], n))
                break
    counted = counted[:4]
    if counted:
        parts = [f"{fmt_number(n)} {noun(name, n)}" for name, n in counted]
        text += " On y retrouve " + (", ".join(parts[:-1]) + " et " + parts[-1] if len(parts) > 1 else parts[0]) + "."
        facts += [{"label": noun(name, n).capitalize(), "value": fmt_number(n)} for name, n in counted[: 5 - len(facts)]]
    return text, facts


# --------------------------------------------------------------------------- problèmes


LOGIC = {
    "LOG-01": "des dates dans le mauvais ordre", "LOG-02": "un total qui ne correspond pas à ses parties",
    "LOG-03": "deux réponses incompatibles", "LOG-04": "un montant différent de la quantité multipliée par le prix",
    "LOG-05": "un âge qui ne correspond pas à la date de naissance", "LOG-06": "une règle fixée par votre équipe",
}


def _logic(items: list[dict[str, Any]]) -> str:
    found = list(dict.fromkeys(LOGIC[c] for a in items if (c := str(a.get("code") or "")) in LOGIC))[:2]
    return " : " + ", ou ".join(found) if found else ""


def _problem(family: str, items: list[dict[str, Any]]) -> dict[str, str] | None:
    cols = [c for a in items for c in a.get("column_names") or []]
    where = f"Dans {listed(cols)}, " if cols else ""
    top = max((int(a.get("affected_rows") or 0) for a in items), default=0)
    total = sum(int(a.get("affected_rows") or 0) for a in items)
    lines = _count(top, "ligne")

    def start(sentence: str) -> str:
        return where + sentence if where else sentence[0].upper() + sentence[1:]

    if family == "doublons":
        return {"title": "Des lignes en double", "text": f"{lines} {plural(top, 'faisait', 'faisaient')} doublon. Laissées telles quelles, elles auraient gonflé les totaux."}
    if family == "manquants":
        return {"title": "Des informations manquantes", "text": start(f"{_count(total, 'case était vide', 'cases étaient vides')} ou remplie{'s' if total > 1 else ''} par défaut. Un vide n'est pas toujours une erreur, mais il faut le savoir avant de calculer une moyenne.")}
    if family == "incoherences":
        return {"title": "Une même chose écrite de plusieurs façons", "text": start("la même valeur apparaissait sous plusieurs orthographes. Chaque variante était comptée à part, ce qui faussait les classements.")}
    if family == "types":
        return {"title": "Des nombres et des dates illisibles pour le calcul", "text": start("des chiffres ou des dates étaient enregistrés comme du texte. Impossible de les additionner ou de les ranger dans le temps.")}
    if family == "formats":
        return {"title": "Des saisies qui ne respectent pas le format attendu", "text": start(f"{lines} {plural(top, 'contenait', 'contenaient')} une valeur mal formée : numéro incomplet, code inhabituel ou nombre impossible.")}
    if family == "aberrantes":
        return {"title": "Des valeurs qui sortent de l'ordinaire", "text": start(f"{lines} {plural(top, 'affichait', 'affichaient')} un niveau très éloigné des autres. Erreur de frappe ou cas réel : cela se vérifie, cela ne se devine pas.")}
    if family == "logique":
        return {"title": "Des informations qui se contredisent", "text": start(f"{lines} {plural(top, 'ne respectait', 'ne respectaient')} pas une règle de bon sens{_logic(items)}.")}
    if family == "relations":
        return {"title": "Des liens rompus entre les fichiers", "text": start(f"{lines} {plural(top, 'renvoyait', 'renvoyaient')} à une référence introuvable dans l'autre fichier.")}
    if family == "unites":
        return {"title": "Des unités ou des monnaies mélangées", "text": start("des montants ou des mesures exprimés dans des unités différentes se côtoyaient. Les additionner n'aurait eu aucun sens.")}
    if family == "structure":
        return {"title": "Un tableau difficile à exploiter tel quel", "text": "La mise en page gênait le calcul : en-têtes, lignes vides, totaux ou colonnes inutiles mêlés aux données."}
    if family == "personnelles":
        n = len(set(cols))
        return {"title": "Des données personnelles à protéger", "text": f"{_count(n, 'colonne permet', 'colonnes permettent')} d'identifier des personnes. Aucune n'apparaît dans cette présentation."}
    return None


RANK = {"bloquante": 0, "importante": 1, "mineure": 2}


def _by_family(anomalies: list[dict[str, Any]]) -> list[tuple[str, list[dict[str, Any]]]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for a in anomalies:
        groups.setdefault(str(a.get("family") or ""), []).append(a)
    return sorted(groups.items(), key=lambda g: (g[0] == "personnelles", min(RANK.get(str(a.get("severity")), 3) for a in g[1]), -max(int(a.get("affected_rows") or 0) for a in g[1])))


# --------------------------------------------------------------------------- solutions

SOLUTIONS: list[tuple[str, set[str]]] = [
    ("doublons", {"drop_exact_duplicates", "resolve_id_duplicates", "merge_fuzzy_duplicates"}),
    ("vides", {"impute"}),
    ("incompletes", {"drop_missing_rows", "drop_rows"}),
    ("faux_vides", {"standardize_missing", "replace_sentinel", "flag_missing"}),
    ("ecritures", {"map_values", "change_case", "trim", "collapse_spaces", "fix_encoding", "remove_invisible_chars"}),
    ("types", {"to_number", "to_date", "excel_serial_to_date", "to_boolean", "to_text_keep_zeros", "fix_scientific_notation", "fix_swapped_dates"}),
    ("suspectes", {"set_null_if", "cap_values", "flag_rows", "recompute_column"}),
    ("codes", {"normalize_phone", "normalize_email", "pad_codes", "extract_pattern"}),
    ("unites", {"convert_units", "convert_currency"}),
    ("personnelles", {"mask_column", "hash_column", "drop_column"}),
    ("structure", {"set_header_row", "rename_columns", "drop_empty_rows", "drop_columns", "fill_down_merged", "split_tables", "remove_total_rows", "unpivot", "pivot", "split_column", "merge_columns"}),
]


def _step_columns(steps: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for s in steps:
        p = s.get("params") or {}
        for key in ("column", "id_column"):
            if isinstance(p.get(key), str):
                out.append(p[key])
        if isinstance(p.get("columns"), list):
            out += [c for c in p["columns"] if isinstance(c, str)]
    return out


def _solution(kind: str, steps: list[dict[str, Any]]) -> dict[str, str]:
    n = sum(int(s.get("rows_affected") or 0) for s in steps)
    cols = _step_columns(steps)
    where = f" dans {listed(cols)}" if cols else ""
    if kind == "doublons":
        return {"title": "Les doublons ont été écartés", "text": f"{_count(n, 'ligne retirée', 'lignes retirées')}. Chaque enregistrement n'est plus compté qu'une fois."}
    if kind == "vides":
        return {"title": "Les vides ont été complétés avec prudence", "text": f"{_count(n, 'valeur estimée', 'valeurs estimées')}{where}. Ce sont des estimations, pas des mesures : elles servent à ne pas perdre la ligne entière."}
    if kind == "incompletes":
        return {"title": "Les lignes inexploitables ont été retirées", "text": f"{_count(n, 'ligne écartée', 'lignes écartées')}, faute d'information suffisante."}
    if kind == "faux_vides":
        return {"title": "Les faux renseignements ont été neutralisés", "text": f"Les « N/A », tirets et codes de remplissage{where} sont désormais traités comme des absences de réponse, et non comme des valeurs."}
    if kind == "ecritures":
        return {"title": "Les écritures ont été harmonisées", "text": f"Une seule orthographe par valeur{where}. Les regroupements sont maintenant justes."}
    if kind == "types":
        return {"title": "Les nombres et les dates sont redevenus calculables", "text": f"Le format a été corrigé{where}, sans toucher aux valeurs."}
    if kind == "suspectes":
        return {"title": "Les valeurs suspectes ont été traitées", "text": f"{_count(n, 'ligne revue', 'lignes revues')}{where}."}
    if kind == "codes":
        return {"title": "Les contacts et les codes suivent un format unique", "text": f"{_count(n, 'saisie normalisée', 'saisies normalisées')}{where}."}
    if kind == "unites":
        return {"title": "Tout est exprimé dans la même unité", "text": f"Les conversions ont été faites{where}, les montants se comparent enfin."}
    if kind == "personnelles":
        return {"title": "Les données personnelles sont protégées", "text": f"Elles ont été masquées ou retirées{where}."}
    if kind == "structure":
        return {"title": "Le tableau a été remis en forme", "text": "Une ligne par enregistrement, une colonne par information, des noms de colonnes lisibles."}
    return {"title": "D'autres ajustements ont été faits", "text": f"{_count(len(steps), 'opération complémentaire', 'opérations complémentaires')}, consultables dans l'historique."}


def _solutions(steps: list[dict[str, Any]]) -> list[dict[str, str]]:
    known = {op for _, ops in SOLUTIONS for op in ops}
    groups = [(kind, [s for s in steps if s.get("operation") in ops]) for kind, ops in SOLUTIONS]
    groups.append(("autre", [s for s in steps if s.get("operation") not in known]))
    return [_solution(kind, found) for kind, found in groups if found]


# --------------------------------------------------------------------------- messages clés


ROWS = "Nombre de lignes"


def _measure(insight: dict[str, Any]) -> str:
    m = insight["plan"]["measures"][0]
    return m.get("column") or ROWS


def _message(insight: dict[str, Any], roles: dict[str, str]) -> dict[str, str] | None:
    """Découverte statistique reformulée pour un lecteur pressé."""
    kind, rows, name = insight["kind"], insight["result"]["rows"], _measure(insight)
    if kind == "concentration":
        category = insight["plan"]["dimensions"][0]["column"]
        amounts = [float(r.get("valeur") or 0) for r in rows]
        total, acc, k = sum(amounts), 0.0, 0
        while acc < 0.8 * total - 1e-9:
            acc += amounts[k]
            k += 1
        first = [f"{r['d0']}" for r in rows[: min(k, 3)]]
        who = ", ".join(first[:-1]) + f" et {first[-1]}" if len(first) > 1 else first[0]
        return {
            "title": f"{k} {noun(category, k)} sur {len(rows)} {'font' if k > 1 else 'fait'} {spoken(acc / total, 'percent')} {'des lignes' if name == ROWS else f'du total « {label(name)} »'}",
            "text": (f"{who} {'arrivent' if k > 1 else 'arrive'} en tête. " if k <= 3 else f"En tête : {who}. ") + "C'est là que se joue le résultat, et c'est aussi là que se trouve le risque.",
        }
    subject = label(name)
    if kind == "tendance":
        up = "progresse" in insight["title"]
        return {"title": f"{subject} : une {'hausse' if up else 'baisse'} qui se confirme dans le temps", "text": insight["text"]}
    if kind == "inhabituel":
        high = "élevé" in insight["title"]
        return {"title": f"{subject} : un dernier relevé anormalement {'haut' if high else 'bas'}", "text": insight["text"] + " À vérifier avant d'en tirer une conclusion."}
    if kind == "ecart":
        category = insight["plan"]["dimensions"][0]["column"]
        if roles.get(category) == "produit":
            return None  # Qu'un article coûte plus cher qu'un autre n'apprend rien.
        return {"title": f"{subject} : de fortes différences entre {noun(category)}", "text": insight["text"].replace("La valeur typique", "Le niveau habituel")}
    if kind == "prevision":
        if name == ROWS or any((d.get("bucket") or d.get("time_unit")) == "day" for d in insight["plan"].get("dimensions") or []):
            return None
        return {"title": f"{subject} : ce que l'on peut attendre ensuite", "text": insight["title"].split(" : ", 1)[-1].capitalize() + ". " + insight["text"].split(" Estimation")[0]}
    return None


STOCKED = re.compile(r"prix|tarif|taux|[âa]ge|revenu|salaire|note|score|unitaire|moyen", re.I)


def _main(columns: list[dict[str, Any]]) -> str | None:
    usable = [c for c in columns if not c.get("is_sensitive") and c.get("detected_type") in ("entier", "decimal") and not STOCKED.search(c["name"])]
    return next((c["name"] for role in ADDITIVE for c in usable if c.get("semantic_role") == role), None)


def _leaders(path: Path, columns: list[dict[str, Any]], today: dt.date) -> list[dict[str, str]]:
    """Répartitions simples, quand les données ne révèlent pas assez de faits marquants."""
    out: list[dict[str, str]] = []
    main = _main(columns)
    for role in COUNTED_ROLES:
        c = next((c for c in columns if c.get("semantic_role") == role and not c.get("is_sensitive") and 3 <= int(c.get("distinct") or 0) <= 60), None)
        if not c or is_sensitive_role(role):
            continue
        plan = {"title": c["name"], "measures": [{"id": "n", "agg": "sum", "column": main} if main else {"id": "n", "agg": "count"}], "dimensions": [{"column": c["name"]}], "filters": [{"column": c["name"], "op": "not_empty"}], "sort": [{"by": "n", "direction": "desc"}]}
        try:
            found = run_plan(plan, path, today=today)["rows"]
        except PlanError:
            continue
        total = sum(r["n"] or 0 for r in found)
        if len(found) < 2 or not total or any((r["n"] or 0) < 0 for r in found) or found[0]["n"] == found[1]["n"]:
            continue
        first, second = found[0], found[1]
        out.append({
            "title": f"{first['d0']} arrive en tête : {spoken(first['n'] / total, 'percent')} {f'du total « {label(main)} »' if main else 'des lignes'}",
            "text": f"Sur {len(found)} {noun(c['name'], len(found))}, « {first['d0']} » {f"pèse {spoken(first['n'])}" if main else f"compte {_count(first['n'], 'ligne')}"}, devant « {second['d0']} » ({spoken(second['n'])}).",
        })
    return out


def _headline(path: Path, columns: list[dict[str, Any]], period: tuple[dt.date, dt.date] | None, currency: str | None, today: dt.date) -> dict[str, str] | None:
    """Le chiffre qui résume tout : total de la mesure principale."""
    usable = [c for c in columns if not c.get("is_sensitive") and c.get("detected_type") in ("entier", "decimal")]
    main = next((c for role in ADDITIVE for c in usable if c.get("semantic_role") == role), None)
    if not main:
        return None
    try:
        r = run_plan({"title": main["name"], "measures": [{"id": "t", "agg": "sum", "column": main["name"]}, {"id": "m", "agg": "median", "column": main["name"]}]}, path, today=today)
    except PlanError:
        return None
    total, middle = r["rows"][0].get("t"), r["rows"][0].get("m")
    if not total:
        return None
    if STOCKED.search(main["name"]) and middle:
        # Additionner des prix, des âges ou des revenus de ménages n'a pas de sens.
        return {"title": f"{label(main['name'])} : {spoken(middle)} pour un cas typique", "text": f"La moitié des lignes se situe au-dessus de ce niveau dans « {main['name']} », l'autre moitié en dessous."}
    unit = ""
    if main.get("semantic_role") == "montant" and currency:
        unit = f" de {currency}" if abs(total) >= 1e6 else f" {currency}"
    when = f" entre {MONTHS[period[0].month - 1]} {period[0].year} et {MONTHS[period[1].month - 1]} {period[1].year}" if period and (period[0].year, period[0].month) != (period[1].year, period[1].month) else ""
    text = f"C'est le total de « {main['name']} »{when}."
    if middle:
        text += f" La moitié des lignes se situe sous {spoken(middle)}{f' {currency}' if unit and abs(middle) < 1e6 else unit}."
    return {"title": f"{label(main['name'])} : {spoken(total)}{unit}", "text": text}


# --------------------------------------------------------------------------- API


def build_brief(
    path: Path | None,
    *,
    organization: str,
    project: dict[str, Any] | None,
    dataset: dict[str, Any],
    columns: list[dict[str, Any]],
    first: dict[str, Any] | None = None,
    current: dict[str, Any] | None = None,
    steps: list[dict[str, Any]] | None = None,
    currency: str | None = None,
    today: dt.date | None = None,
    with_quality: bool = True,
    with_messages: bool = True,
) -> dict[str, Any]:
    """``first`` / ``current`` : ``{score, row_count, anomalies}`` de la version importée et de la version courante."""
    today = today or dt.date.today()
    project, steps = project or {}, steps or []
    topic, question = DOMAINS.get(str(dataset.get("domain") or project.get("domain") or ""), DEFAULT_DOMAIN)
    description = " ".join(str(project.get("description") or "").split())[:900]
    if description:
        context = description if description[-1] in ".!?…" else description + "."
        neutral = re.sub(r"^(son|sa|ses) ", lambda m: {"son": "l'", "sa": "la ", "ses": "les "}[m.group(1)], topic)
        context += f" Cette présentation fait le point sur {neutral} et répond à une question : {question}"
    else:
        context = f"{organization} veut y voir clair sur {topic}. La question posée est simple : {question}"

    period = _period(path, columns, today) if path else None
    data, facts = _data(dataset, columns, period)

    out: dict[str, Any] = {
        "context": context, "data": data, "facts": facts, "problems_intro": "", "problems": [], "solutions_intro": "", "solutions": [],
        "messages": [], "limits": "", "score_before": None, "score_after": None,
    }

    if with_quality:
        start, now = first or current or {}, current or first or {}
        before, after = start.get("score"), now.get("score")
        known = before is not None or bool(start.get("anomalies"))
        problems = [p for fam, items in _by_family(start.get("anomalies") or []) if (p := _problem(fam, items))][:5]
        solutions = _solutions(steps)
        out |= {"problems": problems, "solutions": solutions[:6], "score_before": before, "score_after": after}
        if problems:
            serious = before is not None and before < 70
            out["problems_intro"] = (
                "Avant de lire le moindre résultat, il a fallu vérifier la matière première. "
                + ("En l'état, le fichier ne permettait pas de conclure." if serious else "Le fichier était utilisable, mais plusieurs défauts pouvaient fausser la lecture.")
            )
        elif known:
            out["problems_intro"] = "Le contrôle du fichier n'a révélé aucun défaut notable."
        else:
            out["problems_intro"] = "Le fichier n'a pas encore été contrôlé : les résultats sont à lire avec réserve."
        if solutions:
            out["solutions_intro"] = "Chaque correction est tracée et peut être annulée. Le fichier d'origine est conservé intact."
            lost = int(start.get("row_count") or 0) - int(dataset.get("row_count") or 0)
            if lost > 0 and start.get("row_count"):
                out["solutions_intro"] += f" Au total, {_count(lost, 'ligne a été retirée', 'lignes ont été retirées')} sur {fmt_number(start['row_count'])}."
        elif problems:
            out["solutions_intro"] = "Aucune correction n'a encore été appliquée : les résultats ci-dessous portent sur les données telles qu'elles ont été reçues."

        remaining = [a for a in now.get("anomalies") or [] if a.get("status", "ouverte") == "ouverte" and a.get("severity") in ("bloquante", "importante") and a.get("family") != "personnelles"]
        notes = []
        if remaining:
            names = [p["title"][0].lower() + p["title"][1:] for fam, items in _by_family(remaining) if (p := _problem(fam, items))][:3]
            notes.append(f"Il reste {_count(len(remaining), 'point')} à vérifier{' : ' if len(remaining) == 1 else ', notamment '}{' ; '.join(names)}.")
        if any(s.get("operation") == "impute" for s in steps):
            notes.append("Une partie des valeurs a été estimée : les ordres de grandeur sont fiables, le détail ligne à ligne l'est moins.")
        if after is not None and after < 70:
            notes.append(f"Avec une fiabilité de {round(after)} sur 100, ces résultats donnent une direction, pas une certitude.")
        out["limits"] = " ".join(notes)

    if path and with_messages:
        main = _headline(path, columns, period, currency, today)
        messages = [main] if main else []
        try:
            found = discover(path, columns, today=today)["insights"]
        except PlanError:
            found = []
        roles = {c["name"]: str(c.get("semantic_role") or "") for c in columns}
        seen: set[str] = set()
        for i in found:
            # Un message par type et par mesure : trois idées fortes valent mieux que dix.
            key = f"{i['kind']}"
            m = _message(i, roles) if key not in seen else None
            if m:
                seen.add(key)
                messages.append(m)
        if len(messages) < 3:
            messages += _leaders(path, columns, today)[: 3 - len(messages)]
        out["messages"] = messages[:5]
    return out
