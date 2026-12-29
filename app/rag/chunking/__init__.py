"""Chunking module for AI-Entreprise RAG - token-aware document chunking with LangChain Text Splitters."""
from __future__ import annotations

from app.rag.chunking.config import ChunkingProfile, get_profile, list_profiles
from app.rag.chunking.models import Chunk, ChunkingResult, DocumentText
from app.rag.chunking.pipeline import (
    chunk_document,
    chunk_private_file,
    chunk_document_if_needed,
    get_current_engine,
    list_chunking_profiles,
)
from app.rag.chunking.versioning import (
    get_chunking_version,
    list_chunking_versions,
    get_version_info,
)
from app.rag.chunking.reindex import (
    run_reindex,
    ReindexConfig,
    ReindexStats,
)

__all__ = [
    # Models
    "Chunk",
    "ChunkingResult",
    "DocumentText",
    # Config
    "ChunkingProfile",
    "get_profile",
    "list_profiles",
    # Pipeline
    "chunk_document",
    "chunk_private_file",
    "chunk_document_if_needed",
    "get_current_engine",
    "list_chunking_profiles",
    # Versioning
    "get_chunking_version",
    "list_chunking_versions",
    "get_version_info",
    # Reindexing
    "run_reindex",
    "ReindexConfig",
    "ReindexStats",
]

# Engine selection via environment variable
# CHUNKING_ENGINE=legacy (default) | langchain