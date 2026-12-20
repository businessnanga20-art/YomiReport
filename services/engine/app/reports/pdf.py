# ruff: noqa: E501
"""Rendu PDF : gabarits Jinja2 (HTML + CSS) convertis par WeasyPrint.

WeasyPrint est importé à la demande : il dépend de bibliothèques système
(Pango) installées dans l'image Docker du moteur.
"""

from __future__ import annotations

import base64
from functools import lru_cache
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup

from app.analysis.executor import fmt_number
from app.reports.builder import SEVERITY_LABELS, ReportDocument

TEMPLATES = Path(__file__).parent / "templates"
LOGO_TYPES = {"image/png", "image/jpeg", "image/webp", "image/svg+xml"}


class PdfUnavailable(RuntimeError):
    """WeasyPrint (ou ses bibliothèques système) n'est pas disponible."""


@lru_cache(maxsize=1)
def _env() -> Environment:
    env = Environment(
        loader=FileSystemLoader(str(TEMPLATES)),
        autoescape=select_autoescape(["html", "xml"]),
        trim_blocks=True,
        lstrip_blocks=True,
    )
    env.filters["num"] = lambda v, kind="number": fmt_number(v, kind)
    env.filters["svg"] = lambda s: Markup(s or "")  # SVG produit par app.reports.svg (textes échappés)
    env.globals["SEVERITY_LABELS"] = SEVERITY_LABELS
    return env


def logo_data_uri(data: bytes | None, mime: str | None) -> str | None:
    if not data or mime not in LOGO_TYPES or len(data) > 2 * 1024 * 1024:
        return None
    return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"


def render_html(doc: ReportDocument) -> str:
    """HTML complet du rapport (PDF d'activité ou PDF d'audit)."""
    template = "audit.html" if doc.kind == "audit" else "report.html"
    css = (TEMPLATES / "report.css").read_text(encoding="utf-8")
    return _env().get_template(template).render(doc=doc, css=Markup(css))


def html_to_pdf(html: str) -> bytes:
    try:
        from weasyprint import HTML  # import tardif : dépend de Pango
    except (ImportError, OSError) as exc:  # pragma: no cover - dépend de l'environnement
        raise PdfUnavailable(
            "La génération PDF n'est pas disponible sur ce serveur (bibliothèques système manquantes)."
        ) from exc
    return HTML(string=html, base_url=str(TEMPLATES)).write_pdf()


def render_pdf(doc: ReportDocument) -> bytes:
    return html_to_pdf(render_html(doc))
