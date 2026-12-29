"""Account lifecycle, authentication, and scheduled maintenance."""
from __future__ import annotations

import hashlib
import calendar
import logging
import secrets
import sqlite3
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from enum import Enum

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, VerifyMismatchError

from app.config import get_settings
from app.services.roles import (
    calculate_valid_until,
    connection_scope,
    iso_datetime,
    parse_datetime,
    require_admin,
    utc_now,
)

logger = logging.getLogger(__name__)
_password_hasher = PasswordHasher()
_maintenance_lock = threading.Lock()
_maintenance_started = False


class LoginState(str, Enum):
    OK = "ok"
    PENDING = "pending"
    REFUSED = "refused"
    DELETED = "deleted"
    DEACTIVATED = "deactivated"
    BAD_CREDENTIALS = "bad_credentials"


@dataclass(frozen=True)
class LoginResult:
    state: LoginState
    user_id: int | None = None
    full_name: str | None = None
    role_name: str | None = None
    created_at: str | None = None
    approved_at: str | None = None
    valid_until: str | None = None
    deactivated_at: str | None = None
    deleted_at: str | None = None
    purge_at: str | None = None
    reactivation_deadline: str | None = None
    recovery_codes: list[str] | None = None

    @property
    def status(self) -> LoginState:
        return self.state


class AccountError(ValueError):
    """Expected account workflow error suitable for displaying to a user."""


class ReactivationWindowExpired(AccountError):
    pass


def register_account(full_name: str, email: str, password: str, conn: sqlite3.Connection | None = None) -> int:
    name = full_name.strip()
    address = email.strip().casefold()
    if not name:
        raise AccountError("Saisissez votre nom complet.")
    if not address or "@" not in address or address.startswith("@") or address.endswith("@"):
        raise AccountError("Saisissez une adresse e-mail valide.")
    if len(password) < 8:
        raise AccountError("Le mot de passe doit contenir au moins 8 caractères.")
    if not any(character in "0123456789" for character in password):
        raise AccountError("Le mot de passe doit contenir au moins un chiffre.")
    with connection_scope(conn) as db:
        existing = db.execute(
            "SELECT id,approval_status,purge_at FROM users WHERE email=?",
            (address,),
        ).fetchone()
        if (
            existing is not None
            and existing["approval_status"] == "refused"
            and existing["purge_at"] is not None
            and parse_datetime(existing["purge_at"]) <= utc_now()
        ):
            db.execute("DELETE FROM users WHERE id=?", (existing["id"],))
        try:
            cursor = db.execute(
                """
                INSERT INTO users(full_name,email,password_hash,approval_status)
                VALUES (?,?,?,'pending')
                """,
                (name, address, _password_hasher.hash(password)),
            )
        except sqlite3.IntegrityError as exc:
            raise AccountError("Une demande existe déjà pour cette adresse e-mail.") from exc
        _notify_administrators(
            db,
            "registration",
            "Nouvelle demande d'inscription",
            f"{name} a envoyé une demande d'inscription.",
            "/admin/inscriptions",
        )
        return int(cursor.lastrowid)


