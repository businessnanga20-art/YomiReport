"""Rapports (section 8) : PDF d'activité, classeur Excel, PDF d'audit, commentaires."""

from app.reports.builder import (
    Commentary,
    ReportDocument,
    ReportError,
    ReportInputs,
    build_document,
)
from app.reports.commentary import ai_context, auto_commentary, draft_commentary
from app.reports.excel import build_workbook
from app.reports.pdf import PdfUnavailable, render_html, render_pdf
from app.reports.pptx import build_presentation

__all__ = [
    "Commentary",
    "PdfUnavailable",
    "ReportDocument",
    "ReportError",
    "ReportInputs",
    "ai_context",
    "auto_commentary",
    "build_document",
    "build_presentation",
    "build_workbook",
    "draft_commentary",
    "render_html",
    "render_pdf",
]
