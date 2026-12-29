"""Data models for document chunking."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class Chunk:
    """A document chunk with metadata for indexing and citation."""
    index: int
    text: str
    page_start: int
    page_end: int
    heading_path: list[str] = field(default_factory=list)
    token_count: int = 0
    char_start: int = 0
    char_end: int = 0

    def to_passage(self, doc_id: int, folder_id: int, title: str, version: str) -> dict[str, Any]:
        """Convert to a passage dict for ChromaDB upsert."""
        chunk_id = f"{doc_id}:{version}:{self.index}"
        return {
            "id": chunk_id,
            "doc_id": doc_id,
            "folder_id": folder_id,
            "page": self.page_start,
            "page_end": self.page_end,
            "title": title,
            "text": self.text,
            "heading_path": " > ".join(self.heading_path) if self.heading_path else "",
            "chunking_version": version,
            "token_count": self.token_count,
        }


@dataclass(frozen=True)
class ChunkingResult:
    """Result of chunking a document."""
    chunks: list[Chunk]
    version: str
    profile: str
    document_id: int
    total_tokens: int = field(default=0, init=False)
    total_chunks: int = field(default=0, init=False)

    def __post_init__(self):
        object.__setattr__(self, 'total_tokens', sum(c.token_count for c in self.chunks))
        object.__setattr__(self, 'total_chunks', len(self.chunks))


@dataclass(frozen=True)
class DocumentText:
    """Extracted text from a document with page information."""
    pages: list[tuple[int, str]]  # (page_number, text)
    full_text: str
    headings: list[tuple[int, str, int]] = field(default_factory=list)  # (page, heading_text, char_offset)