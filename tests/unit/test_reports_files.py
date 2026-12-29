import io
import sqlite3
from pathlib import Path

import openpyxl
import pytest
from pypdf import PdfReader

from app.config import Settings
from app.services import chat, files, reports, roles

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def reports_files_db(tmp_path, monkeypatch):
    database = tmp_path / "ai-entreprise.sqlite3"

    def connect():
        connection = sqlite3.connect(database)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        return connection

    conn = connect()
    conn.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
    role_id = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Stagiaire',1,0,0)"
    ).lastrowid
    other_role_id = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Équipe B',0,0,0)"
    ).lastrowid
    user_ids = []
    for name in ("Alice", "Benoit"):
        user_ids.append(
            conn.execute(
                """
                INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
                VALUES (?,?,'test-hash','approved',?)
                """,
                (name, f"{name.lower()}@example.test", role_id),
            ).lastrowid
        )
    conn.execute("UPDATE users SET role_id=? WHERE id=?", (other_role_id, user_ids[1]))
    conn.execute(
        """
        INSERT INTO llm_config(id,model_name,temperature,top_p,repeat_penalty,max_tokens,confidence_threshold)
        VALUES (1,'fake-model',0.4,0.9,1.1,128,0.5)
        """
    )
    conversation_id = conn.execute(
        "INSERT INTO conversations(user_id,title) VALUES (?,'Nouvelle discussion')",
        (user_ids[0],),
    ).lastrowid
    conn.commit()
    conn.close()
    monkeypatch.setattr(roles, "get_connection", connect)
    settings = Settings(
        data_dir=tmp_path,
        max_upload_mb=1,
        ollama_request_timeout_s=1,
        ollama_slow_after_s=1,
    )
    monkeypatch.setattr(files, "get_settings", lambda: settings)
    monkeypatch.setattr(reports, "get_settings", lambda: settings)
    monkeypatch.setattr(chat, "get_settings", lambda: settings)
    return {
        "connect": connect,
        "users": [int(item) for item in user_ids],
        "conversation_id": int(conversation_id),
        "tmp_path": tmp_path,
    }


def _report_plan():
    return {
        "title": "Rapport : organisation",
        "summary": "Résumé du rapport.",
        "sections": [
            {
                "title": "Pôles et rôles",
                "body": "Présentation des équipes.",
                "rows": [
                    {"Pôle": "Informatique", "Rôle": "Support"},
                    {"Pôle": "Finance", "Rôle": "Gestion"},
                ],
            }
        ],
        "sources": [{"title": "Guide interne", "page": 4}],
    }


def test_report_versions_export_valid_pdf_excel_and_safe_html(reports_files_db):
    user_id = reports_files_db["users"][0]
    conversation_id = reports_files_db["conversation_id"]
    first = reports.create_report(user_id, conversation_id, _report_plan())
    second_plan = _report_plan()
    second_plan["summary"] = "Version mise à jour."
    second = reports.create_report(user_id, conversation_id, second_plan)

    assert (first["version"], second["version"]) == (1, 2)
    assert [item["version"] for item in reports.list_reports(user_id, conversation_id)] == [1, 2]

    pdf_name, pdf_mime, pdf = reports.export_report(user_id, first["id"], "PDF")
    excel_name, excel_mime, excel = reports.export_report(user_id, first["id"], "Excel")
    assert pdf_name.endswith(".pdf")
    assert pdf_mime == "application/pdf"
    assert len(PdfReader(io.BytesIO(pdf)).pages) >= 1
    assert excel_name.endswith(".xlsx")
    assert excel_mime.startswith("application/vnd.openxmlformats-officedocument")
    workbook = openpyxl.load_workbook(io.BytesIO(excel), read_only=True)
    assert workbook.active["A1"].value == "Rapport : organisation"
    assert "Informatique" in {cell.value for row in workbook.active.iter_rows() for cell in row}

    unsafe_plan = _report_plan()
    unsafe_plan["sections"][0]["body"] = "<script>alert(1)</script>"
    unsafe = reports.create_report(user_id, conversation_id, unsafe_plan)
    html = reports.render_report_html(unsafe)
    assert "<script>" not in html
    assert "&lt;script&gt;" in html


