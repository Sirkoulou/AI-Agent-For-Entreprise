import json

from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.api.main import app
from app.api.routers import chat
from app.services.chat import ChatResult, ConversationError


def test_report_request_recognizes_natural_french_formulations():
    assert chat.is_report_request("Peux-tu faire un rapport sur le sujet ?")
    assert chat.is_report_request("Fais-moi un rapport sur ce document.")
    assert chat.is_report_request("Rédige une synthèse de cette conversation.")
    assert not chat.is_report_request("Peux-tu expliquer ce sujet ?")


def test_list_conversations_serializes_summary_rows(monkeypatch):
    rows = [
        {
            "id": 7,
            "title": "Question interne",
            "created_at": "2026-12-01T10:00:00Z",
            "updated_at": "2026-12-01T10:00:00Z",
            "is_read_only": 0,
            "is_archived": 0,
            "imported_from_id": None,
            "token_count": 0,
        }
    ]
    monkeypatch.setattr(chat, "list_conversations", lambda user_id, search: rows)
    app.dependency_overrides[get_current_user] = lambda: 1

    try:
        response = TestClient(app).get("/api/v1/chat/conversations")
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 200
    assert response.json()[0]["id"] == 7
    assert response.json()[0]["title"] == "Question interne"


def test_chat_stream_emits_tokens_before_final_response(monkeypatch):
    def fake_ask_question(user_id, question, conversation_id, locale, on_token, cancel_event):
        assert user_id == 1
        assert question == "Question?"
        assert locale == "fr"
        on_token("Une ")
        on_token("réponse.")
        return ChatResult(
            conversation_id=9,
            message_id=12,
            status="ok",
            content="Une réponse.",
            sources=[{"title": "Guide", "page": 2}],
            is_read_only=False,
        )

    monkeypatch.setattr(chat, "ask_question", fake_ask_question)
    app.dependency_overrides[get_current_user] = lambda: 1

    try:
        response = TestClient(app).post(
            "/api/v1/chat/ask/stream",
            json={"question": "Question?", "conversation_id": None},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    events = [json.loads(line) for line in response.text.splitlines()]

    assert response.status_code == 200
    assert [event["type"] for event in events] == ["token", "token", "done"]
    assert events[-1]["response"]["content"] == "Une réponse."


def test_delete_conversation_returns_204_and_400_for_missing(monkeypatch):
    deleted = []

    def fake_delete_conversation(user_id, conversation_id):
        if conversation_id != 7:
            raise ConversationError("Conversation not found.")
        deleted.append((user_id, conversation_id))

    monkeypatch.setattr(chat, "delete_conversation", fake_delete_conversation)
    app.dependency_overrides[get_current_user] = lambda: 1

    try:
        client = TestClient(app)
        ok = client.delete("/api/v1/chat/conversations/7")
        missing = client.delete("/api/v1/chat/conversations/999")
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert ok.status_code == 204
    assert deleted == [(1, 7)]
    assert missing.status_code == 400
    assert missing.json()["detail"] == "Conversation not found."
