'''API routes for chat and conversation management.'''

import asyncio
import json
import logging
import re
import threading
from typing import Callable, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from starlette.responses import StreamingResponse
from typing import List, Optional

from app.api.dependencies import get_current_user
from app.services.chat import (
    ask_question,
    create_conversation,
    continue_in_new_conversation,
    open_conversation,
    rename_conversation,
    delete_conversation,
    list_conversations,
    ChatResult,
)
from app.services.reports import create_report_from_message, list_reports

router = APIRouter()
logger = logging.getLogger(__name__)

REPORT_REQUEST_RE = re.compile(
    r"\b(?:rédige|genere|génère|crée|prepare|prépare|fais|faire)"
    r"\s*(?:-|–)?\s*(?:moi\s+)?(?:un|une)\s+"
    r"(?:rapport|compte rendu|synthèse|synthese)\b",
    flags=re.IGNORECASE,
)


def is_report_request(question: str) -> bool:
    """Recognize natural French requests that should create a report card."""
    return bool(REPORT_REQUEST_RE.search(question))

# Import for FAQ endpoint
from app.services.faq import DEFAULT_FAQ
from app.services.roles import connection_scope, require_login


@router.get("/chat/faq", response_model=list[str], tags=["chat"])
def get_chat_faq(user_id: int = Depends(get_current_user)):
    """Return FAQ questions visible in chat interface for all users."""
    try:
        with connection_scope() as conn:
            # Check if any FAQ questions exist in DB
            count_row = conn.execute(
                "SELECT COUNT(*) as count FROM faq_questions"
            ).fetchone()
            if count_row and count_row["count"] > 0:
                # FAQ questions exist in DB, fetch them
                require_login(user_id, conn=conn)
                rows = conn.execute(
                    "SELECT text FROM faq_questions ORDER BY position,id"
                ).fetchall()
                return [str(row["text"]) for row in rows]
            # Fallback to default FAQ
            return list(DEFAULT_FAQ)
    except Exception:
        return list(DEFAULT_FAQ)


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1, description="User's question")
    conversation_id: Optional[int] = Field(None, description="Existing conversation ID, if any")
    locale: Literal["fr", "en"] = Field("fr", description="Response language")

class AskResponse(BaseModel):
    conversation_id: int
    message_id: int
    status: str
    content: str
    sources: List[dict]
    is_read_only: bool
    report: Optional[dict] = None

@router.post("/chat/ask", response_model=AskResponse, tags=["chat"])
def chat_ask(req: AskRequest, user_id: int = Depends(get_current_user)):
    return _build_ask_response(req, user_id)


def _build_ask_response(
    req: AskRequest,
    user_id: int,
    on_token: Callable[[str], None] | None = None,
    cancel_event: threading.Event | None = None,
) -> AskResponse:
    try:
        result: ChatResult = ask_question(
            user_id=user_id,
            question=req.question,
            conversation_id=req.conversation_id,
            locale=req.locale,
            on_token=on_token,
            cancel_event=cancel_event,
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    report = None
    if is_report_request(req.question) and result.status == "ok":
        first_heading = re.search(r"^\s{0,3}#\s+(.+)$", result.content, flags=re.MULTILINE)
        report_title = first_heading.group(1).strip() if first_heading else "Rapport"
        report = create_report_from_message(
            user_id,
            result.conversation_id,
            result.message_id,
            report_title,
            result.content,
            result.sources,
        )
    return AskResponse(
        conversation_id=result.conversation_id,
        message_id=result.message_id,
        status=result.status,
        content=result.content,
        sources=result.sources,
        is_read_only=result.is_read_only,
        report=report,
    )


@router.post("/chat/ask/stream", tags=["chat"])
async def chat_ask_stream(
    req: AskRequest,
    user_id: int = Depends(get_current_user),
):
    async def event_stream():
        loop = asyncio.get_running_loop()
        events: asyncio.Queue[dict | None] = asyncio.Queue()
        cancel_event = threading.Event()

        def publish(event: dict | None) -> None:
            if cancel_event.is_set():
                return
            try:
                loop.call_soon_threadsafe(events.put_nowait, event)
            except RuntimeError:
                logger.warning("Chat stream event loop closed before generation ended.")

        def generate() -> None:
            try:
                response = _build_ask_response(
                    req,
                    user_id,
                    on_token=lambda token: publish(
                        {"type": "token", "content": token}
                    ),
                    cancel_event=cancel_event,
                )
                publish(
                    {
                        "type": "done",
                        "response": response.model_dump(),
                    }
                )
            except Exception:
                logger.exception("Streaming chat answer failed.")
                publish(
                    {
                        "type": "error",
                        "message": "La génération de la réponse a échoué. Réessayez.",
                    }
                )
            finally:
                publish(None)

        worker = asyncio.create_task(asyncio.to_thread(generate))
        try:
            while True:
                event = await events.get()
                if event is None:
                    break
                yield json.dumps(event, ensure_ascii=False) + "\n"
        finally:
            cancel_event.set()
            if not worker.done():
                worker.cancel()

    return StreamingResponse(
        event_stream(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


class ConversationCreateResponse(BaseModel):
    conversation_id: int

class ConversationSummary(BaseModel):
    id: int
    title: str
    created_at: str
    updated_at: str
    is_read_only: bool
    is_archived: bool
    imported_from_id: Optional[int]
    token_count: Optional[int] = None

@router.post("/chat/conversations", response_model=ConversationCreateResponse, tags=["chat"])
def create_conv(title: Optional[str] = None, user_id: int = Depends(get_current_user)):
    try:
        conv_id = create_conversation(user_id, title or "Nouvelle discussion")
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return ConversationCreateResponse(conversation_id=conv_id)

class ConversationInfo(BaseModel):
    id: int
    title: str
    created_at: str
    updated_at: str
    is_read_only: bool
    is_archived: bool
    imported_from_id: Optional[int]
    token_count: int
    messages: List[dict]
    context_cache: Optional[dict]

@router.get("/chat/conversations", response_model=List[ConversationSummary], tags=["chat"])
def list_convs(search: str = "", user_id: int = Depends(get_current_user)):
    try:
        return list_conversations(user_id, search)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

@router.get("/chat/conversations/{conversation_id}", response_model=ConversationInfo, tags=["chat"])
def get_conv(conversation_id: int, user_id: int = Depends(get_current_user)):
    try:
        conversation = open_conversation(user_id, conversation_id)
        reports = list_reports(user_id, conversation_id)
        reports_by_message = {
            report["message_id"]: report
            for report in reports
            if report["message_id"] is not None
        }
        for message in conversation["messages"]:
            report = reports_by_message.get(message["id"])
            if report is not None:
                message["report"] = report
        return conversation
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

class RenameRequest(BaseModel):
    title: str = Field(..., min_length=1)

@router.patch("/chat/conversations/{conversation_id}", tags=["chat"], status_code=status.HTTP_204_NO_CONTENT)
def rename_conv(conversation_id: int, req: RenameRequest, user_id: int = Depends(get_current_user)):
    try:
        rename_conversation(user_id, conversation_id, req.title)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return

@router.delete("/chat/conversations/{conversation_id}", tags=["chat"], status_code=status.HTTP_204_NO_CONTENT)
def delete_conv(conversation_id: int, user_id: int = Depends(get_current_user)):
    try:
        delete_conversation(user_id, conversation_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return
