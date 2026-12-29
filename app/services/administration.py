"""Administrator-only data management for the AI-Entreprise application."""
from __future__ import annotations

import math
import sqlite3
import uuid
from pathlib import Path
from typing import Any, Sequence

from app.config import get_settings
from app.services.faq import DEFAULT_FAQ
from app.services.roles import (
    assign_role,
    connection_scope,
    iso_datetime,
    parse_datetime,
    require_admin,
)

_UNANSWERED_STATUSES = {"to_document", "in_progress", "handled"}
_ALLOWED_DOCUMENT_TYPES = {"pdf", "docx", "txt"}


def require_admin_access(actor_id: int) -> None:
    with connection_scope() as conn:
        require_admin(conn, actor_id)


def list_users(actor_id: int, search: str = "") -> list[dict[str, Any]]:
    clean_search = search.strip().casefold()
    pattern = f"%{clean_search}%"
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            """
            SELECT u.id,u.full_name,COALESCE(u.deleted_email,u.email) AS email,
                   u.approval_status,u.role_id,u.created_at,
                   u.valid_until,u.deactivated_at,u.deleted_at,u.purge_at,
                   r.name AS role_name,r.is_admin
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE (u.approval_status='approved' OR u.deleted_at IS NOT NULL)
              AND (
                ?='' OR lower(u.full_name) LIKE ?
                OR lower(COALESCE(u.deleted_email,u.email)) LIKE ?
              )
            ORDER BY u.deleted_at IS NOT NULL,u.full_name,u.id
            """,
            (clean_search, pattern, pattern),
        ).fetchall()
        return [dict(row) for row in rows]


def list_pending_registrations(actor_id: int) -> list[dict[str, Any]]:
    """List pending registration requests (users with approval_status='pending')."""
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            """
            SELECT u.id AS user_id,u.full_name,u.email,u.created_at,
                   r.name AS role_name
            FROM users u
            LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='pending'
            ORDER BY u.full_name,u.id
            """
        ).fetchall()
        return [dict(row) for row in rows]


def list_pending_reactivations(actor_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            """
            SELECT u.id AS user_id,u.full_name,u.email,u.deactivated_at,
                   rr.id AS request_id,rr.message,rr.requested_at
            FROM users u
            JOIN roles r ON r.id=u.role_id
            LEFT JOIN reactivation_requests rr
              ON rr.user_id=u.id AND rr.status='pending'
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND u.deactivated_at IS NOT NULL AND r.name='Stagiaire'
            ORDER BY rr.requested_at IS NULL,rr.requested_at,u.full_name
            """
        ).fetchall()
        return [dict(row) for row in rows]


