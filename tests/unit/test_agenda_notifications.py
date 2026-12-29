import sqlite3
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user
from app.api.main import app
from app.services import agenda, notifications, roles

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def agenda_db(tmp_path, monkeypatch):
    database = tmp_path / "ai-entreprise.sqlite3"

    def connect():
        conn = sqlite3.connect(database)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    conn = connect()
    conn.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
    staff_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Équipe',0,0,0)"
    ).lastrowid
    manager_role = conn.execute(
        "INSERT INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES ('Organisateur',0,0,1)"
    ).lastrowid
    manager_id = conn.execute(
        """
        INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
        VALUES ('Organisateur','organisateur@example.test','hash','approved',?)
        """,
        (manager_role,),
    ).lastrowid
    participant_ids = []
    for name in ("Awa", "Benoit"):
        participant_ids.append(
            conn.execute(
                """
                INSERT INTO users(full_name,email,password_hash,approval_status,role_id)
                VALUES (?,?, 'hash','approved',?)
                """,
                (name, f"{name.lower()}@example.test", staff_role),
            ).lastrowid
        )
    pending_id = conn.execute(
        """
        INSERT INTO users(full_name,email,password_hash,approval_status)
        VALUES ('Edouard','edouard@example.test','hash','pending')
        """
    ).lastrowid
    conn.commit()
    conn.close()
    monkeypatch.setattr(roles, "get_connection", connect)
    return {
        "connect": connect,
        "manager": int(manager_id),
        "participants": [int(item) for item in participant_ids],
        "pending": int(pending_id),
        "staff_role": int(staff_role),
    }


def _create_event(agenda_db, participant_ids=()):
    return agenda.create_event(
        agenda_db["manager"],
        "Point hebdomadaire",
        "Ordre du jour et décisions.",
        notifications.utc_now() + timedelta(hours=3),
        "Salle A",
        participant_ids,
    )


def test_calendar_permission_and_approved_participant_search(agenda_db):
    first, second = agenda_db["participants"]
    event = _create_event(agenda_db, [first])

    with pytest.raises(PermissionError):
        agenda.create_event(
            first,
            "Événement interdit",
            "Description",
            notifications.utc_now() + timedelta(hours=1),
        )

    results = agenda.search_participants(
        agenda_db["manager"],
        event["id"],
        "e",
    )
    assert [person["id"] for person in results] == [second]
    assert agenda_db["pending"] not in [person["id"] for person in results]


def test_event_creation_requires_at_least_one_participant(agenda_db):
    with pytest.raises(ValueError, match="au moins un participant"):
        agenda.create_event(
            agenda_db["manager"],
            "Point hebdomadaire",
            "Ordre du jour et décisions.",
            notifications.utc_now() + timedelta(hours=3),
        )

    conn = agenda_db["connect"]()
    assert conn.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0
    conn.close()


def test_notifications_without_explicit_target_get_a_destination(agenda_db):
    expected_targets = {
        "invitation": "/agenda",
        "reminder": "/agenda",
        "expiry": "/profil",
        "registration": "/admin/inscriptions",
        "reactivation": "/admin/reactivations",
        "indexing": "/admin/base-connaissance",
    }
    conn = agenda_db["connect"]()
    try:
        user_id = agenda_db["participants"][0]
        for notification_type, target in expected_targets.items():
            notifications.create_notification(
                user_id,
                notification_type,
                "Notification de test",
                conn=conn,
            )
        stored_targets = conn.execute(
            "SELECT type,target FROM notifications ORDER BY id"
        ).fetchall()
    finally:
        conn.close()

    assert {row["type"]: row["target"] for row in stored_targets} == expected_targets


def test_event_creation_adds_all_approved_members_of_selected_roles(agenda_db):
    event = agenda.create_event(
        agenda_db["manager"],
        "Point hebdomadaire",
        "Ordre du jour et décisions.",
        notifications.utc_now() + timedelta(hours=3),
        participant_role_ids=[agenda_db["staff_role"]],
    )

    assert {person["id"] for person in event["participants"][1:]} == set(
        agenda_db["participants"]
    )
    assert all(
        notifications.unread_count(participant_id) == 1
        for participant_id in agenda_db["participants"]
    )


def test_event_notification_exposes_event_start_for_repeated_toasts(agenda_db):
    first = agenda_db["participants"][0]
    event = _create_event(agenda_db, [first])

    invitation = next(
        note
        for note in notifications.list_notifications(first)
        if note["type"] == "invitation"
    )

    assert invitation["target"] == f"/agenda/{event['id']}"
    assert invitation["event_starts_at"] == event["starts_at"]


def test_creation_participant_options_are_limited_to_approved_users_and_managers(
    agenda_db,
):
    groups = agenda.list_creation_participant_groups(agenda_db["manager"])
    assert groups == [
        {
            "role_id": agenda_db["staff_role"],
            "name": "Équipe",
            "count": len(agenda_db["participants"]),
        }
    ]
    assert [
        item["id"]
        for item in agenda.search_creation_participants(agenda_db["manager"], "Awa")
    ] == [agenda_db["participants"][0]]
    assert agenda.search_creation_participants(agenda_db["manager"], "Edouard") == []

    with pytest.raises(PermissionError):
        agenda.list_creation_participant_groups(agenda_db["participants"][0])


