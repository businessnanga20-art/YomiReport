"""Lecture des fichiers (Excel, CSV) et écriture Parquet."""

from app.io.models import FileInspection, MergedRange, RawMeta, RawTable, SheetInfo, TableBlock
from app.io.parquet import read_parquet, write_parquet
from app.io.reader import FileReadError, build_table, detect_header, inspect_file, read_table

__all__ = [
    "FileInspection",
    "FileReadError",
    "MergedRange",
    "RawMeta",
    "RawTable",
    "SheetInfo",
    "TableBlock",
    "build_table",
    "detect_header",
    "inspect_file",
    "read_parquet",
    "read_table",
    "write_parquet",
]
