"""Calendar events, participants, and personal reminders."""
from __future__ import annotations

import logging
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Sequence

from app.services.notifications import create_notification, notify_administrators
from app.services.roles import (
    can_manage_calendar,
    connection_scope,
    iso_datetime,
    parse_datetime,
    require_login,
    utc_now,
)
from app.services.time import to_system_time

_WEEKDAYS = ("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")
_MONTHS = (
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
)

_EVENT_RETENTION_DAYS = 7
_event_cleanup_lock = threading.Lock()
_event_cleanup_started = False
logger = logging.getLogger(__name__)


def _normalize_datetime(value: datetime | str) -> str:
    if isinstance(value, datetime):
        instant = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return iso_datetime(instant)
    return iso_datetime(parse_datetime(value))


def _format_event_datetime(value: str) -> str:
    instant = to_system_time(parse_datetime(value))
    return (
        f"{_WEEKDAYS[instant.weekday()]} {instant.day} "
        f"{_MONTHS[instant.month - 1]} à {instant:%H:%M}"
    )


def _require_manager(conn: sqlite3.Connection, user_id: int) -> None:
    require_login(user_id, conn=conn)
    if not can_manage_calendar(user_id, conn=conn):
        raise PermissionError("Calendar management access is required.")


def _event_row(conn: sqlite3.Connection, event_id: int) -> sqlite3.Row:
    row = conn.execute(
        """
        SELECT e.*,u.full_name AS organizer_name
        FROM events e JOIN users u ON u.id=e.organizer_id
        WHERE e.id=?
        """,
        (event_id,),
    ).fetchone()
    if row is None:
        raise ValueError("Event not found.")
    return row


def _require_event_access(
    conn: sqlite3.Connection,
    user_id: int,
    event_id: int,
) -> sqlite3.Row:
    require_login(user_id, conn=conn)
    event = _event_row(conn, event_id)
    participant = conn.execute(
        "SELECT 1 FROM event_participants WHERE event_id=? AND user_id=?",
        (event_id, user_id),
    ).fetchone()
    organizer_can_manage = (
        int(event["organizer_id"]) == user_id and can_manage_calendar(user_id, conn=conn)
    )
    if participant is None and not organizer_can_manage:
        raise PermissionError("This event is not available to your account.")
    return event


def _require_organizer(
    conn: sqlite3.Connection,
    user_id: int,
    event_id: int,
) -> sqlite3.Row:
    _require_manager(conn, user_id)
    event = _event_row(conn, event_id)
    if int(event["organizer_id"]) != user_id:
        raise PermissionError("Only the event organizer can manage this event.")
    return event


def _event_participants(conn: sqlite3.Connection, event: sqlite3.Row) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT u.id,u.full_name,COALESCE(r.name,'') AS role_name,1 AS is_organizer
        FROM users u LEFT JOIN roles r ON r.id=u.role_id
        WHERE u.id=?
        UNION ALL
        SELECT u.id,u.full_name,COALESCE(r.name,'') AS role_name,0 AS is_organizer
        FROM event_participants p
        JOIN users u ON u.id=p.user_id
        LEFT JOIN roles r ON r.id=u.role_id
        WHERE p.event_id=? AND p.user_id<>?
        ORDER BY is_organizer DESC,full_name
        """,
        (event["organizer_id"], event["id"], event["organizer_id"]),
    ).fetchall()
    return [dict(row) for row in rows]


def _event_details(conn: sqlite3.Connection, event: sqlite3.Row) -> dict[str, Any]:
    participant_count = conn.execute(
        "SELECT COUNT(*) FROM event_participants WHERE event_id=?",
        (event["id"],),
    ).fetchone()[0]
    return {
        "id": int(event["id"]),
        "organizer_id": int(event["organizer_id"]),
        "organizer_name": str(event["organizer_name"]),
        "title": str(event["title"]),
        "description": event["description"],
        "starts_at": str(event["starts_at"]),
        "location": event["location"],
        "participant_count": int(participant_count) + 1,
        "participants": _event_participants(conn, event),
    }


def _delete_event_notifications(conn: sqlite3.Connection, event_id: int) -> None:
    """Remove notifications whose destination is the deleted event."""
    target = f"/agenda/{event_id}"
    conn.execute(
        "DELETE FROM notifications WHERE target=? OR target LIKE ?",
        (target, f"{target}?%"),
    )


def _delete_orphaned_event_notifications(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        DELETE FROM notifications AS n
        WHERE n.target LIKE '/agenda/%'
          AND n.target <> '/agenda'
          AND NOT EXISTS (
              SELECT 1
              FROM events e
              WHERE n.target='/agenda/' || e.id
                 OR n.target LIKE '/agenda/' || e.id || '?%'
          )
        """
    )


