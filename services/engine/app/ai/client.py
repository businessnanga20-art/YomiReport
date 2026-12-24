# ruff: noqa: E501
"""Client Claude : réponses JSON validées, suivi des jetons et du coût par organisation."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any, Literal, TypeVar

import anthropic
from pydantic import BaseModel, ValidationError

from app.config import get_settings

log = logging.getLogger("yomireport.ai")

Feature = Literal["audit", "assistant", "rapport", "regle", "indicateur", "role", "outil"]
T = TypeVar("T", bound=BaseModel)

# Prix indicatifs (USD par million de jetons) pour estimer le coût affiché à l'administrateur.
# Surchargés par AI_PRICE_INPUT / AI_PRICE_OUTPUT si définis.
DEFAULT_PRICE_IN = 4.0
DEFAULT_PRICE_OUT = 20.0


class AIError(RuntimeError):
    """Erreur affichable en français."""


@dataclass
class AIResult:
    data: Any
    tokens_in: int
    tokens_out: int
    cost_usd: float
    model: str


def ai_available() -> bool:
    s = get_settings()
    return bool(s.anthropic_api_key and s.anthropic_model)


def _client() -> anthropic.Anthropic:
    s = get_settings()
    if not ai_available():
        raise AIError("L'assistant IA n'est pas encore configuré sur cette plateforme.")
    return anthropic.Anthropic(api_key=s.anthropic_api_key, timeout=120.0, max_retries=2)


def _cost(tokens_in: int, tokens_out: int) -> float:
    s = get_settings()
    pin = getattr(s, "ai_price_input", None) or DEFAULT_PRICE_IN
    pout = getattr(s, "ai_price_output", None) or DEFAULT_PRICE_OUT
    return round(tokens_in / 1e6 * pin + tokens_out / 1e6 * pout, 6)


def record_usage(
    supa: Any,
    organization_id: str | None,
    user_id: str | None,
    feature: Feature,
    result: AIResult,
) -> None:
    """Enregistre la consommation (table ai_usage) ; n'interrompt jamais le traitement."""
    if supa is None:
        return
    try:
        supa.insert(
            "ai_usage",
            {
                "organization_id": organization_id,
                "user_id": user_id,
                "feature": feature,
                "model": result.model,
                "tokens_in": result.tokens_in,
                "tokens_out": result.tokens_out,
                "cost_usd": result.cost_usd,
            },
            returning=False,
        )
    except Exception as exc:  # pragma: no cover - journalisation seulement
        log.warning("Consommation IA non enregistrée : %s", exc)


def _call(**kwargs: Any) -> Any:
    try:
        return _client().messages.parse(**kwargs) if "output_format" in kwargs else _client().messages.create(**kwargs)
    except anthropic.RateLimitError as exc:
        raise AIError("Le service d'IA est momentanément saturé. Réessayez dans une minute.") from exc
    except anthropic.APIConnectionError as exc:
        raise AIError("Le service d'IA est injoignable pour le moment.") from exc
    except anthropic.APIStatusError as exc:
        log.error("Erreur API IA %s : %s", exc.status_code, exc.message)
        raise AIError("Le service d'IA a renvoyé une erreur. Réessayez plus tard.") from exc


def _check_stop(response: Any) -> None:
    if response.stop_reason == "refusal":
        raise AIError("L'IA n'a pas pu traiter cette demande. Reformulez votre question.")
    if response.stop_reason == "max_tokens":
        raise AIError("La réponse de l'IA était trop longue. Précisez votre demande.")


def complete_json(  # noqa: UP047
    *,
    system: str,
    prompt: str,
    output: type[T],
    feature: Feature,
    supa: Any = None,
    organization_id: str | None = None,
    user_id: str | None = None,
    max_tokens: int = 16000,
    effort: Literal["low", "medium", "high"] = "medium",
) -> AIResult:
    """Réponse structurée validée par ``output`` (pydantic). Jamais de code exécuté."""
    model = get_settings().anthropic_model
    response = _call(
        model=model,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}],
        output_format=output,
        output_config={"effort": effort},
    )
    _check_stop(response)
    parsed = getattr(response, "parsed_output", None)
    if parsed is None:
        text = next((b.text for b in response.content if b.type == "text"), "")
        try:
            parsed = output.model_validate(json.loads(text))
        except (ValueError, ValidationError) as exc:
            raise AIError("La réponse de l'IA n'a pas le format attendu. Réessayez.") from exc
    usage = response.usage
    result = AIResult(parsed, usage.input_tokens, usage.output_tokens, _cost(usage.input_tokens, usage.output_tokens), model)
    record_usage(supa, organization_id, user_id, feature, result)
    return result


def complete_text(
    *,
    system: str,
    prompt: str,
    feature: Feature,
    supa: Any = None,
    organization_id: str | None = None,
    user_id: str | None = None,
    max_tokens: int = 8000,
    effort: Literal["low", "medium", "high"] = "low",
) -> AIResult:
    """Texte libre en français (explications, commentaires de rapport)."""
    model = get_settings().anthropic_model
    response = _call(
        model=model,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}],
        output_config={"effort": effort},
    )
    _check_stop(response)
    text = "\n".join(b.text for b in response.content if b.type == "text").strip()
    usage = response.usage
    result = AIResult(text, usage.input_tokens, usage.output_tokens, _cost(usage.input_tokens, usage.output_tokens), model)
    record_usage(supa, organization_id, user_id, feature, result)
    return result
