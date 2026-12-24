"""Plan de correction : opérations, recettes et export de scripts (section 6).

API publique :

- ``apply_step(df, step) -> StepResult``
- ``preview_step(df, step, sample_size=20) -> dict``
- ``apply_recipe(df, steps) -> RecipeResult``
- ``describe_step(step) -> str``
- ``SAFE_OPS`` / ``is_safe_step(step)``
- ``to_python_script(steps, source_filename, read_options) -> str``
- ``to_r_script(steps, source_filename, read_options) -> str``
"""

from . import ops_core, ops_more, ops_text  # noqa: F401  (enregistrement des opérations)
from .base import OPERATIONS, Operation, TransformError, normalize_step, validate_step
from .engine import (
    SAFE_OPS,
    RecipeResult,
    StepResult,
    apply_recipe,
    apply_step,
    describe_step,
    is_safe_step,
    json_value,
    list_operations,
    preview_step,
)
from .kernels import read_raw_file
from .scripts import to_python_script, to_r_script

__all__ = [
    "OPERATIONS",
    "SAFE_OPS",
    "Operation",
    "RecipeResult",
    "StepResult",
    "TransformError",
    "apply_recipe",
    "apply_step",
    "describe_step",
    "is_safe_step",
    "json_value",
    "list_operations",
    "normalize_step",
    "preview_step",
    "read_raw_file",
    "to_python_script",
    "to_r_script",
    "validate_step",
]
