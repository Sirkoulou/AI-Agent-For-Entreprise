"""Conversation persistence, role-scoped document access, and RAG orchestration."""
from __future__ import annotations

import json
import logging
import re
import sqlite3
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from threading import Event
from typing import Any, Callable, Mapping, Sequence

from app.config import get_settings
from app.rag.context import (
    context_messages,
    context_state,
    contextual_retrieval_query,
    decode_cache,
    fit_imported_context,
)
from app.rag.embeddings import embed_texts
from app.rag.generation import GenerationOutcome, generate_answer
from app.rag.retrieval import retrieve
from app.rag.vectorstore import get_document_passages
from app.services.faq import DEFAULT_FAQ
from app.services.roles import connection_scope, require_login

logger = logging.getLogger(__name__)

OUT_OF_CORPUS = "Je n'ai pas trouvé cette information dans les documents auxquels vous avez accès."
OUT_OF_CORPUS_DETAIL = "Essayez de reformuler votre question, ou contactez un administrateur si le document devrait exister."
UNAVAILABLE_MESSAGE = "Le modèle est temporairement indisponible. Réessayez dans quelques instants."
SLOW_MESSAGE = "La réponse prend plus de temps que prévu. Le modèle est très sollicité."
class ConversationError(ValueError):
    """Raised when a requested conversation action is invalid."""


class ConversationReadOnly(PermissionError):
    """Raised when a message is sent to a closed conversation."""


@dataclass(frozen=True)
class ChatResult:
    conversation_id: int
    message_id: int
    status: str
    content: str
    sources: list[dict[str, Any]]
    is_read_only: bool


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _owned_conversation(
    conn: sqlite3.Connection,
    user_id: int,
    conversation_id: int,
) -> sqlite3.Row:
    row = conn.execute(
        "SELECT * FROM conversations WHERE id=? AND user_id=?",
        (conversation_id, user_id),
    ).fetchone()
    if row is None:
        raise ConversationError("Conversation not found.")
    return row


def _create_conversation(
    conn: sqlite3.Connection,
    user_id: int,
    title: str,
    imported_from_id: int | None = None,
) -> int:
    conn.execute(
        "UPDATE conversations SET is_archived=1 WHERE user_id=? AND is_read_only=0",
        (user_id,),
    )
    cursor = conn.execute(
        """
        INSERT INTO conversations(user_id,title,imported_from_id)
        VALUES (?,?,?)
        """,
        (user_id, title, imported_from_id),
    )
    if cursor.lastrowid is None:
        raise RuntimeError("SQLite did not return a conversation id.")
    conversation_id = int(cursor.lastrowid)
    conn.execute(
        """
        INSERT INTO conversation_context(conversation_id,summary,cache_json,token_count)
        VALUES (?, '', ?, 0)
        """,
        (conversation_id, json.dumps({"summary": "", "messages": []})),
    )
    return conversation_id


def create_conversation(user_id: int, title: str = "Nouvelle discussion") -> int:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        return _create_conversation(conn, user_id, title.strip() or "Nouvelle discussion")


def continue_in_new_conversation(user_id: int, conversation_id: int) -> int:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        source = _owned_conversation(conn, user_id, conversation_id)
        if not (source["is_read_only"] or source["is_archived"]):
            raise ConversationError("Only a context-limited conversation can be continued.")
        context = conn.execute(
            "SELECT summary,cache_json,token_count FROM conversation_context WHERE conversation_id=?",
            (conversation_id,),
        ).fetchone()
        if context is None:
            raise RuntimeError("Conversation context is missing.")
        imported = fit_imported_context(
            context["cache_json"],
            int(get_settings().context_token_limit),
        )
        new_id = _create_conversation(
            conn,
            user_id,
            "Nouvelle discussion",
            imported_from_id=conversation_id,
        )
        conn.execute(
            """
            UPDATE conversation_context
            SET summary=?,cache_json=?,token_count=?
            WHERE conversation_id=?
            """,
            (imported.summary, imported.as_json(), imported.token_count, new_id),
        )
        return new_id


