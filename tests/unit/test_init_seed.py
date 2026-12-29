import pytest
from app.config import Settings, get_settings
from app.db.connection import get_connection
from app.db.init import init_db
from app.db.seed import seed


@pytest.fixture
def temp_db(tmp_path, monkeypatch):
    """Fixture isolant les tests avec un dossier data temporaire."""
    test_settings = Settings(
        data_dir=tmp_path,
        admin_email="test.admin@entreprise.com",
        admin_password="AdminTestPassword123!",
        ollama_model="test-model",
    )
    monkeypatch.setattr("app.config.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.db.connection.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.db.init.get_settings", lambda: test_settings)
    monkeypatch.setattr("app.db.seed.get_settings", lambda: test_settings)
    return test_settings


def test_init_db_idempotent(temp_db):
    """Vérifie que l'initialisation crée la base et est strictement idempotente."""
    # Premier appel
    init_db(temp_db)
    conn = get_connection()

    # Vérification des tables de base
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    assert "users" in tables
    assert "roles" in tables
    assert "account_policy" in tables
    assert "llm_config" in tables

    # Rôles de base
    roles = {r["name"]: r for r in conn.execute("SELECT * FROM roles").fetchall()}
    assert "Stagiaire" in roles
    assert "Administrateur" in roles
    assert roles["Stagiaire"]["is_base"] == 1
    assert roles["Administrateur"]["is_base"] == 1
    assert roles["Administrateur"]["is_admin"] == 1

    # Administrateur initial
    admin = conn.execute("SELECT * FROM users WHERE email=?", (temp_db.admin_email,)).fetchone()
    assert admin is not None
    assert admin["must_change_password"] == 1
    assert admin["approval_status"] == "approved"
    assert admin["role_id"] == roles["Administrateur"]["id"]

    # Politique par défaut
    policy = conn.execute("SELECT * FROM account_policy WHERE id=1").fetchone()
    assert policy["validity_value"] == 3
    assert policy["validity_unit"] == "months"
    assert policy["auto_deactivate"] == 1
    assert policy["reactivation_window_hours"] == 48

    # LLM config par défaut
    llm = conn.execute("SELECT * FROM llm_config WHERE id=1").fetchone()
    assert llm["model_name"] == "test-model"
    assert llm["temperature"] == 0.4
    assert llm["top_p"] == 0.9

    conn.close()

    # Deuxième appel pour vérifier l'idempotence
    init_db(temp_db)
    conn2 = get_connection()
    admin_count = conn2.execute("SELECT count(*) FROM users WHERE email=?", (temp_db.admin_email,)).fetchone()[0]
    assert admin_count == 1
    role_count = conn2.execute("SELECT count(*) FROM roles WHERE name='Administrateur'").fetchone()[0]
    assert role_count == 1
    conn2.close()


def test_seed_rejouable_et_ecrans(temp_db):
    """Vérifie que le seed est rejouable et reproduit les données des écrans 6.1 à 6.4 et 7.1."""
    init_db(temp_db)

    # Premier seed
    seed(temp_db)
    # Deuxième seed pour valider la rejouabilité
    seed(temp_db)

    conn = get_connection()

    # Écran 6.1 · Demandes d'inscription (3 demandes pending)
    pending_users = conn.execute(
        "SELECT full_name, email FROM users WHERE approval_status='pending' ORDER BY id"
    ).fetchall()
    pending_names = [u["full_name"] for u in pending_users]
    assert len(pending_users) == 3
    assert "Mireille Tchamba" in pending_names
    assert "Brice Ondoua" in pending_names
    assert "Chantal Nkoulou" in pending_names

    # Écran 6.2 · Utilisateurs (personnes de référence et leurs statuts)
    users_by_email = {u["email"]: u for u in conn.execute("SELECT * FROM users").fetchall()}
    assert "n.kouam@entreprise.com" in users_by_email
    assert users_by_email["n.kouam@entreprise.com"]["valid_until"] is None

    assert "a.mbarga@entreprise.com" in users_by_email
    assert users_by_email["a.mbarga@entreprise.com"]["valid_until"] == "2026-11-29T23:59:59Z"

    assert "k.bello@entreprise.com" in users_by_email
    assert users_by_email["k.bello@entreprise.com"]["valid_until"] == "2027-02-20T23:59:59Z"

    assert "l.mvondo@entreprise.com" in users_by_email
    assert users_by_email["l.mvondo@entreprise.com"]["deactivated_at"] is not None

    assert "s.eto@entreprise.com" in users_by_email
    assert users_by_email["s.eto@entreprise.com"]["deleted_at"] is not None
    assert users_by_email["s.eto@entreprise.com"]["purge_at"] == "2026-12-20T10:00:00Z"

    # Écran 6.3 · Demandes de réactivation (1 demande pour Lea Mvondo)
    reactivations = conn.execute(
        "SELECT r.*, u.full_name FROM reactivation_requests r JOIN users u ON r.user_id = u.id"
    ).fetchall()
    assert len(reactivations) == 1
    assert reactivations[0]["full_name"] == "Lea Mvondo"
    assert reactivations[0]["message"] == "Stage prolongé jusqu'en mars"

    # Écran 6.4 · Validité des comptes stagiaires
    policy = conn.execute("SELECT * FROM account_policy WHERE id=1").fetchone()
    assert policy["validity_value"] == 3
    assert policy["validity_unit"] == "months"
    assert policy["auto_deactivate"] == 1
    assert policy["reactivation_window_hours"] == 48

    # Écran 7.1 · Rôles (4 rôles configurés avec leurs accès aux dossiers)
    roles = {r["name"]: r for r in conn.execute("SELECT * FROM roles").fetchall()}
    assert len(roles) == 4
    assert set(roles.keys()) == {"Stagiaire", "Administrateur", "Équipe technique", "Équipe commerciale"}

    # Dossiers accessibles par rôle
    role_folders = conn.execute(
        """
        SELECT r.name AS role_name, count(rf.folder_id) AS folder_count
        FROM roles r
        LEFT JOIN role_folders rf ON r.id = rf.role_id
        GROUP BY r.id, r.name
        """
    ).fetchall()
    folder_counts = {rf["role_name"]: rf["folder_count"] for rf in role_folders}
    assert folder_counts["Stagiaire"] == 2
    assert folder_counts["Équipe technique"] == 2
    assert folder_counts["Équipe commerciale"] == 2

    conn.close()
