"""Chroma collections for the shared knowledge base and private user files."""
from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any

from app.config import get_settings


def get_kb_collection():
    import chromadb
    from chromadb.config import Settings as ChromaSettings

    path = Path(get_settings().data_dir) / "chroma"
    path.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(
        path=str(path),
        settings=ChromaSettings(anonymized_telemetry=False),
    )
    return client.get_or_create_collection(
        name=get_settings().chroma_collection,
        metadata={"hnsw:space": "cosine"},
    )


def get_user_file_collection(user_id: int):
    if user_id <= 0:
        raise ValueError("A valid user id is required.")
    import chromadb
    from chromadb.config import Settings as ChromaSettings

    path = Path(get_settings().data_dir) / "chroma"
    path.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(
        path=str(path),
        settings=ChromaSettings(anonymized_telemetry=False),
    )
    return client.get_or_create_collection(
        name=f"user_files_{user_id}",
        metadata={"hnsw:space": "cosine"},
    )


def upsert_passages(
    passages: Sequence[dict[str, Any]],
    embeddings: Sequence[Sequence[float]],
    *,
    user_id: int | None = None,
) -> None:
    if len(passages) != len(embeddings):
        raise ValueError("Each passage must have exactly one embedding.")
    if not passages:
        return
    collection = get_kb_collection() if user_id is None else get_user_file_collection(user_id)
    collection.upsert(
        ids=[str(passage["id"]) for passage in passages],
        documents=[str(passage["text"]) for passage in passages],
        metadatas=[
            {
                "doc_id": int(passage["doc_id"]),
                "folder_id": int(passage["folder_id"]),
                "page": int(passage["page"]),
                "title": str(passage["title"]),
                "chunking_version": str(passage.get("chunking_version", "")),
                "heading_path": str(passage.get("heading_path", "")),
                "page_end": int(passage.get("page_end", passage.get("page", 1))),
            }
            for passage in passages
        ],
        embeddings=[list(vector) for vector in embeddings],
    )


def delete_document_passages(doc_id: int) -> None:
    get_kb_collection().delete(where={"doc_id": int(doc_id)})


def get_document_passages(doc_id: int) -> list[dict[str, Any]]:
    result = get_kb_collection().get(
        where={"doc_id": int(doc_id)},
        include=["documents", "metadatas"],
    )
    return [
        {"text": text, **metadata}
        for text, metadata in zip(result["documents"], result["metadatas"], strict=True)
    ]
