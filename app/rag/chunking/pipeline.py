"""Chunking pipeline: orchestrates extraction, splitting, and versioning."""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.db.connection import get_connection
from app.rag.chunking.config import ChunkingProfile, get_profile, list_profiles
from app.rag.chunking.extractors import extract_document
from app.rag.chunking.models import Chunk, ChunkingResult, DocumentText
from app.rag.chunking.splitters import split_document, split_document_legacy
from app.rag.chunking.versioning import get_chunking_version


def _data_path(path: str | Path) -> Path:
    base = Path(get_settings().data_dir).resolve()
    candidate = Path(path)
    resolved = (base / candidate).resolve() if not candidate.is_absolute() else candidate.resolve()
    if not resolved.is_relative_to(base):
        raise PermissionError("Document path is outside the configured data directory.")
    return resolved


def chunk_document(
    doc_id: int,
    profile: str = "kb_default",
    *,
    conn: sqlite3.Connection | None = None,
) -> ChunkingResult:
    """Chunk a document by ID, persisting metadata to SQLite.
    
    Args:
        doc_id: Document ID from the documents table
        profile: Chunking profile name ('kb_default', 'session', 'legacy')
        conn: Optional database connection (for transactions)
    
    Returns:
        ChunkingResult with chunks and metadata
    """
    owned = conn is None
    db = conn or get_connection()
    
    try:
        # Get document metadata
        doc_row = db.execute(
            """
            SELECT d.id, d.folder_id, d.title, d.file_path, d.source_type
            FROM documents d WHERE d.id = ?
            """,
            (doc_id,),
        ).fetchone()
        
        if doc_row is None:
            raise ValueError(f"Document {doc_id} not found")
        
        doc_id, folder_id, title, file_path, source_type = doc_row
        
        # Extract document text
        path = _data_path(file_path)
        document_text = extract_document(path, source_type)
        
        # Get chunking version
        version = get_chunking_version(profile)
        
        # Chunk the document
        if profile == "legacy":
            chunks = split_document_legacy(document_text)
        else:
            chunks = split_document(document_text, profile)
        
        # Persist chunk metadata to SQLite
        _persist_chunks(db, doc_id, folder_id, title, chunks, version, profile)
        
        if owned:
            db.commit()
        
        return ChunkingResult(
            chunks=chunks,
            version=version,
            profile=profile,
            document_id=doc_id,
        )
    except Exception:
        if owned:
            db.rollback()
        raise
    finally:
        if owned:
            db.close()


def _persist_chunks(
    db: sqlite3.Connection,
    doc_id: int,
    folder_id: int,
    title: str,
    chunks: list[Chunk],
    version: str,
    profile: str,
) -> None:
    """Persist chunk metadata to the document_chunks table."""
    for chunk in chunks:
        passage = chunk.to_passage(doc_id, folder_id, title, version)
        db.execute(
            """
            INSERT OR REPLACE INTO document_chunks
            (id, doc_id, folder_id, chunk_index, version, profile,
             page_start, page_end, title, text, heading_path, token_count)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                passage["id"],
                doc_id,
                folder_id,
                chunk.index,
                version,
                profile,
                chunk.page_start,
                chunk.page_end,
                title,
                chunk.text,
                passage["heading_path"],
                chunk.token_count,
            ),
        )
    # Update document with chunking info
    db.execute(
        "UPDATE documents SET chunking_version=?, chunking_profile=?, page_count=? WHERE id=?",
        (version, profile, max((c.page_end for c in chunks), default=0), doc_id),
    )


def chunk_private_file(
    user_id: int,
    file_id: int,
    title: str,
    path: str | Path,
    profile: str = "session",
) -> ChunkingResult:
    """Chunk a private user file (not in knowledge base)."""
    settings = get_settings()
    user_dir = (Path(settings.data_dir) / "uploads" / str(user_id)).resolve()
    file_path = Path(path).resolve()
    if not file_path.is_relative_to(user_dir):
        raise PermissionError("Private files must be stored in the user's upload directory.")
    
    document_text = extract_document(file_path)
    version = get_chunking_version(profile)
    
    if profile == "legacy":
        chunks = split_document_legacy(document_text)
    else:
        chunks = split_document(document_text, profile)
    
    return ChunkingResult(
        chunks=chunks,
        version=version,
        profile=profile,
        document_id=file_id,
    )


def get_document_chunks(
    doc_id: int,
    conn: sqlite3.Connection | None = None,
) -> list[Chunk]:
    """Retrieve chunks for a document from SQLite."""
    owned = conn is None
    db = conn or get_connection()
    try:
        rows = db.execute(
            """
            SELECT chunk_index, version, profile, page_start, page_end,
                   title, text, heading_path, token_count
            FROM document_chunks
            WHERE doc_id = ?
            ORDER BY chunk_index
            """,
            (doc_id,),
        ).fetchall()
        
        return [
            Chunk(
                index=row[0],
                text=row[6],
                page_start=row[3],
                page_end=row[4],
                heading_path=row[7].split(" > ") if row[7] else [],
                token_count=row[8],
            )
            for row in rows
        ]
    finally:
        if owned:
            db.close()


def list_chunking_profiles() -> list[str]:
    """List available chunking profiles."""
    return list_profiles()


def get_current_engine() -> str:
    """Get the current chunking engine from environment."""
    import os
    return os.getenv("CHUNKING_ENGINE", "langchain")


def chunk_document_if_needed(
    doc_id: int,
    *,
    conn: sqlite3.Connection | None = None,
) -> ChunkingResult | None:
    """Chunk a document only if CHUNKING_ENGINE is not 'legacy'."""
    engine = get_current_engine()
    if engine == "legacy":
        return None
    profile = "kb_default"  # default for KB documents
    return chunk_document(doc_id, profile, conn=conn)