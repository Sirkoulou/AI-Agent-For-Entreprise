"""Unit tests for the chunking module."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from tempfile import NamedTemporaryFile

import pytest

from app.rag.chunking.config import ChunkingProfile, get_profile, list_profiles
from app.rag.chunking.models import Chunk, ChunkingResult, DocumentText
from app.rag.chunking.extractors import (
    extract_document,
    extract_headings_from_docx,
    extract_headings_from_txt,
)
from app.rag.chunking.splitters import split_document, split_document_legacy, _count_tokens
from app.rag.chunking.versioning import get_chunking_version, list_chunking_versions

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def chunking_db(tmp_path):
    """Fixture providing an in-memory database for chunking tests."""
    # Use a file-based database instead of :memory: to avoid close() issues
    database = tmp_path / "test.db"
    conn = sqlite3.connect(database)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
    conn.commit()

    # Also run chunking migrations (tables chunking_versions and document_chunks)
    conn.executescript((ROOT / "db" / "migrations" / "0002_chunking.sql").read_text(encoding="utf-8"))
    conn.commit()

    # Patch get_connection at the level where it's imported in versioning.py
    import app.rag.chunking.versioning as vmod
    original_get_connection = vmod.get_connection

    def mock_get_connection():
        # Return a new connection to the file database each time
        # This avoids issues with the connection being closed
        return sqlite3.connect(database)

    vmod.get_connection = mock_get_connection

    yield conn

    # Restore original
    vmod.get_connection = original_get_connection
    conn.close()


class TestModels:
    """Tests for data models."""

    def test_chunk_creation(self):
        chunk = Chunk(
            index=0,
            text="Test chunk",
            page_start=1,
            page_end=1,
            heading_path=["Heading 1"],
            token_count=10,
            char_start=0,
            char_end=10,
        )
        assert chunk.index == 0
        assert chunk.text == "Test chunk"
        assert chunk.page_start == 1
        assert chunk.page_end == 1
        assert chunk.heading_path == ["Heading 1"]
        assert chunk.token_count == 10

    def test_chunk_to_passage(self):
        chunk = Chunk(
            index=0,
            text="Test chunk",
            page_start=1,
            page_end=1,
            heading_path=["Heading 1"],
            token_count=10,
        )
        passage = chunk.to_passage(doc_id=42, folder_id=1, title="Test Doc", version="v123")
        assert passage["id"] == "42:v123:0"
        assert passage["doc_id"] == 42
        assert passage["folder_id"] == 1
        assert passage["page"] == 1
        assert passage["title"] == "Test Doc"
        assert passage["text"] == "Test chunk"
        assert passage["heading_path"] == "Heading 1"
        assert passage["chunking_version"] == "v123"
        assert passage["token_count"] == 10

    def test_chunking_result(self):
        chunks = [
            Chunk(index=0, text="Chunk 1", page_start=1, page_end=1, token_count=10),
            Chunk(index=1, text="Chunk 2", page_start=1, page_end=2, token_count=15),
        ]
        result = ChunkingResult(
            chunks=chunks,
            version="v123",
            profile="kb_default",
            document_id=42,
        )
        assert result.total_chunks == 2
        assert result.total_tokens == 25

    def test_document_text(self):
        doc = DocumentText(
            pages=[(1, "Page 1"), (2, "Page 2")],
            full_text="Page 1\nPage 2",
        )
        assert len(doc.pages) == 2
        assert doc.full_text == "Page 1\nPage 2"


class TestConfig:
    """Tests for chunking configuration."""

    def test_list_profiles(self):
        profiles = list_profiles()
        assert "kb_default" in profiles
        assert "session" in profiles

    def test_get_profile_kb_default(self):
        profile = get_profile("kb_default")
        assert profile.name == "kb_default"
        assert profile.chunk_size == 96
        assert profile.chunk_overlap == 16
        assert profile.length_function == "tokens"

    def test_get_profile_session(self):
        profile = get_profile("session")
        assert profile.name == "session"
        assert profile.chunk_size == 120
        assert profile.chunk_overlap == 20

    def test_get_profile_legacy(self):
        profile = get_profile("legacy")
        assert profile.name == "legacy"
        assert profile.length_function == "chars"


class TestExtractors:
    """Tests for document extractors."""

    def test_extract_txt_pages(self):
        with NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
            f.write("Page 1\n\fPage 2\n\fPage 3")
            tmp_path = Path(f.name)

        try:
            doc = extract_document(tmp_path, "txt")
            assert len(doc.pages) == 3
            assert doc.pages[0] == (1, "Page 1\n")
            assert doc.pages[1] == (2, "Page 2\n")
            assert doc.pages[2] == (3, "Page 3")
            assert doc.full_text == "Page 1\n\nPage 2\n\nPage 3"
        finally:
            tmp_path.unlink()

    def test_extract_txt_single_page(self):
        with NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
            f.write("Single page content")
            tmp_path = Path(f.name)

        try:
            doc = extract_document(tmp_path, "txt")
            assert len(doc.pages) == 1
            assert doc.pages[0] == (1, "Single page content")
        finally:
            tmp_path.unlink()

    def test_extract_headings_from_txt(self):
        with NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
            f.write("# Heading 1\n\nContent\n\n## Subheading\n\nMore content")
            tmp_path = Path(f.name)

        try:
            headings = extract_headings_from_txt(tmp_path)
            assert len(headings) == 2
            assert headings[0][1] == "Heading 1"
            assert headings[1][1] == "Subheading"
        finally:
            tmp_path.unlink()

    def test_extract_invalid_type(self):
        with NamedTemporaryFile(mode="w", suffix=".xyz", delete=False) as f:
            f.write("Content")
            tmp_path = Path(f.name)

        try:
            with pytest.raises(ValueError, match="Unsupported document type"):
                extract_document(tmp_path, "xyz")
        finally:
            tmp_path.unlink()


class TestSplitters:
    """Tests for text splitters."""

    def test_count_tokens(self):
        # Test with a simple string
        count = _count_tokens("Hello world")
        assert isinstance(count, int)
        assert count > 0

    def test_split_document_legacy(self):
        doc = DocumentText(
            pages=[(1, "A" * 1000), (2, "B" * 1000)],
            full_text="A" * 1000 + "\n" + "B" * 1000,
        )
        chunks = split_document_legacy(doc, chunk_size=800, chunk_overlap=120)
        assert len(chunks) > 0
        for chunk in chunks:
            assert len(chunk.text) <= 800
            assert chunk.token_count > 0

    def test_split_document_legacy_params(self):
        doc = DocumentText(
            pages=[(1, "Short text")],
            full_text="Short text",
        )
        chunks = split_document_legacy(doc, chunk_size=5, chunk_overlap=1)
        # 10 chars / (5-1) ≈ 3 chunks
        assert len(chunks) >= 2

    def test_split_document_legacy_validation(self):
        doc = DocumentText(
            pages=[(1, "Short")],
            full_text="Short",
        )
        with pytest.raises(ValueError, match="Chunk size must be positive and overlap"):
            split_document_legacy(doc, chunk_size=0, chunk_overlap=1)
        with pytest.raises(ValueError, match="overlap must be smaller than size"):
            split_document_legacy(doc, chunk_size=5, chunk_overlap=5)


class TestVersioning:
    """Tests for chunking versioning."""

    def test_get_chunking_version_deterministic(self, chunking_db):
        v1 = get_chunking_version("kb_default")
        v2 = get_chunking_version("kb_default")
        assert v1 == v2
        assert v1.startswith("v")

    def test_different_profiles_different_versions(self, chunking_db):
        v1 = get_chunking_version("kb_default")
        v2 = get_chunking_version("session")
        assert v1 != v2

    def test_list_chunking_versions(self, chunking_db):
        versions = list_chunking_versions()
        assert isinstance(versions, list)
        # After calling get_chunking_version, versions should be registered
        # Ensure at least one version is registered by calling get_chunking_version
        _ = get_chunking_version("kb_default")
        _ = get_chunking_version("session")
        
        versions = list_chunking_versions()
        version_strings = [v.version for v in versions]
        assert len(version_strings) >= 2


class TestIntegration:
    """Integration tests for the full chunking pipeline."""

    def test_full_chunking_pipeline_txt(self):
        """Test the full pipeline with a temporary text file."""
        # This test requires the database to be initialized
        # It will be run in Docker where the DB is set up
        pass  # Placeholder - actual integration tests in test_integration.py
