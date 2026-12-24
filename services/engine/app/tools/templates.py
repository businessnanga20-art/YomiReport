# ruff: noqa: E501
"""Modèles Excel prêts à remplir, avec formules, listes de choix et totaux."""

from __future__ import annotations

import datetime as dt
import io
from dataclasses import dataclass

import xlsxwriter

LAST = 201  # 200 lignes de saisie


@dataclass(frozen=True)
class Col:
    """Colonne : ``fmt`` texte|date|montant|nombre|pct ; ``formula`` avec {r} = numéro de ligne."""

    title: str
    width: int = 16
    fmt: str = "texte"
    formula: str | None = None
    choices: tuple[str, ...] = ()


@dataclass(frozen=True)
class Template:
    title: str
    columns: tuple[Col, ...]
    # (libellé, formule, format) — la feuille de saisie s'appelle toujours « Saisie ».
    summary: tuple[tuple[str, str, str], ...]


def _r(col: str) -> str:
    return f"Saisie!${col}$2:${col}${LAST}"


TEMPLATES: dict[str, Template] = {
    "ventes": Template(
        "Suivi des ventes",
        (
            Col("Date", 13, "date"),
            Col("Client", 24),
            Col("Produit", 22),
            Col("Quantité", 11, "nombre"),
            Col("Prix unitaire", 15, "montant"),
            Col("Montant", 16, "montant", '=IF(D{r}="","",D{r}*E{r})'),
            Col("Statut", 14, choices=("Payé", "En attente", "Annulé")),
        ),
        (
            (
                "Montant total (hors annulé)",
                f'=SUM({_r("F")})-SUMIF({_r("G")},"Annulé",{_r("F")})',
                "montant",
            ),
            ("Montant payé", f'=SUMIF({_r("G")},"Payé",{_r("F")})', "montant"),
            ("Montant en attente", f'=SUMIF({_r("G")},"En attente",{_r("F")})', "montant"),
            ("Nombre de ventes", f"=COUNT({_r('A')})", "nombre"),
        ),
    ),
    "stock": Template(
        "Gestion de stock",
        (
            Col("Référence", 14),
            Col("Article", 28),
            Col("Stock initial", 13, "nombre"),
            Col("Entrées", 11, "nombre"),
            Col("Sorties", 11, "nombre"),
            Col("Stock actuel", 13, "nombre", '=IF(A{r}="","",C{r}+D{r}-E{r})'),
            Col("Seuil d'alerte", 14, "nombre"),
            Col("Prix d'achat", 14, "montant"),
            Col("Valeur du stock", 16, "montant", '=IF(A{r}="","",F{r}*H{r})'),
            Col(
                "État",
                16,
                "texte",
                '=IF(A{r}="","",IF(F{r}<=0,"Rupture",IF(F{r}<=G{r},"À commander","OK")))',
            ),
        ),
        (
            ("Valeur totale du stock", f"=SUM({_r('I')})", "montant"),
            ("Articles à commander", f'=COUNTIF({_r("J")},"À commander")', "nombre"),
            ("Articles en rupture", f'=COUNTIF({_r("J")},"Rupture")', "nombre"),
        ),
    ),
    "budget": Template(
        "Budget et dépenses",
        (
            Col("Poste", 28),
            Col(
                "Catégorie",
                18,
                choices=("Personnel", "Achats", "Transport", "Loyer", "Communication", "Autre"),
            ),
            Col("Budget prévu", 16, "montant"),
            Col("Dépensé", 16, "montant"),
            Col("Reste", 16, "montant", '=IF(A{r}="","",C{r}-D{r})'),
            Col("Consommé", 12, "pct", '=IF(OR(A{r}="",N(C{r})=0),"",D{r}/C{r})'),
            Col(
                "Alerte",
                14,
                "texte",
                '=IF(F{r}="","",IF(F{r}>1,"Dépassé",IF(F{r}>=0.9,"À surveiller","OK")))',
            ),
        ),
        (
            ("Budget total", f"=SUM({_r('C')})", "montant"),
            ("Total dépensé", f"=SUM({_r('D')})", "montant"),
            ("Reste disponible", f"=SUM({_r('C')})-SUM({_r('D')})", "montant"),
            ("Part consommée", f"=IF(SUM({_r('C')})=0,0,SUM({_r('D')})/SUM({_r('C')}))", "pct"),
            ("Postes dépassés", f'=COUNTIF({_r("G")},"Dépassé")', "nombre"),
        ),
    ),
    "indicateurs": Template(
        "Suivi-évaluation de projet",
        (
            Col("Indicateur", 36),
            Col("Niveau", 14, choices=("Activité", "Produit", "Effet", "Impact")),
            Col("Unité", 12),
            Col("Valeur de départ", 15, "nombre"),
            Col("Cible", 12, "nombre"),
            Col("Valeur actuelle", 15, "nombre"),
            Col("Réalisation", 13, "pct", '=IF(OR(A{r}="",E{r}=D{r}),"",(F{r}-D{r})/(E{r}-D{r}))'),
            Col(
                "Appréciation",
                16,
                "texte",
                '=IF(G{r}="","",IF(G{r}>=1,"Atteint",IF(G{r}>=0.7,"En bonne voie","En retard")))',
            ),
            Col("Source de vérification", 30),
        ),
        (
            ("Nombre d'indicateurs", f"=COUNTA({_r('A')})", "nombre"),
            ("Indicateurs atteints", f'=COUNTIF({_r("H")},"Atteint")', "nombre"),
            ("Indicateurs en retard", f'=COUNTIF({_r("H")},"En retard")', "nombre"),
        ),
    ),
    "factures": Template(
        "Suivi des factures",
        (
            Col("N° facture", 14),
            Col("Client", 26),
            Col("Date", 13, "date"),
            Col("Échéance", 13, "date"),
            Col("Montant HT", 15, "montant"),
            Col("Taux de TVA", 12, "pct"),
            Col("Montant TTC", 15, "montant", '=IF(A{r}="","",E{r}*(1+F{r}))'),
            Col("Payé", 15, "montant"),
            Col("Reste à payer", 15, "montant", '=IF(A{r}="","",G{r}-H{r})'),
            Col(
                "Situation",
                15,
                "texte",
                '=IF(A{r}="","",IF(I{r}<=0,"Soldée",IF(AND(D{r}<>"",D{r}<TODAY()),"En retard","En cours")))',
            ),
        ),
        (
            ("Total facturé TTC", f"=SUM({_r('G')})", "montant"),
            ("Total encaissé", f"=SUM({_r('H')})", "montant"),
            ("Reste à encaisser", f"=SUM({_r('I')})", "montant"),
            ("Dont en retard", f'=SUMIF({_r("J")},"En retard",{_r("I")})', "montant"),
        ),
    ),
    "presence": Template(
        "Présence du personnel",
        (
            Col("Date", 13, "date"),
            Col("Employé", 26),
            Col("Service", 18),
            Col("Situation", 15, choices=("Présent", "Retard", "Absent", "Congé", "Maladie")),
            Col("Heures travaillées", 17, "nombre"),
            Col("Remarque", 34),
        ),
        (
            (
                "Présences (retards compris)",
                f'=COUNTIF({_r("D")},"Présent")+COUNTIF({_r("D")},"Retard")',
                "nombre",
            ),
            ("Absences", f'=COUNTIF({_r("D")},"Absent")', "nombre"),
            ("Heures travaillées", f"=SUM({_r('E')})", "nombre"),
        ),
    ),
}

