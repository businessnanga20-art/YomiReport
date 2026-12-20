"""Appels à l'IA (Claude) — uniquement avec des contextes agrégés et masqués.

Règles (CLAUDE.md) :
- l'IA ne reçoit jamais de données personnelles brutes : structure, statistiques
  agrégées et exemples masqués seulement (``app.ai.context``) ;
- l'IA ne produit jamais de code exécuté : elle renvoie des objets JSON validés
  par des schémas pydantic, que le moteur exécute avec des opérations connues ;
- le modèle vient de ``ANTHROPIC_MODEL`` (jamais en dur).
"""

from app.ai.client import AIError, AIResult, ai_available, complete_json, complete_text
from app.ai.context import dataset_context, mask_examples

__all__ = [
    "AIError",
    "AIResult",
    "ai_available",
    "complete_json",
    "complete_text",
    "dataset_context",
    "mask_examples",
]
