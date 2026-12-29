from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.api.main import app
from app.api.routers import admin


def test_upload_knowledge_document_forwards_multipart_file(monkeypatch):
    received = {}

    def fake_add_document(actor_id, folder_id, file_name, content):
        received.update(
            actor_id=actor_id,
            folder_id=folder_id,
            file_name=file_name,
            content=content,
        )
        return {
            "id": 15,
            "folder_id": folder_id,
            "title": "Guide",
            "file_path": "uploads/kb/private.txt",
            "source_type": "txt",
            "indexing_status": "indexed",
            "page_count": 1,
            "created_at": "2026-12-01T10:00:00Z",
        }

    monkeypatch.setattr(admin, "require_admin_access", lambda actor_id: None)
    monkeypatch.setattr(admin, "add_document", fake_add_document)
    app.dependency_overrides[get_current_user] = lambda: 3

    try:
        response = TestClient(app).post(
            "/api/v1/admin/knowledge/folders/9/documents",
            files={"file": ("guide.txt", b"Texte du document", "text/plain")},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 201
    assert received == {
        "actor_id": 3,
        "folder_id": 9,
        "file_name": "guide.txt",
        "content": b"Texte du document",
    }
    assert response.json()["indexing_status"] == "indexed"
    assert "file_path" not in response.json()


def test_upload_knowledge_document_supports_background_indexing(monkeypatch):
    scheduled = []

    def fake_create_record(actor_id, folder_id, file_name, content):
        return {
            "id": 22,
            "folder_id": folder_id,
            "title": "Cours",
            "file_path": "uploads/kb/cours.pdf",
            "source_type": "pdf",
            "indexing_status": "indexing",
            "page_count": None,
            "created_at": "2026-12-04T07:00:00Z",
        }

    monkeypatch.setattr(admin, "require_admin_access", lambda actor_id: None)
    monkeypatch.setattr(admin, "create_document_record", fake_create_record)
    monkeypatch.setattr(admin, "_index_document_background", lambda doc_id: scheduled.append(doc_id))
    app.dependency_overrides[get_current_user] = lambda: 3

    try:
        response = TestClient(app).post(
            "/api/v1/admin/knowledge/folders/9/documents?background=true",
            files={"file": ("cours.pdf", b"%PDF-1.4\n...", "application/pdf")},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 201
    assert response.json()["indexing_status"] == "indexing"
    assert scheduled == [22]