def list_roles(actor_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        roles = conn.execute(
            """
            SELECT r.id,r.name,r.is_base,r.is_admin,r.can_manage_calendar,
                   COUNT(u.id) AS member_count
            FROM roles r LEFT JOIN users u ON u.role_id=r.id
            GROUP BY r.id
            ORDER BY r.is_admin DESC,r.is_base DESC,r.name
            """
        ).fetchall()
        folders = conn.execute(
            """
            SELECT rf.role_id,f.name
            FROM role_folders rf JOIN knowledge_folders f ON f.id=rf.folder_id
            ORDER BY f.name
            """
        ).fetchall()
        folder_names: dict[int, list[str]] = {}
        for folder in folders:
            folder_names.setdefault(int(folder["role_id"]), []).append(str(folder["name"]))
        all_folders = [
            str(row["name"])
            for row in conn.execute(
                "SELECT name FROM knowledge_folders ORDER BY name"
            ).fetchall()
        ]
        return [
            {
                **dict(role),
                "folders": all_folders
                if role["is_admin"]
                else folder_names.get(int(role["id"]), []),
            }
            for role in roles
        ]


def get_role(actor_id: int, role_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        role = conn.execute("SELECT * FROM roles WHERE id=?", (role_id,)).fetchone()
        if role is None:
            raise ValueError("Role not found.")
        if role["is_admin"]:
            folder_ids = [
                int(row["id"])
                for row in conn.execute("SELECT id FROM knowledge_folders ORDER BY id")
            ]
        else:
            folder_ids = [
                int(row["folder_id"])
                for row in conn.execute(
                    "SELECT folder_id FROM role_folders WHERE role_id=? ORDER BY folder_id",
                    (role_id,),
                )
            ]
        members = conn.execute(
            """
            SELECT u.id,u.full_name,u.email,u.approval_status,u.deleted_at
            FROM users u WHERE u.role_id=?
            ORDER BY u.full_name,u.id
            """,
            (role_id,),
        ).fetchall()
        return {
            **dict(role),
            "folder_ids": folder_ids,
            "members": [dict(row) for row in members],
        }


def list_approved_users(actor_id: int, search: str = "") -> list[dict[str, Any]]:
    clean_search = search.strip().casefold()
    pattern = f"%{clean_search}%"
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            """
            SELECT u.id,u.full_name,u.email,r.name AS role_name,r.is_admin
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND u.deactivated_at IS NULL
              AND (?='' OR lower(u.full_name) LIKE ? OR lower(u.email) LIKE ?)
            ORDER BY u.full_name,u.id
            """,
            (clean_search, pattern, pattern),
        ).fetchall()
        return [dict(row) for row in rows]


def list_administrators(actor_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            """
            SELECT u.id,u.full_name,u.email
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE r.is_admin=1 AND u.approval_status='approved'
              AND u.deleted_at IS NULL AND u.deactivated_at IS NULL
            ORDER BY u.full_name,u.id
            """
        ).fetchall()
        return [dict(row) for row in rows]


def list_folders(actor_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            """
            SELECT f.id,f.name,f.is_hidden,COUNT(d.id) AS document_count
            FROM knowledge_folders f
            LEFT JOIN documents d ON d.folder_id=f.id
            GROUP BY f.id
            ORDER BY f.name,f.id
            """
        ).fetchall()
        accesses = conn.execute(
            """
            SELECT rf.folder_id,r.name
            FROM role_folders rf JOIN roles r ON r.id=rf.role_id
            WHERE r.is_admin=0
            ORDER BY r.name
            """
        ).fetchall()
        role_names: dict[int, list[str]] = {}
        for access in accesses:
            role_names.setdefault(int(access["folder_id"]), []).append(str(access["name"]))
        return [
            {
                **dict(row),
                "roles": role_names.get(int(row["id"]), []),
            }
            for row in rows
        ]


def list_documents(actor_id: int, folder_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        if conn.execute(
            "SELECT 1 FROM knowledge_folders WHERE id=?",
            (folder_id,),
        ).fetchone() is None:
            raise ValueError("Knowledge folder not found.")
        rows = conn.execute(
            """
            SELECT id,folder_id,title,file_path,source_type,indexing_status,page_count,created_at
            FROM documents WHERE folder_id=? ORDER BY title,id
            """,
            (folder_id,),
        ).fetchall()
        return [dict(row) for row in rows]


def create_folder(actor_id: int, name: str) -> int:
    clean_name = name.strip()
    if not clean_name:
        raise ValueError("Folder name cannot be empty.")
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        try:
            cursor = conn.execute(
                "INSERT INTO knowledge_folders(name) VALUES (?)",
                (clean_name,),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError("A knowledge folder with this name already exists.") from exc
        if cursor.lastrowid is None:
            raise RuntimeError("SQLite did not return a folder id.")
        return int(cursor.lastrowid)


def set_folder_hidden(actor_id: int, folder_id: int, hidden: bool) -> None:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        cursor = conn.execute(
            "UPDATE knowledge_folders SET is_hidden=? WHERE id=?",
            (int(hidden), folder_id),
        )
        if cursor.rowcount != 1:
            raise ValueError("Knowledge folder not found.")


def set_folder_access(
    actor_id: int,
    folder_id: int,
    role_ids: Sequence[int],
) -> None:
    selected = list(dict.fromkeys(int(item) for item in role_ids))
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        if conn.execute(
            "SELECT 1 FROM knowledge_folders WHERE id=?",
            (folder_id,),
        ).fetchone() is None:
            raise ValueError("Knowledge folder not found.")
        if selected:
            placeholders = ",".join("?" for _ in selected)
            roles = conn.execute(
                f"SELECT id,is_admin FROM roles WHERE id IN ({placeholders})",
                selected,
            ).fetchall()
            if len(roles) != len(selected):
                raise ValueError("One or more selected roles do not exist.")
            selected = [int(role["id"]) for role in roles if not role["is_admin"]]
        conn.execute("DELETE FROM role_folders WHERE folder_id=?", (folder_id,))
        conn.executemany(
            "INSERT INTO role_folders(role_id,folder_id) VALUES (?,?)",
            ((role_id, folder_id) for role_id in selected),
        )


def _resolve_document_path(file_path: str) -> Path:
    data_dir = Path(get_settings().data_dir).resolve()
    candidate = Path(file_path)
    resolved = (data_dir / candidate).resolve() if not candidate.is_absolute() else candidate.resolve()
    if not resolved.is_relative_to(data_dir):
        raise PermissionError("Document path is outside the configured data directory.")
    return resolved


def create_document_record(
    actor_id: int,
    folder_id: int,
    file_name: str,
    content: bytes,
) -> dict[str, Any]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        if conn.execute(
            "SELECT 1 FROM knowledge_folders WHERE id=?",
            (folder_id,),
        ).fetchone() is None:
            raise ValueError("Knowledge folder not found.")

    safe_name = file_name.replace("\\", "/").rsplit("/", 1)[-1].strip()
    suffix = Path(safe_name).suffix.lower().lstrip(".")
    if suffix not in _ALLOWED_DOCUMENT_TYPES:
        raise ValueError("Ce format n'est pas pris en charge. Importez un PDF, DOCX ou TXT.")
    if not content:
        raise ValueError("Le document importé est vide.")
    maximum_size = get_settings().max_upload_mb * 1024 * 1024
    if len(content) > maximum_size:
        raise ValueError(
            f"Le document dépasse la limite de {get_settings().max_upload_mb} Mo."
        )
    title = Path(safe_name).stem.strip()
    if not title:
        raise ValueError("Le nom du document est vide.")

    relative_path = Path("uploads") / "kb" / f"{uuid.uuid4().hex}.{suffix}"
    stored_path = _resolve_document_path(str(relative_path))
    stored_path.parent.mkdir(parents=True, exist_ok=True)
    stored_path.write_bytes(content)
    inserted = False
    try:
        with connection_scope() as conn:
            require_admin(conn, actor_id)
            if conn.execute(
                "SELECT 1 FROM knowledge_folders WHERE id=?",
                (folder_id,),
            ).fetchone() is None:
                raise ValueError("Knowledge folder not found.")
            cursor = conn.execute(
                """
                INSERT INTO documents(folder_id,title,file_path,source_type,indexing_status)
                VALUES (?,?,?,?,'indexing')
                """,
                (folder_id, title, relative_path.as_posix(), suffix),
            )
            if cursor.lastrowid is None:
                raise RuntimeError("SQLite did not return a document id.")
            document_id = int(cursor.lastrowid)
        inserted = True
    finally:
        if not inserted:
            stored_path.unlink(missing_ok=True)

    return next(
        document
        for document in list_documents(actor_id, folder_id)
        if int(document["id"]) == document_id
    )


def add_document(
    actor_id: int,
    folder_id: int,
    file_name: str,
    content: bytes,
) -> dict[str, Any]:
    created = create_document_record(actor_id, folder_id, file_name, content)
    document_id = int(created["id"])

    from app.rag.ingestion import index_document

    index_document(document_id)
    return next(
        document
        for document in list_documents(actor_id, folder_id)
        if int(document["id"]) == document_id
    )


def remove_document(actor_id: int, document_id: int) -> None:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        document = conn.execute(
            "SELECT id,file_path FROM documents WHERE id=?",
            (document_id,),
        ).fetchone()
        if document is None:
            raise ValueError("Document not found.")
        path = _resolve_document_path(str(document["file_path"]))
        from app.rag.vectorstore import delete_document_passages

        delete_document_passages(document_id)
        conn.execute("DELETE FROM documents WHERE id=?", (document_id,))
    path.unlink(missing_ok=True)


def delete_folder(actor_id: int, folder_id: int) -> None:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        folder = conn.execute(
            "SELECT id FROM knowledge_folders WHERE id=?",
            (folder_id,),
        ).fetchone()
        if folder is None:
            raise ValueError("Knowledge folder not found.")
        paths = [
            _resolve_document_path(str(row["file_path"]))
            for row in conn.execute(
                "SELECT file_path FROM documents WHERE folder_id=?",
                (folder_id,),
            ).fetchall()
        ]
        from app.rag.vectorstore import get_kb_collection

        get_kb_collection().delete(where={"folder_id": folder_id})
        conn.execute("DELETE FROM knowledge_folders WHERE id=?", (folder_id,))
    for path in paths:
        path.unlink(missing_ok=True)


def get_faq_questions(actor_id: int) -> list[str]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        rows = conn.execute(
            "SELECT text FROM faq_questions ORDER BY position,id"
        ).fetchall()
        return [str(row["text"]) for row in rows] or list(DEFAULT_FAQ)


def save_faq_questions(actor_id: int, questions: Sequence[str]) -> None:
    clean_questions = [str(question).strip() for question in questions]
    if not 1 <= len(clean_questions) <= 12 or any(not item for item in clean_questions):
        raise ValueError("Enter between 1 and 12 non-empty questions.")
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        conn.execute("DELETE FROM faq_questions")
        conn.executemany(
            "INSERT INTO faq_questions(position,text) VALUES (?,?)",
            ((index, question) for index, question in enumerate(clean_questions, start=1)),
        )


def get_account_policy(actor_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        row = conn.execute(
            """
            SELECT validity_value,validity_unit,auto_deactivate,reactivation_window_hours
            FROM account_policy WHERE id=1
            """
        ).fetchone()
        if row is None:
            raise RuntimeError("Account policy is not initialized.")
        return dict(row)


def get_model_config(actor_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        row = conn.execute(
            """
            SELECT model_name,temperature,top_p,repeat_penalty,max_tokens,confidence_threshold
            FROM llm_config WHERE id=1
            """
        ).fetchone()
        if row is None:
            raise RuntimeError("LLM configuration is not initialized.")
        return dict(row)


def update_model_config(
    actor_id: int,
    model_name: str,
    temperature: float,
    top_p: float,
    repeat_penalty: float,
    max_tokens: int,
    confidence_threshold: float,
) -> None:
    model = model_name.strip()
    numeric_values = (temperature, top_p, repeat_penalty, confidence_threshold)
    if not model:
        raise ValueError("Choose an Ollama model.")
    if not all(math.isfinite(value) for value in numeric_values):
        raise ValueError("Model parameters must be finite numbers.")
    if not 0 <= temperature <= 1 or not 0 <= top_p <= 1:
        raise ValueError("Temperature and top-p must be between 0 and 1.")
    if not 1 <= repeat_penalty <= 2:
        raise ValueError("Repeat penalty must be between 1 and 2.")
    if not 128 <= max_tokens <= 4096:
        raise ValueError("Maximum response length must be between 128 and 4096.")
    if not 0 <= confidence_threshold <= 1:
        raise ValueError("RAG confidence threshold must be between 0 and 1.")
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        cursor = conn.execute(
            """
            UPDATE llm_config
            SET model_name=?,temperature=?,top_p=?,repeat_penalty=?,max_tokens=?,
                confidence_threshold=?
            WHERE id=1
            """,
            (
                model,
                temperature,
                top_p,
                repeat_penalty,
                max_tokens,
                confidence_threshold,
            ),
        )
        if cursor.rowcount != 1:
            raise RuntimeError("LLM configuration is not initialized.")


def list_unanswered_questions(
    actor_id: int,
    status: str | None = None,
) -> list[dict[str, Any]]:
    if status is not None and status not in _UNANSWERED_STATUSES:
        raise ValueError("Unsupported unanswered-question status.")
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        if status is None:
            rows = conn.execute(
                """
                SELECT id,question,occurrences,last_asked_at,status
                FROM unanswered_questions
                ORDER BY CASE status WHEN 'to_document' THEN 0
                                     WHEN 'in_progress' THEN 1 ELSE 2 END,
                         occurrences DESC,last_asked_at DESC,id
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id,question,occurrences,last_asked_at,status
                FROM unanswered_questions WHERE status=?
                ORDER BY occurrences DESC,last_asked_at DESC,id
                """,
                (status,),
            ).fetchall()
        return [dict(row) for row in rows]


def set_unanswered_status(actor_id: int, question_id: int, status: str) -> None:
    if status not in _UNANSWERED_STATUSES:
        raise ValueError("Unsupported unanswered-question status.")
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        cursor = conn.execute(
            "UPDATE unanswered_questions SET status=? WHERE id=?",
            (status, question_id),
        )
        if cursor.rowcount != 1:
            raise ValueError("Unanswered question not found.")


def change_user_role(actor_id: int, user_id: int, role_id: int) -> None:
    assign_role(actor_id, user_id, role_id)


def get_system_stats(actor_id: int) -> dict[str, Any]:
    """Get system statistics for admin dashboard."""
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        
        users_row = conn.execute(
            """
            SELECT COUNT(*) AS total FROM users WHERE deleted_at IS NULL
            """
        ).fetchone()
        total_users = users_row["total"] if users_row else 0
        
        active_users_row = conn.execute(
            """
            SELECT COUNT(*) AS active FROM users 
            WHERE approval_status='approved' AND deleted_at IS NULL AND deactivated_at IS NULL
            """
        ).fetchone()
        active_users = active_users_row["active"] if active_users_row else 0
        
        conversations_row = conn.execute(
            "SELECT COUNT(*) AS total FROM conversations"
        ).fetchone()
        total_conversations = conversations_row["total"] if conversations_row else 0
        
        files_row = conn.execute(
            "SELECT COUNT(*) AS total FROM imported_files"
        ).fetchone()
        total_files = files_row["total"] if files_row else 0
        
        storage_row = conn.execute(
            "SELECT COALESCE(SUM(size_bytes), 0) AS total FROM imported_files"
        ).fetchone()
        storage_used_bytes = storage_row["total"] if storage_row else 0
        storage_used_mb = storage_used_bytes / (1024 * 1024)
        
        return {
            "total_users": total_users,
            "active_users": active_users,
            "total_conversations": total_conversations,
            "total_files": total_files,
            "storage_used_mb": round(storage_used_mb, 2),
        }


def run_account_maintenance(actor_id: int) -> tuple[int, int, int]:
    """
    Run account maintenance: deactivate expired, restore expired reactivations, purge deleted.
    Returns (deactivated_count, restored_count, purged_count).
    """
    from datetime import timedelta
    from app.services.roles import utc_now

    instant = utc_now()
    
    with connection_scope() as conn:
        require_admin(conn, actor_id)
        
        # Deactivate expired accounts (already done by deactivate_expired_accounts)
        deactivated = 0
        expired = conn.execute(
            """
            SELECT u.id,u.valid_until
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND r.name='Stagiaire' AND u.valid_until IS NOT NULL
              AND u.valid_until=? AND u.deactivated_at IS NULL
            """,
            (iso_datetime(instant),),
        ).fetchall()
        
        for user in expired:
            conn.execute(
                "UPDATE users SET deactivated_at=? WHERE id=? AND deactivated_at IS NULL",
                (user["valid_until"], user["id"]),
            )
            deactivated += 1
        
        # Restore accounts with expired reactivation requests (within 30 days of deletion)
        restored = 0
        reactivation_requests = conn.execute(
            """
            SELECT rr.user_id, u.deactivated_at
            FROM reactivation_requests rr
            JOIN users u ON u.id = rr.user_id
            WHERE rr.status='accepted' AND u.deleted_at IS NOT NULL
            """
        ).fetchall()
        
        for req in reactivation_requests:
            # Only restore if within 30 days of deletion
            deleted_at = req["deactivated_at"]
            if deleted_at:
                deleted_dt = parse_datetime(deleted_at)
                deadline = deleted_dt + timedelta(days=30)
                if instant <= deadline:
                    conn.execute("UPDATE users SET deleted_at=NULL,purge_at=NULL,deactivated_at=NULL WHERE id=?", (req["user_id"],))
                    restored += 1
        
        # Purge deleted accounts
        purged_row = conn.execute(
            "DELETE FROM users WHERE deleted_at IS NOT NULL AND purge_at IS NOT NULL AND purge_at<=?",
            (iso_datetime(instant),),
        )
        purged = purged_row.rowcount if purged_row else 0
        
        return deactivated, restored, purged
