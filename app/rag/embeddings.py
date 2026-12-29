"""Sentence Transformers embeddings, loaded lazily from the local model cache."""
from __future__ import annotations

from functools import lru_cache

from app.config import get_settings


@lru_cache(maxsize=2)
def _model(model_name: str, cache_dir: str):
    from pathlib import Path
    from sentence_transformers import SentenceTransformer

    # Détection automatique du snapshot hors ligne pré-téléchargé
    safe_name = "models--" + model_name.replace("/", "--")
    snapshots_dir = Path(cache_dir) / "hub" / safe_name / "snapshots"
    if snapshots_dir.is_dir():
        snapshots = [p for p in snapshots_dir.iterdir() if p.is_dir()]
        if snapshots:
            return SentenceTransformer(str(snapshots[0]))

    return SentenceTransformer(model_name, cache_folder=cache_dir)


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    settings = get_settings()
    vectors = _model(
        settings.embedding_model,
        str(settings.data_dir / "hf"),
    ).encode(texts, normalize_embeddings=True)
    return vectors.tolist()
