"""Atomic reindexing for the knowledge base with batch processing, resume, and rollback."""
from __future__ import annotations

import os
import sqlite3
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from app.config import get_settings
from app.db.connection import get_connection
from app.rag.chunking import chunk_document, get_chunking_version
from app.rag.embeddings import embed_texts
from app.rag.vectorstore import delete_document_passages, upsert_passages


@dataclass(frozen=True)
class ReindexStats:
    total_documents: int
    processed: int
    succeeded: int
    failed: int
    skipped: int
    total_chunks: int
    elapsed_seconds: float
    errors: list[str]


@dataclass(frozen=True)
class ReindexConfig:
    batch_size: int = 50
    profile: str = "kb_default"
    force: bool = False
    dry_run: bool = False
    lock_timeout: int = 300  # seconds
    resume: bool = True


# Lock file path for preventing concurrent reindex runs
LOCK_FILE = Path("/tmp/ai_entreprise_reindex.lock")


def acquire_lock(timeout: int = 300) -> bool:
    """Acquire a file-based lock to prevent concurrent reindex runs."""
    import fcntl
    start = time.time()
    while True:
        try:
            lock_fd = os.open(str(LOCK_FILE), os.O_CREAT | os.O_WRONLY, 0o644)
            fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            # Write PID for debugging
            os.write(lock_fd, str(os.getpid()).encode())
            return True
        except (BlockingIOError, OSError):
            if time.time() - start > timeout:
                return False
            time.sleep(1)


def release_lock() -> None:
    """Release the reindex lock."""
    try:
        os.unlink(LOCK_FILE)
    except OSError:
        pass


def get_documents_to_reindex(
    conn: sqlite3.Connection,
    profile: str,
    force: bool = False,
    resume: bool = True,
) -> list[tuple[int, str, str]]:
    """Get list of documents to reindex.
    
    Returns list of (doc_id, file_path, source_type).
    If resume=True and document already has the same chunking_version, skip it.
    """
    target_version = get_chunking_version(profile)
    
    if force:
        # Reindex all indexed documents
        query = """
            SELECT id, file_path, source_type
            FROM documents
            WHERE indexing_status = 'indexed'
            ORDER BY id
        """
        rows = conn.execute(query).fetchall()
    elif resume:
        # Skip documents that already have the target version
        query = """
            SELECT id, file_path, source_type
            FROM documents
            WHERE indexing_status = 'indexed'
              AND (chunking_version IS NULL OR chunking_version != ?)
            ORDER BY id
        """
        rows = conn.execute(query, (target_version,)).fetchall()
    else:
        # Reindex all indexed documents (same as force but explicit)
        query = """
            SELECT id, file_path, source_type
            FROM documents
            WHERE indexing_status = 'indexed'
            ORDER BY id
        """
        rows = conn.execute(query).fetchall()
    
    return [(row[0], row[1], row[2]) for row in rows]


def reindex_document(
    doc_id: int,
    file_path: str,
    source_type: str,
    profile: str,
    *,
    conn: sqlite3.Connection,
    dry_run: bool = False,
) -> tuple[bool, int, Optional[str]]:
    """Reindex a single document.
    
    Returns: (success, chunk_count, error_message)
    """
    try:
        # Use the chunking pipeline to process and persist chunks
        result = chunk_document(doc_id, profile, conn=conn)
        
        if dry_run:
            return True, len(result.chunks), None
        
        # Build passages for ChromaDB
        document = conn.execute(
            "SELECT folder_id, title FROM documents WHERE id = ?",
            (doc_id,),
        ).fetchone()
        
        if document is None:
            return False, 0, "Document not found in database"
        
        folder_id, title = document
        
        passages = []
        for chunk in result.chunks:
            passage = chunk.to_passage(doc_id, folder_id, title, result.version)
            passages.append(passage)
        
        # Get embeddings
        texts = [p["text"] for p in passages]
        embeddings = embed_texts(texts)
        
        # Delete old passages and upsert new ones
        delete_document_passages(doc_id)
        upsert_passages(passages, embeddings)
        
        # Update document page_count
        page_count = max((c.page_end for c in result.chunks), default=0)
        conn.execute(
            "UPDATE documents SET page_count=? WHERE id=?",
            (page_count, doc_id),
        )
        
        return True, len(result.chunks), None
        
    except Exception as e:
        return False, 0, str(e)


