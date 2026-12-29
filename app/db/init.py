"""Initialise les dossiers de données, le schéma SQLite et les valeurs par défaut (idempotent)."""
from pathlib import Path
from argon2 import PasswordHasher
from app.config import Settings, get_settings
from app.db.connection import get_connection

SCHEMA = Path(__file__).resolve().parents[2] / "db" / "schema.sql"
MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "db" / "migrations"


def _run_migrations(conn) -> None:
    """Run pending schema migrations idempotently."""
    # Ensure schema_migrations table exists
    conn.execute("""
        CREATE TABLE IF NOT EXISTS schema_migrations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            migration_name TEXT NOT NULL UNIQUE,
            applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
            description TEXT
        )
    """)
    conn.commit()
    
    # Get already applied migrations
    applied = {row[0] for row in conn.execute("SELECT migration_name FROM schema_migrations")}
    
    # Find migration files
    migration_files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    
    for mf in migration_files:
        name = mf.stem  # e.g., "0002_chunking"
        if name in applied:
            continue
        print(f"Applying migration {name}...")
        sql = mf.read_text(encoding="utf-8")
        # Split on semicolons and execute each statement
        for stmt in sql.split(";"):
            stmt = stmt.strip()
            if stmt:
                conn.execute(stmt)
        conn.commit()
        # Record migration
        conn.execute(
            "INSERT INTO schema_migrations (migration_name, description) VALUES (?, ?)",
            (name, f"Applied {name}"),
        )
        conn.commit()
        print(f"Migration {name} applied successfully")


def init_db(settings: Settings | None = None) -> None:
    s = settings or get_settings()
    for sub in ("sqlite", "chroma", "uploads", "exports", "hf"):
        (s.data_dir / sub).mkdir(parents=True, exist_ok=True)
    conn = get_connection()
    conn.executescript(SCHEMA.read_text(encoding="utf-8"))
    _run_migrations(conn)
    user_columns = {row["name"] for row in conn.execute("PRAGMA table_info(users)")}
    if "password_changed_at" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN password_changed_at TEXT")
    if "deleted_email" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN deleted_email TEXT")
    if "recovery_codes_acknowledged_at" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN recovery_codes_acknowledged_at TEXT")
    deleted_accounts = conn.execute(
        "SELECT id,email FROM users WHERE deleted_at IS NOT NULL AND deleted_email IS NULL"
    ).fetchall()
    for deleted_account in deleted_accounts:
        original_email = deleted_account["email"]
        conn.execute(
            "UPDATE users SET deleted_email=?,email=? WHERE id=?",
            (
                original_email,
                f"deleted+{deleted_account['id']}+{original_email}",
                deleted_account["id"],
            ),
        )
    conversation_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(conversations)")
    }
    if "is_archived" not in conversation_columns:
        conn.execute(
            "ALTER TABLE conversations ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0"
        )
    conn.execute("INSERT OR IGNORE INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Stagiaire',1,0,0)")
    conn.execute("INSERT OR IGNORE INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Administrateur',1,1,1)")
    conn.execute(
        "INSERT OR IGNORE INTO account_policy(id,validity_value,validity_unit,auto_deactivate,reactivation_window_hours) VALUES (1,?,?,1,?)",
        (s.account_validity_value, s.account_validity_unit, s.reactivation_window_hours),
    )
    conn.execute(
        "INSERT OR IGNORE INTO llm_config(id,model_name,temperature,top_p,repeat_penalty,max_tokens,confidence_threshold) VALUES (1,?,?,?,?,?,?)",
        (s.ollama_model, s.llm_temperature, s.llm_top_p, s.llm_repeat_penalty, s.llm_max_tokens, s.rag_confidence_threshold),
    )
    admin_role = conn.execute("SELECT id FROM roles WHERE name='Administrateur'").fetchone()["id"]
    if not conn.execute("SELECT 1 FROM users WHERE email=?", (s.admin_email,)).fetchone():
        conn.execute(
            "INSERT INTO users(full_name,email,password_hash,must_change_password,approval_status,role_id,approved_at) VALUES ('Administrateur',?,?,1,'approved',?,strftime('%Y-%m-%dT%H:%M:%SZ','now'))",
            (s.admin_email, PasswordHasher().hash(s.admin_password), admin_role),
        )
    conn.commit()
    conn.close()


def main() -> None:
    init_db()


if __name__ == "__main__":
    main()
