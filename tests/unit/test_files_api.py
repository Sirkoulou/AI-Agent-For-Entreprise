from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.api.main import app
from app.api.routers import files as files_router
from app.services.files import PrivateFileError, UploadValidationError


def test_upload_private_file_succeeds_with_and_without_conversation_id(monkeypatch):
    received = {}

    def fake_store_private_file(user_id, name, data, *, conversation_id=None):
        received.update(
            user_id=user_id,
            name=name,
            data=data,
            conversation_id=conversation_id,
        )
        return {
            "id": 42,
            "user_id": user_id,
            "conversation_id": conversation_id,
            "name": name,
            "size_bytes": len(data),
        }

    monkeypatch.setattr(files_router, "store_private_file", fake_store_private_file)
    app.dependency_overrides[get_current_user] = lambda: 5

    try:
        response = TestClient(app).post(
            "/api/v1/files/upload",
            files={"file": ("notes.txt", b"Contenu prive", "text/plain")},
            data={"conversation_id": "12"},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 200
    assert received == {
        "user_id": 5,
        "name": "notes.txt",
        "data": b"Contenu prive",
        "conversation_id": 12,
    }
    assert response.json() == {
        "file_id": 42,
        "status": "uploaded",
        "filename": "notes.txt",
        "size_bytes": len(b"Contenu prive"),
        "conversation_id": 12,
    }


def test_upload_private_file_returns_400_on_validation_or_conversation_error(monkeypatch):
    def fake_store_private_file(user_id, name, data, *, conversation_id=None):
        if conversation_id == 999:
            raise PrivateFileError("Conversation not found.")
        raise UploadValidationError("Format non pris en charge.")

    monkeypatch.setattr(files_router, "store_private_file", fake_store_private_file)
    app.dependency_overrides[get_current_user] = lambda: 5

    try:
        bad_conv = TestClient(app).post(
            "/api/v1/files/upload",
            files={"file": ("notes.txt", b"ok", "text/plain")},
            data={"conversation_id": "999"},
        )
        bad_type = TestClient(app).post(
            "/api/v1/files/upload",
            files={"file": ("image.png", b"png", "image/png")},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert bad_conv.status_code == 400
    assert bad_conv.json()["detail"] == "Conversation not found."
    assert bad_type.status_code == 400
    assert bad_type.json()["detail"] == "Format non pris en charge."
