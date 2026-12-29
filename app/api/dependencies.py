"""Dependencies and authentication utilities for API routes."""

from fastapi import Depends, HTTPException, Request, Response
from fastapi import status
from typing import Optional
from datetime import datetime, timezone
import hashlib
import hmac

from app.config import get_settings
from app.db.connection import get_connection
from app.services.roles import require_login

settings = get_settings()


def _create_session_token_internal(user_id: int) -> str:
    """Create a secure session token for a user (internal implementation)."""
    timestamp = datetime.now(timezone.utc).timestamp()
    data = f"{user_id}:{timestamp}"
    signature = hmac.new(
        settings.secret_key.encode(),
        data.encode(),
        hashlib.sha256
    ).hexdigest()
    return f"{data}:{signature}"


# Re-export for backward compatibility
create_session_token = _create_session_token_internal


def verify_session_token(token: str) -> Optional[int]:
    """Verify a session token and return the user_id if valid."""
    try:
        parts = token.split(":")
        if len(parts) != 3:
            return None
        user_id_str, timestamp_str, signature = parts
        user_id = int(user_id_str)
        timestamp = float(timestamp_str)
        
        # Check if session is not too old (e.g., 24 hours)
        if datetime.now(timezone.utc).timestamp() - timestamp > 86400:
            return None
            
        # Verify signature
        data = f"{user_id}:{timestamp}"
        expected_sig = hmac.new(
            settings.secret_key.encode(),
            data.encode(),
            hashlib.sha256
        ).hexdigest()
        
        if not hmac.compare_digest(signature, expected_sig):
            return None

        # Changing a password invalidates sessions issued before that change.
        conn = get_connection()
        try:
            account = conn.execute(
                "SELECT password_changed_at,deleted_at FROM users WHERE id=?",
                (user_id,),
            ).fetchone()
        finally:
            conn.close()
        if account is None or account["deleted_at"] is not None:
            return None
        if account["password_changed_at"]:
            changed_at = datetime.fromisoformat(
                str(account["password_changed_at"]).replace("Z", "+00:00")
            ).timestamp()
            if changed_at > timestamp:
                return None
            
        return user_id
    except (ValueError, TypeError):
        return None


async def get_authenticated_user(request: Request) -> int:
    """Get the user identity from a valid session, including limited sessions."""
    user_id = getattr(request.state, "user_id", None)
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Non authentifié",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user_id


async def get_current_user(request: Request) -> int:
    """Get the current active user from session cookie.

    Raises:
        HTTPException: 401 if not authenticated, or 403 if the account is inactive.
    """
    user_id = await get_authenticated_user(request)
    try:
        require_login(user_id)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    return user_id


async def get_optional_user(request: Request) -> Optional[int]:
    """Get the current user if authenticated, None otherwise."""
    return getattr(request.state, "user_id", None)


def set_session_cookie(response: Response, user_id: int) -> None:
    """Set the HttpOnly session cookie."""
    token = create_session_token(user_id)
    response.set_cookie(
        key="session",
        value=token,
        httponly=True,
        secure=settings.env == "prod",  # Secure in production
        samesite="lax",
        max_age=86400,  # 24 hours
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    """Clear the session cookie."""
    response.delete_cookie(key="session", path="/", httponly=True, secure=settings.env == "prod")
