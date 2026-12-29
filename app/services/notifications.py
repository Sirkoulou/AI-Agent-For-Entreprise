"""User notifications and scheduled event reminders."""
from __future__ import annotations

import logging
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from app.services.roles import connection_scope, parse_datetime, require_login, utc_now
from app.services.time import to_system_time

NotificationType = Literal[
    "invitation",
    "reminder",
    "expiry",
    "registration",
    "reactivation",
    "indexing",
]
_NOTIFICATION_TYPES = {
    "invitation",
    "reminder",
    "expiry",
    "registration",
    "reactivation",
    "indexing",
}
_DEFAULT_TARGETS = {
    "invitation": "/agenda",
    "reminder": "/agenda",
    "expiry": "/profil",
    "registration": "/admin/inscriptions",
    "reactivation": "/admin/reactivations",
    "indexing": "/admin/base-connaissance",
}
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

logger = logging.getLogger(__name__)
_scheduler_lock = threading.Lock()
_scheduler_started = False


class NotificationError(ValueError):
    """Raised when a notification is missing or invalid."""


def _insert_notification(
    conn: sqlite3.Connection,
    user_id: int,
    notification_type: str,
    title: str,
    body: str | None,
    target: str | None,
) -> int:
    if notification_type not in _NOTIFICATION_TYPES:
        raise ValueError("Unsupported notification type.")
    if not title.strip():
        raise ValueError("Notification title cannot be empty.")
    if target is None:
        target = _DEFAULT_TARGETS[notification_type]
    recipient = conn.execute("SELECT id FROM users WHERE id=?", (user_id,)).fetchone()
    if recipient is None:
        raise ValueError("Notification recipient not found.")
    if notification_type == "reminder":
        existing = conn.execute(
            "SELECT id FROM notifications WHERE user_id=? AND type='reminder' AND target=?",
            (user_id, target),
        ).fetchone()
        if existing is not None:
            return int(existing["id"])
    cursor = conn.execute(
        """
        INSERT INTO notifications(user_id,type,title,body,target)
        VALUES (?,?,?,?,?)
        """,
        (user_id, notification_type, title.strip(), body, target),
    )
    if cursor.lastrowid is None:
        raise RuntimeError("SQLite did not return a notification id.")
    return int(cursor.lastrowid)


def create_notification(
    user_id: int,
    notification_type: NotificationType,
    title: str,
    body: str | None = None,
    target: str | None = None,
    *,
    conn: sqlite3.Connection | None = None,
) -> int:
    if conn is not None:
        return _insert_notification(conn, user_id, notification_type, title, body, target)
    with connection_scope() as db:
        return _insert_notification(db, user_id, notification_type, title, body, target)


def notify_administrators(
    notification_type: Literal["registration", "reactivation", "indexing"],
    title: str,
    body: str | None = None,
    target: str | None = None,
    *,
    conn: sqlite3.Connection | None = None,
) -> int:
    def insert_for_admins(db: sqlite3.Connection) -> int:
        admins = db.execute(
            """
            SELECT u.id
            FROM users u JOIN roles r ON r.id=u.role_id
            WHERE r.is_admin=1 AND u.approval_status='approved'
              AND u.deleted_at IS NULL
            """
        ).fetchall()
        return sum(
            _insert_notification(
                db,
                int(admin["id"]),
                notification_type,
                title,
                body,
                target,
            )
            > 0
            for admin in admins
        )

    if conn is not None:
        return insert_for_admins(conn)
    with connection_scope() as db:
        return insert_for_admins(db)