def run_reindex(config: ReindexConfig) -> ReindexStats:
    """Run the full reindexing process.
    
    This function:
    1. Acquires a lock to prevent concurrent runs
    2. Gets list of documents to reindex
    3. Processes in batches with transaction per document
    4. Reports progress and stats
    5. Releases lock on completion
    """
    start_time = time.time()
    errors: list[str] = []
    processed = 0
    succeeded = 0
    failed = 0
    skipped = 0
    total_chunks = 0
    
    if not acquire_lock(config.lock_timeout):
        raise RuntimeError(f"Could not acquire reindex lock within {config.lock_timeout}s. Another reindex may be running.")
    
    try:
        settings = get_settings()
        conn = get_connection()
        
        try:
            documents = get_documents_to_reindex(
                conn, config.profile, config.force, config.resume
            )
            total_documents = len(documents)
            
            if total_documents == 0:
                return ReindexStats(
                    total_documents=0, processed=0, succeeded=0, failed=0,
                    skipped=0, total_chunks=0, elapsed_seconds=0.0, errors=[]
                )
            
            print(f"Starting reindex: {total_documents} documents, profile={config.profile}, dry_run={config.dry_run}")
            
            batch_size = config.batch_size
            for i in range(0, total_documents, batch_size):
                batch = documents[i:i + batch_size]
                
                # Process each document in its own transaction
                for doc_id, file_path, source_type in batch:
                    if config.dry_run:
                        success, chunks, error = reindex_document(
                            doc_id, file_path, source_type, config.profile,
                            conn=conn, dry_run=True
                        )
                    else:
                        # Each document in its own transaction for atomicity
                        doc_conn = get_connection()
                        try:
                            success, chunks, error = reindex_document(
                                doc_id, file_path, source_type, config.profile,
                                conn=doc_conn
                            )
                            if success:
                                doc_conn.commit()
                            else:
                                doc_conn.rollback()
                        finally:
                            doc_conn.close()
                    
                    processed += 1
                    if success:
                        succeeded += 1
                        total_chunks += chunks
                        if processed % 10 == 0 or processed == total_documents:
                            print(f"  [{processed}/{total_documents}] Doc {doc_id}: OK ({chunks} chunks)")
                    else:
                        failed += 1
                        errors.append(f"Doc {doc_id}: {error}")
                        print(f"  [{processed}/{total_documents}] Doc {doc_id}: FAILED - {error}")
                        
                    # Small delay to avoid overwhelming the system
                    time.sleep(0.01)
                    
        finally:
            conn.close()
            
    finally:
        release_lock()
    
    elapsed = time.time() - start_time
    return ReindexStats(
        total_documents=total_documents,
        processed=processed,
        succeeded=succeeded,
        failed=failed,
        skipped=skipped,
        total_chunks=total_chunks,
        elapsed_seconds=elapsed,
        errors=errors,
    )


def main():
    """CLI entry point for reindex command."""
    import argparse
    
    parser = argparse.ArgumentParser(description="Reindex knowledge base with token-aware chunking")
    parser.add_argument("--batch-size", type=int, default=50, help="Batch size for processing")
    parser.add_argument("--profile", default="kb_default", choices=["kb_default", "session", "legacy"],
                        help="Chunking profile to use")
    parser.add_argument("--force", action="store_true", help="Force reindex all documents")
    parser.add_argument("--no-resume", action="store_true", help="Disable resume (reindex all)")
    parser.add_argument("--dry-run", action="store_true", help="Dry run (no DB/Chroma changes)")
    parser.add_argument("--lock-timeout", type=int, default=300, help="Lock timeout in seconds")
    
    args = parser.parse_args()
    
    config = ReindexConfig(
        batch_size=args.batch_size,
        profile=args.profile,
        force=args.force,
        dry_run=args.dry_run,
        lock_timeout=args.lock_timeout,
        resume=not args.no_resume,
    )
    
    try:
        stats = run_reindex(config)
        
        print("\n=== Reindex Complete ===")
        print(f"Total documents: {stats.total_documents}")
        print(f"Processed:       {stats.processed}")
        print(f"Succeeded:       {stats.succeeded}")
        print(f"Failed:          {stats.failed}")
        print(f"Skipped:         {stats.skipped}")
        print(f"Total chunks:    {stats.total_chunks}")
        print(f"Elapsed:         {stats.elapsed_seconds:.1f}s")
        
        if stats.errors:
            print(f"\nErrors ({len(stats.errors)}):")
            for err in stats.errors[:20]:  # Limit output
                print(f"  - {err}")
            if len(stats.errors) > 20:
                print(f"  ... and {len(stats.errors) - 20} more")
        
        if stats.failed > 0:
            sys.exit(1)
            
    except Exception as e:
        print(f"Reindex failed: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()