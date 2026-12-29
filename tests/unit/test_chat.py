import json
import sqlite3
import time
from threading import Event
from pathlib import Path

import pytest

from app.config import Settings
from app.rag.context import context_messages, contextual_retrieval_query
from app.rag.generation import build_messages
from app.services import chat, roles

ROOT = Path(__file__).resolve().parents[2]


class FakeCollection:
    def __init__(self, passages=()):
        self.passages = list(passages)
        self.filters = []

    def _allowed(self, where):
        self.filters.append(where)
        allowed = set(where["folder_id"]["$in"])
        return [item for item in self.passages if item["folder_id"] in allowed]

    def query(self, *, where, **kwargs):
        items = self._allowed(where)
        return {
            "ids": [[item["id"] for item in items]],
            "documents": [[item["text"] for item in items]],
            "metadatas": [[{key: value for key, value in item.items() if key not in {"id", "text"}} for item in items]],
            "distances": [[0.1 for _ in items]],
        }

    def get(self, *, where, **kwargs):
        items = self._allowed(where)
        return {
            "ids": [item["id"] for item in items],
            "documents": [item["text"] for item in items],
            "metadatas": [
                {key: value for key, value in item.items() if key not in {"id", "text"}}
                for item in items
            ],
        }


class FakeOllama:
    def __init__(self, text="Réponse fondée sur le guide.", *, delay=0, error=None):
        self.text = text
        self.delay = delay
        self.error = error

    def chat(self, **kwargs):
        assert kwargs["stream"] is True
        if self.error:
            raise self.error
        if self.delay:
            time.sleep(self.delay)
        midpoint = len(self.text) // 2
        return iter([
            {"message": {"content": self.text[:midpoint]}},
            {"message": {"content": self.text[midpoint:]}},
        ])


@pytest.fixture
def chat_db(tmp_path, monkeypatch):
    database = tmp_path / "ai-entreprise.sqlite3"

    def connect():
        connection = sqlite3.connect(database)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        return connection

    conn = connect()
    conn.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
    roles_by_name = {}
    for name, base, admin in (
        ("Stagiaire", 1, 0),
        ("Administrateur", 1, 1),
        ("Équipe A", 0, 0),
        ("Équipe B", 0, 0),
    ):
        roles_by_name[name] = conn.execute(
            "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES (?,?,?,0)",
            (name, base, admin),
        ).lastrowid
    folder_a = conn.execute(
        "INSERT INTO knowledge_folders(name) VALUES ('Dossier A')"
    ).lastrowid
    folder_b = conn.execute(
        "INSERT INTO knowledge_folders(name) VALUES ('Dossier B')"
    ).lastrowid
    conn.executemany(
        "INSERT INTO role_folders(role_id,folder_id) VALUES (?,?)",
        ((roles_by_name["Équipe A"], folder_a), (roles_by_name["Équipe B"], folder_b)),
    )
    users = {}
    for name, role in (
        ("Admin", "Administrateur"),
        ("Alice", "Équipe A"),
        ("Benoit", "Équipe B"),
        ("Stagiaire", "Stagiaire"),
    ):
        users[name] = conn.execute(
            """
            INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
            VALUES (?,?,'test-hash','approved',?)
            """,
            (name, f"{name.lower()}@example.test", roles_by_name[role]),
        ).lastrowid
    conn.execute(
        """
        INSERT INTO llm_config(id,model_name,temperature,top_p,repeat_penalty,max_tokens,confidence_threshold)
        VALUES (1,'fake-model',0.4,0.9,1.1,128,0.5)
        """
    )
    conn.execute("INSERT INTO faq_questions(position,text) VALUES (1,'Question FAQ')")
    # Add chunking tables needed for retrieval tests
    conn.executescript((ROOT / "db" / "migrations" / "0002_chunking.sql").read_text(encoding="utf-8"))
    conn.commit()
    conn.close()

    monkeypatch.setattr(roles, "get_connection", connect)
    monkeypatch.setattr(chat, "get_settings", lambda: Settings(
        data_dir=tmp_path,
        context_token_limit=1000,
        ollama_request_timeout_s=1,
        ollama_slow_after_s=0.2,
        rag_confidence_threshold=0.5,
    ))
    # Also patch retrieve module's get_connection (import chain)
    monkeypatch.setattr("app.rag.retrieval.get_connection", connect)
    return {
        "connect": connect,
        "users": users,
        "folder_a": folder_a,
        "folder_b": folder_b,
        "tmp_path": tmp_path,
    }