def test_private_upload_is_persistent_owned_and_not_indexed(reports_files_db, monkeypatch):
    user_id, other_user_id = reports_files_db["users"]
    original = b"Renseignements strictement prives."

    def fail_if_kb_is_touched():
        raise AssertionError("Private file imports must not access the knowledge-base collection.")

    monkeypatch.setattr("app.rag.vectorstore.get_kb_collection", fail_if_kb_is_touched)
    imported = files.store_private_file(user_id, "../../rapport.txt", original)
    name, downloaded = files.download_private_file(user_id, imported["id"])
    assert name == "rapport.txt"
    assert downloaded == original
    assert files.list_private_files(user_id)[0]["id"] == imported["id"]
    with pytest.raises(files.PrivateFileError):
        files.get_private_file(other_user_id, imported["id"])

    conn = reports_files_db["connect"]()
    assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM imported_files").fetchone()[0] == 1
    conn.close()


def test_private_file_analysis_uses_extracted_file_without_kb_indexing(reports_files_db, monkeypatch):
    user_id = reports_files_db["users"][0]
    imported = files.store_private_file(
        user_id,
        "rapport.txt",
        b"Le projet a respecte le calendrier. Les conclusions recommandent de poursuivre.",
    )
    observed = {}

    class FakeOutcome:
        status = "ok"
        text = "Le projet a respecté le calendrier."

    def fake_generate(question, passages, **kwargs):
        observed["question"] = question
        observed["passages"] = passages
        return FakeOutcome()

    monkeypatch.setattr(files, "generate_answer", fake_generate)
    result = files.analyze_private_file(
        user_id,
        imported["id"],
        "summarize",
        ollama_client=object(),
    )
    assert result["status"] == "ok"
    assert result["conversation_id"] > 0
    assert "rapport.txt" in observed["passages"][0]["title"]
    assert "calendrier" in observed["passages"][0]["text"]
    assert "Ce fichier n'est pas dans la base de connaissance." in result["answer"]

    conn = reports_files_db["connect"]()
    assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM imported_files").fetchone()[0] == 1
    conn.close()


def test_private_upload_rejects_unsupported_and_oversized_files(reports_files_db):
    user_id = reports_files_db["users"][0]
    with pytest.raises(files.UploadValidationError, match="Format non pris en charge"):
        files.store_private_file(user_id, "image.png", b"not a document")
    with pytest.raises(files.UploadValidationError, match="taille maximale"):
        files.store_private_file(user_id, "large.txt", b"a" * (1024 * 1024 + 1))


def test_role_document_export_preserves_original_and_checks_folder_access(reports_files_db):
    user_id, other_user_id = reports_files_db["users"]
    original = b"Original du document de reference."
    original_path = reports_files_db["tmp_path"] / "knowledge" / "guide.txt"
    original_path.parent.mkdir()
    original_path.write_bytes(original)
    conn = reports_files_db["connect"]()
    role_id = conn.execute("SELECT role_id FROM users WHERE id=?", (user_id,)).fetchone()[0]
    folder_id = conn.execute(
        "INSERT INTO knowledge_folders(name) VALUES ('Dossier autorisé')"
    ).lastrowid
    conn.execute(
        "INSERT INTO role_folders(role_id,folder_id) VALUES (?,?)",
        (role_id, folder_id),
    )
    document_id = conn.execute(
        """
        INSERT INTO documents(folder_id,title,file_path,source_type,indexing_status)
        VALUES (?,'Guide','knowledge/guide.txt','txt','indexed')
        """,
        (folder_id,),
    ).lastrowid
    conn.commit()
    conn.close()

    name, exported = chat.download_role_document(user_id, int(document_id))
    assert (name, exported) == ("guide.txt", original)
    with pytest.raises(PermissionError):
        chat.download_role_document(other_user_id, int(document_id))


def test_report_cards_follow_last_message_and_close_rules():
    report_message = {"id": 10, "author": "assistant", "kind": "report"}
    report_record = {"id": 4, "message_id": 10}
    assert reports.automatic_preview_report_id([report_message], [report_record]) == 4
    assert reports.automatic_preview_report_id([report_message], [report_record], 4) is None
    assert reports.automatic_preview_report_id(
        [report_message, {"id": 11, "author": "user", "kind": "text"}],
        [report_record],
    ) is None
    assert reports.is_report_request("Génère un rapport")
    assert reports.is_report_request("Ajoute une section", has_previous_report=True)
    assert not reports.is_report_request("Quelle est la météo ?", has_previous_report=True)


