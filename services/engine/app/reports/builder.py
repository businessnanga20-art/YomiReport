# ruff: noqa: E501
"""Construction du contenu d'un rapport (section 8) à partir des données déjà chargées.

Indépendant de Supabase : le traitement (``app/jobs/report_job.py``) charge les
lignes en base puis appelle :func:`build_document`. Les mêmes objets servent au
PDF (gabarits Jinja2), au classeur Excel et au contexte agrégé envoyé à l'IA.
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from app.analysis.columns import schema_columns
from app.analysis.executor import fmt_number, run_plan
from app.analysis.periods import MONTHS_SHORT_FR
from app.analysis.plan import Period, PlanError, parse_plan
from app.audit.models import FAMILY_LABELS
from app.indicators import IndicatorDefinition, compute_indicators
from app.indicators.models import Thresholds
from app.privacy.masking import is_sensitive_role, mask_value
from app.reports.svg import chart_for_result, gauge_chart

DEFAULT_BRAND = "#4338CA"
MAX_TABLE_ROWS = 30
MAX_ITEMS = 40
MAX_INDICATORS = 60

SEVERITIES = ("bloquante", "importante", "mineure")
SEVERITY_LABELS = {"bloquante": "Bloquante", "importante": "Importante", "mineure": "Mineure"}
DIMENSION_LABELS = {
    "completude": "Complétude",
    "validite": "Validité",
    "unicite": "Unicité",
    "coherence": "Cohérence",
    "exactitude": "Exactitude plausible",
    "conformite": "Conformité structurelle",
}
ROLE_LABELS = {
    "identifiant": "Identifiant",
    "date": "Date",
    "montant": "Montant",
    "quantite": "Quantité",
    "prix_unitaire": "Prix unitaire",
    "pourcentage": "Pourcentage",
    "categorie": "Catégorie",
    "region": "Région",
    "ville": "Ville",
    "pays": "Pays",
    "sexe": "Sexe",
    "age": "Âge",
    "date_naissance": "Date de naissance",
    "telephone": "Téléphone",
    "email": "E-mail",
    "nom_personne": "Nom de personne",
    "produit": "Produit",
    "client": "Client",
    "fournisseur": "Fournisseur",
    "employe": "Employé",
    "departement": "Département / service",
    "poste": "Poste / fonction",
    "salaire": "Salaire",
    "date_embauche": "Date d'embauche",
    "date_sortie": "Date de sortie",
    "statut": "Statut",
    "cible": "Cible (objectif)",
    "realise": "Réalisé",
    "latitude": "Latitude",
    "longitude": "Longitude",
    "texte_libre": "Texte libre",
    "autre": "Autre",
}
TYPE_LABELS = {
    "texte": "Texte",
    "entier": "Entier",
    "decimal": "Décimal",
    "date": "Date",
    "booleen": "Oui/Non",
    "mixte": "Mixte",
    "vide": "Vide",
}
KIND_TITLES = {
    "pdf": "Rapport d'activité",
    "excel": "Rapport Excel",
    "presentation": "Présentation",
    "audit": "Rapport d'audit de la qualité des données",
}


class ReportError(ValueError):
    """Erreur affichable telle quelle (français)."""


# --------------------------------------------------------------------------- formats


def fmt_date(d: dt.date | dt.datetime | str | None) -> str:
    """« 14 déc. 2026 »."""
    if d is None:
        return "—"
    if isinstance(d, str):
        try:
            d = dt.datetime.fromisoformat(d.replace("Z", "+00:00"))
        except ValueError:
            return d
    return f"{d.day} {MONTHS_SHORT_FR[d.month - 1]} {d.year}"


def fmt_value(value: Any, fmt: str = "nombre", unit: str | None = None, currency: str | None = None) -> str:
    """Valeur d'indicateur : nombre, pourcentage (valeur entre 0 et 1) ou montant."""
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float)):
        return "—" if value is None else str(value)
    if fmt == "pourcentage":
        return fmt_number(value, "percent")
    text = fmt_number(round(value, 2) if abs(value) < 1000 else round(value))
    suffix = unit or (currency if fmt == "monnaie" else None)
    return f"{text} {suffix}" if suffix else text


def fmt_pct(value: Any) -> str:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return "—"
    sign = "+" if value > 0 else ("−" if value < 0 else "")
    return f"{sign}{fmt_number(abs(value), 'percent')}"


