import sqlite3
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from argon2 import PasswordHasher

from app.services.accounts import (
    AccountError,
    LoginState,
    ReactivationWindowExpired,
    approve_registration,
    acknowledge_recovery_codes,
    authenticate,
    deactivate_expired_accounts,
    get_recovery_codes,
    purge_deleted_accounts,
    refuse_registration,
    register_account,
    request_reactivation,
    reset_password_with_recovery_code,
    run_account_maintenance,
    restore_account,
    soft_delete_account,
    update_account_policy,
)
from app.services import administration
from app.services.roles import assign_role, create_role, delete_role

ROOT = Path(__file__).resolve().parents[2]
PASSWORDS = PasswordHasher()
NOW = datetime(2026, 11, 24, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def account_db():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript((ROOT / "db/schema.sql").read_text(encoding="utf-8"))
    conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Stagiaire',1,0,0)"
    )
    admin_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Administrateur',1,1,1)"
    ).lastrowid
    conn.execute(
        "INSERT INTO account_policy(id,validity_value,validity_unit,auto_deactivate,reactivation_window_hours) "
        "VALUES (1,3,'months',1,48)"
    )
    conn.execute(
        """
        INSERT INTO users(full_name,email,password_hash,approval_status,role_id,approved_at)
        VALUES ('Admin AI-Entreprise','admin@example.test',?,'approved',?,?)
        """,
        (PASSWORDS.hash("admin-secret"), admin_role, NOW.isoformat().replace("+00:00", "Z")),
    )
    conn.commit()
    yield conn
    conn.close()


def _admin_id(conn):
    return conn.execute("SELECT id FROM users WHERE email='admin@example.test'").fetchone()["id"]


def test_r01_registration_approval_then_login(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )

    assert authenticate("awa@example.test", "password1", conn=account_db).state is LoginState.PENDING

    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    result = authenticate("awa@example.test", "password1", now=NOW, conn=account_db)
    assert result.state is LoginState.OK
    assert result.role_name == "Stagiaire"
    assert result.valid_until == "2027-02-24T12:00:00Z"