def approve_registration(
    actor_id: int,
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        user = db.execute(
            "SELECT approval_status FROM users WHERE id=? AND deleted_at IS NULL",
            (user_id,),
        ).fetchone()
        if user is None:
            raise AccountError("Cette demande d'inscription n'existe pas.")
        if user["approval_status"] != "pending":
            raise AccountError("Cette demande a déjà été traitée.")
        role = db.execute("SELECT id FROM roles WHERE name='Stagiaire' AND is_base=1").fetchone()
        if role is None:
            raise RuntimeError("The base Stagiaire role is not initialized.")
        approved_at = iso_datetime(instant)
        valid_until = calculate_valid_until(db, instant)
        db.execute(
            """
            UPDATE users
            SET approval_status='approved',role_id=?,approved_at=?,valid_until=?
            WHERE id=?
            """,
            (role["id"], approved_at, valid_until, user_id),
        )


def refuse_registration(
    actor_id: int,
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    purge_at = iso_datetime(instant + timedelta(days=5))
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        cursor = db.execute(
            "UPDATE users SET approval_status='refused',purge_at=? WHERE id=? AND approval_status='pending' AND deleted_at IS NULL",
            (purge_at, user_id),
        )
        if cursor.rowcount != 1:
            raise AccountError("Cette demande d'inscription n'est plus en attente.")


def authenticate(email: str, password: str, now: datetime | None = None, conn: sqlite3.Connection | None = None) -> LoginResult:
    instant = now or utc_now()
    address = email.strip().casefold()
    with connection_scope(conn) as db:
        user = db.execute(
            """
            SELECT u.*,r.name AS role_name
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.email=? OR u.deleted_email=?
            ORDER BY u.deleted_at IS NULL DESC,u.id DESC
            LIMIT 1
            """,
            (address, address),
        ).fetchone()
        if user is None or not _password_matches(user["password_hash"], password):
            return LoginResult(LoginState.BAD_CREDENTIALS)

        result_fields = {
            "user_id": int(user["id"]),
            "full_name": user["full_name"],
            "role_name": user["role_name"],
            "created_at": user["created_at"],
            "approved_at": user["approved_at"],
            "valid_until": user["valid_until"],
            "deactivated_at": user["deactivated_at"],
            "deleted_at": user["deleted_at"],
            "purge_at": user["purge_at"],
        }
        if user["deleted_at"] is not None:
            return LoginResult(LoginState.DELETED, **result_fields)
        if user["approval_status"] == "pending":
            return LoginResult(LoginState.PENDING, **result_fields)
        if user["approval_status"] == "refused":
            return LoginResult(LoginState.REFUSED, **result_fields)
        if user["approval_status"] != "approved":
            return LoginResult(LoginState.BAD_CREDENTIALS)
        if user["role_name"] is None:
            raise RuntimeError(f"Approved account {user['id']} has no role.")

        if user["role_name"] == "Stagiaire" and user["valid_until"] is not None:
            policy = db.execute("SELECT auto_deactivate FROM account_policy WHERE id=1").fetchone()
            if policy is None:
                raise RuntimeError("Account policy is not initialized.")
            if policy["auto_deactivate"] and parse_datetime(user["valid_until"]) <= instant:
                db.execute(
                    "UPDATE users SET deactivated_at=? WHERE id=? AND deactivated_at IS NULL",
                    (user["valid_until"], user["id"]),
                )
                user = db.execute(
                    "SELECT deactivated_at FROM users WHERE id=?", (user["id"],)
                ).fetchone()
                result_fields["deactivated_at"] = user["deactivated_at"]

        recovery_codes = _issue_recovery_codes(db, int(user["id"]))
        if result_fields["deactivated_at"] is not None:
            deadline = parse_datetime(result_fields["deactivated_at"]) + timedelta(hours=48)
            return LoginResult(
                LoginState.DEACTIVATED,
                reactivation_deadline=iso_datetime(deadline),
                recovery_codes=recovery_codes or None,
                **result_fields,
            )
        return LoginResult(LoginState.OK, recovery_codes=recovery_codes or None, **result_fields)


def request_reactivation(
    user_id: int,
    message: str | None = None,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> int:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        user = db.execute(
            """
            SELECT u.deactivated_at,u.approval_status,u.deleted_at,r.name AS role_name
            FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.id=?
            """,
            (user_id,),
        ).fetchone()
        if (
            user is None
            or user["approval_status"] != "approved"
            or user["deleted_at"] is not None
            or user["role_name"] != "Stagiaire"
        ):
            raise AccountError("Ce compte ne peut pas demander de réactivation.")
        if user["deactivated_at"] is None:
            raise AccountError("Ce compte n'est pas désactivé.")
        deadline = parse_datetime(user["deactivated_at"]) + timedelta(hours=48)
        if instant >= deadline:
            raise ReactivationWindowExpired("Le délai de 48 heures est écoulé.")
        pending = db.execute(
            "SELECT id FROM reactivation_requests WHERE user_id=? AND status='pending' ORDER BY requested_at DESC LIMIT 1",
            (user_id,),
        ).fetchone()
        if pending is not None:
            raise AccountError("Une demande de réactivation est déjà en attente.")
        cursor = db.execute(
            "INSERT INTO reactivation_requests(user_id,message,requested_at) VALUES (?,?,?)",
            (user_id, message.strip() if message and message.strip() else None, iso_datetime(instant)),
        )
        account = db.execute("SELECT full_name FROM users WHERE id=?", (user_id,)).fetchone()
        _notify_administrators(
            db,
            "reactivation",
            "Demande de réactivation",
            f"{account['full_name']} demande la réactivation de son compte.",
            "/admin/reactivations",
        )
        return int(cursor.lastrowid)


def decide_reactivation(
    actor_id: int,
    request_id: int,
    approve: bool,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        request = db.execute(
            "SELECT id,user_id,status FROM reactivation_requests WHERE id=?",
            (request_id,),
        ).fetchone()
        if request is None or request["status"] != "pending":
            raise AccountError("Cette demande de réactivation n'est plus en attente.")
        if approve:
            _reactivate(db, request["user_id"], instant)
        db.execute(
            """
            UPDATE reactivation_requests
            SET status=?,decided_by=?,decided_at=?
            WHERE id=? AND status='pending'
            """,
            ("accepted" if approve else "refused", actor_id, iso_datetime(instant), request_id),
        )


def reactivate_user(
    actor_id: int,
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        _reactivate(db, user_id, instant)


def soft_delete_account(
    actor_id: int,
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        if actor_id == user_id:
            raise AccountError(
                "Un administrateur ne peut pas supprimer son propre compte. Cette action doit être effectuée par un autre administrateur."
            )
        target = db.execute(
            """
            SELECT u.id,u.email,r.is_admin
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.id=? AND u.deleted_at IS NULL
            """,
            (user_id,),
        ).fetchone()
        if target is None:
            raise AccountError("Ce compte n'existe pas ou a déjà été supprimé.")
        if target["is_admin"]:
            remaining = db.execute(
                """
                SELECT COUNT(*) AS count
                FROM users u JOIN roles r ON r.id=u.role_id
                WHERE r.is_admin=1 AND u.approval_status='approved'
                  AND u.deleted_at IS NULL AND u.deactivated_at IS NULL AND u.id<>?
                """,
                (user_id,),
            ).fetchone()["count"]
            if remaining == 0:
                raise AccountError("Au moins un administrateur doit rester actif.")
        deleted_at = iso_datetime(instant)
        purge_at = iso_datetime(instant + timedelta(days=get_settings().soft_delete_days))
        original_email = target["email"]
        archived_email = f"deleted+{target['id']}+{original_email}"
        db.execute(
            """
            UPDATE users
            SET deleted_email=?,email=?,deleted_at=?,purge_at=?,
                deactivated_at=COALESCE(deactivated_at,?)
            WHERE id=?
            """,
            (original_email, archived_email, deleted_at, purge_at, deleted_at, user_id),
        )


def restore_account(
    actor_id: int,
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        user = db.execute(
            "SELECT deleted_at,purge_at,email,deleted_email FROM users WHERE id=?",
            (user_id,),
        ).fetchone()
        if user is None or user["deleted_at"] is None:
            raise AccountError("Ce compte n'est pas supprimé.")
        retention_deadline = parse_datetime(user["deleted_at"]) + timedelta(
            days=get_settings().soft_delete_days
        )
        if retention_deadline <= instant:
            raise AccountError(
                f"Le délai de restauration de {get_settings().soft_delete_days} jours est écoulé."
            )
        original_email = user["deleted_email"]
        if original_email:
            conflict = db.execute(
                "SELECT 1 FROM users WHERE email=? AND deleted_at IS NULL AND id<>?",
                (original_email, user_id),
            ).fetchone()
            if conflict is not None:
                raise AccountError(
                    "Cette adresse e-mail est déjà utilisée par un autre compte."
                )
        db.execute(
            """
            UPDATE users
            SET email=COALESCE(deleted_email,email),deleted_email=NULL,
                deleted_at=NULL,purge_at=NULL,deactivated_at=NULL
            WHERE id=?
            """,
            (user_id,),
        )


def purge_deleted_accounts(now: datetime | None = None, conn: sqlite3.Connection | None = None) -> int:
    instant = now or utc_now()
    cutoff = iso_datetime(instant)
    deleted_cutoff = iso_datetime(instant - timedelta(days=get_settings().soft_delete_days))
    with connection_scope(conn) as db:
        db.execute(
            """
            UPDATE reactivation_requests SET decided_by=NULL
            WHERE decided_by IN (
                SELECT id FROM users
                WHERE (
                    (deleted_at IS NOT NULL AND deleted_at<=?)
                    OR (approval_status='refused' AND purge_at IS NOT NULL AND purge_at<=?)
                )
            )
            """,
            (deleted_cutoff, cutoff),
        )
        cursor = db.execute(
            """
            DELETE FROM users
            WHERE (
                (deleted_at IS NOT NULL AND deleted_at<=?)
                OR (approval_status='refused' AND purge_at IS NOT NULL AND purge_at<=?)
            )
            """,
            (deleted_cutoff, cutoff),
        )
        return cursor.rowcount


def deactivate_expired_accounts(now: datetime | None = None, conn: sqlite3.Connection | None = None) -> int:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        policy = db.execute("SELECT auto_deactivate FROM account_policy WHERE id=1").fetchone()
        if policy is None:
            raise RuntimeError("Account policy is not initialized.")
        if not policy["auto_deactivate"]:
            return 0
        expired = db.execute(
            """
            SELECT u.id,u.valid_until
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND r.name='Stagiaire' AND u.valid_until IS NOT NULL
              AND u.valid_until<=? AND u.deactivated_at IS NULL
            """,
            (iso_datetime(instant),),
        ).fetchall()
        for user in expired:
            db.execute(
                "UPDATE users SET deactivated_at=? WHERE id=? AND deactivated_at IS NULL",
                (user["valid_until"], user["id"]),
            )
        _create_expiry_notifications(db, instant)
        return len(expired)


def update_account_policy(
    actor_id: int,
    validity_value: int,
    validity_unit: str,
    auto_deactivate: bool,
    conn: sqlite3.Connection | None = None,
    now: datetime | None = None,
) -> None:
    if validity_value < 1:
        raise AccountError("La durée de validité doit être supérieure à zéro.")
    if validity_unit not in {"days", "weeks", "months"}:
        raise AccountError("Unité de validité non reconnue.")
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        previous_policy = db.execute(
            "SELECT validity_value,validity_unit FROM account_policy WHERE id=1"
        ).fetchone()
        if previous_policy is None:
            raise RuntimeError("Account policy is not initialized.")
        cursor = db.execute(
            """
            UPDATE account_policy
            SET validity_value=?,validity_unit=?,auto_deactivate=?
            WHERE id=1
            """,
            (validity_value, validity_unit, int(auto_deactivate)),
        )
        if cursor.rowcount != 1:
            raise RuntimeError("Account policy is not initialized.")
        active_accounts = db.execute(
            """
            SELECT u.id,u.valid_until
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND u.deactivated_at IS NULL AND r.name='Stagiaire'
            """
        ).fetchall()
        for account in active_accounts:
            starts_at = (
                _subtract_validity(
                    parse_datetime(account["valid_until"]),
                    int(previous_policy["validity_value"]),
                    str(previous_policy["validity_unit"]),
                )
                if account["valid_until"]
                else instant
            )
            db.execute(
                "UPDATE users SET valid_until=? WHERE id=?",
                (calculate_valid_until(db, starts_at), account["id"]),
            )


def run_account_maintenance(now: datetime | None = None, conn: sqlite3.Connection | None = None) -> tuple[int, int]:
    instant = now or utc_now()
    deactivated = deactivate_expired_accounts(instant, conn)
    purged = purge_deleted_accounts(instant, conn)
    return deactivated, purged


def start_account_maintenance_worker(interval_seconds: int = 3600) -> None:
    global _maintenance_started
    if interval_seconds <= 0:
        raise ValueError("Maintenance interval must be positive.")
    with _maintenance_lock:
        if _maintenance_started:
            return
        _maintenance_started = True
    worker = threading.Thread(
        target=_maintenance_loop,
        args=(interval_seconds,),
        name="ai-entreprise-account-maintenance",
        daemon=True,
    )
    worker.start()


def _issue_recovery_codes(db: sqlite3.Connection, user_id: int) -> list[str]:
    """Create the eight personal recovery codes on the user's first login."""
    user = db.execute(
        "SELECT recovery_codes_acknowledged_at FROM users WHERE id=?",
        (user_id,),
    ).fetchone()
    existing = db.execute(
        """
        SELECT COUNT(*) AS total,
               COALESCE(SUM(CASE WHEN used_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS used
        FROM password_recovery_codes
        WHERE user_id=?
        """,
        (user_id,),
    ).fetchone()
    if existing["total"] and (
        user["recovery_codes_acknowledged_at"] is not None or existing["used"]
    ):
        return []
    if existing["total"]:
        # Codes generated before the browser displayed them can be safely
        # replaced while none of them has been used or acknowledged.
        db.execute("DELETE FROM password_recovery_codes WHERE user_id=?", (user_id,))

    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    codes: list[str] = []
    while len(codes) < 8:
        code = "".join(secrets.choice(alphabet) for _ in range(12))
        if code in codes:
            continue
        db.execute(
            "INSERT INTO password_recovery_codes(user_id,code_hash) VALUES (?,?)",
            (user_id, _recovery_code_hash(code)),
        )
        codes.append(code)
    return codes


def acknowledge_recovery_codes(
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        user = db.execute(
            "SELECT id FROM users WHERE id=? AND approval_status='approved' AND deleted_at IS NULL",
            (user_id,),
        ).fetchone()
        if user is None:
            raise AccountError("Ce compte n'est pas disponible.")
        db.execute(
            "UPDATE users SET recovery_codes_acknowledged_at=? WHERE id=?",
            (iso_datetime(instant), user_id),
        )


def get_recovery_codes(
    user_id: int,
    conn: sqlite3.Connection | None = None,
) -> list[str]:
    """Return unacknowledged codes once more when their initial delivery failed."""
    with connection_scope(conn) as db:
        user = db.execute(
            "SELECT id FROM users WHERE id=? AND approval_status='approved' AND deleted_at IS NULL",
            (user_id,),
        ).fetchone()
        if user is None:
            raise AccountError("Ce compte n'est pas disponible.")
        return _issue_recovery_codes(db, user_id)


def reset_password_with_recovery_code(
    code: str,
    new_password: str,
    confirmation: str,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    if len(new_password) < 8:
        raise AccountError("Choisissez un mot de passe d'au moins 8 caractères.")
    if not any(character.isdigit() for character in new_password):
        raise AccountError("Le mot de passe doit contenir au moins un chiffre.")
    if new_password != confirmation:
        raise AccountError("Les mots de passe ne correspondent pas.")
    instant = now or utc_now()
    with connection_scope(conn) as db:
        recovery = db.execute(
            """
            SELECT c.id,c.user_id
            FROM password_recovery_codes c
            JOIN users u ON u.id=c.user_id
            WHERE c.code_hash=? AND c.used_at IS NULL
              AND u.approval_status='approved' AND u.deleted_at IS NULL
            """,
            (_recovery_code_hash(code),),
        ).fetchone()
        if recovery is None:
            raise AccountError("Ce code de récupération est invalide ou a déjà été utilisé.")
        changed_at = iso_datetime(instant)
        changed = db.execute(
            """
            UPDATE users
            SET password_hash=?,password_changed_at=?,must_change_password=0
            WHERE id=? AND approval_status='approved' AND deleted_at IS NULL
            """,
            (_password_hasher.hash(new_password), changed_at, recovery["user_id"]),
        )
        if changed.rowcount != 1:
            raise AccountError("Ce compte n'est pas disponible.")
        db.execute(
            "UPDATE password_recovery_codes SET used_at=? WHERE id=?",
            (changed_at, recovery["id"]),
        )
        db.execute(
            "UPDATE users SET recovery_codes_acknowledged_at=COALESCE(recovery_codes_acknowledged_at,?) WHERE id=?",
            (changed_at, recovery["user_id"]),
        )


def change_password(
    user_id: int,
    current_password: str,
    new_password: str,
    confirmation: str,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    if len(new_password) < 8:
        raise AccountError("Choisissez un mot de passe d'au moins 8 caractères.")
    if new_password != confirmation:
        raise AccountError("Les mots de passe ne correspondent pas.")
    with connection_scope(conn) as db:
        user = db.execute(
            "SELECT password_hash FROM users WHERE id=? AND approval_status='approved' AND deleted_at IS NULL",
            (user_id,),
        ).fetchone()
        if user is None:
            raise AccountError("Ce compte n'est pas disponible.")
        if not _password_matches(user["password_hash"], current_password):
            raise AccountError("Le mot de passe actuel est incorrect.")
        db.execute(
            "UPDATE users SET password_hash=?,password_changed_at=? WHERE id=?",
            (_password_hasher.hash(new_password), iso_datetime(now or utc_now()), user_id),
        )


def get_account(user_id: int, conn: sqlite3.Connection | None = None) -> sqlite3.Row:
    with connection_scope(conn) as db:
        account = db.execute(
            """
            SELECT u.id,u.full_name,u.email,u.approval_status,u.role_id,u.created_at,u.approved_at,
                   u.valid_until,u.deactivated_at,u.deleted_at,u.purge_at,u.password_changed_at,
                   u.recovery_codes_acknowledged_at,
                   r.name AS role_name,r.is_admin,r.can_manage_calendar,
                   EXISTS(
                       SELECT 1 FROM reactivation_requests rr
                       WHERE rr.user_id=u.id AND rr.status='pending'
                   ) AS has_reactivation_request
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.id=?
            """,
            (user_id,),
        ).fetchone()
        if account is None:
            raise AccountError("Ce compte n'existe pas.")
        return account


def list_pending_registrations(actor_id: int, conn: sqlite3.Connection | None = None) -> list[sqlite3.Row]:
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        return list(
            db.execute(
                """
                SELECT id,full_name,email,created_at
                FROM users WHERE approval_status='pending' AND deleted_at IS NULL
                ORDER BY created_at,id
                """
            ).fetchall()
        )


def _reactivate(db: sqlite3.Connection, user_id: int, instant: datetime) -> None:
    user = db.execute(
        """
        SELECT u.id,u.approval_status,u.deleted_at,r.name AS role_name
        FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.id=?
        """,
        (user_id,),
    ).fetchone()
    if user is None or user["approval_status"] != "approved" or user["deleted_at"] is not None:
        raise AccountError("Ce compte ne peut pas être réactivé.")
    valid_until = calculate_valid_until(db, instant) if user["role_name"] == "Stagiaire" else None
    db.execute(
        "UPDATE users SET deactivated_at=NULL,valid_until=? WHERE id=?",
        (valid_until, user_id),
    )


def _notify_administrators(
    db: sqlite3.Connection,
    kind: str,
    title: str,
    body: str,
    target: str | None = None,
) -> None:
    if target:
        db.execute(
            """
            INSERT INTO notifications(user_id,type,title,body,target)
            SELECT u.id,?,?,?,?
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE r.is_admin=1 AND u.approval_status='approved' AND u.deleted_at IS NULL
            """,
            (kind, title, body, target),
        )
    else:
        db.execute(
            """
            INSERT INTO notifications(user_id,type,title,body)
            SELECT u.id,?,?,?
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE r.is_admin=1 AND u.approval_status='approved' AND u.deleted_at IS NULL
            """,
            (kind, title, body),
        )


def _create_expiry_notifications(db: sqlite3.Connection, instant: datetime) -> None:
    end = iso_datetime(instant + timedelta(days=7))
    expiring = db.execute(
        """
        SELECT u.id,u.valid_until FROM users u
        JOIN roles r ON r.id=u.role_id
        WHERE u.approval_status='approved' AND u.deleted_at IS NULL
          AND u.deactivated_at IS NULL AND r.name='Stagiaire'
          AND u.valid_until>? AND u.valid_until<=?
        """,
        (iso_datetime(instant), end),
    ).fetchall()
    for user in expiring:
        exists = db.execute(
            """
            SELECT 1 FROM notifications
            WHERE user_id=? AND type='expiry' AND target=?
            """,
            (user["id"], user["valid_until"]),
        ).fetchone()
        if exists is None:
            db.execute(
                """
                INSERT INTO notifications(user_id,type,title,body,target)
                VALUES (?,'expiry','Votre accès expire dans 7 jours',?,?)
                """,
                (
                    user["id"],
                    f"Votre accès stagiaire prend fin le {user['valid_until'][:10]}.",
                    user["valid_until"],
                ),
            )


def _subtract_validity(value: datetime, amount: int, unit: str) -> datetime:
    if unit == "days":
        return value - timedelta(days=amount)
    if unit == "weeks":
        return value - timedelta(weeks=amount)
    month_index = value.year * 12 + value.month - 1 - amount
    year, month = divmod(month_index, 12)
    month += 1
    last_day = calendar.monthrange(year, month)[1]
    was_month_end = value.day == calendar.monthrange(value.year, value.month)[1]
    return value.replace(
        year=year,
        month=month,
        day=last_day if was_month_end else min(value.day, last_day),
    )


def _maintenance_loop(interval_seconds: int) -> None:
    while True:
        try:
            run_account_maintenance()
        except (sqlite3.Error, RuntimeError):
            logger.exception("Scheduled account maintenance failed.")
        time.sleep(interval_seconds)


def _password_matches(encoded: str, password: str) -> bool:
    try:
        return _password_hasher.verify(encoded, password)
    except (VerifyMismatchError, VerificationError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _recovery_code_hash(code: str) -> str:
    normalized = "".join(code.split()).upper()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()