def fmt_cell(value: Any, col: dict[str, Any]) -> str:
    if col.get("role") == "dimension" or not isinstance(value, (int, float)) or isinstance(value, bool):
        return "—" if value is None else str(value)
    typ = col.get("type")
    if col.get("compare") == "pct":
        return fmt_pct(value)
    if typ == "percent":
        return fmt_number(value, "percent")
    if typ == "points":
        sign = "+" if value > 0 else ("−" if value < 0 else "")
        return f"{sign}{fmt_number(abs(value) * 100)} pts"
    if col.get("compare") == "diff":
        sign = "+" if value > 0 else ("−" if value < 0 else "")
        return f"{sign}{fmt_number(abs(value))}"
    return fmt_number(value)


def period_label(period: dict[str, Any] | None) -> str | None:
    if not period:
        return None
    if period.get("label"):
        return str(period["label"])
    rel = {
        "last_7_days": "7 derniers jours",
        "last_30_days": "30 derniers jours",
        "last_90_days": "90 derniers jours",
        "last_12_months": "12 derniers mois",
        "this_month": "Mois en cours",
        "last_month": "Mois dernier",
        "this_quarter": "Trimestre en cours",
        "last_quarter": "Trimestre dernier",
        "this_semester": "Semestre en cours",
        "last_semester": "Semestre dernier",
        "this_year": "Année en cours",
        "last_year": "Année dernière",
    }
    if period.get("relative"):
        return rel.get(str(period["relative"]), str(period["relative"]))
    start, end = period.get("start"), period.get("end")
    if start and end:
        return f"du {fmt_date(start)} au {fmt_date(end)}"
    if start:
        return f"à partir du {fmt_date(start)}"
    if end:
        return f"jusqu'au {fmt_date(end)}"
    return None


def brand_color(value: str | None) -> str:
    if isinstance(value, str) and len(value) == 7 and value.startswith("#"):
        try:
            int(value[1:], 16)
            return value.upper()
        except ValueError:
            pass
    return DEFAULT_BRAND


def tint(color: str, ratio: float) -> str:
    """Couleur éclaircie (mélange avec le blanc), pour les fonds légers."""
    c = brand_color(color)
    r, g, b = (int(c[i : i + 2], 16) for i in (1, 3, 5))
    mix = [round(v + (255 - v) * ratio) for v in (r, g, b)]
    return "#" + "".join(f"{v:02X}" for v in mix)


# --------------------------------------------------------------------------- modèle


@dataclass
class Kpi:
    id: str
    name: str
    value: float | None
    value_text: str
    format: str = "nombre"
    unit: str | None = None
    previous: float | None = None
    previous_text: str | None = None
    diff: float | None = None
    pct: float | None = None
    pct_text: str | None = None
    status: str | None = None
    target_text: str | None = None
    progress: float | None = None
    periods: dict[str, Any] | None = None
    error: str | None = None


@dataclass
class Section:
    id: str
    title: str
    chart: str | None = None
    chart_svg: str = ""
    headers: list[str] = field(default_factory=list)
    rows: list[list[str]] = field(default_factory=list)
    total_rows: int = 0
    summary: str | None = None
    method: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    note: str | None = None
    error: str | None = None
    result: dict[str, Any] | None = None
    kpi_text: str | None = None
    source: str | None = None


@dataclass
class QualitySection:
    score: float | None
    gauge_svg: str
    audit_date: str | None
    anomaly_count: int
    dimensions: list[tuple[str, float | None]]
    by_severity: dict[str, int]
    open_by_severity: dict[str, int]
    by_family: list[dict[str, Any]]
    corrections: list[dict[str, Any]]
    remaining: list[dict[str, Any]]
    history: list[dict[str, Any]]
    sampling_note: str | None = None


@dataclass
class Commentary:
    summary: str = ""
    strengths: list[str] = field(default_factory=list)
    attention: list[str] = field(default_factory=list)
    source: str = "automatique"  # automatique | ia | utilisateur

    def to_dict(self) -> dict[str, Any]:
        return {
            "summary": self.summary,
            "strengths": "\n".join(self.strengths),
            "attention": "\n".join(self.attention),
            "source": self.source,
        }