def purge_expired_events(
    now: datetime | None = None,
    *,
    retention_days: int = _EVENT_RETENTION_DAYS,
    conn: sqlite3.Connection | None = None,
) -> int:
    """Delete events once their start time is at least seven days in the past."""
    if retention_days <= 0:
        raise ValueError("Event retention must be positive.")
    instant = now or utc_now()
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    cutoff = iso_datetime(instant - timedelta(days=retention_days))

    with connection_scope(conn) as db:
        _delete_orphaned_event_notifications(db)
        event_ids = [
            int(row["id"])
            for row in db.execute(
                "SELECT id FROM events WHERE starts_at<=?",
                (cutoff,),
            ).fetchall()
        ]
        for event_id in event_ids:
            _delete_event_notifications(db, event_id)
        if not event_ids:
            return 0
        placeholders = ",".join("?" for _ in event_ids)
        cursor = db.execute(
            f"DELETE FROM events WHERE id IN ({placeholders})",
            event_ids,
        )
        return cursor.rowcount


def start_event_cleanup_scheduler(interval_seconds: int = 60) -> None:
    """Start the periodic cleanup of events older than the seven-day retention."""
    global _event_cleanup_started
    if interval_seconds <= 0:
        raise ValueError("Cleanup interval must be positive.")
    with _event_cleanup_lock:
        if _event_cleanup_started:
            return
        _event_cleanup_started = True
    worker = threading.Thread(
        target=_event_cleanup_loop,
        args=(interval_seconds,),
        name="ai-entreprise-event-cleanup",
        daemon=True,
    )
    worker.start()


def _event_cleanup_loop(interval_seconds: int) -> None:
    while True:
        try:
            purge_expired_events()
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Scheduled event cleanup failed.")
        time.sleep(interval_seconds)


def list_events(user_id: int, now: datetime | None = None) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        may_manage = can_manage_calendar(user_id, conn=conn)
        rows = conn.execute(
            """
            SELECT e.*,u.full_name AS organizer_name,
                   (SELECT COUNT(*) FROM event_participants p WHERE p.event_id=e.id)+1
                       AS participant_count
            FROM events e JOIN users u ON u.id=e.organizer_id
            WHERE (
                  EXISTS (
                      SELECT 1 FROM event_participants p
                      WHERE p.event_id=e.id AND p.user_id=?
                  )
                  OR (?=1 AND e.organizer_id=?)
              )
            ORDER BY e.starts_at,e.id
            """,
            (
                user_id,
                int(may_manage),
                user_id,
            ),
        ).fetchall()
        return [
            {
                "id": int(row["id"]),
                "organizer_id": int(row["organizer_id"]),
                "organizer_name": str(row["organizer_name"]),
                "title": str(row["title"]),
                "description": row["description"],
                "starts_at": str(row["starts_at"]),
                "location": row["location"],
                "participant_count": int(row["participant_count"]),
            }
            for row in rows
        ]


