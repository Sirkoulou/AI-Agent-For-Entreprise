"""Télécharge le modèle d'embeddings dans le cache (/data/hf). À lancer via `make models` (réseau autorisé)."""
from app.config import get_settings


def main() -> None:
    settings = get_settings()
    from sentence_transformers import SentenceTransformer

    SentenceTransformer(
        settings.embedding_model,
        cache_folder=str(settings.data_dir / "hf"),
    )
    print("modèle d'embeddings prêt")


if __name__ == "__main__":
    main()