@dataclass
class ReportDocument:
    kind: str
    title: str
    subtitle: str | None
    organization: str
    brand: str
    logo_data_uri: str | None
    period_label: str | None
    generated_at: dt.datetime
    dataset_name: str | None
    version_number: int | None
    row_count: int | None
    column_count: int | None
    kpis: list[Kpi]
    sections: list[Section]
    comparisons: list[Kpi]
    quality: QualitySection | None
    dictionary: list[dict[str, Any]]
    methodology: list[str]
    commentary: Commentary
    sensitive_columns: set[str]
    warnings: list[str] = field(default_factory=list)
    colors: list[str] = field(default_factory=list)
    footer: str | None = None
    brief: dict[str, Any] | None = None

    @property
    def footer_css(self) -> str:
        """Pied de page comme chaîne CSS : tout caractère spécial devient un code, rien ne s'échappe."""
        text = self.footer or "Réalisé avec YomiReport"
        return '"' + "".join(c if c.isascii() and (c.isalnum() or c == " ") else f"\\{ord(c):x} " for c in text) + '"'

    @property
    def generated_label(self) -> str:
        return fmt_date(self.generated_at)

    @property
    def brand_light(self) -> str:
        return tint(self.brand, 0.9)

    @property
    def brand_soft(self) -> str:
        return tint(self.brand, 0.75)


@dataclass
class ReportInputs:
    """Tout ce qu'il faut pour construire un rapport (lignes déjà lues en base)."""

    kind: str
    title: str
    organization: dict[str, Any]
    dataset: dict[str, Any] | None = None
    path: Path | None = None
    columns: list[dict[str, Any]] = field(default_factory=list)
    indicators: list[dict[str, Any]] = field(default_factory=list)
    items: list[dict[str, Any]] = field(default_factory=list)
    period: dict[str, Any] | None = None
    compare_previous: bool = True
    audit: dict[str, Any] | None = None
    anomalies: list[dict[str, Any]] = field(default_factory=list)
    steps: list[dict[str, Any]] = field(default_factory=list)
    history: list[dict[str, Any]] = field(default_factory=list)
    commentary: dict[str, Any] | None = None
    subtitle: str | None = None
    logo_data_uri: str | None = None
    resolve_path: Callable[[str], Path | None] | None = None
    dataset_names: dict[str, str] = field(default_factory=dict)
    today: dt.date | None = None
    now: dt.datetime | None = None
    project: dict[str, Any] | None = None
    first_state: dict[str, Any] | None = None  # audit de la version importée : {score, row_count, anomalies}
    story: dict[str, Any] | None = None  # présentation relue du tableau de bord choisi
    include_quality: bool = True
    include_dictionary: bool = True


# --------------------------------------------------------------------------- indicateurs


def _plan_of(definition: Any) -> Any:
    if isinstance(definition, dict) and isinstance(definition.get("plan"), dict):
        return definition["plan"]
    return definition


def _float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _thresholds(raw: Any) -> Thresholds | None:
    if not isinstance(raw, dict) or not raw:
        return None
    try:
        return Thresholds.model_validate({k: raw.get(k) for k in ("direction", "green", "orange") if raw.get(k) is not None})
    except ValidationError:
        return None


def _with_period(plan_data: Any, period: Period | None, schema: dict[str, str]) -> Any:
    """Applique la période du rapport (prioritaire : regénération d'un modèle sur une nouvelle période)."""
    plan = parse_plan(plan_data)
    if period is None or period.column not in schema:
        return plan
    return plan.model_copy(update={"period": period})


def _kpi(item: dict[str, Any], currency: str | None) -> Kpi:
    fmt = item.get("format") or "nombre"
    unit = item.get("unit")
    if not item.get("ok"):
        return Kpi(id=item["id"], name=item.get("name") or "Indicateur", value=None, value_text="—", format=fmt, unit=unit, error=item.get("error"))
    value = item.get("value")
    k = Kpi(
        id=item["id"],
        name=item.get("name") or "Indicateur",
        value=value if isinstance(value, (int, float)) else None,
        value_text=fmt_value(value, fmt, unit, currency),
        format=fmt,
        unit=unit,
        previous=item.get("previous"),
        diff=item.get("diff"),
        pct=item.get("pct"),
        status=item.get("status"),
        progress=item.get("progress"),
        periods=item.get("periods"),
    )
    if item.get("previous") is not None:
        k.previous_text = fmt_value(item.get("previous"), fmt, unit, currency)
    if isinstance(item.get("pct"), (int, float)):
        k.pct_text = fmt_pct(item["pct"])
    target = item.get("target")
    if isinstance(target, (int, float)):
        k.target_text = fmt_number(target) + (" %" if fmt == "pourcentage" else (f" {unit}" if unit else ""))
    return k


