"""Conversation-local context cache and safe context continuation."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any, Mapping, Sequence


_FOLLOW_UP_MARKERS = re.compile(
    r"\b(?:ce sujet|ce thème|ce theme|cela|ça|ca|la réponse|la reponse|"
    r"ce point|cette partie|ce document|ce fichier|le sujet|le thème|le theme|"
    r"davantage|plus précisément|plus precisement|détaill\w*|detail\w*|"
    r"développ\w*|developp\w*|approfond\w*|résum\w*|resum\w*|rapport|"
    r"synthèse|synthese|suite|ajout\w*|complét\w*|continue\w*|et pourquoi|"
    r"qu'en est-il|qu’en est-il)\b",
    re.IGNORECASE,
)
_IMPLICIT_REFERENCE_MARKERS = re.compile(
    r"\b(?:ce sujet|ce thème|ce theme|cela|ça|ca|la réponse|la reponse|"
    r"ce point|cette partie|ce document|ce fichier|le sujet|le thème|le theme|"
    r"la suite|qu'en est-il|qu’en est-il)\b",
    re.IGNORECASE,
)
_GREETING_ONLY = re.compile(
    r"^\s*(?:bonjour|salut|bonsoir|coucou|hello|hi|hey|merci|au revoir)\b",
    re.IGNORECASE,
)
_FOLLOW_UP_PREFIX = re.compile(
    r"^\s*(?:et|donc|alors|pourquoi|comment|peux|peut|qu'en|qu’en)\b",
    re.IGNORECASE,
)
_RUNTIME_STATUS_LINE = re.compile(
    r"(?:^|\n)\s*(?:La réponse prend plus de temps que prévu\. Le modèle est très sollicité\.|"
    r"Génération annulée\.)\s*(?=\n|$)",
    re.IGNORECASE,
)
_STALE_VISUAL_REFUSAL = re.compile(
    r"je suis désol[ée].{0,800}(?:je ne peux pas|impossible).{0,400}"
    r"(?:graphiques?|sch[ée]mas?|diagrammes?)",
    re.IGNORECASE | re.DOTALL,
)


def contextual_retrieval_query(
    question: str,
    context: Sequence[Mapping[str, Any]] = (),
) -> str:
    """Expand a vague follow-up with the latest explicit user subject.

    Retrieval is performed before generation and otherwise sees only the latest
    question. Keeping this expansion deterministic avoids an extra model call
    while allowing questions such as « fais un rapport sur le sujet » to find
    the documents used by the preceding turn.
    """
    clean_question = question.strip()
    if not clean_question or _GREETING_ONLY.match(clean_question):
        return clean_question

    user_questions = [
        str(item.get("content", "")).strip()
        for item in context
        if item.get("role") == "user" and str(item.get("content", "")).strip()
    ]
    if not user_questions:
        return clean_question

    words = re.findall(r"\w+", clean_question, flags=re.UNICODE)
    is_short = len(words) <= 8
    is_marker_follow_up = bool(_FOLLOW_UP_MARKERS.search(clean_question))
    is_prefix_follow_up = is_short and bool(_FOLLOW_UP_PREFIX.match(clean_question))
    if not is_marker_follow_up and not is_prefix_follow_up:
        return clean_question

    previous_subject = user_questions[-1]
    if _IMPLICIT_REFERENCE_MARKERS.search(previous_subject):
        for candidate in reversed(user_questions[:-1]):
            if not _IMPLICIT_REFERENCE_MARKERS.search(candidate):
                previous_subject = candidate
                break
    if previous_subject.casefold() == clean_question.casefold():
        return clean_question
    return (
        f"{clean_question}\n\n"
        f"Sujet explicite de l'échange précédent : {previous_subject}"
    )


@dataclass(frozen=True)
class ContextState:
    summary: str
    messages: list[dict[str, Any]]
    sources: list[dict[str, Any]]
    token_count: int
    is_read_only: bool

    def as_json(self) -> str:
        return json.dumps(
            {"summary": self.summary, "messages": self.messages, "sources": self.sources},
            ensure_ascii=False,
            separators=(",", ":"),
        )


def estimate_tokens(text: str) -> int:
    return len(re.findall(r"\w+|[^\w\s]", text, flags=re.UNICODE))


def decode_cache(cache_json: str | None) -> dict[str, Any]:
    if not cache_json:
        return {"summary": "", "messages": [], "sources": []}
    value = json.loads(cache_json)
    if not isinstance(value, dict) or not isinstance(value.get("messages", []), list):
        raise ValueError("Invalid conversation context cache.")
    sources = value.get("sources", [])
    if not isinstance(sources, list):
        raise ValueError("Invalid conversation sources cache.")
    return {
        "summary": str(value.get("summary") or ""),
        "messages": value.get("messages", []),
        "sources": sources,
    }


def _unique_sources(sources: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    unique = {}
    for source in sources:
        key = (source.get("doc_id"), source.get("page"), source.get("title"))
        unique[key] = dict(source)
    return list(unique.values())


def _truncate_tokens(text: str, limit: int) -> str:
    tokens = re.findall(r"\w+|[^\w\s]", text, flags=re.UNICODE)
    return " ".join(tokens[-limit:]) if limit > 0 else ""


def context_state(
    previous_json: str | None,
    new_messages: Sequence[Mapping[str, Any]],
    token_limit: int,
    *,
    recent_message_count: int = 12,
) -> ContextState:
    if token_limit <= 0 or recent_message_count <= 0:
        raise ValueError("Context limits must be positive.")
    prior = decode_cache(previous_json)
    messages = [*prior["messages"], *[dict(item) for item in new_messages]]
    summary = prior["summary"]
    sources = list(prior["sources"])
    for item in new_messages:
        sources.extend(item.get("sources", []))
    sources = _unique_sources(sources)

    if len(messages) > recent_message_count:
        archived = messages[:-recent_message_count]
        summary_parts = [summary] if summary else []
        summary_parts.extend(
            f"{item.get('role', 'assistant')}: {str(item.get('content', ''))}"
            for item in archived
        )
        summary = "\n".join(summary_parts)[-4000:]
        messages = messages[-recent_message_count:]

    token_count = estimate_tokens(summary) + sum(
        estimate_tokens(str(item.get("content", "")))
        for item in messages
    )
    return ContextState(summary, messages, sources, token_count, token_count > token_limit)


def fit_imported_context(cache_json: str | None, token_limit: int) -> ContextState:
    """Keep the latest exchanges writable while retaining all source citations."""
    cache = decode_cache(cache_json)
    if token_limit <= 0:
        raise ValueError("Context limit must be positive.")
    summary = cache["summary"]
    messages = [dict(item) for item in cache["messages"][-8:]]
    sources = list(cache["sources"])
    for item in cache["messages"]:
        sources.extend(item.get("sources", []))

    def count() -> int:
        return estimate_tokens(summary) + sum(
            estimate_tokens(str(item.get("content", ""))) for item in messages
        )

    while count() > token_limit and len(messages) > 2:
        messages.pop(0)
    if count() > token_limit:
        summary = ""
        remaining = token_limit
        fitted: list[dict[str, Any]] = []
        for item in reversed(messages):
            content = str(item.get("content", ""))
            kept = _truncate_tokens(content, remaining)
            if kept:
                fitted.append({**item, "content": kept})
                remaining -= estimate_tokens(kept)
            if remaining <= 0:
                break
        messages = list(reversed(fitted))
    token_count = count()
    return ContextState(
        summary,
        messages,
        _unique_sources(sources),
        token_count,
        False,
    )


def context_messages(cache_json: str | None) -> tuple[str, list[dict[str, str]]]:
    cache = decode_cache(cache_json)
    messages: list[dict[str, str]] = []
    for item in cache["messages"]:
        role = item.get("role")
        if role not in {"user", "assistant"}:
            continue
        content = str(item.get("content", ""))
        if role == "assistant" and _STALE_VISUAL_REFUSAL.search(content):
            continue
        content = _RUNTIME_STATUS_LINE.sub("\n", content)
        content = re.sub(r"(?im)^\s*Sources conservées\s*:.*$", "", content)
        content = content.replace("&#x20;", " ").replace("&nbsp;", " ")
        content = re.sub(r"\\\r?\n", "\n", content)
        content = content.replace(r"\|", "|")
        content = content.strip()
        if content:
            messages.append({"role": role, "content": content})
    return cache["summary"], messages
