"""Chunking version management for reproducibility and migration."""
from __future__ import annotations

import hashlib
import json
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from app.config import get_settings
from app.db.connection import get_connection
from app.rag.chunking.config import ChunkingProfile, get_profile


@dataclass(frozen=True)
class ChunkingVersionInfo:
    """Information about a chunking version."""
    version: str
    profile: str
    profile_config: dict[str, Any]
    embedding_model: str
    created_at: str
    created_by: str


def _compute_version_hash(profile: ChunkingProfile, embedding_model: str) -> str:
    """Compute a deterministic hash for a chunking configuration."""
    config_dict = {
        "name": profile.name,
        "chunk_size": profile.chunk_size,
        "chunk_overlap": profile.chunk_overlap,
        "separators": profile.separators,
        "keep_separator": profile.keep_separator,
        "length_function": profile.length_function,
        "embedding_model": embedding_model,
    }
    config_json = json.dumps(config_dict, sort_keys=True)
    return hashlib.sha256(config_json.encode()).hexdigest()[:12]


def get_chunking_version(profile_name: str) -> str:
    """Get or create a version string for a chunking profile.
    
    Returns a deterministic version based on profile config and embedding model.
    Format: v{hash}
    """
    profile = get_profile(profile_name)
    settings = get_settings()
    embedding_model = settings.embedding_model
    
    version_hash = _compute_version_hash(profile, embedding_model)
    version = f"v{version_hash}"
    
    # Register if not exists
    _register_version(version, profile_name, profile, embedding_model)
    
    return version


def _register_version(
    version: str,
    profile_name: str,
    profile: ChunkingProfile,
    embedding_model: str,
) -> None:
    """Register a chunking version in the database."""
    db = get_connection()
    try:
        existing = db.execute(
            "SELECT version FROM chunking_versions WHERE version = ?",
            (version,),
        ).fetchone()
        
        if existing:
            return
        
        config_dict = {
            "name": profile.name,
            "chunk_size": profile.chunk_size,
            "chunk_overlap": profile.chunk_overlap,
            "separators": profile.separators,
            "keep_separator": profile.keep_separator,
            "length_function": profile.length_function,
        }
        
        db.execute(
            """
            INSERT INTO chunking_versions
            (version, profile, profile_config, embedding_model, created_at, created_by)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                version,
                profile_name,
                json.dumps(config_dict),
                embedding_model,
                datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "system",
            ),
        )
        db.commit()
    finally:
        db.close()


def list_chunking_versions(conn: sqlite3.Connection | None = None) -> list[ChunkingVersionInfo]:
    """List all registered chunking versions."""
    owned = conn is None
    db = conn or get_connection()
    try:
        rows = db.execute(
            "SELECT version, profile, profile_config, embedding_model, created_at, created_by "
            "FROM chunking_versions ORDER BY created_at"
        ).fetchall()
        
        return [
            ChunkingVersionInfo(
                version=row[0],
                profile=row[1],
                profile_config=json.loads(row[2]),
                embedding_model=row[3],
                created_at=row[4],
                created_by=row[5],
            )
            for row in rows
        ]
    finally:
        if owned:
            db.close()


def get_version_info(version: str, conn: sqlite3.Connection | None = None) -> ChunkingVersionInfo | None:
    """Get information about a specific chunking version."""
    owned = conn is None
    db = conn or get_connection()
    try:
        row = db.execute(
            "SELECT version, profile, profile_config, embedding_model, created_at, created_by "
            "FROM chunking_versions WHERE version = ?",
            (version,),
        ).fetchone()
        
        if row is None:
            return None
        
        return ChunkingVersionInfo(
            version=row[0],
            profile=row[1],
            profile_config=json.loads(row[2]),
            embedding_model=row[3],
            created_at=row[4],
            created_by=row[5],
        )
    finally:
        if owned:
            db.close()


def migrate_document_chunks(
    doc_id: int,
    target_version: str,
    target_profile: str,
    conn: sqlite3.Connection | None = None,
) -> int:
    """Migrate document chunks to a new version (requires re-chunking).
    
    This is a placeholder - actual migration is done by re-chunking via pipeline.
    Returns number of chunks migrated.
    """
    # The actual migration is done by re-running chunk_document
    # This function just validates the target version exists
    info = get_version_info(target_version, conn)
    if info is None:
        raise ValueError(f"Unknown chunking version: {target_version}")
    if info.profile != target_profile:
        raise ValueError(f"Version {target_version} is for profile {info.profile}, not {target_profile}")
    return 0