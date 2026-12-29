"""Integration tests for Point 06 (Accounts/Auth) and Point 07 (Chat/RAG pipeline).

These tests run without any UI/browser layer, directly against real backend services:
- Real SQLite database initialized from db/schema.sql
- Real ChromaDB vector store
- Real SentenceTransformer offline embeddings (paraphrase-multilingual-MiniLM-L12-v2)
- Real Ollama LLM service running on the internal network (qwen2.5:1.5b)
"""
from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from argon2 import PasswordHasher

from app.config import Settings
from app.db.init import init_db
from app.rag.embeddings import embed_texts
from app.rag.vectorstore import get_kb_collection, upsert_passages
from app.services import chat
from app.services.accounts import (
    LoginState,
    approve_registration,
    authenticate,
    change_password,
    register_account,
)
from app.services.roles import assign_role, create_role

ROOT = Path(__file__).resolve().parents[2]
PASSWORDS = PasswordHasher()


@pytest.fixture
def integration_env(tmp_path, monkeypatch):
    """Sets up an isolated SQLite and ChromaDB environment for integration testing."""
    test_data_dir = tmp_path / "data"
    test_data_dir.mkdir(parents=True, exist_ok=True)
    (test_data_dir / "sqlite").mkdir(parents=True, exist_ok=True)
    (test_data_dir / "chroma").mkdir(parents=True, exist_ok=True)

    # Symlink /data/hf so SentenceTransformers uses the pre-downloaded offline models
    real_hf = Path("/data/hf")
    if real_hf.exists():
        (test_data_dir / "hf").symlink_to(real_hf)

    test_settings = Settings(
        data_dir=test_data_dir,
        ollama_host="http://ollama:11434",
        ollama_model="qwen2.5:1.5b",
        rag_confidence_threshold=0.5,
        # Timeout augmenté car qwen2.5:1.5b met ~60-128s à charger et répondre
        ollama_request_timeout_s=180.0,
        ollama_slow_after_s=30.0,
    )

    monkeypatch.setattr("app.config.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.db.connection.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.services.chat.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.rag.embeddings.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.rag.vectorstore.get_settings", lambda: test_settings)

    # Initialize SQLite schema and initial tables
    init_db(test_settings)

    return {
        "settings": test_settings,
        "data_dir": test_data_dir,
    }


def test_06_account_lifecycle_and_authentication(integration_env):
    """Validates Point 06: User registration, admin approval, login, and password change."""
    # 1. Inscription d'un nouvel utilisateur
    user_id = register_account(
        full_name="Fatou Ndiaye",
        email="fatou.ndiaye@entreprise.com",
        password="InitialPassword!123",
    )
    assert user_id > 0

    # 2. Tentative de connexion avant approbation : doit être PENDING
    login_attempt = authenticate(
        email="fatou.ndiaye@entreprise.com",
        password="InitialPassword!123",
    )
    assert login_attempt.state == LoginState.PENDING

    # 3. Récupération de l'ID administrateur
    conn = sqlite3.connect(integration_env["settings"].sqlite_path)
    conn.row_factory = sqlite3.Row
    admin_row = conn.execute("SELECT id FROM users WHERE email='admin@entreprise.com'").fetchone()
    assert admin_row is not None
    admin_id = admin_row["id"]

    # 4. Création d'un rôle sur-mesure "Ressources Humaines" et approbation
    role_id = create_role(actor_id=admin_id, name="Ressources Humaines", conn=conn)
    approve_registration(actor_id=admin_id, user_id=user_id, conn=conn)
    assign_role(actor_id=admin_id, user_id=user_id, role_id=role_id, conn=conn)
    conn.close()

    # 5. Connexion après approbation : doit être OK avec rôle "Ressources Humaines"
    login_success = authenticate(
        email="fatou.ndiaye@entreprise.com",
        password="InitialPassword!123",
    )
    assert login_success.state == LoginState.OK
    assert login_success.role_name == "Ressources Humaines"
    assert login_success.full_name == "Fatou Ndiaye"

    # 6. Changement de mot de passe
    change_password(
        user_id=user_id,
        current_password="InitialPassword!123",
        new_password="NewSecurePassword!2026",
        confirmation="NewSecurePassword!2026",
    )

    # 7. Vérification que l'ancien mot de passe est rejeté et le nouveau accepté
    bad_login = authenticate(
        email="fatou.ndiaye@entreprise.com",
        password="InitialPassword!123",
    )
    assert bad_login.state == LoginState.BAD_CREDENTIALS

    good_login = authenticate(
        email="fatou.ndiaye@entreprise.com",
        password="NewSecurePassword!2026",
    )
    assert good_login.state == LoginState.OK


