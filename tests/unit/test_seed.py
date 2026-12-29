import sqlite3
from pathlib import Path

from app.db import seed

ROOT = Path(__file__).resolve().parents[2]


def test_seed_uses_an_initialized_administrator(tmp_path, monkeypatch):
    database = tmp_path / "sqlite" / "ai-entreprise.sqlite3"
    database.parent.mkdir()
    conn = sqlite3.connect(database)
    conn.executescript((ROOT / "db/schema.sql").read_text(encoding="utf-8"))
    admin_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Administrateur',1,1,1)"
    ).lastrowid
    conn.execute(
        """
        INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
        VALUES ('Administrateur','admin@entreprise.com','hash','approved',?)
        """,
        (admin_role,),
    )
    conn.commit()
    conn.close()
    monkeypatch.setattr(seed, "DB", str(database))

    seed.main()

    conn = sqlite3.connect(database)
    admin_count = conn.execute(
        "SELECT COUNT(*) FROM users WHERE email='admin@entreprise.com'"
    ).fetchone()[0]
    admin_notifications = conn.execute(
        """
        SELECT COUNT(*) FROM notifications
        WHERE user_id=(SELECT id FROM users WHERE email='admin@entreprise.com')
          AND type IN ('registration','reactivation','indexing')
        """
    ).fetchone()[0]
    conn.close()
    assert admin_count == 1
    assert admin_notifications == 3
