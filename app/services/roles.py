"""Role management and server-side authorization."""
from __future__ import annotations

import calendar
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Iterator

import sqlite3

from app.db.connection import get_connection


@contextmanager
def connection_scope(conn: sqlite3.Connection | None = None) -> Iterator[sqlite3.Connection]:
    owned = conn is None
    active = conn or get_connection()
    try:
        with active:
            yield active
    finally:
        if owned:
            active.close()


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso_datetime(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_datetime(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def calculate_valid_until(
    conn: sqlite3.Connection,
    start: datetime,
) -> str:
    policy = conn.execute(
        "SELECT validity_value, validity_unit FROM account_policy WHERE id=1"
    ).fetchone()
    if policy is None:
        raise RuntimeError("Account policy is not initialized.")
    value = int(policy["validity_value"])
    if policy["validity_unit"] == "days":
        end = start + timedelta(days=value)
    elif policy["validity_unit"] == "weeks":
        end = start + timedelta(weeks=value)
    else:
        month_index = start.month - 1 + value
        year = start.year + month_index // 12
        month = month_index % 12 + 1
        end = start.replace(year=year, month=month, day=min(start.day, calendar.monthrange(year, month)[1]))
    return iso_datetime(end)


def require_admin(conn: sqlite3.Connection, actor_id: int) -> sqlite3.Row:
    actor = conn.execute(
        """
        SELECT u.id, r.is_admin
        FROM users u JOIN roles r ON r.id=u.role_id
        WHERE u.id=? AND u.approval_status='approved'
          AND u.deleted_at IS NULL AND u.deactivated_at IS NULL AND r.is_admin=1
        """,
        (actor_id,),
    ).fetchone()
    if actor is None:
        raise PermissionError("Administrator access is required.")
    return actor


def require_login(
    user_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> sqlite3.Row:
    instant = now or utc_now()
    denied = False
    with connection_scope(conn) as db:
        user = db.execute(
            """
            SELECT u.id,u.approval_status,u.deleted_at,u.deactivated_at,u.valid_until,
                   r.name AS role_name
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.id=?
            """,
            (user_id,),
        ).fetchone()
        if (
            user is None
            or user["approval_status"] != "approved"
            or user["deleted_at"] is not None
            or user["role_name"] is None
        ):
            denied = True
        elif user["role_name"] == "Stagiaire" and user["valid_until"] is not None:
            policy = db.execute("SELECT auto_deactivate FROM account_policy WHERE id=1").fetchone()
            if policy is None:
                raise RuntimeError("Account policy is not initialized.")
            if policy["auto_deactivate"] and parse_datetime(user["valid_until"]) <= instant:
                db.execute(
                    "UPDATE users SET deactivated_at=? WHERE id=? AND deactivated_at IS NULL",
                    (user["valid_until"], user_id),
                )
                user = db.execute(
                    "SELECT deactivated_at FROM users WHERE id=?", (user_id,)
                ).fetchone()
        if not denied and user["deactivated_at"] is not None:
            denied = True
    if denied:
        raise PermissionError("An active account is required.")
    return user


def _role(conn: sqlite3.Connection, role_id: int) -> sqlite3.Row:
    role = conn.execute("SELECT * FROM roles WHERE id=?", (role_id,)).fetchone()
    if role is None:
        raise ValueError("Role not found.")
    return role


def create_role(
    actor_id: int,
    name: str,
    can_manage_calendar: bool = False,
    folder_ids: tuple[int, ...] | list[int] = (),
    conn: sqlite3.Connection | None = None,
) -> int:
    name = name.strip()
    if not name:
        raise ValueError("Role name cannot be empty.")
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        try:
            cursor = db.execute(
                "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES (?,0,0,?)",
                (name, int(can_manage_calendar)),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError("A role with this name already exists.") from exc
        role_id = int(cursor.lastrowid)
        _replace_folders(db, role_id, folder_ids)
        return role_id


def update_role(
    actor_id: int,
    role_id: int,
    name: str,
    can_manage_calendar: bool,
    folder_ids: tuple[int, ...] | list[int],
    conn: sqlite3.Connection | None = None,
) -> None:
    name = name.strip()
    if not name:
        raise ValueError("Role name cannot be empty.")
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        role = _role(db, role_id)
        if role["is_base"] and name != role["name"]:
            raise ValueError("Base role names cannot be changed.")
        calendar_right = True if role["is_admin"] else can_manage_calendar
        try:
            db.execute(
                "UPDATE roles SET name=?,can_manage_calendar=? WHERE id=?",
                (name, int(calendar_right), role_id),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError("A role with this name already exists.") from exc
        if not role["is_admin"]:
            _replace_folders(db, role_id, folder_ids)


def delete_role(
    actor_id: int,
    role_id: int,
    conn: sqlite3.Connection | None = None,
) -> None:
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        role = _role(db, role_id)
        if role["is_base"]:
            raise ValueError("Base roles cannot be deleted.")
        trainee = db.execute(
            "SELECT id FROM roles WHERE name='Stagiaire' AND is_base=1"
        ).fetchone()
        if trainee is None:
            raise RuntimeError("The base Stagiaire role is not initialized.")
        instant = utc_now()
        members = db.execute(
            "SELECT id,approval_status FROM users WHERE role_id=?",
            (role_id,),
        ).fetchall()
        for member in members:
            valid_until = (
                calculate_valid_until(db, instant)
                if member["approval_status"] == "approved"
                else None
            )
            db.execute(
                "UPDATE users SET role_id=?,valid_until=? WHERE id=?",
                (trainee["id"], valid_until, member["id"]),
            )
        db.execute("DELETE FROM roles WHERE id=?", (role_id,))


def assign_role(
    actor_id: int,
    user_id: int,
    role_id: int,
    now: datetime | None = None,
    conn: sqlite3.Connection | None = None,
) -> None:
    instant = now or utc_now()
    with connection_scope(conn) as db:
        require_admin(db, actor_id)
        user = db.execute(
            "SELECT id,approval_status,deleted_at,deactivated_at,role_id,approved_at,valid_until "
            "FROM users WHERE id=?",
            (user_id,),
        ).fetchone()
        if user is None:
            raise ValueError("User not found.")
        if (
            user["approval_status"] != "approved"
            or user["deleted_at"] is not None
            or user["deactivated_at"] is not None
        ):
            raise ValueError("Only approved, active accounts can be assigned a role.")
        new_role = _role(db, role_id)
        previous_role = (
            db.execute("SELECT name,is_admin FROM roles WHERE id=?", (user["role_id"],)).fetchone()
            if user["role_id"] is not None
            else None
        )
        if previous_role and previous_role["is_admin"] and not new_role["is_admin"]:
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
                raise ValueError("At least one active administrator must remain.")

        if new_role["name"] == "Stagiaire":
            if previous_role and previous_role["name"] == "Stagiaire" and user["valid_until"]:
                valid_until = user["valid_until"]
            else:
                valid_until = calculate_valid_until(db, instant)
            db.execute(
                "UPDATE users SET role_id=?,valid_until=? WHERE id=?",
                (role_id, valid_until, user_id),
            )
        else:
            db.execute(
                "UPDATE users SET role_id=?,valid_until=NULL,deactivated_at=NULL WHERE id=?",
                (role_id, user_id),
            )


def role_can_access_folder(
    user_id: int,
    folder_id: int,
    conn: sqlite3.Connection | None = None,
) -> bool:
    with connection_scope(conn) as db:
        folder = db.execute(
            "SELECT is_hidden FROM knowledge_folders WHERE id=?",
            (folder_id,),
        ).fetchone()
        if folder is None or folder["is_hidden"]:
            return False
        user = db.execute(
            """
            SELECT r.is_admin
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.id=? AND u.approval_status='approved' AND u.deleted_at IS NULL
            """,
            (user_id,),
        ).fetchone()
        if user is None:
            return False
        if user["is_admin"]:
            return True
        return db.execute(
            "SELECT 1 FROM role_folders rf JOIN users u ON u.role_id=rf.role_id WHERE u.id=? AND rf.folder_id=?",
            (user_id, folder_id),
        ).fetchone() is not None


def can_manage_calendar(user_id: int, conn: sqlite3.Connection | None = None) -> bool:
    with connection_scope(conn) as db:
        row = db.execute(
            """
            SELECT r.is_admin,r.can_manage_calendar
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.id=? AND u.approval_status='approved' AND u.deleted_at IS NULL
            """,
            (user_id,),
        ).fetchone()
        return bool(row and (row["is_admin"] or row["can_manage_calendar"]))


def is_admin(user_id: int, conn: sqlite3.Connection | None = None) -> bool:
    with connection_scope(conn) as db:
        row = db.execute(
            """
            SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id
            WHERE u.id=? AND u.approval_status='approved'
              AND u.deleted_at IS NULL AND r.is_admin=1
            """,
            (user_id,),
        ).fetchone()
        return row is not None


def _replace_folders(
    conn: sqlite3.Connection,
    role_id: int,
    folder_ids: tuple[int, ...] | list[int],
) -> None:
    selected = tuple(dict.fromkeys(int(folder_id) for folder_id in folder_ids))
    for folder_id in selected:
        if conn.execute("SELECT 1 FROM knowledge_folders WHERE id=?", (folder_id,)).fetchone() is None:
            raise ValueError(f"Knowledge folder {folder_id} does not exist.")
    conn.execute("DELETE FROM role_folders WHERE role_id=?", (role_id,))
    conn.executemany(
        "INSERT INTO role_folders(role_id,folder_id) VALUES (?,?)",
        ((role_id, folder_id) for folder_id in selected),
    )