def _passage(folder_id, doc_id, title):
    return {
        "id": f"{doc_id}:1",
        "doc_id": doc_id,
        "folder_id": folder_id,
        "page": 2,
        "title": title,
        "text": "Guide d'organisation et règles internes.",
    }


def _embed(_texts):
    return [[0.0, 1.0]]


def test_role_scoped_retrieval_never_returns_the_other_role_folder(chat_db):
    collection = FakeCollection(
        [
            _passage(chat_db["folder_a"], 10, "Dossier A"),
            _passage(chat_db["folder_b"], 20, "Dossier B"),
        ]
    )
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Quelles règles internes ?",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(text="Réponse fondée sur le guide. Dossier A, p. 2"),
    )

    assert result.status == "ok"
    assert {source["title"] for source in result.sources} == {"Dossier A"}
    assert all(
        where["folder_id"]["$in"] == [chat_db["folder_a"]]
        for where in collection.filters
    )

    result_b = chat.ask_question(
        chat_db["users"]["Benoit"],
        "Quelles règles internes ?",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(text="Réponse fondée sur le guide. Dossier B, p. 2"),
    )
    assert {source["title"] for source in result_b.sources} == {"Dossier B"}

    with pytest.raises(PermissionError):
        chat.get_role_document(chat_db["users"]["Alice"], 20)


def test_hidden_folder_is_not_searchable_or_viewable(chat_db):
    conn = chat_db["connect"]()
    conn.execute(
        "UPDATE knowledge_folders SET is_hidden=1 WHERE id=?",
        (chat_db["folder_a"],),
    )
    conn.commit()
    user_folders = chat._authorized_folder_ids(conn, chat_db["users"]["Alice"])
    admin_folders = chat._authorized_folder_ids(conn, chat_db["users"]["Admin"])
    conn.close()

    assert chat_db["folder_a"] not in user_folders
    assert chat_db["folder_a"] not in admin_folders
    with pytest.raises(PermissionError):
        chat.get_role_document(chat_db["users"]["Alice"], 10)
    with pytest.raises(PermissionError):
        chat.get_role_document(chat_db["users"]["Admin"], 10)


def test_ollama_normal_unavailable_and_slow_states(chat_db):
    collection = FakeCollection([_passage(chat_db["folder_a"], 10, "Dossier A")])
    user_id = chat_db["users"]["Alice"]
    normal = chat.ask_question(
        user_id,
        "Question normale",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(),
    )
    unavailable = chat.ask_question(
        user_id,
        "Question modèle arrêté",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(error=ConnectionError("offline")),
    )
    slow = chat.ask_question(
        user_id,
        "Question modèle lent",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(delay=0.25),
    )

    assert normal.status == "ok"
    assert normal.content == "Réponse fondée sur le guide."
    assert unavailable.status == "unavailable"
    assert unavailable.content == chat.UNAVAILABLE_MESSAGE
    assert slow.status == "slow"
    assert slow.content == f"Réponse fondée sur le guide.\n\n{chat.SLOW_MESSAGE}"