def test_r12_reactivation_window_accepts_47_hours_and_rejects_49(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approved_at = NOW - timedelta(days=4)
    approve_registration(admin_id, user_id, now=approved_at, conn=account_db)
    expiration = NOW - timedelta(hours=49)
    account_db.execute(
        "UPDATE users SET valid_until=? WHERE id=?",
        (
            expiration.isoformat().replace("+00:00", "Z"),
            user_id,
        ),
    )
    account_db.commit()
    assert deactivate_expired_accounts(now=expiration, conn=account_db) == 1

    assert request_reactivation(user_id, now=NOW - timedelta(hours=2), conn=account_db) > 0
    account_db.execute("DELETE FROM reactivation_requests WHERE user_id=?", (user_id,))
    account_db.commit()
    with pytest.raises(ReactivationWindowExpired):
        request_reactivation(user_id, now=NOW, conn=account_db)


def test_r14_changing_role_removes_stagiaire_expiration(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    role_id = create_role(admin_id, "Équipe technique", conn=account_db)

    assign_role(admin_id, user_id, role_id, now=NOW, conn=account_db)

    user = account_db.execute(
        "SELECT valid_until,deactivated_at FROM users WHERE id=?", (user_id,)
    ).fetchone()
    assert user["valid_until"] is None
    assert user["deactivated_at"] is None


def test_role_change_cannot_bypass_reactivation(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    role_id = create_role(admin_id, "Équipe technique", conn=account_db)
    account_db.execute(
        "UPDATE users SET deactivated_at=? WHERE id=?",
        (NOW.isoformat().replace("+00:00", "Z"), user_id),
    )
    account_db.commit()

    with pytest.raises(ValueError, match="approved, active"):
        assign_role(admin_id, user_id, role_id, conn=account_db)

    assert account_db.execute(
        "SELECT deactivated_at FROM users WHERE id=?", (user_id,)
    ).fetchone()["deactivated_at"] == "2026-11-24T12:00:00Z"


def test_password_recovery_codes_are_issued_once_and_are_one_time(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)

    first_login = authenticate("awa@example.test", "password1", now=NOW, conn=account_db)
    assert first_login.state is LoginState.OK
    assert first_login.recovery_codes is not None
    assert len(first_login.recovery_codes) == 8
    assert len(set(first_login.recovery_codes)) == 8

    fallback_codes = get_recovery_codes(user_id, conn=account_db)
    assert len(fallback_codes) == 8
    assert fallback_codes != first_login.recovery_codes
    acknowledge_recovery_codes(user_id, now=NOW, conn=account_db)
    second_login = authenticate("awa@example.test", "password1", now=NOW, conn=account_db)
    assert second_login.recovery_codes is None

    recovery_code = fallback_codes[0]
    reset_password_with_recovery_code(
        recovery_code,
        "new-password1",
        "new-password1",
        now=NOW + timedelta(minutes=1),
        conn=account_db,
    )
    assert authenticate("awa@example.test", "password1", conn=account_db).state is LoginState.BAD_CREDENTIALS
    assert authenticate("awa@example.test", "new-password1", conn=account_db).state is LoginState.OK

    with pytest.raises(AccountError, match="invalide"):
        reset_password_with_recovery_code(
            recovery_code,
            "another-password1",
            "another-password1",
            now=NOW + timedelta(minutes=2),
            conn=account_db,
        )


def test_r20_restore_before_30_days_and_purge_at_30_days(account_db, monkeypatch):
    from app.services import accounts

    monkeypatch.setattr(
        accounts,
        "get_settings",
        lambda: type("Settings", (), {"soft_delete_days": 30})(),
    )
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    soft_delete_account(admin_id, user_id, now=NOW, conn=account_db)

    restore_account(admin_id, user_id, now=NOW + timedelta(days=29), conn=account_db)
    soft_delete_account(admin_id, user_id, now=NOW, conn=account_db)
    assert purge_deleted_accounts(now=NOW + timedelta(days=30), conn=account_db) == 1
    assert account_db.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone() is None


def test_deleted_account_email_can_be_registered_again(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    soft_delete_account(admin_id, user_id, now=NOW, conn=account_db)

    replacement_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )

    assert replacement_id != user_id
    assert account_db.execute(
        "SELECT email,deleted_email FROM users WHERE id=?",
        (user_id,),
    ).fetchone()["email"].startswith("deleted+")


def test_deleted_accounts_use_configured_retention_and_maintenance_purges_them(
    account_db,
    monkeypatch,
):
    from app.services import accounts

    monkeypatch.setattr(
        accounts,
        "get_settings",
        lambda: type("Settings", (), {"soft_delete_days": 1})(),
    )
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    soft_delete_account(admin_id, user_id, now=NOW, conn=account_db)

    deleted = account_db.execute(
        "SELECT purge_at FROM users WHERE id=?",
        (user_id,),
    ).fetchone()
    assert deleted["purge_at"] == "2026-11-25T12:00:00Z"

    assert run_account_maintenance(now=NOW + timedelta(days=1), conn=account_db) == (0, 1)
    assert account_db.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone() is None


def test_maintenance_applies_new_retention_to_existing_deleted_accounts(
    account_db,
    monkeypatch,
):
    from app.services import accounts

    monkeypatch.setattr(
        accounts,
        "get_settings",
        lambda: type("Settings", (), {"soft_delete_days": 1})(),
    )
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW - timedelta(days=7), conn=account_db)
    soft_delete_account(
        admin_id,
        user_id,
        now=NOW - timedelta(days=7),
        conn=account_db,
    )

    assert purge_deleted_accounts(now=NOW, conn=account_db) == 1
    assert account_db.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone() is None


def test_r04_only_admin_cannot_be_removed_from_its_role(account_db):
    admin_id = _admin_id(account_db)
    intern_role = account_db.execute("SELECT id FROM roles WHERE name='Stagiaire'").fetchone()["id"]

    with pytest.raises(ValueError, match="At least one active administrator"):
        assign_role(admin_id, admin_id, intern_role, conn=account_db)

    with pytest.raises(ValueError, match="propre compte"):
        soft_delete_account(admin_id, admin_id, now=NOW, conn=account_db)


def test_admin_cannot_delete_own_account_even_when_another_admin_exists(account_db):
    admin_id = _admin_id(account_db)
    second_admin_id = register_account(
        "Ida Ngono",
        "ida@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, second_admin_id, now=NOW, conn=account_db)
    admin_role_id = account_db.execute("SELECT id FROM roles WHERE name='Administrateur'").fetchone()["id"]
    assign_role(admin_id, second_admin_id, admin_role_id, now=NOW, conn=account_db)

    with pytest.raises(ValueError, match="autre administrateur"):
        soft_delete_account(admin_id, admin_id, now=NOW, conn=account_db)

    soft_delete_account(second_admin_id, admin_id, now=NOW, conn=account_db)
    deleted_row = account_db.execute(
        "SELECT deleted_at FROM users WHERE id=?",
        (admin_id,),
    ).fetchone()
    assert deleted_row is not None and deleted_row["deleted_at"] is not None


def test_r04_non_admin_cannot_approve_registration(account_db):
    admin_id = _admin_id(account_db)
    trainee_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, trainee_id, now=NOW, conn=account_db)
    pending_id = register_account(
        "Mireille Tchamba",
        "mireille@example.test",
        "password1",
        conn=account_db,
    )

    with pytest.raises(PermissionError, match="Administrator access"):
        approve_registration(trainee_id, pending_id, now=NOW, conn=account_db)


def test_r04_deactivated_admin_cannot_manage_accounts(account_db):
    admin_id = _admin_id(account_db)
    pending_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    account_db.execute(
        "UPDATE users SET deactivated_at=? WHERE id=?",
        (NOW.isoformat().replace("+00:00", "Z"), admin_id),
    )
    account_db.commit()

    with pytest.raises(PermissionError, match="Administrator access"):
        approve_registration(admin_id, pending_id, now=NOW, conn=account_db)


def test_r70_policy_change_recalculates_active_trainee_expiry(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)

    update_account_policy(
        admin_id,
        validity_value=4,
        validity_unit="weeks",
        auto_deactivate=True,
        conn=account_db,
        now=NOW,
    )

    valid_until = account_db.execute(
        "SELECT valid_until FROM users WHERE id=?", (user_id,)
    ).fetchone()["valid_until"]
    assert valid_until == "2026-12-22T12:00:00Z"


def test_deleting_role_reassigns_members_to_stagiaire(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    approve_registration(admin_id, user_id, now=NOW, conn=account_db)
    role_id = create_role(admin_id, "Équipe technique", conn=account_db)
    assign_role(admin_id, user_id, role_id, now=NOW, conn=account_db)

    delete_role(admin_id, role_id, conn=account_db)

    user = account_db.execute(
        """
        SELECT r.name,u.valid_until FROM users u
        JOIN roles r ON r.id=u.role_id WHERE u.id=?
        """,
        (user_id,),
    ).fetchone()
    assert user["name"] == "Stagiaire"
    assert user["valid_until"] is not None


def test_registration_rejects_password_without_digit(account_db):
    with pytest.raises(AccountError, match="au moins un chiffre"):
        register_account(
            "Awa Mbarga",
            "awa@example.test",
            "password",
            conn=account_db,
        )


def test_pending_registration_without_role_is_listed(account_db, monkeypatch):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    monkeypatch.setattr(
        administration,
        "connection_scope",
        lambda: nullcontext(account_db),
    )

    pending = administration.list_pending_registrations(admin_id)

    assert [row["user_id"] for row in pending] == [user_id]


def test_refused_registration_is_retained_for_5_days_and_purged_after(account_db):
    admin_id = _admin_id(account_db)
    user_id = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )

    pending_login = authenticate("awa@example.test", "password1", now=NOW, conn=account_db)
    assert pending_login.state is LoginState.PENDING
    assert pending_login.created_at is not None

    refuse_registration(admin_id, user_id, now=NOW, conn=account_db)

    refused_at_day_4 = authenticate(
        "awa@example.test",
        "password1",
        now=NOW + timedelta(days=4),
        conn=account_db,
    )
    assert refused_at_day_4.state is LoginState.REFUSED
    assert refused_at_day_4.purge_at == "2026-11-29T12:00:00Z"
    assert purge_deleted_accounts(now=NOW + timedelta(days=4), conn=account_db) == 0

    assert purge_deleted_accounts(now=NOW + timedelta(days=5), conn=account_db) == 1
    assert account_db.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone() is None

    re_registered = register_account(
        "Awa Mbarga",
        "awa@example.test",
        "password1",
        conn=account_db,
    )
    assert re_registered != user_id
