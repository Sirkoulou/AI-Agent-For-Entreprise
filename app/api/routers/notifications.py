'''API routes for notifications.'''

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.api.dependencies import get_current_user
from app.config import get_settings
from app.services.notifications import (
    unread_count,
    list_notifications,
    mark_notification_read,
    mark_all_notifications_read,
    delete_notification,
)

router = APIRouter()

class UnreadCountResponse(BaseModel):
    count: int

@router.get('/notifications/unread-count', response_model=UnreadCountResponse, tags=['notifications'])
def get_unread_count(user_id: int = Depends(get_current_user)):
    try:
        cnt = unread_count(user_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return UnreadCountResponse(count=cnt)

class Notification(BaseModel):
    id: int
    user_id: int
    type: str
    title: str
    body: str | None = None
    target: str | None = None
    is_read: bool
    created_at: str
    event_starts_at: str | None = None


class NotificationConfigResponse(BaseModel):
    toast_repeat_minutes: int

class ListNotificationsResponse(BaseModel):
    notifications: list[Notification]

@router.get('/notifications', response_model=ListNotificationsResponse, tags=['notifications'])
def list_user_notifications(unread_only: bool = False, limit: int = 50, user_id: int = Depends(get_current_user)):
    try:
        notes = list_notifications(user_id, unread_only=unread_only, limit=limit)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return ListNotificationsResponse(notifications=notes)


@router.get('/notifications/config', response_model=NotificationConfigResponse, tags=['notifications'])
def get_notification_config(user_id: int = Depends(get_current_user)):
    return NotificationConfigResponse(
        toast_repeat_minutes=get_settings().notification_toast_repeat_minutes,
    )


@router.patch('/notifications/{notification_id}/read', status_code=status.HTTP_204_NO_CONTENT, tags=['notifications'])
def mark_read(notification_id: int, user_id: int = Depends(get_current_user)):
    try:
        mark_notification_read(user_id, notification_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return

@router.patch('/notifications/read-all', status_code=status.HTTP_204_NO_CONTENT, tags=['notifications'])
def mark_all_read(user_id: int = Depends(get_current_user)):
    try:
        mark_all_notifications_read(user_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return


@router.delete('/notifications/{notification_id}', status_code=status.HTTP_204_NO_CONTENT, tags=['notifications'])
def delete_note(notification_id: int, user_id: int = Depends(get_current_user)):
    try:
        delete_notification(user_id, notification_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return
