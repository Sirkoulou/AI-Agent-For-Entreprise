import sqlite3
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.services import administration

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def admin_db(monkeypatch):
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript((ROOT / "db/schema.sql").read_text(encoding="utf-8"))
    trainee_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin) VALUES ('Stagiaire',1,0)"
    ).lastrowid
    admin_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin) VALUES ('Administrateur',1,1)"
    ).lastrowid
    team_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin) VALUES ('Équipe technique',0,0)"
    ).lastrowid
    conn.execute(
        """
        INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
        VALUES ('Admin AI-Entreprise','admin@example.test','hash','approved',?)
        """,
        (admin_role,),
    )
    conn.execute(
        """
        INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
        VALUES ('Awa Mbarga','awa@example.test','hash','approved',?)
        """,
        (trainee_role,),
    )
    folder_id = conn.execute(
        "INSERT INTO knowledge_folders(name) VALUES ('Procédures')"
    ).lastrowid
    conn.commit()

    @contextmanager
    def use_test_connection(_conn=None):
        with conn:
            yield conn

    monkeypatch.setattr(administration, "connection_scope", use_test_connection)
    yield {
        "conn": conn,
        "admin_id": 1,
        "trainee_id": 2,
        "trainee_role": trainee_role,
        "admin_role": admin_role,
        "team_role": team_role,
        "folder_id": folder_id,
    }
    conn.close()


def test_administration_reads_and_writes_require_active_admin(admin_db):
    with pytest.raises(PermissionError, match="Administrator access"):
        administration.list_folders(admin_db["trainee_id"])

    with pytest.raises(PermissionError, match="Administrator access"):
        administration.set_folder_hidden(
            admin_db["trainee_id"],
            admin_db["folder_id"],
            True,
        )

    assert admin_db["conn"].execute(
        "SELECT is_hidden FROM knowledge_folders WHERE id=?",
        (admin_db["folder_id"],),
    ).fetchone()["is_hidden"] == 0


def test_folder_access_supports_multiple_roles_but_never_admin_role(admin_db):
    administration.set_folder_access(
        admin_db["admin_id"],
        admin_db["folder_id"],
        (
            admin_db["trainee_role"],
            admin_db["team_role"],
            admin_db["admin_role"],
        ),
    )

    roles = {
        row["role_id"]
        for row in admin_db["conn"].execute(
            "SELECT role_id FROM role_folders WHERE folder_id=?",
            (admin_db["folder_id"],),
        )
    }
    assert roles == {admin_db["trainee_role"], admin_db["team_role"]}
    assert administration.list_folders(admin_db["admin_id"])[0]["document_count"] == 0


def test_add_document_stores_file_and_returns_indexed_document(
    admin_db,
    monkeypatch,
    tmp_path,
):
    monkeypatch.setattr(
        administration,
        "get_settings",
        lambda: SimpleNamespace(data_dir=tmp_path, max_upload_mb=1),
    )

    def mark_indexed(document_id):
        with administration.connection_scope() as conn:
            conn.execute(
                "UPDATE documents SET indexing_status='indexed',page_count=1 WHERE id=?",
                (document_id,),
            )

    from app.rag import ingestion

    monkeypatch.setattr(ingestion, "index_document", mark_indexed)

    document = administration.add_document(
        admin_db["admin_id"],
        admin_db["folder_id"],
        "guide.txt",
        b"Document content",
    )

    assert document["title"] == "guide"
    assert document["source_type"] == "txt"
    assert document["indexing_status"] == "indexed"
    assert document["page_count"] == 1
    assert (tmp_path / document["file_path"]).read_bytes() == b"Document content"


def test_add_document_rejects_non_admin_before_writing(
    admin_db,
    monkeypatch,
    tmp_path,
):
    monkeypatch.setattr(
        administration,
        "get_settings",
        lambda: SimpleNamespace(data_dir=tmp_path, max_upload_mb=1),
    )

    with pytest.raises(PermissionError, match="Administrator access"):
        administration.add_document(
            admin_db["trainee_id"],
            admin_db["folder_id"],
            "guide.txt",
            b"Document content",
        )

    assert not (tmp_path / "uploads" / "kb").exists()