def test_event_creation_api_requires_and_adds_participants(agenda_db):
    app.dependency_overrides[get_current_user] = lambda: agenda_db["manager"]
    client = TestClient(app)
    event_input = {
        "title": "Point hebdomadaire",
        "description": "Ordre du jour et décisions.",
        "starts_at": (notifications.utc_now() + timedelta(hours=3)).isoformat(),
        "location": "Salle A",
    }

    try:
        groups_response = client.get("/api/v1/events/participant-groups")
        search_response = client.get(
            "/api/v1/events/participants/search",
            params={"query": "Awa"},
        )
        rejected = client.post("/api/v1/events", json=event_input)
        created = client.post(
            "/api/v1/events",
            json={**event_input, "participant_role_ids": [agenda_db["staff_role"]]},
        )
    finally:
        app.dependency_overrides.pop(get_current_user, None)

    assert groups_response.status_code == 200
    assert groups_response.json()["groups"][0]["role_id"] == agenda_db["staff_role"]
    assert search_response.status_code == 200
    assert [item["full_name"] for item in search_response.json()["participants"]] == ["Awa"]
    assert rejected.status_code == 400
    assert "participant" in rejected.json()["detail"].lower()
    assert created.status_code == 201
    assert created.json()["participant_count"] == 3


def test_participants_cannot_remove_people_and_global_reminder_is_immutable(agenda_db):
    first, second = agenda_db["participants"]
    event = _create_event(agenda_db, [first, second])
    conn = agenda_db["connect"]()
    global_reminder_id = conn.execute(
        "SELECT id FROM reminders WHERE event_id=? AND kind='global'",
        (event["id"],),
    ).fetchone()["id"]
    conn.close()

    with pytest.raises(PermissionError):
        agenda.remove_participant(first, event["id"], second)
    with pytest.raises(ValueError, match="personal reminders"):
        agenda.delete_personal_reminder(
            first,
            event["id"],
            int(global_reminder_id),
        )
    conn = agenda_db["connect"]()
    participant_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(event_participants)")
    }
    conn.close()
    assert "response_status" not in participant_columns


def test_group_addition_requires_confirmation_and_ignores_existing_members(agenda_db):
    first, second = agenda_db["participants"]
    event = _create_event(agenda_db, [first])

    with pytest.raises(ValueError, match="Confirm"):
        agenda.add_participant_group(
            agenda_db["manager"],
            event["id"],
            agenda_db["staff_role"],
        )

    added = agenda.add_participant_group(
        agenda_db["manager"],
        event["id"],
        agenda_db["staff_role"],
        confirmed=True,
    )
    assert added == [second]
    assert agenda.add_participant_group(
        agenda_db["manager"],
        event["id"],
        agenda_db["staff_role"],
        confirmed=True,
    ) == []
    assert notifications.unread_count(second) == 1


def test_reminder_scheduler_delivers_global_and_personal_notifications_once(agenda_db):
    first, _ = agenda_db["participants"]
    starts_at = notifications.utc_now() + timedelta(hours=2)
    event = agenda.create_event(
        agenda_db["manager"],
        "Point hebdomadaire",
        "Ordre du jour et décisions.",
        starts_at,
        participant_ids=[first],
    )
    agenda.add_personal_reminder(first, event["id"], 15)

    global_due = starts_at - timedelta(hours=1)
    assert notifications.dispatch_due_reminders(global_due) == 2
    assert notifications.dispatch_due_reminders(global_due) == 0
    assert notifications.dispatch_due_reminders(starts_at - timedelta(minutes=15)) == 1
    assert notifications.dispatch_due_reminders(starts_at - timedelta(minutes=15)) == 0
    assert notifications.unread_count(agenda_db["manager"]) == 1
    assert notifications.unread_count(first) == 3


def test_expired_events_are_purged_after_seven_days_with_stale_notifications(agenda_db):
    now = notifications.utc_now()
    expired = _create_event(agenda_db, [agenda_db["participants"][0]])
    retained = _create_event(agenda_db, [agenda_db["participants"][1]])
    conn = agenda_db["connect"]()
    try:
        conn.execute(
            "UPDATE events SET starts_at=? WHERE id=?",
            (
                (now - timedelta(days=7)).isoformat().replace("+00:00", "Z"),
                expired["id"],
            ),
        )
        conn.execute(
            "UPDATE events SET starts_at=? WHERE id=?",
            (
                (now - timedelta(days=6, hours=23, minutes=59))
                .isoformat()
                .replace("+00:00", "Z"),
                retained["id"],
            ),
        )
        notifications.create_notification(
            agenda_db["participants"][0],
            "invitation",
            "Événement expiré",
            target=f"/agenda/{expired['id']}",
            conn=conn,
        )
        notifications.create_notification(
            agenda_db["participants"][0],
            "invitation",
            "Ancienne notification",
            target="/agenda/999999",
            conn=conn,
        )
        assert agenda.purge_expired_events(now=now, conn=conn) == 1
        assert (
            conn.execute(
                "SELECT 1 FROM events WHERE id=?", (expired["id"],)
            ).fetchone()
            is None
        )
        assert (
            conn.execute(
                "SELECT 1 FROM events WHERE id=?", (retained["id"],)
            ).fetchone()
            is not None
        )
        assert (
            conn.execute(
                "SELECT 1 FROM notifications WHERE target=?",
                (f"/agenda/{expired['id']}",),
            ).fetchone()
            is None
        )
        assert (
            conn.execute(
                "SELECT 1 FROM notifications WHERE target='/agenda/999999'"
            ).fetchone()
            is None
        )
    finally:
        conn.close()