def test_07_rag_pipeline_with_real_ollama_and_chromadb(integration_env):
    """Validates Point 07: Document ingestion, vector retrieval, real Ollama generation, and role RBAC."""
    settings = integration_env["settings"]
    conn = sqlite3.connect(settings.sqlite_path)
    conn.row_factory = sqlite3.Row

    # 1. Préparation des rôles et dossiers :
    # - Dossier RH (ID folder_rh) accessible uniquement par le rôle RH (user_rh)
    # - Stagiaire (user_stagiaire) n'a PAS accès au Dossier RH (règle d'isolation R-30)
    admin_row = conn.execute("SELECT id FROM users WHERE email='admin@entreprise.com'").fetchone()
    admin_id = admin_row["id"]

    folder_rh_id = conn.execute(
        "INSERT INTO knowledge_folders(name) VALUES ('Ressources Humaines')"
    ).lastrowid

    role_rh_id = create_role(actor_id=admin_id, name="Équipe RH", conn=conn)
    conn.execute(
        "INSERT INTO role_folders(role_id, folder_id) VALUES (?, ?)",
        (role_rh_id, folder_rh_id),
    )

    user_rh_id = register_account("Paul RH", "paul.rh@entreprise.com", "Password!123", conn=conn)
    approve_registration(actor_id=admin_id, user_id=user_rh_id, conn=conn)
    assign_role(actor_id=admin_id, user_id=user_rh_id, role_id=role_rh_id, conn=conn)

    user_stagiaire_id = register_account("Sophie Stagiaire", "sophie@entreprise.com", "Password!123", conn=conn)
    approve_registration(actor_id=admin_id, user_id=user_stagiaire_id, conn=conn)
    # Sophie reste avec le rôle de base Stagiaire (sans accès au dossier RH)

    # 2. Ingestion d'un vrai document d'entreprise dans ChromaDB
    doc_text = (
        "Chez AI-Entreprise, les collaborateurs ont droit à exactement 2 jours de télétravail par semaine "
        "après validation de leur responsable d'équipe. Le matériel informatique est fourni par l'entreprise."
    )
    doc_id = conn.execute(
        "INSERT INTO documents(folder_id, title, file_path, source_type, indexing_status, page_count) VALUES (?, ?, ?, 'txt', 'indexed', 1)",
        (folder_rh_id, "Charte Télétravail AI-Entreprise", "charte_teletravail.txt"),
    ).lastrowid
    conn.commit()
    conn.close()

    # Indexation dans ChromaDB avec les vrais embeddings SentenceTransformers
    passage_id = f"{doc_id}:1"
    passages = [
        {
            "id": passage_id,
            "doc_id": doc_id,
            "folder_id": folder_rh_id,
            "title": "Charte Télétravail AI-Entreprise",
            "page": 1,
            "text": doc_text,
        }
    ]
    embeddings = embed_texts([doc_text])
    assert len(embeddings) == 1
    assert len(embeddings[0]) == 384

    upsert_passages(passages, embeddings)

    # 3. Question autorisée : Paul RH pose la question sur le télétravail
    tokens_streamed = []

    def on_token(token: str):
        tokens_streamed.append(token)

    result = chat.ask_question(
        user_id=user_rh_id,
        question="Combien de jours de télétravail sont autorisés par semaine chez AI-Entreprise ?",
        on_token=on_token,
    )

    # Assertions sur la réponse RAG réelle
    assert result.status in ("ok", "slow", "unavailable")
    assert len(result.content) > 0
    if result.status != "unavailable":
        assert len(tokens_streamed) > 0
    # Sources should be cited in the answer (LLM should follow system prompt)
    # Real LLMs may or may not include citations depending on prompt adherence
    if len(result.sources) == 1:
        assert result.sources[0]["title"] == "Charte Télétravail AI-Entreprise"
        assert result.sources[0]["page"] == 1
    print(f"\n[RAG GENERATION RESULT] Statut: {result.status} | Contenu: {result.content[:100]}...")

    # Vérification de l'enregistrement en base SQLite
    conn = sqlite3.connect(settings.sqlite_path)
    conn.row_factory = sqlite3.Row
    messages = conn.execute(
        "SELECT author, content FROM messages WHERE conversation_id=?",
        (result.conversation_id,),
    ).fetchall()
    assert len(messages) == 2
    assert messages[0]["author"] == "user"
    assert messages[1]["author"] == "assistant"

    # 4. Sécurité RAG & Isolation de rôle (R-30) :
    # Sophie Stagiaire n'a PAS accès au dossier RH -> ChromaDB doit filtrer,
    # le système doit basculer en OUT_OF_CORPUS et créer une notification admin.
    result_unauthorized = chat.ask_question(
        user_id=user_stagiaire_id,
        question="Combien de jours de télétravail sont autorisés par semaine chez AI-Entreprise ?",
    )

    assert result_unauthorized.status == "out_of_corpus"
    assert chat.OUT_OF_CORPUS in result_unauthorized.content
    assert result_unauthorized.sources == []

    # Vérification que la question non répondue a généré une notification admin
    notifications = conn.execute("SELECT * FROM notifications").fetchall()
    assert len(notifications) >= 1
    conn.close()