_FORMATS = {
    "texte": {},
    "date": {"num_format": "dd/mm/yyyy"},
    "montant": {"num_format": "#,##0"},
    "nombre": {"num_format": "#,##0.##"},
    "pct": {"num_format": "0%"},
}


def build_template(key: str) -> bytes:
    template = TEMPLATES[key]
    buffer = io.BytesIO()
    book = xlsxwriter.Workbook(buffer, {"in_memory": True})
    head = book.add_format(
        {
            "bold": True,
            "font_color": "#FFFFFF",
            "bg_color": "#4338CA",
            "text_wrap": True,
            "valign": "vcenter",
        }
    )
    title = book.add_format({"bold": True, "font_size": 16, "font_color": "#4338CA"})
    label = book.add_format({"bottom": 1, "bottom_color": "#D9DCE8"})
    formats = {k: book.add_format(v) for k, v in _FORMATS.items()}
    computed = {k: book.add_format({**v, "bg_color": "#F3F4FB"}) for k, v in _FORMATS.items()}
    totals = {
        k: book.add_format(
            {**v, "bold": True, "bottom": 1, "bottom_color": "#D9DCE8", "align": "right"}
        )
        for k, v in _FORMATS.items()
    }

    summary = book.add_worksheet("Synthèse")
    summary.hide_gridlines(2)
    summary.set_column(0, 0, 36)
    summary.set_column(1, 1, 20)
    summary.write(0, 0, template.title, title)
    summary.write(1, 0, "Remplissez la feuille « Saisie » : les totaux se calculent seuls.")
    for i, (text, formula, fmt) in enumerate(template.summary):
        summary.write(3 + i, 0, text, label)
        summary.write_formula(3 + i, 1, formula, totals[fmt], 0)

    sheet = book.add_worksheet("Saisie")
    sheet.set_row(0, 30)
    sheet.freeze_panes(1, 0)
    sheet.autofilter(0, 0, LAST - 1, len(template.columns) - 1)
    for j, col in enumerate(template.columns):
        sheet.write(0, j, col.title, head)
        sheet.set_column(j, j, col.width, None if col.formula else formats[col.fmt])
        if col.formula:
            for i in range(1, LAST):
                sheet.write_formula(i, j, col.formula.format(r=i + 1), computed[col.fmt], "")
        if col.choices:
            sheet.data_validation(1, j, LAST - 1, j, {
                "validate": "list", "source": list(col.choices),
                "error_title": "Valeur non prévue", "error_message": "Choisissez une valeur de la liste.",
            })  # fmt: skip
        if col.fmt == "date":
            sheet.data_validation(1, j, LAST - 1, j, {
                "validate": "date", "criteria": ">", "value": dt.date(1950, 1, 1),
                "error_title": "Date non valide", "error_message": "Écrivez une date, par exemple 15/03/2026.",
            })  # fmt: skip
    book.close()
    return buffer.getvalue()
