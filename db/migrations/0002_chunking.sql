-- Migration 0002: Chunking tables for Phase 2 RAG
-- Adds document_chunks table and chunking_versions table
-- Adds chunking_version and chunking_profile columns to documents table

-- =============================================================================
-- chunking_versions table: tracks chunking configurations for reproducibility
-- =============================================================================
CREATE TABLE IF NOT EXISTS chunking_versions (
  version TEXT PRIMARY KEY,                    -- e.g., 'v81484665242e'
  profile TEXT NOT NULL,                       -- 'kb_default', 'session', 'legacy'
  profile_config TEXT NOT NULL,                -- JSON of ChunkingProfile config
  embedding_model TEXT NOT NULL,               -- embedding model name at creation
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  created_by TEXT NOT NULL DEFAULT 'system'
);

-- =============================================================================
-- document_chunks table: persistent chunk metadata for search and citations
-- =============================================================================
CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY,                         -- '{doc_id}:{version}:{chunk_index}'
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  folder_id INTEGER NOT NULL REFERENCES knowledge_folders(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,                -- 0-based index within document
  version TEXT NOT NULL REFERENCES chunking_versions(version),
  profile TEXT NOT NULL,                       -- 'kb_default', 'session', 'legacy'
  page_start INTEGER NOT NULL,                 -- first page number (1-indexed)
  page_end INTEGER NOT NULL,                   -- last page number (1-indexed)
  title TEXT NOT NULL,                         -- document title (denormalized)
  text TEXT NOT NULL,                          -- chunk text content
  heading_path TEXT,                           -- 'Heading 1 > Subheading' (empty if none)
  token_count INTEGER NOT NULL DEFAULT 0,      -- tokens in this chunk
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE(doc_id, version, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_document_chunks_doc_id ON document_chunks(doc_id);
CREATE INDEX IF NOT EXISTS idx_document_chunks_folder_id ON document_chunks(folder_id);
CREATE INDEX IF NOT EXISTS idx_document_chunks_version ON document_chunks(version);

-- =============================================================================
-- Add chunking columns to documents table
-- =============================================================================
ALTER TABLE documents ADD COLUMN chunking_version TEXT REFERENCES chunking_versions(version);
ALTER TABLE documents ADD COLUMN chunking_profile TEXT;  -- 'kb_default', 'session', 'legacy'

-- Schema migrations tracking is handled by _run_migrations in init.py
-- No need to create the table or insert here