"""Grounded Ollama generation and explicit model/timeout states."""
from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass
from threading import Event
from typing import Any, Callable, Iterable, Mapping, Protocol, Sequence

import httpx

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = (
    "Vous êtes l'assistant interne d'AI-Entreprise. Répondez uniquement à partir des extraits "
    "fournis et du contexte de cette conversation. Si les extraits ne suffisent pas, dites-le "
    "sans deviner. Pour une salutation ou un remerciement, répondez naturellement sans "
    "utiliser les extraits. Si la question fait référence à « ce sujet », « cela », "
    "« le document » ou une formulation équivalente, utilisez les échanges précédents "
    "pour identifier le sujet au lieu de demander inutilement une précision. "
    "Pour toute réponse utilisant les documents, terminez "
    "par une section « Sources utilisées : » et listez chaque source réellement utilisée "
    "sous la forme « Titre du document, p. N ». Ne listez jamais un extrait simplement "
    "parce qu'il a été fourni : il doit avoir servi à formuler la réponse. "
    "Pour un tableau, utilisez uniquement un tableau Markdown GFM avec une ligne "
    "d'en-tête et une ligne de séparation, sans antislash devant les caractères Markdown. "
    "Vous pouvez créer des schémas, diagrammes et graphiques : ne dites jamais que vous "
    "ne pouvez pas les créer et ne remplacez pas le rendu demandé par un tableau. "
    "Pour un schéma ou un diagramme, utilisez un bloc ```mermaid avec `flowchart TD`, "
    "`flowchart LR`, `sequenceDiagram` ou `classDiagram`, des identifiants simples et "
    "des libellés courts. Pour un diagramme de classes, déclarez les classes, attributs, "
    "méthodes et relations Mermaid utiles. Pour un graphique "
    "quantitatif, utilisez un bloc ```chart contenant uniquement un JSON avec `type` "
    "(`bar`, `line` ou `pie`), `title` facultatif, `labels` et `datasets` ; chaque dataset "
    "contient `label` et `data`. Pour un graphique circulaire, utilisez uniquement des "
    "valeurs numériques présentes dans les extraits ; n'inventez pas de pourcentages. "
    "Répondez à la question courante en priorité, sans recopier une réponse précédente, "
    "les marqueurs « Sources conservées » ou les messages d'état de génération. "
    "N'utilisez ces formats que lorsqu'ils rendent la réponse plus compréhensible."
)

_VISUAL_REQUEST = re.compile(
    r"\b(?:je veux|peux[- ]tu|peut[- ]tu|fais(?:-moi)?|faire|crée?|créer|"
    r"génère?|générer|produis?|produire|affiche?r?|montre?r?)\b"
    r".{0,100}\b(?:tableau|graphique|diagramme|schéma|schema|camembert|"
    r"circulaire|courbe|histogramme|barres|graphe)\b",
    re.IGNORECASE | re.DOTALL,
)
_VISUAL_META_REQUEST = re.compile(
    r"\b(?:pourquoi|quel est le problème|ce genre de réponse|cette réponse|"
    r"corrige?r?|ça ne marche pas|cela ne fonctionne pas|ne fonctionne plus)\b",
    re.IGNORECASE,
)


def _structured_format_instruction(question: str) -> str:
    if not _VISUAL_REQUEST.search(question):
        return ""
    if _VISUAL_META_REQUEST.search(question) and not re.search(
        r"\b(?:je veux|peux[- ]tu|peut[- ]tu|fais(?:-moi)?|génère?(?:-moi)?|"
        r"produis?(?:-moi)?|affiche?(?:-moi)?)\b",
        question,
        re.IGNORECASE,
    ):
        return ""
    return (
        "Consigne de format prioritaire pour cette demande : elle attend un rendu visuel ou "
        "structuré. Il est interdit de répondre par un refus lié à tes capacités. Pour un "
        "tableau, produis un tableau GFM complet avec en-tête et séparateur. Pour un schéma "
        "ou diagramme, produis un unique bloc ```mermaid valide. Pour un graphique, produis "
        "un unique bloc ```chart contenant le JSON demandé. N'émets jamais les séquences "
        "échappées `\\|`, `&#x20;` ou une ligne de tableau isolée. Si les données nécessaires "
        "ne figurent pas dans les extraits, explique précisément quelles données manquent, "
        "sans inventer de valeurs."
    )