def list_notifications(
    user_id: int,
    *,
    unread_only: bool = False,
    limit: int = 50,
) -> list[dict[str, Any]]:
    if not 1 <= limit <= 200:
        raise ValueError("Notification limit must be between 1 and 200.")
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        rows = conn.execute(
            """
            SELECT n.id,n.user_id,n.type,n.title,n.body,n.target,n.is_read,n.created_at,
                   e.starts_at AS event_starts_at
            FROM notifications n
            LEFT JOIN events e
              ON n.target='/agenda/' || e.id
              OR n.target LIKE '/agenda/' || e.id || '?%'
            WHERE n.user_id=? AND (?=0 OR n.is_read=0)
            ORDER BY n.created_at DESC,n.id DESC
            LIMIT ?
            """,
            (user_id, int(unread_only), limit),
        ).fetchall()
        return [dict(row) for row in rows]


def unread_count(user_id: int) -> int:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        return int(
            conn.execute(
                "SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0",
                (user_id,),
            ).fetchone()[0]
        )


def mark_notification_read(user_id: int, notification_id: int) -> None:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        cursor = conn.execute(
            "UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?",
            (notification_id, user_id),
        )
        if cursor.rowcount != 1:
            raise NotificationError("Notification not found.")


def mark_all_notifications_read(user_id: int) -> int:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        cursor = conn.execute(
            "UPDATE notifications SET is_read=1 WHERE user_id=? AND is_read=0",
            (user_id,),
        )
        return cursor.rowcount


def delete_notification(user_id: int, notification_id: int) -> None:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        cursor = conn.execute(
            "DELETE FROM notifications WHERE id=? AND user_id=?",
            (notification_id, user_id),
        )
        if cursor.rowcount != 1:
            raise NotificationError("Notification not found.")


def _format_event_datetime(value: str) -> str:
    instant = to_system_time(parse_datetime(value))
    return (
        f"{_WEEKDAYS[instant.weekday()]} {instant.day} "
        f"{_MONTHS[instant.month - 1]} à {instant:%H:%M}"
    )


def _reminder_copy(
    event_title: str,
    starts_at: str,
    kind: str,
    offset_minutes: int,
) -> tuple[str, str]:
    instant = to_system_time(parse_datetime(starts_at))
    if kind == "global":
        return (
            f"Rappel : {event_title}",
            f"Commence dans 1 heure, {_format_event_datetime(starts_at)}. Rappel global.",
        )
    if offset_minutes == 1440:
        return (
            f"Rappel personnel : {event_title}",
            f"Demain à {instant:%H:%M}. Rappel que vous avez ajouté "
            f"(la veille à {instant:%H:%M}).",
        )
    return (
        f"Rappel personnel : {event_title}",
        f"Commence dans {offset_minutes} minutes, {_format_event_datetime(starts_at)}. "
        "Rappel que vous avez ajouté.",
    )