def _section_from_result(
    ident: str,
    title: str,
    result: dict[str, Any],
    chart: str | None,
    brand: str | list[str],
    note: str | None,
    sensitive: set[str],
    source: str | None = None,
) -> Section:
    cols = result.get("columns") or []
    rows = result.get("rows") or []
    chart = (None if chart == "auto" else chart) or result.get("chart")
    # Libellés de groupes issus de colonnes personnelles : masqués dans le rapport aussi.
    masked_rows = _mask_rows(cols, rows, sensitive)
    masked = masked_rows is not rows
    shown = {**result, "rows": masked_rows}
    if masked:
        # Le résumé automatique cite le premier groupe en clair : il est retiré.
        shown["summary"] = None
    s = Section(
        id=ident,
        title=title,
        chart=chart,
        chart_svg=chart_for_result(shown, chart, brand),
        headers=[str(c.get("label") or c.get("key")) for c in cols],
        rows=[[fmt_cell(r.get(c["key"]), c) for c in cols] for r in masked_rows[:MAX_TABLE_ROWS]],
        total_rows=len(rows),
        summary=shown.get("summary") or None,
        method=list(result.get("method") or []) if isinstance(result.get("method"), list) else [str(result.get("method"))] if result.get("method") else [],
        warnings=list(result.get("warnings") or []),
        note=(note or "").strip() or None,
        result=shown,
        source=source,
    )
    dims = [c for c in cols if c.get("role") == "dimension"]
    measures = [c for c in cols if c.get("role") == "measure"]
    if not dims and measures and rows:
        m = next((c for c in measures if c.get("compare") in (None, "b")), measures[0])
        s.kpi_text = fmt_cell(rows[0].get(m["key"]), m)
    return s


def _mask_rows(cols: list[dict[str, Any]], rows: list[dict[str, Any]], sensitive: set[str]) -> list[dict[str, Any]]:
    keys = [c["key"] for c in cols if c.get("role") == "dimension" and c.get("column") in sensitive]
    if not keys:
        return rows
    out = []
    for r in rows:
        rr = dict(r)
        for k in keys:
            rr[k] = mask_value(rr.get(k)) if rr.get(k) is not None else None
        out.append(rr)
    return out


def sensitive_columns(columns: list[dict[str, Any]]) -> set[str]:
    return {
        str(c["name"])
        for c in columns
        if c.get("name") and (c.get("is_sensitive") or is_sensitive_role(c.get("semantic_role")))
    }


# --------------------------------------------------------------------------- qualité


