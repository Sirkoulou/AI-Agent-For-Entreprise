"""FastAPI application for AI-Entreprise."""

from datetime import datetime, timezone

from fastapi import FastAPI, Request, Response, HTTPException
from fastapi.responses import JSONResponse

from app.api.routers import health, accounts, chat, notifications, reports, files, admin, agenda, documents
from app.api.dependencies import verify_session_token
from app.config import get_settings
from app.db.init import init_db
from app.services.notifications import start_reminder_scheduler, start_notification_cleanup_scheduler
from app.services.agenda import start_event_cleanup_scheduler
from app.services.accounts import start_account_maintenance_worker

# Initialize database on module load
init_db()

app = FastAPI(
    title="AI-Entreprise API",
    version="0.1.0",
    description="Internal AI assistant with RAG capabilities"
)

# Settings
settings = get_settings()

# Include routers
app.include_router(health.router, prefix="/api/v1")
app.include_router(accounts.router, prefix="/api/v1")
app.include_router(chat.router, prefix="/api/v1")
app.include_router(notifications.router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")
app.include_router(files.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
app.include_router(agenda.router, prefix="/api/v1")
app.include_router(documents.router, prefix="/api/v1")

# Start background schedulers
start_reminder_scheduler()
start_notification_cleanup_scheduler()
start_event_cleanup_scheduler()
start_account_maintenance_worker()


@app.middleware("http")
async def session_middleware(request: Request, call_next):
    """Session management middleware using secure HttpOnly cookies."""
    # Extract user_id from session cookie
    session_token = request.cookies.get("session")
    user_id = None
    if session_token:
        user_id = verify_session_token(session_token)
    
    # Attach user_id to request state for route access
    request.state.user_id = user_id
    
    response = await call_next(request)
    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Global exception handler - never expose internal errors."""
    return JSONResponse(
        status_code=500,
        content={"detail": "Erreur interne du serveur"}
    )


# CORS is disabled - we use server-side sessions with HttpOnly cookies
# Security is handled by checking session on each request


@app.get("/api/v1/health", include_in_schema=False)
def health_check():
    """Health check endpoint for Docker healthchecks."""
    return {"status": "healthy", "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}


# Session utilities for authentication - re-exported from dependencies for backward compatibility
from app.api.dependencies import (
    create_session_token,
    set_session_cookie,
    clear_session_cookie,
    get_current_user,
    get_optional_user,
)
