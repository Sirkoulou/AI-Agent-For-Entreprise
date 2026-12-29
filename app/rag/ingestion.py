"""Document extraction, page-aware chunking, and knowledge-base indexing."""
from __future__ import annotations

import logging
import os
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from app.config import get_settings
from app.db.connection import get_connection
from app.rag.chunking import chunk_document, chunk_document_if_needed, get_current_engine
from app.rag.embeddings import embed_texts
from app.rag.vectorstore import (
    delete_document_passages,
    get_user_file_collection,
    upsert_passages,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PageText:
    page: int
    text: str


def _data_path(path: str | Path) -> Path:
    base = Path(get_settings().data_dir).resolve()
    candidate = Path(path)
    resolved = (base / candidate).resolve() if not candidate.is_absolute() else candidate.resolve()
    if not resolved.is_relative_to(base):
        raise PermissionError("Document path is outside the configured data directory.")
    return resolved


def extract_pages(path: str | Path, source_type: str | None = None) -> list[PageText]:
    file_path = Path(path)
    kind = (source_type or file_path.suffix.lstrip(".")).lower()
    if kind == "pdf":
        from pypdf import PdfReader

        return [
            PageText(index, page.extract_text() or "")
            for index, page in enumerate(PdfReader(str(file_path)).pages, start=1)
        ]
    if kind == "docx":
        from docx import Document

        text = "\n".join(paragraph.text for paragraph in Document(str(file_path)).paragraphs)
        return [PageText(1, text)]
    if kind == "txt":
        text = file_path.read_text(encoding="utf-8")
        return [
            PageText(index, page)
            for index, page in enumerate(text.split("\f"), start=1)
        ]
    raise ValueError("Only PDF, DOCX and TXT documents can be indexed.")


def chunk_pages(
    pages: Iterable[PageText],
    size: int | None = None,
    overlap: int | None = None,
) -> list[dict[str, int | str]]:
    """Legacy character-based chunking (backward compatibility)."""
    settings = get_settings()
    chunk_size = size if size is not None else settings.chunk_size
    chunk_overlap = overlap if overlap is not None else settings.chunk_overlap
    if chunk_size <= 0 or chunk_overlap < 0 or chunk_overlap >= chunk_size:
        raise ValueError("Chunk size must be positive and overlap must be smaller than size.")

    chunks: list[dict[str, int | str]] = []
    for page in pages:
        content = page.text.strip()
        start = 0
        while start < len(content):
            end = min(start + chunk_size, len(content))
            text = content[start:end].strip()
            if text:
                chunks.append({"page": page.page, "text": text})
            if end == len(content):
                break
            start = end - chunk_overlap
    return chunks


def index_document(doc_id: int, conn: sqlite3.Connection | None = None) -> int:
    """Index a document using the configured chunking engine.
    
    If CHUNKING_ENGINE=langchain, uses the new token-aware chunking module.
    Otherwise falls back to the legacy character-based chunking.
    """
    engine = get_current_engine()
    
    if engine == "langchain":
        return _index_document_langchain(doc_id, conn)
    else:
        return _index_document_legacy(doc_id, conn)


def _index_document_legacy(doc_id: int, conn: sqlite3.Connection | None = None) -> int:
    """Legacy character-based indexing."""
    owned = conn is None
    db = conn or get_connection()
    try:
        document = db.execute(
            """
            SELECT d.id,d.folder_id,d.title,d.file_path,d.source_type
            FROM documents d WHERE d.id=?
            """,
            (doc_id,),
        ).fetchone()
        if document is None:
            raise ValueError("Document not found.")
        if owned:
            db.execute("UPDATE documents SET indexing_status='indexing' WHERE id=?", (doc_id,))
            db.commit()
        else:
            db.execute("UPDATE documents SET indexing_status='indexing' WHERE id=?", (doc_id,))

        path = _data_path(document["file_path"])
        chunks = chunk_pages(extract_pages(path, document["source_type"]))
        passages = [
            {
                "id": f"{doc_id}:{index}",
                "doc_id": doc_id,
                "folder_id": document["folder_id"],
                "page": chunk["page"],
                "title": document["title"],
                "text": chunk["text"],
            }
            for index, chunk in enumerate(chunks)
        ]
        delete_document_passages(doc_id)
        upsert_passages(passages, embed_texts([str(chunk["text"]) for chunk in passages]))
        page_count = max((int(chunk["page"]) for chunk in chunks), default=0)
        db.execute(
            "UPDATE documents SET indexing_status='indexed',page_count=? WHERE id=?",
            (page_count, doc_id),
        )
        from app.services.notifications import notify_administrators

        try:
            notify_administrators(
                "indexing",
                "Indexation terminée",
                f"Le document « {document['title']} » est disponible dans la base de connaissance.",
                f"/admin/knowledge?document_id={doc_id}",
                conn=db,
            )
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Could not notify administrators about completed indexing.")
        if owned:
            db.commit()
        return len(chunks)
    except Exception:
        db.execute("UPDATE documents SET indexing_status='failed' WHERE id=?", (doc_id,))
        try:
            from app.services.notifications import notify_administrators

            notify_administrators(
                "indexing",
                "Échec de l'indexation",
                f"Le document « {document['title']} » n'a pas pu être indexé.",
                f"/admin/knowledge?document_id={doc_id}",
                conn=db,
            )
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Could not notify administrators about an indexing failure.")
        if owned:
            db.commit()
        raise
    finally:
        if owned:
            db.close()


def _index_document_langchain(doc_id: int, conn: sqlite3.Connection | None = None) -> int:
    """New token-aware indexing using langchain-text-splitters."""
    owned = conn is None
    db = conn or get_connection()
    try:
        document = db.execute(
            """
            SELECT d.id,d.folder_id,d.title,d.file_path,d.source_type
            FROM documents d WHERE d.id=?
            """,
            (doc_id,),
        ).fetchone()
        if document is None:
            raise ValueError("Document not found.")
        if owned:
            db.execute("UPDATE documents SET indexing_status='indexing' WHERE id=?", (doc_id,))
            db.commit()
        else:
            db.execute("UPDATE documents SET indexing_status='indexing' WHERE id=?", (doc_id,))

        # Use the new chunking pipeline
        result = chunk_document(doc_id, profile="kb_default", conn=db)
        if owned:
            db.commit()

        # Build passages for ChromaDB
        passages = []
        for chunk in result.chunks:
            passage = chunk.to_passage(doc_id, document["folder_id"], document["title"], result.version)
            passages.append(passage)

        # Get embeddings (slow CPU work runs without holding a SQLite write lock)
        texts = [p["text"] for p in passages]
        embeddings = embed_texts(texts)
        
        # Delete old passages and upsert new ones
        delete_document_passages(doc_id)
        upsert_passages(passages, embeddings)
        
        page_count = max((c.page_end for c in result.chunks), default=0)
        db.execute(
            "UPDATE documents SET indexing_status='indexed',page_count=? WHERE id=?",
            (page_count, doc_id),
        )
        from app.services.notifications import notify_administrators

        try:
            notify_administrators(
                "indexing",
                "Indexation terminée",
                f"Le document « {document['title']} » est disponible dans la base de connaissance.",
                f"/admin/knowledge?document_id={doc_id}",
                conn=db,
            )
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Could not notify administrators about completed indexing.")
        if owned:
            db.commit()
        return len(result.chunks)
    except Exception:
        db.execute("UPDATE documents SET indexing_status='failed' WHERE id=?", (doc_id,))
        try:
            from app.services.notifications import notify_administrators

            notify_administrators(
                "indexing",
                "Échec de l'indexation",
                f"Le document « {document['title']} » n'a pas pu être indexé.",
                f"/admin/knowledge?document_id={doc_id}",
                conn=db,
            )
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Could not notify administrators about an indexing failure.")
        if owned:
            db.commit()
        raise
    finally:
        if owned:
            db.close()


def index_private_file(user_id: int, file_id: int, title: str, path: str | Path) -> int:
    """Index a private user file using the configured chunking engine."""
    engine = get_current_engine()
    
    if engine == "langchain":
        return _index_private_file_langchain(user_id, file_id, title, path)
    else:
        return _index_private_file_legacy(user_id, file_id, title, path)


def _index_private_file_legacy(user_id: int, file_id: int, title: str, path: str | Path) -> int:
    """Legacy character-based indexing for private files."""
    if user_id <= 0 or file_id <= 0:
        raise ValueError("A valid user and file id are required.")
    user_dir = (Path(get_settings().data_dir) / "uploads" / str(user_id)).resolve()
    file_path = Path(path).resolve()
    if not file_path.is_relative_to(user_dir):
        raise PermissionError("Private files must be stored in the user's upload directory.")
    chunks = chunk_pages(extract_pages(file_path))
    passages = [
        {
            "id": f"private-{file_id}:{index}",
            "doc_id": file_id,
            "folder_id": 0,
            "page": chunk["page"],
            "title": title,
            "text": chunk["text"],
        }
        for index, chunk in enumerate(chunks)
    ]
    upsert_passages(
        passages,
        embed_texts([str(chunk["text"]) for chunk in passages]),
        user_id=user_id,
    )
    return len(chunks)


def _index_private_file_langchain(user_id: int, file_id: int, title: str, path: str | Path) -> int:
    """New token-aware indexing for private files using langchain-text-splitters."""
    from app.rag.chunking import chunk_private_file
    
    if user_id <= 0 or file_id <= 0:
        raise ValueError("A valid user and file id are required.")
    user_dir = (Path(get_settings().data_dir) / "uploads" / str(user_id)).resolve()
    file_path = Path(path).resolve()
    if not file_path.is_relative_to(user_dir):
        raise PermissionError("Private files must be stored in the user's upload directory.")
    
    result = chunk_private_file(user_id, file_id, title, file_path, profile="session")
    
    passages = []
    for chunk in result.chunks:
        passage = chunk.to_passage(file_id, 0, title, result.version)
        passages.append(passage)
    
    texts = [p["text"] for p in passages]
    embeddings = embed_texts(texts)
    
    upsert_passages(passages, embeddings, user_id=user_id)
    
    return len(result.chunks)


def delete_private_file(user_id: int, file_id: int) -> None:
    if user_id <= 0 or file_id <= 0:
        raise ValueError("A valid user and file id are required.")
    get_user_file_collection(user_id).delete(where={"doc_id": file_id})
