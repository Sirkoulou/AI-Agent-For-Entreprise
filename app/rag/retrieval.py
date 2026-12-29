"""Role-scoped hybrid vector and BM25 retrieval with reciprocal-rank fusion."""
from __future__ import annotations

import re
import sqlite3
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Callable, Sequence

from app.db.connection import get_connection
from app.rag.embeddings import embed_texts
from app.rag.vectorstore import get_kb_collection


@dataclass(frozen=True)
class Passage:
    doc_id: int
    folder_id: int
    page: int
    title: str
    text: str
    score: float
    id: str
    heading_path: str = ""
    page_end: int = 0

    def as_source(self) -> dict[str, Any]:
        return {
            "doc_id": self.doc_id,
            "folder_id": self.folder_id,
            "page": self.page,
            "page_end": self.page_end,
            "title": self.title,
            "text": self.text,
            "score": self.score,
            "id": self.id,
            "heading_path": self.heading_path,
        }


def _where(folder_ids: Sequence[int]) -> dict[str, Any]:
    return {"folder_id": {"$in": [int(folder_id) for folder_id in folder_ids]}}


def _tokens(text: str) -> list[str]:
    return re.findall(r"\w+", text.casefold(), flags=re.UNICODE)


def _fetch_chunks_for_folders(folder_ids: Sequence[int]) -> list[dict[str, Any]]:
    """Fetch all chunks for the given folder_ids from SQLite document_chunks table."""
    if not folder_ids:
        return []
    placeholders = ",".join("?" * len(folder_ids))
    query = f"""
        SELECT id, doc_id, folder_id, chunk_index, version, profile,
               page_start, page_end, title, text, heading_path, token_count
        FROM document_chunks
        WHERE folder_id IN ({placeholders})
    """
    conn = get_connection()
    try:
        rows = conn.execute(query, tuple(int(fid) for fid in folder_ids)).fetchall()
        return [
            {
                "id": row[0],
                "doc_id": row[1],
                "folder_id": row[2],
                "chunk_index": row[3],
                "version": row[4],
                "profile": row[5],
                "page_start": row[6],
                "page_end": row[7],
                "title": row[8],
                "text": row[9],
                "heading_path": row[10] or "",
                "token_count": row[11],
            }
            for row in rows
        ]
    finally:
        conn.close()


def retrieve(
    question: str,
    folder_ids: Sequence[int],
    *,
    limit: int = 5,
    collection: Any | None = None,
    embedder: Callable[[list[str]], list[list[float]]] = embed_texts,
) -> list[Passage]:
    allowed_folders = tuple(dict.fromkeys(int(folder_id) for folder_id in folder_ids))
    if not question.strip() or not allowed_folders or limit <= 0:
        return []

    # --- Vector search (ChromaDB) ---
    store = collection or get_kb_collection()
    where = _where(allowed_folders)
    vector_result = store.query(
        query_embeddings=embedder([question]),
        n_results=max(limit * 4, 20),
        where=where,
        include=["documents", "metadatas", "distances"],
    )

    vector_rank: dict[str, int] = {}
    similarity: dict[str, float] = {}
    passages: dict[str, dict[str, Any]] = {}
    for index, passage_id in enumerate(vector_result["ids"][0]):
        metadata = vector_result["metadatas"][0][index]
        vector_rank[passage_id] = index + 1
        similarity[passage_id] = max(0.0, min(1.0, 1.0 - float(vector_result["distances"][0][index])))
        passages[passage_id] = {"id": passage_id, "text": vector_result["documents"][0][index], **metadata}

    # --- Lexical search (BM25 on SQLite document_chunks) ---
    chunks = _fetch_chunks_for_folders(allowed_folders)
    lexical_rank: dict[str, int] = {}
    query_tokens = _tokens(question)
    if chunks and query_tokens:
        from rank_bm25 import BM25Okapi

        corpus = [_tokens(chunk["text"]) for chunk in chunks]
        bm25 = BM25Okapi(corpus)
        scores = bm25.get_scores(query_tokens)
        order = sorted(range(len(scores)), key=lambda position: scores[position], reverse=True)
        for rank, position in enumerate(order[: max(limit * 4, 20)], start=1):
            if scores[position] <= 0:
                break
            chunk = chunks[position]
            passage_id = chunk["id"]
            lexical_rank[passage_id] = rank
            passages.setdefault(
                passage_id,
                {
                    "id": passage_id,
                    "text": chunk["text"],
                    "doc_id": chunk["doc_id"],
                    "folder_id": chunk["folder_id"],
                    "page": chunk["page_start"],
                    "page_end": chunk["page_end"],
                    "title": chunk["title"],
                    "heading_path": chunk["heading_path"],
                    "version": chunk["version"],
                    "token_count": chunk["token_count"],
                },
            )

    # --- Reciprocal Rank Fusion (RRF) ---
    fused: defaultdict[str, float] = defaultdict(float)
    for ranks in (vector_rank, lexical_rank):
        for passage_id, rank in ranks.items():
            fused[passage_id] += 1.0 / (60 + rank)

    ordered = sorted(fused, key=fused.__getitem__, reverse=True)[:limit]
    return [
        Passage(
            id=passage_id,
            doc_id=int(passages[passage_id]["doc_id"]),
            folder_id=int(passages[passage_id]["folder_id"]),
            page=int(passages[passage_id]["page"]),
            page_end=int(passages[passage_id].get("page_end", passages[passage_id]["page"])),
            title=str(passages[passage_id]["title"]),
            text=str(passages[passage_id]["text"]),
            score=similarity.get(passage_id, 0.0),
            heading_path=str(passages[passage_id].get("heading_path", "")),
        )
        for passage_id in ordered
    ]