@dataclass(frozen=True)
class GenerationOutcome:
    status: str
    text: str


class OllamaStreamClient(Protocol):
    def chat(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        options: dict[str, Any],
        stream: bool,
    ) -> Iterable[Any]: ...


def build_messages(
    question: str,
    passages: Sequence[Mapping[str, Any]],
    context: Sequence[Mapping[str, str]] = (),
    summary: str = "",
    locale: str = "fr",
) -> list[dict[str, str]]:
    language_instruction = (
        "Répondez en français."
        if locale != "en"
        else "Answer in clear English. Keep document titles and quoted source names in their original form."
    )
    messages = [{"role": "system", "content": f"{SYSTEM_PROMPT}\n\n{language_instruction}"}]
    if summary.strip():
        messages.append({"role": "system", "content": f"Résumé de la discussion : {summary}"})
    messages.extend({"role": item["role"], "content": item["content"]} for item in context)
    excerpts = "\n\n".join(
        f"[{passage['title']}, p. {passage['page']}]\n{passage['text']}"
        for passage in passages
    )
    format_instruction = _structured_format_instruction(question)
    question_block = f"Question : {question}"
    if format_instruction:
        question_block = f"{format_instruction}\n\n{question_block}"
    messages.append(
        {
            "role": "user",
            "content": f"Extraits autorisés :\n{excerpts}\n\n{question_block}",
        }
    )
    return messages


def _content(chunk: Any) -> str:
    if isinstance(chunk, str):
        return chunk
    if isinstance(chunk, Mapping):
        message = chunk.get("message", {})
        return str(message.get("content", "")) if isinstance(message, Mapping) else ""
    message = getattr(chunk, "message", None)
    return str(getattr(message, "content", "")) if message is not None else ""


def generate_answer(
    question: str,
    passages: Sequence[Mapping[str, Any]],
    *,
    context: Sequence[Mapping[str, str]] = (),
    summary: str = "",
    model_config: Mapping[str, Any],
    locale: str = "fr",
    client: OllamaStreamClient | None = None,
    timeout_s: float = 120,
    slow_after_s: float = 20,
    on_token: Callable[[str], None] | None = None,
    cancel_event: Event | None = None,
) -> GenerationOutcome:
    if client is None:
        from app.config import get_settings
        import ollama

        active_client: OllamaStreamClient = ollama.Client(
            host=get_settings().ollama_host,
            timeout=timeout_s,
        )
    else:
        active_client = client

    started = time.monotonic()
    output: list[str] = []
    options = {
        "temperature": float(model_config["temperature"]),
        "top_p": float(model_config["top_p"]),
        "repeat_penalty": float(model_config["repeat_penalty"]),
        "num_predict": int(model_config["max_tokens"]),
    }
    try:
        if cancel_event and cancel_event.is_set():
            return GenerationOutcome("cancelled", "")
        response: Iterable[Any] = active_client.chat(
            model=str(model_config["model_name"]),
            messages=build_messages(question, passages, context, summary, locale),
            options=options,
            stream=True,
        )
        for chunk in response:
            if cancel_event and cancel_event.is_set():
                return GenerationOutcome("cancelled", "".join(output))
            text = _content(chunk)
            if text:
                output.append(text)
                if on_token:
                    on_token(text)
    except (TimeoutError, httpx.TimeoutException):
        if cancel_event and cancel_event.is_set():
            return GenerationOutcome("cancelled", "".join(output))
        logger.warning("Ollama response timed out.")
        return GenerationOutcome("slow", "".join(output))
    except (ConnectionError, httpx.NetworkError, httpx.HTTPStatusError):
        if cancel_event and cancel_event.is_set():
            return GenerationOutcome("cancelled", "".join(output))
        logger.exception("Ollama is unavailable.")
        return GenerationOutcome("unavailable", "")
    except Exception as exc:
        if type(exc).__module__.startswith("ollama"):
            logger.exception("Ollama request failed.")
            return GenerationOutcome("unavailable", "")
        raise

    return GenerationOutcome(
        "slow" if time.monotonic() - started > slow_after_s else "ok",
        "".join(output),
    )
