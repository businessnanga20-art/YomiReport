"""Modèles de données de la lecture de fichiers."""

from __future__ import annotations

from dataclasses import dataclass, field

import pandas as pd
from pydantic import BaseModel, Field


class SheetInfo(BaseModel):
    name: str
    rows: int
    cols: int
    has_merged_cells: bool = False
    multiple_tables_suspected: bool = False


class MergedRange(BaseModel):
    """Plage de cellules fusionnées. Indices 0-based dans la grille brute de la feuille."""

    ref: str
    first_row: int
    last_row: int
    first_col: int
    last_col: int
    data_rows: list[int] = Field(default_factory=list, description="Lignes du DataFrame concernées")
    columns: list[str] = Field(default_factory=list, description="Colonnes du DataFrame concernées")


class TableBlock(BaseModel):
    """Bloc de données séparé des autres par des lignes ou colonnes vides."""

    start_row: int  # ligne du DataFrame (0-based)
    end_row: int  # inclusive
    start_col: int
    end_col: int  # inclusive
    header_like: bool = False  # la première ligne du bloc ressemble à une ligne d'en-tête


class RawMeta(BaseModel):
    """Métadonnées de lecture nécessaires aux contrôles de structure (STR)."""

    source_format: str
    sheet_name: str | None = None
    encoding: str | None = None
    delimiter: str | None = None
    decimal_separator: str | None = None
    quote_char: str | None = None
    header_row: int | None = Field(
        None,
        description="Index 0-based de la ligne d'en-tête dans la grille brute (None : absente)",
    )
    header_detected: bool = True
    header_raw: list[str | None] = Field(default_factory=list)
    rows_above_header: list[list[str | None]] = Field(default_factory=list)
    header_multirow: bool = False
    header_candidates: list[int] = Field(default_factory=list)
    first_data_row: int = Field(
        0, description="Index brut de la ligne correspondant à la ligne 0 du DataFrame"
    )
    merged_ranges: list[MergedRange] = Field(default_factory=list)
    table_blocks: list[TableBlock] = Field(default_factory=list)
    text_numeric_cells: dict[str, list[int]] = Field(
        default_factory=dict, description="Excel : lignes où un nombre est stocké comme texte"
    )
    native_date_columns: list[str] = Field(default_factory=list)
    total_rows: int = 0
    total_columns: int = 0


class FileInspection(BaseModel):
    """Aperçu avant import (section 4)."""

    filename: str
    format: str
    size_bytes: int
    sheets: list[SheetInfo] = Field(default_factory=list)
    selected_sheet: str | None = None
    encoding: str | None = None
    delimiter: str | None = None
    decimal_separator: str | None = None
    quote_char: str | None = None
    header_row: int | None = None
    columns: list[str] = Field(default_factory=list)
    detected_types: dict[str, str] = Field(default_factory=dict)
    preview_rows: list[list[str | None]] = Field(default_factory=list)
    total_rows: int = 0
    total_columns: int = 0
    warnings: list[str] = Field(default_factory=list)


@dataclass
class RawTable:
    """Table lue sans aucune conversion de type : toutes les cellules sont du texte ou ``None``."""

    df: pd.DataFrame
    meta: RawMeta
    sheets: list[SheetInfo] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