def build_quality(inputs: ReportInputs, brand: str) -> QualitySection | None:
    audit = inputs.audit
    if not audit or audit.get("status") not in (None, "termine"):
        return None
    score = audit.get("quality_score")
    score = float(score) if score is not None else None
    dims = audit.get("dimension_scores") or {}
    summary = audit.get("summary") or {}
    anomalies = inputs.anomalies
    by_sev = {s: sum(1 for a in anomalies if a.get("severity") == s) for s in SEVERITIES}
    open_sev = {s: sum(1 for a in anomalies if a.get("severity") == s and a.get("status", "ouverte") == "ouverte") for s in SEVERITIES}
    families: dict[str, dict[str, Any]] = {}
    for a in anomalies:
        fam = str(a.get("family") or "autre")
        f = families.setdefault(fam, {"family": fam, "label": FAMILY_LABELS.get(fam, fam), "total": 0, "open": 0, **{s: 0 for s in SEVERITIES}, "rows": 0})
        f["total"] += 1
        f[a.get("severity", "mineure")] = f.get(a.get("severity", "mineure"), 0) + 1
        f["rows"] += int(a.get("affected_rows") or 0)
        if a.get("status", "ouverte") == "ouverte":
            f["open"] += 1
    order = list(FAMILY_LABELS)
    by_family = sorted(families.values(), key=lambda f: order.index(f["family"]) if f["family"] in order else 99)

    from app.transforms import describe_step

    corrections = []
    for st in inputs.steps:
        step = {"op": st.get("operation"), "params": st.get("params") or {}}
        corrections.append(
            {
                "description": describe_step(step),
                "rows": st.get("rows_affected"),
                "date": fmt_date(st.get("applied_at")),
            }
        )
    sev_rank = {s: i for i, s in enumerate(SEVERITIES)}
    remaining = [
        {
            "code": a.get("code"),
            "title": a.get("title") or a.get("code"),
            "severity": a.get("severity"),
            "severity_label": SEVERITY_LABELS.get(a.get("severity", ""), a.get("severity")),
            "family": FAMILY_LABELS.get(a.get("family", ""), a.get("family")),
            "columns": ", ".join(a.get("column_names") or []),
            "rows": int(a.get("affected_rows") or 0),
            "action": _suggested_action(a),
        }
        for a in sorted(
            (a for a in anomalies if a.get("status", "ouverte") == "ouverte"),
            key=lambda a: (sev_rank.get(a.get("severity", ""), 9), -int(a.get("affected_rows") or 0)),
        )
    ]
    history = [
        {"version": h.get("version_number"), "score": float(h["quality_score"]) if h.get("quality_score") is not None else None, "date": fmt_date(h.get("created_at")), "note": h.get("note")}
        for h in inputs.history
    ]
    return QualitySection(
        score=score,
        gauge_svg=gauge_chart(score, brand=brand, label="Score de qualité sur 100"),
        audit_date=fmt_date(audit.get("finished_at") or audit.get("created_at")),
        anomaly_count=len(anomalies),
        dimensions=[(DIMENSION_LABELS.get(k, k), float(dims[k]) if isinstance(dims.get(k), (int, float)) else None) for k in DIMENSION_LABELS],
        by_severity=by_sev,
        open_by_severity=open_sev,
        by_family=by_family,
        corrections=corrections,
        remaining=remaining,
        history=history,
        sampling_note=summary.get("sampling_note") if summary.get("sampled") else None,
    )


def _suggested_action(anomaly: dict[str, Any]) -> str:
    steps = anomaly.get("suggested_steps") or []
    if isinstance(steps, list) and steps:
        first = steps[0]
        if isinstance(first, dict):
            label = first.get("label") or first.get("description")
            if label:
                return str(label)
            try:
                from app.transforms import describe_step

                return describe_step({"op": first.get("op"), "params": first.get("params") or {}})
            except Exception:  # pragma: no cover - description seulement
                return "Correction proposée dans le plan de correction."
    return "Vérification manuelle recommandée."


# --------------------------------------------------------------------------- dictionnaire