def get_event(user_id: int, event_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        event = _require_event_access(conn, user_id, event_id)
        return _event_details(conn, event)


def create_event(
    user_id: int,
    title: str,
    description: str,
    starts_at: datetime | str,
    location: str = "",
    participant_ids: Sequence[int] = (),
    participant_role_ids: Sequence[int] = (),
) -> dict[str, Any]:
    clean_title = title.strip()
    clean_description = description.strip()
    if not clean_title:
        raise ValueError("Event title cannot be empty.")
    if not clean_description:
        raise ValueError("Event description cannot be empty.")
    normalized_start = _normalize_datetime(starts_at)
    clean_location = location.strip() or None
    with connection_scope() as conn:
        _require_manager(conn, user_id)
        requested_ids = list(dict.fromkeys(int(item) for item in participant_ids))
        requested_role_ids = list(dict.fromkeys(int(item) for item in participant_role_ids))
        if any(item <= 0 for item in (*requested_ids, *requested_role_ids)):
            raise ValueError("Participant and role ids must be positive.")
        if requested_role_ids:
            placeholders = ",".join("?" for _ in requested_role_ids)
            existing_roles = {
                int(row["id"])
                for row in conn.execute(
                    f"SELECT id FROM roles WHERE id IN ({placeholders})",
                    requested_role_ids,
                ).fetchall()
            }
            if existing_roles != set(requested_role_ids):
                raise ValueError("A selected participant role does not exist.")
            role_participants = conn.execute(
                f"""
                SELECT id FROM users
                WHERE role_id IN ({placeholders})
                  AND approval_status='approved' AND deleted_at IS NULL
                  AND id<>?
                ORDER BY id
                """,
                (*requested_role_ids, user_id),
            ).fetchall()
            requested_ids.extend(int(row["id"]) for row in role_participants)
        invited_ids = [
            item for item in dict.fromkeys(requested_ids)
            if item != user_id
        ]
        if not invited_ids:
            raise ValueError("Ajoutez au moins un participant avant de créer l'événement.")
        cursor = conn.execute(
            """
            INSERT INTO events(organizer_id,title,description,starts_at,location)
            VALUES (?,?,?,?,?)
            """,
            (user_id, clean_title, clean_description, normalized_start, clean_location),
        )
        if cursor.lastrowid is None:
            raise RuntimeError("SQLite did not return an event id.")
        event_id = int(cursor.lastrowid)
        conn.execute(
            """
            INSERT INTO reminders(event_id,user_id,offset_minutes,kind)
            VALUES (?,NULL,60,'global')
            """,
            (event_id,),
        )
        _add_participants(conn, user_id, event_id, invited_ids)
    # Notify administrators about the new event
    notify_administrators(
        "invitation",
        f"Nouvel événement créé : {clean_title}",
        f"L'événement « {clean_title} » a été créé par l'organisateur.",
        "/agenda",
    )
    return get_event(user_id, event_id)


def search_creation_participants(
    user_id: int,
    query: str,
    *,
    limit: int = 4,
) -> list[dict[str, Any]]:
    if not 1 <= limit <= 100:
        raise ValueError("Participant search limit must be between 1 and 100.")
    clean_query = query.strip()
    if not clean_query:
        return []
    with connection_scope() as conn:
        _require_manager(conn, user_id)
        pattern = f"%{clean_query.casefold()}%"
        rows = conn.execute(
            """
            SELECT u.id,u.full_name,COALESCE(r.name,'') AS role_name
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND u.id<>?
              AND (lower(u.full_name) LIKE ? OR lower(u.email) LIKE ?)
            ORDER BY
              CASE
                WHEN lower(u.full_name)=? THEN 0
                WHEN lower(u.full_name) LIKE ? THEN 1
                WHEN lower(u.email) LIKE ? THEN 2
                ELSE 3
              END,
              lower(u.full_name)
            LIMIT ?
            """,
            (
                user_id,
                pattern,
                pattern,
                clean_query.casefold(),
                f"{clean_query.casefold()}%",
                f"{clean_query.casefold()}%",
                limit,
            ),
        ).fetchall()
        return [dict(row) for row in rows]


def list_creation_participant_groups(user_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        _require_manager(conn, user_id)
        rows = conn.execute(
            """
            SELECT r.id AS role_id,r.name,COUNT(u.id) AS count
            FROM roles r
            JOIN users u ON u.role_id=r.id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND u.id<>?
            GROUP BY r.id,r.name
            HAVING COUNT(u.id)>0
            ORDER BY r.name
            """,
            (user_id,),
        ).fetchall()
        return [
            {
                "role_id": int(row["role_id"]),
                "name": str(row["name"]),
                "count": int(row["count"]),
            }
            for row in rows
        ]


def update_event(
    user_id: int,
    event_id: int,
    title: str,
    description: str,
    starts_at: datetime | str,
    location: str = "",
) -> dict[str, Any]:
    clean_title = title.strip()
    clean_description = description.strip()
    if not clean_title:
        raise ValueError("Event title cannot be empty.")
    if not clean_description:
        raise ValueError("Event description cannot be empty.")
    normalized_start = _normalize_datetime(starts_at)
    with connection_scope() as conn:
        _require_organizer(conn, user_id, event_id)
        conn.execute(
            """
            UPDATE events
            SET title=?,description=?,starts_at=?,location=?
            WHERE id=?
            """,
            (clean_title, clean_description, normalized_start, location.strip() or None, event_id),
        )
    return get_event(user_id, event_id)


def delete_event(user_id: int, event_id: int) -> None:
    with connection_scope() as conn:
        _require_organizer(conn, user_id, event_id)
        _delete_event_notifications(conn, event_id)
        conn.execute("DELETE FROM events WHERE id=?", (event_id,))


def search_participants(
    user_id: int,
    event_id: int,
    query: str,
    *,
    limit: int = 4,
) -> list[dict[str, Any]]:
    if not 1 <= limit <= 100:
        raise ValueError("Participant search limit must be between 1 and 100.")
    clean_query = query.strip()
    if not clean_query:
        return []
    with connection_scope() as conn:
        event = _require_organizer(conn, user_id, event_id)
        pattern = f"%{clean_query.casefold()}%"
        rows = conn.execute(
            """
            SELECT u.id,u.full_name,COALESCE(r.name,'') AS role_name
            FROM users u LEFT JOIN roles r ON r.id=u.role_id
            WHERE u.approval_status='approved' AND u.deleted_at IS NULL
              AND u.id<>?
              AND (lower(u.full_name) LIKE ? OR lower(u.email) LIKE ?)
              AND NOT EXISTS (
                  SELECT 1 FROM event_participants p
                  WHERE p.event_id=? AND p.user_id=u.id
              )
            ORDER BY
              CASE
                WHEN lower(u.full_name)=? THEN 0
                WHEN lower(u.full_name) LIKE ? THEN 1
                WHEN lower(u.email) LIKE ? THEN 2
                ELSE 3
              END,
              lower(u.full_name)
            LIMIT ?
            """,
            (
                event["organizer_id"],
                pattern,
                pattern,
                event_id,
                clean_query.casefold(),
                f"{clean_query.casefold()}%",
                f"{clean_query.casefold()}%",
                limit,
            ),
        ).fetchall()
        return [dict(row) for row in rows]


def _add_participants(
    conn: sqlite3.Connection,
    organizer_id: int,
    event_id: int,
    participant_ids: Sequence[int],
) -> list[int]:
    event = _require_organizer(conn, organizer_id, event_id)
    requested = list(dict.fromkeys(int(item) for item in participant_ids))
    if any(item <= 0 for item in requested):
        raise ValueError("Participant ids must be positive.")
    if not requested:
        return []
    placeholders = ",".join("?" for _ in requested)
    approved = conn.execute(
        f"""
        SELECT u.id FROM users u
        WHERE u.id IN ({placeholders})
          AND u.approval_status='approved' AND u.deleted_at IS NULL
        """,
        requested,
    ).fetchall()
    approved_ids = {int(row["id"]) for row in approved}
    if approved_ids != set(requested):
        raise ValueError("Only approved accounts can be added to an event.")
    current = {
        int(row["user_id"])
        for row in conn.execute(
            "SELECT user_id FROM event_participants WHERE event_id=?",
            (event_id,),
        ).fetchall()
    }
    new_ids = [
        item for item in requested
        if item != int(event["organizer_id"]) and item not in current
    ]
    for participant_id in new_ids:
        conn.execute(
            "INSERT INTO event_participants(event_id,user_id) VALUES (?,?)",
            (event_id, participant_id),
        )
        create_notification(
            participant_id,
            "invitation",
            "Ajout à un événement",
            (
                f"{event['organizer_name']} vous a ajouté à {event['title']}, "
                f"{_format_event_datetime(str(event['starts_at']))}."
            ),
            f"/agenda/{event_id}",
            conn=conn,
        )
    return new_ids


def add_participants(
    user_id: int,
    event_id: int,
    participant_ids: Sequence[int],
) -> list[int]:
    with connection_scope() as conn:
        return _add_participants(conn, user_id, event_id, participant_ids)


def list_participant_groups(user_id: int, event_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        event = _require_organizer(conn, user_id, event_id)
        eligible = """
            u.approval_status='approved' AND u.deleted_at IS NULL
            AND u.id<>? AND NOT EXISTS (
                SELECT 1 FROM event_participants p
                WHERE p.event_id=? AND p.user_id=u.id
            )
        """
        total = int(
            conn.execute(
                f"SELECT COUNT(*) FROM users u WHERE {eligible}",
                (event["organizer_id"], event_id),
            ).fetchone()[0]
        )
        groups = [{"role_id": None, "name": "Tout le monde", "count": total}]
        rows = conn.execute(
            f"""
            SELECT r.id AS role_id,r.name,COUNT(u.id) AS count
            FROM roles r
            JOIN users u ON u.role_id=r.id
            WHERE {eligible}
            GROUP BY r.id,r.name
            ORDER BY r.name
            """,
            (event["organizer_id"], event_id),
        ).fetchall()
        groups.extend(
            {"role_id": int(row["role_id"]), "name": str(row["name"]), "count": int(row["count"])}
            for row in rows
        )
        return groups


def add_participant_group(
    user_id: int,
    event_id: int,
    role_id: int | None,
    *,
    confirmed: bool = False,
) -> list[int]:
    if not confirmed:
        raise ValueError("Confirm the group addition before adding participants.")
    with connection_scope() as conn:
        _require_organizer(conn, user_id, event_id)
        if role_id is None:
            rows = conn.execute(
                """
                SELECT id FROM users
                WHERE approval_status='approved' AND deleted_at IS NULL
                ORDER BY id
                """
            ).fetchall()
        else:
            if conn.execute("SELECT 1 FROM roles WHERE id=?", (role_id,)).fetchone() is None:
                raise ValueError("Role not found.")
            rows = conn.execute(
                """
                SELECT id FROM users
                WHERE role_id=? AND approval_status='approved' AND deleted_at IS NULL
                ORDER BY id
                """,
                (role_id,),
            ).fetchall()
        return _add_participants(
            conn,
            user_id,
            event_id,
            [int(row["id"]) for row in rows],
        )


def remove_participant(user_id: int, event_id: int, participant_id: int) -> None:
    with connection_scope() as conn:
        event = _require_organizer(conn, user_id, event_id)
        if participant_id == int(event["organizer_id"]):
            raise ValueError("The event organizer cannot be removed.")
        cursor = conn.execute(
            "DELETE FROM event_participants WHERE event_id=? AND user_id=?",
            (event_id, participant_id),
        )
        if cursor.rowcount != 1:
            raise ValueError("Participant not found.")
        conn.execute(
            "DELETE FROM reminders WHERE event_id=? AND user_id=? AND kind='personal'",
            (event_id, participant_id),
        )


def list_reminders(user_id: int, event_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        event = _require_event_access(conn, user_id, event_id)
        rows = conn.execute(
            """
            SELECT id,event_id,user_id,offset_minutes,kind
            FROM reminders
            WHERE event_id=? AND (kind='global' OR user_id=?)
            ORDER BY CASE kind WHEN 'global' THEN 0 ELSE 1 END,offset_minutes
            """,
            (event_id, user_id),
        ).fetchall()
        reminders = []
        for row in rows:
            offset = int(row["offset_minutes"])
            if row["kind"] == "global":
                label = "Une heure avant"
            elif offset == 1440:
                local_start = to_system_time(parse_datetime(str(event["starts_at"])))
                label = f"La veille à {local_start:%H:%M}"
            elif offset % 60 == 0:
                label = f"{offset // 60} heure(s) avant"
            else:
                label = f"{offset} minutes avant"
            reminders.append({**dict(row), "label": label})
        return reminders


def add_personal_reminder(
    user_id: int,
    event_id: int,
    offset_minutes: int,
    now: datetime | None = None,
) -> int:
    if offset_minutes <= 0:
        raise ValueError("Reminder offset must be positive.")
    with connection_scope() as conn:
        event = _require_event_access(conn, user_id, event_id)
        due_at = parse_datetime(str(event["starts_at"])) - timedelta(minutes=offset_minutes)
        instant = now or utc_now()
        if instant.tzinfo is None:
            instant = instant.replace(tzinfo=timezone.utc)
        if due_at <= instant.astimezone(timezone.utc):
            raise ValueError("The selected reminder time has already passed.")
        existing = conn.execute(
            """
            SELECT id FROM reminders
            WHERE event_id=? AND user_id=? AND offset_minutes=? AND kind='personal'
            """,
            (event_id, user_id, offset_minutes),
        ).fetchone()
        if existing:
            raise ValueError("This personal reminder already exists.")
        cursor = conn.execute(
            """
            INSERT INTO reminders(event_id,user_id,offset_minutes,kind)
            VALUES (?,?,?,'personal')
            """,
            (event_id, user_id, offset_minutes),
        )
        if cursor.lastrowid is None:
            raise RuntimeError("SQLite did not return a reminder id.")
        return int(cursor.lastrowid)


def delete_personal_reminder(user_id: int, event_id: int, reminder_id: int) -> None:
    with connection_scope() as conn:
        _require_event_access(conn, user_id, event_id)
        cursor = conn.execute(
            """
            DELETE FROM reminders
            WHERE id=? AND event_id=? AND user_id=? AND kind='personal'
            """,
            (reminder_id, event_id, user_id),
        )
        if cursor.rowcount != 1:
            raise ValueError("Only your personal reminders can be removed.")