def dispatch_due_reminders(
    now: datetime | None = None,
    *,
    interval_seconds: int = 60,
    conn: sqlite3.Connection | None = None,
) -> int:
    if interval_seconds <= 0:
        raise ValueError("Reminder interval must be positive.")
    instant = now or utc_now()
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    instant = instant.astimezone(timezone.utc)
    interval = timedelta(seconds=interval_seconds)

    with connection_scope(conn) as db:
        reminders = db.execute(
            """
            SELECT r.id,r.event_id,r.user_id,r.offset_minutes,r.kind,
                   e.organizer_id,e.title,e.starts_at
            FROM reminders r JOIN events e ON e.id=r.event_id
            WHERE e.starts_at>?
            ORDER BY e.starts_at,r.id
            """,
            (instant.isoformat(timespec="seconds").replace("+00:00", "Z"),),
        ).fetchall()
        created = 0
        for reminder in reminders:
            starts_at = parse_datetime(reminder["starts_at"])
            due_at = starts_at - timedelta(minutes=int(reminder["offset_minutes"]))
            if not instant - interval < due_at <= instant:
                continue
            if reminder["kind"] == "global":
                recipients = db.execute(
                    """
                    SELECT user_id FROM event_participants WHERE event_id=?
                    UNION SELECT organizer_id FROM events WHERE id=?
                    """,
                    (reminder["event_id"], reminder["event_id"]),
                ).fetchall()
                recipient_ids = [int(row["user_id"]) for row in recipients]
            else:
                recipient_id = reminder["user_id"]
                if recipient_id is None:
                    continue
                member = db.execute(
                    """
                    SELECT 1 FROM events e
                    WHERE e.id=? AND (
                        e.organizer_id=? OR EXISTS (
                            SELECT 1 FROM event_participants p
                            WHERE p.event_id=e.id AND p.user_id=?
                        )
                    )
                    """,
                    (reminder["event_id"], recipient_id, recipient_id),
                ).fetchone()
                if member is None:
                    continue
                recipient_ids = [int(recipient_id)]

            title, body = _reminder_copy(
                str(reminder["title"]),
                str(reminder["starts_at"]),
                str(reminder["kind"]),
                int(reminder["offset_minutes"]),
            )
            target = (
                f"/agenda/{int(reminder['event_id'])}"
                f"?reminder_id={int(reminder['id'])}"
            )
            for recipient_id in recipient_ids:
                approved = db.execute(
                    """
                    SELECT 1 FROM users
                    WHERE id=? AND approval_status='approved' AND deleted_at IS NULL
                    """,
                    (recipient_id,),
                ).fetchone()
                if approved is None:
                    continue
                existing = db.execute(
                    """
                    SELECT 1 FROM notifications
                    WHERE user_id=? AND type='reminder' AND target=?
                    """,
                    (recipient_id, target),
                ).fetchone()
                if existing is None:
                    _insert_notification(
                        db,
                        recipient_id,
                        "reminder",
                        title,
                        body,
                        target,
                    )
                    created += 1
        return created


def start_reminder_scheduler(interval_seconds: int = 60) -> None:
    global _scheduler_started
    if interval_seconds <= 0:
        raise ValueError("Reminder interval must be positive.")
    with _scheduler_lock:
        if _scheduler_started:
            return
        _scheduler_started = True
    worker = threading.Thread(
        target=_scheduler_loop,
        args=(interval_seconds,),
        name="ai-entreprise-reminder-scheduler",
        daemon=True,
    )
    worker.start()


def _scheduler_loop(interval_seconds: int) -> None:
    while True:
        try:
            dispatch_due_reminders(interval_seconds=interval_seconds)
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Scheduled reminder dispatch failed.")
        time.sleep(interval_seconds)


# --- Nettoyage des notifications de plus de 30 jours ---

_cleanup_lock = threading.Lock()
_cleanup_started = False


def cleanup_old_notifications(
    days: int = 30,
    *,
    conn: sqlite3.Connection | None = None,
) -> int:
    """Delete notifications older than the specified number of days."""
    if days <= 0:
        raise ValueError("Days must be positive.")
    cutoff = (utc_now() - timedelta(days=days)).isoformat(timespec="seconds").replace("+00:00", "Z")
    with connection_scope(conn) as db:
        cursor = db.execute(
            "DELETE FROM notifications WHERE created_at < ?",
            (cutoff,),
        )
        return cursor.rowcount


def start_notification_cleanup_scheduler(interval_seconds: int = 86400) -> None:
    """Start a background thread that periodically deletes notifications older than 30 days.
    
    Default interval: 86400 seconds (24 hours).
    """
    global _cleanup_started
    if interval_seconds <= 0:
        raise ValueError("Cleanup interval must be positive.")
    with _cleanup_lock:
        if _cleanup_started:
            return
        _cleanup_started = True
    worker = threading.Thread(
        target=_cleanup_loop,
        args=(interval_seconds,),
        name="ai-entreprise-notification-cleanup",
        daemon=True,
    )
    worker.start()


def _cleanup_loop(interval_seconds: int) -> None:
    while True:
        try:
            cleanup_old_notifications(days=30)
        except (sqlite3.Error, RuntimeError, ValueError):
            logger.exception("Scheduled notification cleanup failed.")
        time.sleep(interval_seconds)
