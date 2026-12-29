"""Chunking configuration and profiles."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from app.config import get_settings


@dataclass(frozen=True)
class ChunkingProfile:
    """Configuration for a chunking profile."""
    name: str
    chunk_size: int  # in tokens
    chunk_overlap: int  # in tokens
    separators: list[str] = field(default_factory=lambda: ["\n\n", "\n", " ", ""])
    keep_separator: bool = True
    length_function: Literal["tokens", "chars"] = "tokens"
    add_start_index: bool = True


# Profils de chunking prédéfinis
DEFAULT_PROFILES: dict[str, ChunkingProfile] = {
    "kb_default": ChunkingProfile(
        name="kb_default",
        chunk_size=96,  # tokens, well below max_seq_length=128
        chunk_overlap=16,
        separators=["\n\n", "\n", ". ", " ", ""],
        keep_separator=True,
        length_function="tokens",
        add_start_index=True,
    ),
    "session": ChunkingProfile(
        name="session",
        chunk_size=120,
        chunk_overlap=20,
        separators=["\n\n", "\n", ". ", " ", ""],
        keep_separator=True,
        length_function="tokens",
        add_start_index=True,
    ),
}


def get_profile(profile_name: str) -> ChunkingProfile:
    """Get a chunking profile by name, falling back to settings for legacy."""
    if profile_name in DEFAULT_PROFILES:
        return DEFAULT_PROFILES[profile_name]
    # Legacy fallback from settings
    settings = get_settings()
    return ChunkingProfile(
        name="legacy",
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
        separators=["\n\n", "\n", " ", ""],
        keep_separator=False,
        length_function="chars",
        add_start_index=False,
    )


def list_profiles() -> list[str]:
    """List available profile names."""
    return list(DEFAULT_PROFILES.keys())