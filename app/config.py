from functools import lru_cache
from pathlib import Path
from typing import Literal
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ===== Application =====
    app_port: int = Field(default=8501, ge=1, le=65535)
    env: Literal["prod", "dev", "test"] = "prod"
    secret_key: str = Field(default="change-me", min_length=1)
    tz: str = "UTC"

    # ===== Administrateur initial =====
    admin_email: str = Field(default="admin@entreprise.com")
    admin_password: str = Field(default="ChangeMe!12345", min_length=8)

    # ===== Données =====
    data_dir: Path = Path("/data")
    max_upload_mb: int = Field(default=10, gt=0)

    # ===== LLM (Ollama) =====
    ollama_host: str = "http://ollama:11434"
    ollama_model: str = ""
    llm_temperature: float = Field(default=0.4, ge=0.0, le=1.0)
    llm_top_p: float = Field(default=0.9, ge=0.0, le=1.0)
    llm_repeat_penalty: float = Field(default=1.1, ge=1.0, le=2.0)
    llm_max_tokens: int = Field(default=1024, ge=128, le=4096)
    rag_confidence_threshold: float = Field(default=0.6, ge=0.0, le=1.0)
    ollama_request_timeout_s: float = Field(default=120.0, gt=0.0)
    ollama_slow_after_s: float = Field(default=20.0, gt=0.0)

    # ===== RAG =====
    embedding_model: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    chroma_collection: str = "ai_entreprise_kb"
    chunk_size: int = Field(default=800, gt=0)
    chunk_overlap: int = Field(default=120, ge=0)
    context_token_limit: int = Field(default=200000, gt=0)
    hf_home: Path = Path("/data/hf")
    anonymized_telemetry: bool = False
    hf_hub_offline: int = Field(default=0, ge=0, le=1)

    # ===== Politique de comptes =====
    account_validity_value: int = Field(default=3, gt=0)
    account_validity_unit: Literal["days", "weeks", "months"] = "months"
    reactivation_window_hours: int = Field(default=48, gt=0)
    soft_delete_days: int = Field(default=30, gt=0)
    notification_toast_repeat_minutes: int = Field(default=5, gt=0, le=60)

    @field_validator("admin_email")
    @classmethod
    def validate_admin_email(cls, v: str) -> str:
        v = v.strip()
        if "@" not in v or "." not in v.split("@")[-1]:
            raise ValueError("admin_email doit être une adresse email valide")
        return v

    @model_validator(mode="after")
    def validate_chunks(self) -> "Settings":
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap doit être strictement inférieur à chunk_size")
        return self

    @property
    def sqlite_path(self) -> Path:
        return self.data_dir / "sqlite" / "ai-entreprise.sqlite3"

    @property
    def is_dev(self) -> bool:
        return self.env == "dev"


@lru_cache
def get_settings() -> Settings:
    return Settings()