def build_dictionary(columns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for c in sorted(columns, key=lambda c: c.get("position") or 0):
        prof = c.get("profile") or {}
        missing = prof.get("missing_rate")
        sensitive = bool(c.get("is_sensitive")) or is_sensitive_role(c.get("semantic_role"))
        out.append(
            {
                "name": c.get("name"),
                "type": TYPE_LABELS.get(c.get("detected_type") or "", c.get("detected_type") or "—"),
                "role": ROLE_LABELS.get(c.get("semantic_role") or "", "Non défini") if c.get("semantic_role") else "Non défini",
                "missing": fmt_number(float(missing), "percent") if isinstance(missing, (int, float)) else "—",
                "missing_rate": float(missing) if isinstance(missing, (int, float)) else None,
                "distinct": prof.get("distinct_count"),
                "sensitive": sensitive,
            }
        )
    return out


# --------------------------------------------------------------------------- assemblage


def build_document(inputs: ReportInputs, progress: Callable[[int, str], None] | None = None) -> ReportDocument:
    """Calcule indicateurs et éléments, puis assemble le rapport. Lève ReportError si rien n'est exploitable."""

    def step(pct: int, label: str) -> None:
        if progress:
            progress(pct, label)

    org = inputs.organization or {}
    brand = brand_color(org.get("brand_color"))
    colors = [c for c in org.get("brand_palette") or [] if brand_color(c) == str(c).upper()]
    chart_brand = colors or brand
    currency = org.get("default_currency")
    today = inputs.today or dt.date.today()
    now = inputs.now or dt.datetime.now(dt.UTC)
    sensitive = sensitive_columns(inputs.columns)
    period = Period.model_validate(inputs.period) if inputs.period else None
    warnings: list[str] = []

    kpis: list[Kpi] = []
    sections: list[Section] = []
    if inputs.kind != "audit":
        # --- indicateurs enregistrés
        if inputs.indicators and inputs.path is not None:
            step(20, "Calcul des indicateurs…")
            schema = schema_columns(inputs.path)
            defs: list[IndicatorDefinition] = []
            errors: list[Kpi] = []
            for row in inputs.indicators[:MAX_INDICATORS]:
                ident = str(row.get("id"))
                try:
                    plan = _with_period(_plan_of(row.get("definition")), period, schema)
                    defs.append(
                        IndicatorDefinition(
                            id=ident,
                            name=str(row.get("name") or "Indicateur")[:200],
                            plan=plan,
                            format=row.get("format") if row.get("format") in ("nombre", "pourcentage", "monnaie") else "nombre",
                            unit=row.get("unit"),
                            target=_float(row.get("target")),
                            thresholds=_thresholds(row.get("thresholds")),
                        )
                    )
                except (PlanError, ValidationError, ValueError) as exc:
                    msg = str(exc) if isinstance(exc, PlanError) else "Définition de l'indicateur invalide."
                    errors.append(Kpi(id=ident, name=str(row.get("name") or "Indicateur"), value=None, value_text="—", error=msg))
            results = compute_indicators(defs, inputs.path, compare_previous=inputs.compare_previous, today=today) if defs else []
            for r in results:
                if r.get("kind") == "table" and r.get("ok"):
                    sections.append(_section_from_result(r["id"], r.get("name") or "Indicateur", r["result"], None, chart_brand, None, sensitive))
                else:
                    kpis.append(_kpi(r, currency))
            kpis.extend(errors)

        # --- éléments ajoutés (tableau de bord, assistant)
        items = inputs.items[:MAX_ITEMS]
        for i, item in enumerate(items):
            step(40 + int(30 * i / max(1, len(items))), f"Calcul des analyses ({i + 1}/{len(items)})…")
            ident = str(item.get("id") or f"element_{i + 1}")
            title = str(item.get("title") or f"Analyse {i + 1}")[:200]
            ds_id = item.get("dataset_id")
            path = None
            if ds_id and inputs.resolve_path is not None:
                path = inputs.resolve_path(str(ds_id))
            elif inputs.path is not None and (not ds_id or (inputs.dataset and ds_id == inputs.dataset.get("id"))):
                path = inputs.path
            if path is None:
                sections.append(Section(id=ident, title=title, error="Le jeu de données de cette analyse n'est plus disponible.", note=item.get("note")))
                continue
            try:
                raw = item.get("plan")
                if item.get("chart") == "auto" and isinstance(raw, dict):
                    raw = {k: v for k, v in raw.items() if k != "chart"}
                plan = _with_period(raw, period, schema_columns(path))
                result = run_plan(plan, path, today=today)
            except PlanError as exc:
                sections.append(Section(id=ident, title=title, error=str(exc), note=item.get("note")))
                continue
            source = inputs.dataset_names.get(str(ds_id)) if ds_id else None
            sections.append(_section_from_result(ident, title, result, item.get("chart"), chart_brand, item.get("note"), sensitive, source))

        if not kpis and not sections:
            raise ReportError(
                "Ce rapport ne contient encore aucun indicateur ni aucune analyse. "
                "Ajoutez des indicateurs, un tableau de bord ou des analyses avant de le générer."
            )
        failed = [k for k in kpis if k.error] + [s for s in sections if s.error]
        if failed and len(failed) == len(kpis) + len(sections):
            first = failed[0].error
            raise ReportError(
                "Aucun indicateur n'a pu être calculé sur ce fichier. "
                f"Vérifiez qu'il a la même structure que le rapport d'origine. Détail : {first}"
            )
        if failed:
            warnings.append(f"{len(failed)} élément(s) n'ont pas pu être calculés : ils sont signalés dans le rapport.")

    step(72, "Synthèse de la qualité des données…")
    quality = build_quality(inputs, brand) if (inputs.include_quality or inputs.kind == "audit") else None
    if inputs.kind == "audit" and quality is None:
        raise ReportError("Aucun audit terminé pour cette version : lancez l'audit de qualité avant de générer ce rapport.")

    comparisons = [k for k in kpis if k.previous is not None and not k.error]
    ds = inputs.dataset or {}
    plabel = period_label(inputs.period)
    if not plabel:
        p = next((k.periods for k in kpis if k.periods), None)
        if p and isinstance(p.get("b"), dict):
            plabel = p["b"].get("label")

    doc = ReportDocument(
        kind=inputs.kind,
        title=(inputs.title or KIND_TITLES.get(inputs.kind, "Rapport"))[:200],
        subtitle=(inputs.subtitle or "").strip() or None,
        organization=str(org.get("name") or "Organisation"),
        brand=brand,
        logo_data_uri=inputs.logo_data_uri,
        period_label=plabel,
        generated_at=now,
        dataset_name=ds.get("name"),
        version_number=ds.get("version_number"),
        row_count=ds.get("row_count"),
        column_count=ds.get("column_count"),
        kpis=kpis,
        sections=sections,
        comparisons=comparisons,
        quality=quality,
        dictionary=build_dictionary(inputs.columns) if inputs.include_dictionary else [],
        methodology=[],
        commentary=Commentary(),
        sensitive_columns=sensitive,
        warnings=warnings,
        colors=colors,
        footer=(org.get("brand_footer") or "").strip() or None,
    )
    doc.brief = _brief(inputs, today)
    from app.reports.commentary import auto_commentary, commentary_from_config

    doc.commentary = commentary_from_config(inputs.commentary) or auto_commentary(doc)
    doc.methodology = methodology(doc)
    return doc


def _brief(inputs: ReportInputs, today: dt.date | None) -> dict[str, Any] | None:
    """Contexte, données, problèmes et solutions, dans l'ordre où un dirigeant les attend."""
    if inputs.kind == "audit" or not inputs.path or not inputs.dataset:
        return None
    from app.insights.brief import build_brief

    current = None
    if inputs.audit:
        score = inputs.audit.get("quality_score")
        current = {"score": float(score) if score is not None else None, "row_count": inputs.dataset.get("row_count"), "anomalies": inputs.anomalies}
    brief = build_brief(
        inputs.path,
        organization=str(inputs.organization.get("name") or "L'organisation"),
        project=inputs.project,
        dataset=inputs.dataset,
        columns=[{**c, "distinct": (c.get("profile") or {}).get("distinct_count")} for c in inputs.columns],
        first=inputs.first_state or current,
        current=current,
        steps=inputs.steps,
        currency=inputs.organization.get("default_currency"),
        today=today,
        with_quality=inputs.include_quality,
        # Les messages portent sur tout le fichier : hors sujet si le rapport vise une période.
        with_messages=not inputs.period,
    )
    if inputs.story:
        kept = ("context", "data", "facts", "problems_intro", "problems", "solutions_intro", "solutions", "limits")
        brief |= {k: inputs.story[k] for k in kept if k in inputs.story and (inputs.include_quality or k in ("context", "data", "facts"))}
        if not inputs.period and inputs.story.get("messages"):
            brief["messages"] = inputs.story["messages"]
    return brief


def methodology(doc: ReportDocument) -> list[str]:
    lines = []
    if doc.dataset_name:
        size = ""
        if doc.row_count is not None:
            size = f" ({fmt_number(doc.row_count)} lignes, {fmt_number(doc.column_count or 0)} colonnes)"
        version = f", version {doc.version_number}" if doc.version_number else ""
        lines.append(f"Source : jeu de données « {doc.dataset_name} »{version}{size}.")
    if doc.period_label:
        lines.append(f"Période analysée : {doc.period_label}.")
    if doc.comparisons:
        lines.append("Chaque évolution compare la période analysée à la période précédente de même durée.")
    lines.append(
        "Les calculs portent sur la totalité des lignes retenues, sans échantillonnage. Les filtres et regroupements "
        "utilisés sont indiqués sous chaque analyse, ce qui permet de refaire le calcul."
    )
    if doc.quality:
        lines.append(
            "Le score de qualité (sur 100) combine six dimensions : complétude, validité, unicité, cohérence, "
            "exactitude plausible et conformité structurelle, pondérées par la gravité des anomalies."
        )
    if doc.sensitive_columns:
        lines.append("Les données personnelles (noms, téléphones, e-mails…) ne figurent pas dans ce rapport : elles sont masquées.")
    source = {
        "ia": "Le résumé a été préparé avec l'aide d'une IA, à partir des seuls totaux et moyennes.",
        "utilisateur": "Le résumé a été rédigé par l'équipe.",
    }.get(doc.commentary.source, "Les textes ont été préparés automatiquement par YomiReport à partir des chiffres de ce rapport.")
    lines.append(source)
    return lines