def open_conversation(user_id: int, conversation_id: int, *, archive: bool = False) -> dict[str, Any]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        conversation = _owned_conversation(conn, user_id, conversation_id)
        if archive and not conversation["is_read_only"]:
            conn.execute("UPDATE conversations SET is_archived=1 WHERE id=?", (conversation_id,))
        return _conversation_data(conn, conversation_id, user_id=user_id)


def _enrich_cited_sources(
    conn: sqlite3.Connection,
    user_id: int | None,
    cited_sources: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if user_id is None or not cited_sources:
        return cited_sources
    needs_lookup = any(
        isinstance(item, dict)
        and item.get("doc_id") is None
        and item.get("file_id") is None
        and str(item.get("title") or "").strip()
        for item in cited_sources
    )
    if not needs_lookup:
        return cited_sources
    folder_ids = _authorized_folder_ids(conn, user_id)
    if not folder_ids:
        return cited_sources
    marks = ",".join("?" for _ in folder_ids)
    rows = conn.execute(
        f"""
        SELECT id,title FROM documents
        WHERE folder_id IN ({marks})
        ORDER BY id
        """,
        folder_ids,
    ).fetchall()
    doc_ids_by_title: dict[str, int] = {}
    for row in rows:
        key = str(row["title"]).strip().casefold()
        if key and key not in doc_ids_by_title:
            doc_ids_by_title[key] = int(row["id"])
    enriched: list[dict[str, Any]] = []
    for item in cited_sources:
        if not isinstance(item, dict):
            enriched.append(item)
            continue
        copy = dict(item)
        if copy.get("doc_id") is None and copy.get("file_id") is None:
            matched_id = doc_ids_by_title.get(str(copy.get("title") or "").strip().casefold())
            if matched_id is not None:
                copy["doc_id"] = matched_id
        enriched.append(copy)
    return enriched


def _conversation_data(
    conn: sqlite3.Connection,
    conversation_id: int,
    *,
    user_id: int | None = None,
) -> dict[str, Any]:
    conversation = conn.execute(
        """
        SELECT c.*,source.title AS imported_from_title,ctx.summary,ctx.cache_json,ctx.token_count
        FROM conversations c
        LEFT JOIN conversations source ON source.id=c.imported_from_id
        LEFT JOIN conversation_context ctx ON ctx.conversation_id=c.id
        WHERE c.id=?
        """,
        (conversation_id,),
    ).fetchone()
    if conversation is None:
        raise ConversationError("Conversation not found.")
    data = dict(conversation)
    messages = conn.execute(
        "SELECT id,author,kind,content,cited_sources,created_at FROM messages WHERE conversation_id=? ORDER BY id",
        (conversation_id,),
    ).fetchall()
    data["messages"] = [
        {
            **dict(message),
            "cited_sources": _enrich_cited_sources(
                conn,
                user_id,
                json.loads(message["cited_sources"] or "[]"),
            ),
        }
        for message in messages
    ]
    data["is_read_only"] = bool(data["is_read_only"] or data["is_archived"])
    data["context_cache"] = decode_cache(data.pop("cache_json", None))
    return data


def get_conversation(user_id: int, conversation_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        _owned_conversation(conn, user_id, conversation_id)
        return _conversation_data(conn, conversation_id, user_id=user_id)


def list_conversations(user_id: int, search: str = "") -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        query = """
            SELECT c.id,c.title,c.created_at,c.updated_at,c.is_read_only,c.is_archived,
                   c.imported_from_id,ctx.token_count
            FROM conversations c
            LEFT JOIN conversation_context ctx ON ctx.conversation_id=c.id
            WHERE c.user_id=?
        """
        params: list[Any] = [user_id]
        if search.strip():
            needle = f"%{search.strip()}%"
            query += """
                AND (
                    c.title LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM messages m
                        WHERE m.conversation_id=c.id AND m.content LIKE ?
                    )
                )
            """
            params.extend((needle, needle))
        query += " ORDER BY c.updated_at DESC,c.id DESC"
        return [dict(row) for row in conn.execute(query, params).fetchall()]


def rename_conversation(user_id: int, conversation_id: int, title: str) -> None:
    clean_title = title.strip()
    if not clean_title:
        raise ValueError("A conversation title cannot be empty.")
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        _owned_conversation(conn, user_id, conversation_id)
        conn.execute(
            "UPDATE conversations SET title=?,updated_at=? WHERE id=?",
            (clean_title[:120], _now(), conversation_id),
        )


def delete_conversation(user_id: int, conversation_id: int) -> None:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        _owned_conversation(conn, user_id, conversation_id)
        conn.execute(
            "UPDATE conversations SET imported_from_id=NULL WHERE imported_from_id=?",
            (conversation_id,),
        )
        conn.execute("DELETE FROM conversations WHERE id=?", (conversation_id,))


def _authorized_folder_ids(conn: sqlite3.Connection, user_id: int) -> list[int]:
    access = conn.execute(
        """
        SELECT r.is_admin
        FROM users u JOIN roles r ON r.id=u.role_id
        WHERE u.id=? AND u.approval_status='approved'
          AND u.deleted_at IS NULL AND u.deactivated_at IS NULL
        """,
        (user_id,),
    ).fetchone()
    if access is None:
        raise PermissionError("An active account is required.")
    if access["is_admin"]:
        rows = conn.execute(
            "SELECT id FROM knowledge_folders WHERE is_hidden=0 ORDER BY id"
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT rf.folder_id AS id
            FROM role_folders rf
            JOIN users u ON u.role_id=rf.role_id
            JOIN knowledge_folders f ON f.id=rf.folder_id
            WHERE u.id=?
              AND f.is_hidden=0
            ORDER BY rf.folder_id
            """,
            (user_id,),
        ).fetchall()
    return [int(row["id"]) for row in rows]


def _model_config(conn: sqlite3.Connection) -> dict[str, Any]:
    row = conn.execute(
        """
        SELECT model_name,temperature,top_p,repeat_penalty,max_tokens,confidence_threshold
        FROM llm_config WHERE id=1
        """
    ).fetchone()
    if row is None:
        raise RuntimeError("LLM configuration is not initialized.")
    return dict(row)


def _record_unanswered(conn: sqlite3.Connection, question: str, now: str) -> None:
    existing = conn.execute(
        """
        SELECT id FROM unanswered_questions
        WHERE lower(question)=lower(?) AND status!='handled'
        """,
        (question,),
    ).fetchone()
    if existing is None:
        conn.execute(
            """
            INSERT INTO unanswered_questions(question,occurrences,last_asked_at)
            VALUES (?,1,?)
            """,
            (question, now),
        )
    else:
        conn.execute(
            """
            UPDATE unanswered_questions
            SET occurrences=occurrences+1,last_asked_at=?
            WHERE id=?
            """,
            (now, existing["id"]),
        )


def _save_turn(
    user_id: int,
    conversation_id: int,
    question: str,
    answer: str,
    kind: str,
    sources: Sequence[Mapping[str, Any]],
    previous_cache: str | None,
    *,
    unanswered: bool,
) -> tuple[int, bool]:
    now = _now()
    new_messages = [
        {"role": "user", "content": question},
        {"role": "assistant", "content": answer, "sources": list(sources)},
    ]
    state = context_state(
        previous_cache,
        new_messages,
        int(get_settings().context_token_limit),
    )
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        conversation = _owned_conversation(conn, user_id, conversation_id)
        if conversation["is_read_only"] or conversation["is_archived"]:
            raise ConversationReadOnly("This conversation is read-only.")
        cursor = conn.execute(
            """
            INSERT INTO messages(conversation_id,author,kind,content,cited_sources,created_at)
            VALUES (?, 'assistant', ?, ?, ?, ?)
            """,
            (
                conversation_id,
                kind,
                answer,
                json.dumps(list(sources), ensure_ascii=False),
                now,
            ),
        )
        conn.execute(
            """
            INSERT INTO conversation_context(conversation_id,summary,cache_json,token_count)
            VALUES (?,?,?,?)
            ON CONFLICT(conversation_id) DO UPDATE SET
                summary=excluded.summary,cache_json=excluded.cache_json,token_count=excluded.token_count
            """,
            (conversation_id, state.summary, state.as_json(), state.token_count),
        )
        conn.execute(
            """
            UPDATE conversations SET updated_at=?,is_read_only=?
            WHERE id=?
            """,
            (now, int(state.is_read_only), conversation_id),
        )
        if unanswered:
            _record_unanswered(conn, question, now)
        if cursor.lastrowid is None:
            raise RuntimeError("SQLite did not return a message id.")
        return int(cursor.lastrowid), state.is_read_only


def _unique_citation_sources(
    sources: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    unique_sources: list[dict[str, Any]] = []
    seen: set[tuple[str, int, int]] = set()
    for source in sources:
        page = int(source.get("page") or 0)
        page_end = int(source.get("page_end") or page)
        key = (str(source.get("title") or "").strip(), page, page_end)
        if key not in seen:
            seen.add(key)
            unique_sources.append(dict(source))
    return unique_sources


def _build_cited_entry(
    source: Mapping[str, Any],
    title: str,
    page_num: int,
) -> dict[str, Any]:
    entry: dict[str, Any] = {"title": title, "page": page_num}
    doc_id = source.get("doc_id")
    if doc_id is None:
        doc_id = source.get("document_id")
    if doc_id is not None:
        entry["doc_id"] = int(doc_id)
    if source.get("file_id") is not None:
        entry["file_id"] = int(source["file_id"])
    return entry


_GREETING_RE = re.compile(
    r"^\s*(?:bonjour|salut|bonsoir|coucou|hello|hi|hey|merci(?:\s+beaucoup)?|de\s+rien|au\s+revoir|bonne\s+journ[ée]e|[çc]a\s+va)\b[\s!.,?]*$",
    re.IGNORECASE,
)
_REFUSAL_RE = re.compile(
    r"(?:n'ai pas trouv[ée]|ne suffisent pas|pas d'information|aucune information|temporairement indisponible|impossible de r[ée]pondre)",
    re.IGNORECASE,
)


def _normalize_generated_markup(text: str) -> str:
    """Remove editor/transport escapes from prose without touching code fences."""
    parts = re.split(r"(```[\s\S]*?```)", text)
    for index in range(0, len(parts), 2):
        parts[index] = parts[index].replace("&#x20;", " ").replace("&nbsp;", " ")
        parts[index] = re.sub(r"\\(?=\||\r?$)", "", parts[index], flags=re.MULTILINE)
    return "".join(parts).strip()
_FRENCH_STOPWORDS = frozenset(
    {
        "afin",
        "ainsi",
        "alors",
        "apres",
        "avec",
        "avoir",
        "cette",
        "ceux",
        "chez",
        "comme",
        "contre",
        "dans",
        "depuis",
        "deux",
        "donc",
        "dont",
        "elle",
        "elles",
        "encore",
        "entre",
        "etat",
        "etait",
        "etre",
        "fait",
        "faire",
        "faut",
        "grace",
        "hors",
        "il",
        "ils",
        "inclut",
        "juste",
        "laquelle",
        "lequel",
        "lesquelles",
        "lesquels",
        "leur",
        "leurs",
        "mais",
        "meme",
        "memes",
        "moins",
        "nous",
        "parce",
        "parmi",
        "passe",
        "pendant",
        "peut",
        "peuvent",
        "plus",
        "pour",
        "pourquoi",
        "pres",
        "quand",
        "quel",
        "quelle",
        "quelles",
        "quels",
        "quoi",
        "sans",
        "sera",
        "seront",
        "sont",
        "sous",
        "soit",
        "suivant",
        "sur",
        "tandis",
        "tous",
        "tout",
        "toute",
        "toutes",
        "tres",
        "trop",
        "vers",
        "voici",
        "voila",
        "votre",
        "vous",
    }
)


def _content_tokens(text: str) -> set[str]:
    normalized = unicodedata.normalize("NFKD", text)
    ascii_text = "".join(ch for ch in normalized if not unicodedata.combining(ch)).lower()
    return {
        token
        for token in re.findall(r"[a-z0-9]{4,}", ascii_text)
        if token not in _FRENCH_STOPWORDS
    }


def _infer_used_sources(
    question: str,
    answer: str,
    available_sources: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    if not answer.strip() or not available_sources:
        return []
    if _GREETING_RE.match(question.strip()) or _GREETING_RE.match(answer.strip()):
        return []
    if _REFUSAL_RE.search(answer):
        return []

    answer_tokens = _content_tokens(answer)
    if not answer_tokens:
        return []

    scored: list[tuple[int, float, int, dict[str, Any]]] = []
    for index, source in enumerate(available_sources):
        title = str(source.get("title") or "").strip()
        if not title:
            continue
        passage_tokens = _content_tokens(str(source.get("text") or "")) | _content_tokens(title)
        overlap = len(answer_tokens & passage_tokens)
        if overlap < 2:
            continue
        score = float(source.get("score") or 0.0)
        page_num = max(1, int(source.get("page") or 1))
        scored.append((overlap, score, -index, _build_cited_entry(source, title, page_num)))

    if not scored:
        return []

    scored.sort(reverse=True)
    best_overlap = scored[0][0]
    min_overlap = max(2, best_overlap // 2)
    inferred: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for overlap, _score, _neg_idx, entry in scored:
        if overlap < min_overlap:
            continue
        title_key = str(entry["title"]).casefold()
        if title_key in seen_titles:
            continue
        seen_titles.add(title_key)
        inferred.append(entry)
        if len(inferred) >= 3:
            break
    return inferred


def resolve_answer_sources(
    question: str,
    answer: str,
    available_sources: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    cited = _sources_cited_in_answer(answer, list(available_sources))
    if cited:
        return cited
    return _infer_used_sources(question, answer, available_sources)


def _sources_cited_in_answer(
    answer: str,
    available_sources: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Extract sources that are cited in the answer text."""
    if not answer:
        return []
    cited: list[dict[str, Any]] = []
    seen: set[str] = set()
    sources_section_match = re.search(
        r"Sources(?:\s+utilis[ée]es|\s+cit[ée]es)?\s*[:：]([\s\S]+)$",
        answer,
        re.IGNORECASE,
    )
    sources_section = sources_section_match.group(1) if sources_section_match else ""
    for source in available_sources:
        title = str(source.get("title") or "").strip()
        if not title:
            continue
        # Format: "Titre, p. N", "Titre, page N", "Titre (page N)" or "Titre N"
        patterns = [
            rf"{re.escape(title)}\s*[,:]?\s*(?:p\.?|pages?)\s*(\d+)",
            rf"{re.escape(title)}\s*\(\s*(?:p\.?|page)\s*(\d+)\s*\)",
            rf"{re.escape(title)}\s+(\d+)",
        ]
        matched_page: int | None = None
        for pattern in patterns:
            match = re.search(pattern, answer, re.IGNORECASE)
            if match:
                matched_page = max(1, int(match.group(1)))
                break
        if matched_page is None and sources_section:
            if re.search(
                rf"(?<!\w){re.escape(title)}(?:\.(?:pdf|docx|txt|xls|xlsx|csv))?(?!\w)",
                sources_section,
                re.IGNORECASE,
            ):
                matched_page = max(1, int(source.get("page") or 1))
        if matched_page is not None:
            key = f"{title}:{matched_page}"
            if key not in seen:
                seen.add(key)
                cited.append(_build_cited_entry(source, title, matched_page))
    return cited


def ask_question(
    user_id: int,
    question: str,
    conversation_id: int | None = None,
    *,
    locale: str = "fr",
    collection: Any | None = None,
    embedder: Callable[[list[str]], list[list[float]]] | None = None,
    ollama_client: Any | None = None,
    on_token: Callable[[str], None] | None = None,
    on_progress: Callable[[str], None] | None = None,
    cancel_event: Event | None = None,
) -> ChatResult:
    clean_question = question.strip()
    if not clean_question:
        raise ValueError("A question cannot be empty.")

    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        if conversation_id is None:
            conversation_id = _create_conversation(conn, user_id, clean_question[:80])
        conversation = _owned_conversation(conn, user_id, conversation_id)
        if conversation["is_read_only"] or conversation["is_archived"]:
            raise ConversationReadOnly("This conversation is read-only.")
        context_row = conn.execute(
            "SELECT cache_json FROM conversation_context WHERE conversation_id=?",
            (conversation_id,),
        ).fetchone()
        previous_cache = context_row["cache_json"] if context_row else None
        folder_ids = _authorized_folder_ids(conn, user_id)
        config = _model_config(conn)
        now = _now()
        conn.execute(
            """
            INSERT INTO messages(conversation_id,author,kind,content,created_at)
            VALUES (?,'user','text',?,?)
            """,
            (conversation_id, clean_question, now),
        )

    summary, prior_messages = context_messages(previous_cache)
    retrieval_query = contextual_retrieval_query(clean_question, prior_messages)
    if on_progress:
        on_progress("retrieval")
    passages = retrieve(
        retrieval_query,
        folder_ids,
        collection=collection,
        embedder=embedder or embed_texts,
    )
    passage_sources = [passage.as_source() for passage in passages]
    best_score = max((passage.score for passage in passages), default=0.0)
    from app.services.files import conversation_private_passages

    private_passages = conversation_private_passages(
        user_id,
        conversation_id,
        retrieval_query,
    )
    if best_score < float(config["confidence_threshold"]) and not private_passages:
        answer = f"{OUT_OF_CORPUS}\n\n{OUT_OF_CORPUS_DETAIL}"
        message_id, read_only = _save_turn(
            user_id,
            conversation_id,
            clean_question,
            answer,
            "out_of_corpus",
            [],
            previous_cache,
            unanswered=True,
        )
        return ChatResult(conversation_id, message_id, "out_of_corpus", answer, [], read_only)

    available_passages = (
        private_passages
        if best_score < float(config["confidence_threshold"])
        else [*private_passages, *passage_sources]
    )

    if on_progress:
        on_progress("generation")
    settings = get_settings()
    outcome: GenerationOutcome
    if cancel_event and cancel_event.is_set():
        outcome = GenerationOutcome("cancelled", "")
    else:
        outcome = generate_answer(
            clean_question,
            available_passages,
            context=prior_messages,
            summary=summary,
            model_config=config,
            client=ollama_client,
            locale=locale,
            timeout_s=settings.ollama_request_timeout_s,
            slow_after_s=settings.ollama_slow_after_s,
            on_token=on_token,
            cancel_event=cancel_event,
        )
    if outcome.status == "cancelled":
        raw_answer = _normalize_generated_markup(outcome.text)
        answer = raw_answer or "Génération arrêtée."
        kind = "text" if raw_answer else "error"
    elif outcome.status == "unavailable":
        raw_answer = ""
        answer = UNAVAILABLE_MESSAGE
        kind = "error"
    elif outcome.status == "slow" and not outcome.text:
        raw_answer = ""
        answer = SLOW_MESSAGE
        kind = "error"
    elif outcome.status == "slow":
        raw_answer = _normalize_generated_markup(outcome.text)
        answer = f"{raw_answer}\n\n{SLOW_MESSAGE}"
        kind = "error"
    else:
        raw_answer = _normalize_generated_markup(outcome.text)
        answer = raw_answer
        kind = "text"
        if not answer.strip():
            raw_answer = ""
            answer = UNAVAILABLE_MESSAGE
            outcome = GenerationOutcome("unavailable", "")
            kind = "error"

    sources = (
        resolve_answer_sources(clean_question, raw_answer, available_passages)
        if raw_answer.strip()
        else []
    )

    message_id, read_only = _save_turn(
        user_id,
        conversation_id,
        clean_question,
        answer,
        kind,
        sources,
        previous_cache,
        unanswered=False,
    )
    return ChatResult(conversation_id, message_id, outcome.status, answer, sources, read_only)


def get_faq_questions(user_id: int) -> list[str]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        role = conn.execute(
            """
            SELECT r.is_base,r.is_admin FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.id=?
            """,
            (user_id,),
        ).fetchone()
        # Base users (stagiaires) and admins both see the FAQ in chat
        if role is None or (not role["is_base"] and not role["is_admin"]):
            return []
        rows = conn.execute("SELECT text FROM faq_questions ORDER BY position,id").fetchall()
        return [row["text"] for row in rows] or list(DEFAULT_FAQ)


def list_role_documents(user_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        folder_ids = _authorized_folder_ids(conn, user_id)
        if not folder_ids:
            return []
        marks = ",".join("?" for _ in folder_ids)
        rows = conn.execute(
            f"""
            SELECT d.id,d.folder_id,f.name AS folder_name,d.title,d.source_type,
                   d.indexing_status,d.page_count
            FROM documents d JOIN knowledge_folders f ON f.id=d.folder_id
            WHERE d.folder_id IN ({marks})
            ORDER BY f.name,d.title
            """,
            folder_ids,
        ).fetchall()
        return [dict(row) for row in rows]


def get_role_document(user_id: int, document_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        folder_ids = _authorized_folder_ids(conn, user_id)
        if not folder_ids:
            raise PermissionError("Document access is not allowed.")
        marks = ",".join("?" for _ in folder_ids)
        row = conn.execute(
            f"""
            SELECT d.*,f.name AS folder_name
            FROM documents d JOIN knowledge_folders f ON f.id=d.folder_id
            WHERE d.id=? AND d.folder_id IN ({marks})
            """,
            (document_id, *folder_ids),
        ).fetchone()
        if row is None:
            raise PermissionError("Document access is not allowed.")
        return dict(row)


def get_role_document_content(
    user_id: int,
    document_id: int,
    page: int | None = None,
) -> list[dict[str, Any]]:
    get_role_document(user_id, document_id)
    passages = get_document_passages(document_id)
    if page is not None:
        passages = [passage for passage in passages if int(passage["page"]) == page]
    return passages


def download_role_document(user_id: int, document_id: int) -> tuple[str, bytes]:
    document = get_role_document(user_id, document_id)
    settings = get_settings()
    base = Path(settings.data_dir).resolve()
    source = Path(document["file_path"])
    path = (base / source).resolve() if not source.is_absolute() else source.resolve()
    if not path.is_relative_to(base):
        raise PermissionError("Document path is outside the configured data directory.")
    if not path.is_file():
        raise FileNotFoundError("The original document is not available.")
    return path.name, path.read_bytes()


_DOCUMENT_MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "txt": "text/plain; charset=utf-8",
}


def export_role_document(user_id: int, document_id: int) -> tuple[str, str, bytes]:
    document = get_role_document(user_id, document_id)
    stored_name, content = download_role_document(user_id, document_id)
    source_type = str(document.get("source_type") or "").strip().lower().lstrip(".")
    title = str(document.get("title") or "").strip()
    filename = f"{title}.{source_type}" if title and source_type else stored_name
    media_type = _DOCUMENT_MEDIA_TYPES.get(source_type, "application/octet-stream")
    return filename, media_type, content