def test_private_file_analysis_keeps_completed_slow_answer_and_rejects_empty(reports_files_db, monkeypatch):
    user_id = reports_files_db["users"][0]
    imported = files.store_private_file(
        user_id,
        "cycle.txt",
        b"Le cycle de vie logiciel comprend expression, conception, code et tests.",
    )

    class SlowCompletedOutcome:
        status = "slow"
        text = "Synthèse du document (cycle.txt, p. 1)."

    monkeypatch.setattr(files, "generate_answer", lambda *args, **kwargs: SlowCompletedOutcome())
    result = files.analyze_private_file(
        user_id,
        imported["id"],
        "summarize",
        ollama_client=object(),
    )
    assert result["status"] == "slow"
    assert "Synthèse du document" in result["answer"]

    class SlowEmptyOutcome:
        status = "slow"
        text = ""

    monkeypatch.setattr(files, "generate_answer", lambda *args, **kwargs: SlowEmptyOutcome())
    with pytest.raises(RuntimeError, match="plus de temps que prévu"):
        files.analyze_private_file(
            user_id,
            imported["id"],
            "summarize",
            ollama_client=object(),
        )


def test_chat_followup_uses_conversation_private_file_without_leaking(reports_files_db, monkeypatch):
    user_id, other_user_id = reports_files_db["users"]
    conversation_id = reports_files_db["conversation_id"]
    imported = files.store_private_file(
        user_id,
        "25G2391.txt",
        b"Cycle de vie logiciel : expression initiale, analyse, conception, implementation, tests et livraison.",
        conversation_id=conversation_id,
    )
    assert imported["conversation_id"] == conversation_id

    observed = {}

    class FakeCollection:
        def query(self, **kwargs):
            return {"documents": [[]], "metadatas": [[]], "distances": [[]]}

    class FakeOutcome:
        status = "ok"
        text = "Résumé du fichier envoyé (25G2391.txt, p. 1)."

    def fake_generate(question, passages, **kwargs):
        observed["passages"] = passages
        return FakeOutcome()

    monkeypatch.setattr(chat, "generate_answer", fake_generate)
    monkeypatch.setattr(chat, "retrieve", lambda *args, **kwargs: [])

    reply = chat.ask_question(
        user_id,
        "peux tu faire un résumé du fichier que je t'ai envoyé?",
        conversation_id=conversation_id,
        collection=FakeCollection(),
        embedder=lambda texts: [[1.0] for _ in texts],
        ollama_client=object(),
    )

    assert reply.status == "ok"
    assert "Résumé du fichier envoyé" in reply.content
    assert observed["passages"][0]["title"] == "25G2391.txt"
    assert [src["title"] for src in reply.sources] == ["25G2391.txt"]

    # Another user in a different conversation never sees this private file
    other_reply = chat.ask_question(
        other_user_id,
        "peux tu faire un résumé du fichier que je t'ai envoyé?",
        collection=FakeCollection(),
        embedder=lambda texts: [[1.0] for _ in texts],
        ollama_client=object(),
    )
    assert other_reply.status == "out_of_corpus"


def test_documents_download_endpoint_streams_original_and_enforces_access(reports_files_db):
    from fastapi.testclient import TestClient

    from app.api.dependencies import get_current_user
    from app.api.main import app

    user_id, other_user_id = reports_files_db["users"]
    original = b"%PDF-1.4\nContenu complet du document PDF."
    original_path = reports_files_db["tmp_path"] / "uploads" / "kb" / "abc123.pdf"
    original_path.parent.mkdir(parents=True, exist_ok=True)
    original_path.write_bytes(original)

    conn = reports_files_db["connect"]()
    role_id = conn.execute("SELECT role_id FROM users WHERE id=?", (user_id,)).fetchone()[0]
    folder_id = conn.execute(
        "INSERT INTO knowledge_folders(name) VALUES ('Architecture')"
    ).lastrowid
    conn.execute(
        "INSERT INTO role_folders(role_id,folder_id) VALUES (?,?)",
        (role_id, folder_id),
    )
    document_id = conn.execute(
        """
        INSERT INTO documents(folder_id,title,file_path,source_type,indexing_status)
        VALUES (?,'Guide Architecture','uploads/kb/abc123.pdf','pdf','indexed')
        """,
        (folder_id,),
    ).lastrowid
    conn.commit()
    conn.close()

    try:
        app.dependency_overrides[get_current_user] = lambda: user_id
        allowed = TestClient(app).get(f"/api/v1/documents/{document_id}/download")
        assert allowed.status_code == 200
        assert allowed.content == original
        assert "Guide Architecture.pdf" in allowed.headers.get("Content-Disposition", "")
        assert allowed.headers.get("content-type", "").startswith("application/pdf")

        app.dependency_overrides[get_current_user] = lambda: other_user_id
        denied = TestClient(app).get(f"/api/v1/documents/{document_id}/download")
        assert denied.status_code == 403
    finally:
        app.dependency_overrides.pop(get_current_user, None)

