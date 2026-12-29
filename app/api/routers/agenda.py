"""Authenticated event, participant, and reminder API."""

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_user
from app.services.agenda import (
    add_participant_group,
    add_participants,
    add_personal_reminder,
    create_event,
    delete_event,
    delete_personal_reminder,
    get_event,
    list_events,
    list_creation_participant_groups,
    list_participant_groups,
    list_reminders,
    remove_participant,
    search_creation_participants,
    search_participants,
    update_event,
)

router = APIRouter()


class EventWrite(BaseModel):
    title: str = Field(..., min_length=1)
    description: str = Field(..., min_length=1)
    starts_at: datetime
    location: str = ""


class EventCreate(EventWrite):
    participant_ids: list[int] = Field(default_factory=list)
    participant_role_ids: list[int] = Field(default_factory=list)


class ParticipantWrite(BaseModel):
    user_ids: list[int] = Field(default_factory=list)


class GroupWrite(BaseModel):
    role_id: int | None = None
    confirmed: bool = False


class ReminderWrite(BaseModel):
    offset_minutes: int = Field(..., gt=0)


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, PermissionError):
        return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    if isinstance(exc, ValueError):
        if str(exc) == "Event not found.":
            return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
        return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    raise exc


def _event_response(user_id: int, event_id: int) -> dict[str, Any]:
    event = get_event(user_id, event_id)
    event["reminders"] = list_reminders(user_id, event_id)
    return event


@router.get("/events", tags=["agenda"])
def get_events(user_id: int = Depends(get_current_user)):
    try:
        return {"events": list_events(user_id)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.post("/events", status_code=status.HTTP_201_CREATED, tags=["agenda"])
def post_event(req: EventCreate, user_id: int = Depends(get_current_user)):
    try:
        event = create_event(
            user_id,
            req.title,
            req.description,
            req.starts_at,
            req.location,
            req.participant_ids,
            req.participant_role_ids,
        )
        event["reminders"] = list_reminders(user_id, int(event["id"]))
        return event
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.get("/events/participants/search", tags=["agenda"])
def search_creation_event_participants(
    query: str = Query(..., min_length=1),
    user_id: int = Depends(get_current_user),
):
    try:
        return {"participants": search_creation_participants(user_id, query)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.get("/events/participant-groups", tags=["agenda"])
def get_creation_event_participant_groups(user_id: int = Depends(get_current_user)):
    try:
        return {"groups": list_creation_participant_groups(user_id)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.get("/events/{event_id}", tags=["agenda"])
def get_event_detail(event_id: int, user_id: int = Depends(get_current_user)):
    try:
        return _event_response(user_id, event_id)
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.put("/events/{event_id}", tags=["agenda"])
def put_event(
    event_id: int,
    req: EventWrite,
    user_id: int = Depends(get_current_user),
):
    try:
        update_event(
            user_id,
            event_id,
            req.title,
            req.description,
            req.starts_at,
            req.location,
        )
        return _event_response(user_id, event_id)
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["agenda"])
def remove_event(event_id: int, user_id: int = Depends(get_current_user)):
    try:
        delete_event(user_id, event_id)
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.get("/events/{event_id}/participants/search", tags=["agenda"])
def search_event_participants(
    event_id: int,
    query: str = Query(..., min_length=1),
    user_id: int = Depends(get_current_user),
):
    try:
        return {"participants": search_participants(user_id, event_id, query)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.post("/events/{event_id}/participants", tags=["agenda"])
def post_event_participants(
    event_id: int,
    req: ParticipantWrite,
    user_id: int = Depends(get_current_user),
):
    try:
        added = add_participants(user_id, event_id, req.user_ids)
        return {"added_user_ids": added, "event": _event_response(user_id, event_id)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.delete(
    "/events/{event_id}/participants/{participant_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["agenda"],
)
def delete_event_participant(
    event_id: int,
    participant_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        remove_participant(user_id, event_id, participant_id)
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.get("/events/{event_id}/participant-groups", tags=["agenda"])
def get_event_participant_groups(
    event_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        return {"groups": list_participant_groups(user_id, event_id)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.post("/events/{event_id}/participant-groups", tags=["agenda"])
def post_event_participant_group(
    event_id: int,
    req: GroupWrite,
    user_id: int = Depends(get_current_user),
):
    try:
        added = add_participant_group(
            user_id,
            event_id,
            req.role_id,
            confirmed=req.confirmed,
        )
        return {"added_user_ids": added, "event": _event_response(user_id, event_id)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.post("/events/{event_id}/reminders", status_code=status.HTTP_201_CREATED, tags=["agenda"])
def post_personal_reminder(
    event_id: int,
    req: ReminderWrite,
    user_id: int = Depends(get_current_user),
):
    try:
        reminder_id = add_personal_reminder(user_id, event_id, req.offset_minutes)
        return {"reminder_id": reminder_id, "reminders": list_reminders(user_id, event_id)}
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc


@router.delete(
    "/events/{event_id}/reminders/{reminder_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["agenda"],
)
def delete_event_reminder(
    event_id: int,
    reminder_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        delete_personal_reminder(user_id, event_id, reminder_id)
    except (PermissionError, ValueError) as exc:
        raise _http_error(exc) from exc