def test_duplicate_citations_are_returned_and_stored_once(chat_db):
    first = _passage(chat_db["folder_a"], 10, "Dossier A")
    duplicate = {
        **_passage(chat_db["folder_a"], 11, "Dossier A"),
        "id": "11:2",
    }
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Question avec références identiques",
        collection=FakeCollection([first, duplicate]),
        embedder=_embed,
        ollama_client=FakeOllama(
            text="Réponse fondée sur le guide. Dossier A, p. 2"
        ),
    )

    conversation = chat.get_conversation(
        chat_db["users"]["Alice"],
        result.conversation_id,
    )
    saved_answer = conversation["messages"][-1]

    assert len(result.sources) == 1
    assert result.sources[0]["title"] == "Dossier A"
    assert result.sources[0]["page"] == 2
    assert len(saved_answer["cited_sources"]) == 1


def test_greeting_does_not_return_retrieved_but_uncited_sources(chat_db):
    passage = _passage(chat_db["folder_a"], 10, "Dossier A")
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Salut",
        collection=FakeCollection([passage]),
        embedder=_embed,
        ollama_client=FakeOllama(text="Bonjour, comment puis-je vous aider ?"),
    )

    conversation = chat.get_conversation(
        chat_db["users"]["Alice"],
        result.conversation_id,
    )

    assert result.content == "Bonjour, comment puis-je vous aider ?"
    assert result.sources == []
    assert conversation["messages"][-1]["cited_sources"] == []


def test_vague_follow_up_retrieval_query_keeps_previous_subject():
    context = [
        {
            "role": "user",
            "content": "C'est quoi la programmation orientée objet ?",
        },
        {
            "role": "assistant",
            "content": "La programmation orientée objet utilise des classes et des objets.",
        },
    ]

    expanded = contextual_retrieval_query("Peux-tu faire un rapport sur le sujet ?", context)
    chained = contextual_retrieval_query(
        "Ajoute une conclusion.",
        [*context, {"role": "user", "content": "Peux-tu faire un rapport sur le sujet ?"}],
    )
    independent = contextual_retrieval_query("Quelle est la procédure de congé ?", context)

    assert "programmation orientée objet" in expanded
    assert "Peux-tu faire un rapport" in expanded
    assert "programmation orientée objet" in chained
    assert independent == "Quelle est la procédure de congé ?"


def test_context_messages_remove_runtime_status_noise():
    summary, messages = context_messages(
        '{"summary":"","messages":[{"role":"assistant","content":"Réponse.\\n\\nLa réponse prend plus de temps que prévu. Le modèle est très sollicité."}]}'
    )

    assert summary == ""
    assert messages == [{"role": "assistant", "content": "Réponse."}]


def test_context_messages_drop_stale_visual_refusal_and_normalize_escapes():
    summary, messages = context_messages(
        json.dumps(
            {
                "summary": "",
                "messages": [
                    {
                        "role": "assistant",
                        "content": "Je suis désolé, je ne peux pas créer de graphiques ni de schémas.",
                    },
                    {"role": "assistant", "content": "&#x20; |\\\n\\| 4 | [Document, p. 1] |\\\n"},
                ],
            }
        )
    )

    assert summary == ""
    assert messages == [{"role": "assistant", "content": "|\n| 4 | [Document, p. 1] |"}]


def test_visual_request_gets_a_strict_rendering_instruction():
    messages = build_messages("Peux-tu faire un diagramme de classe ?", [])

    assert "Il est interdit de répondre par un refus" in messages[-1]["content"]
    assert "bloc ```mermaid valide" in messages[-1]["content"]


def test_visual_meta_question_does_not_trigger_visual_output_instruction():
    messages = build_messages(
        "Pourquoi j'ai encore cette réponse : je ne peux pas créer de graphiques ?",
        [],
    )

    assert "Consigne de format prioritaire" not in messages[-1]["content"]


def test_chat_follow_up_passes_previous_subject_to_retrieval(chat_db, monkeypatch):
    passage = _passage(chat_db["folder_a"], 10, "Guide POO")
    collection = FakeCollection([passage])
    user_id = chat_db["users"]["Alice"]
    first = chat.ask_question(
        user_id,
        "C'est quoi la programmation orientée objet ?",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(),
    )

    observed_queries = []
    original_retrieve = chat.retrieve

    def observed_retrieve(question, folder_ids, **kwargs):
        observed_queries.append(question)
        return original_retrieve(question, folder_ids, **kwargs)

    monkeypatch.setattr(chat, "retrieve", observed_retrieve)
    chat.ask_question(
        user_id,
        "Peux-tu faire un rapport sur le sujet ?",
        conversation_id=first.conversation_id,
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(),
    )

    assert "programmation orientée objet" in observed_queries[-1]


def test_only_passages_cited_in_answer_are_returned(chat_db):
    first = _passage(chat_db["folder_a"], 10, "Dossier A")
    second = {
        **_passage(chat_db["folder_a"], 11, "Dossier B"),
        "id": "11:2",
    }
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Question sur un sujet précis",
        collection=FakeCollection([first, second]),
        embedder=_embed,
        ollama_client=FakeOllama(
            text="La réponse provient du document A (Dossier A, p. 2)."
        ),
    )

    assert [source["title"] for source in result.sources] == ["Dossier A"]


def test_source_citation_accepts_page_word_and_parentheses(chat_db):
    passage = _passage(chat_db["folder_a"], 10, "Dossier A")
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Question documentaire",
        collection=FakeCollection([passage]),
        embedder=_embed,
        ollama_client=FakeOllama(
            text="Réponse fondée sur le guide.\n\nSources utilisées : Dossier A (page 2)."
        ),
    )

    assert [source["title"] for source in result.sources] == ["Dossier A"]


def test_cancelling_generation_persists_partial_answer(chat_db):
    cancel_event = Event()
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Question interrompue",
        collection=FakeCollection([_passage(chat_db["folder_a"], 10, "Dossier A")]),
        embedder=_embed,
        ollama_client=FakeOllama(),
        on_token=lambda _token: cancel_event.set(),
        cancel_event=cancel_event,
    )

    conversation = chat.get_conversation(
        chat_db["users"]["Alice"],
        result.conversation_id,
    )

    assert result.status == "cancelled"
    assert result.content == "Réponse fondée"
    assert conversation["messages"][-1]["content"] == result.content


def test_out_of_corpus_is_recorded_without_notification(chat_db):
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Question sans document",
        collection=FakeCollection(),
        embedder=_embed,
        ollama_client=FakeOllama(),
    )
    conn = chat_db["connect"]()
    question = conn.execute(
        "SELECT question,occurrences FROM unanswered_questions"
    ).fetchone()
    conn.close()

    assert result.status == "out_of_corpus"
    assert question["question"] == "Question sans document"
    assert question["occurrences"] == 1
    # No notification is created for unanswered questions (type 'unanswered' removed)


def test_context_limit_is_read_only_and_continuation_copies_sources(chat_db, monkeypatch):
    settings = Settings(
        data_dir=chat_db["tmp_path"],
        context_token_limit=5,
        ollama_request_timeout_s=1,
        ollama_slow_after_s=1,
    )
    monkeypatch.setattr(chat, "get_settings", lambda: settings)
    collection = FakeCollection([_passage(chat_db["folder_a"], 10, "Dossier A")])
    user_id = chat_db["users"]["Alice"]
    result = chat.ask_question(
        user_id,
        "un deux trois quatre cinq six",
        collection=collection,
        embedder=_embed,
        ollama_client=FakeOllama(text="Réponse fondée sur le guide. Dossier A, p. 2"),
    )
    assert result.is_read_only is True
    with pytest.raises(chat.ConversationReadOnly):
        chat.ask_question(
            user_id,
            "Question après limite",
            result.conversation_id,
            collection=collection,
            embedder=_embed,
            ollama_client=FakeOllama(),
        )

    continued_id = chat.continue_in_new_conversation(user_id, result.conversation_id)
    continued = chat.get_conversation(user_id, continued_id)
    assert continued["imported_from_id"] == result.conversation_id
    assert continued["context_cache"]["messages"][-1]["sources"][0]["title"] == "Dossier A"
    assert continued["is_read_only"] is False
    assert continued["token_count"] <= 5


def test_base_role_only_gets_faq_and_history_is_read_only(chat_db):
    assert chat.get_faq_questions(chat_db["users"]["Alice"]) == []
    assert chat.get_faq_questions(chat_db["users"]["Stagiaire"]) == ["Question FAQ"]

    result = chat.create_conversation(chat_db["users"]["Alice"])
    chat.open_conversation(chat_db["users"]["Alice"], result, archive=True)
    with pytest.raises(chat.ConversationReadOnly):
        chat.ask_question(
            chat_db["users"]["Alice"],
            "Question bloquée",
            result,
            collection=FakeCollection(),
            embedder=_embed,
            ollama_client=FakeOllama(),
        )


def test_cited_sources_preserve_doc_id_and_enrich_legacy_citations(chat_db):
    conn = chat_db["connect"]()
    doc_id = conn.execute(
        """
        INSERT INTO documents(folder_id,title,file_path,source_type,indexing_status)
        VALUES (?,'Guide POO','uploads/kb/guide-poo.pdf','pdf','indexed')
        """,
        (chat_db["folder_a"],),
    ).lastrowid
    conn.commit()
    conn.close()

    passage = _passage(chat_db["folder_a"], int(doc_id), "Guide POO")
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "Explique la POO",
        collection=FakeCollection([passage]),
        embedder=_embed,
        ollama_client=FakeOllama(
            text="Réponse.\n\nSources utilisées : Guide POO, p. 2"
        ),
    )

    assert result.sources == [{"title": "Guide POO", "page": 2, "doc_id": int(doc_id)}]

    # Historical message stored without doc_id gets enriched dynamically for authorized users
    conn = chat_db["connect"]()
    conn.execute(
        """
        INSERT INTO messages(conversation_id,author,kind,content,cited_sources)
        VALUES (?,'assistant','text','Ancien message','[{"title": "Guide POO", "page": 1}]')
        """,
        (result.conversation_id,),
    )
    conn.commit()
    conn.close()

    reopened = chat.open_conversation(chat_db["users"]["Alice"], result.conversation_id)
    assert reopened["messages"][-1]["cited_sources"] == [
        {"title": "Guide POO", "page": 1, "doc_id": int(doc_id)}
    ]


def test_grounded_slow_or_uncited_answer_infers_used_document_source(chat_db):
    conn = chat_db["connect"]()
    doc_id = conn.execute(
        """
        INSERT INTO documents(folder_id,title,file_path,source_type,indexing_status)
        VALUES (?,'Cours Cycle de Vie','uploads/kb/cycle.pdf','pdf','indexed')
        """,
        (chat_db["folder_a"],),
    ).lastrowid
    conn.commit()
    conn.close()

    passage = {
        "id": f"{doc_id}:1",
        "doc_id": int(doc_id),
        "folder_id": chat_db["folder_a"],
        "page": 3,
        "title": "Cours Cycle de Vie",
        "text": (
            "Le cycle de vie logiciel couvre la conception, le développement, "
            "les tests, le déploiement et la maintenance du logiciel."
        ),
    }
    result = chat.ask_question(
        chat_db["users"]["Alice"],
        "c'est quoi le cycle de vie logiciel?",
        collection=FakeCollection([passage]),
        embedder=_embed,
        ollama_client=FakeOllama(
            delay=0.25,
            text=(
                "Le cycle de vie d’un logiciel est l’ensemble des étapes par lesquelles "
                "passe un logiciel, qui inclut la conception, développement, test, "
                "déploiement et maintenance du logiciel."
            ),
        ),
    )

    assert result.status == "slow"
    assert result.sources == [
        {"title": "Cours Cycle de Vie", "page": 3, "doc_id": int(doc_id)}
    ]
