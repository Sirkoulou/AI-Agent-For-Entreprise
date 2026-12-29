import asyncio

import pytest
from fastapi import HTTPException, Response
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.api import dependencies
from app.api.main import app
from app.api.routers import accounts
from app.api.routers.accounts import LoginRequest
from app.services.accounts import AccountError
from app.services.accounts import LoginResult, LoginState


def test_login_route_serializes_account_result_dataclass(monkeypatch):
    result = LoginResult(
        state=LoginState.PENDING,
        user_id=42,
        full_name="Test User",
        role_name=None,
    )
    monkeypatch.setattr(accounts, "authenticate", lambda email, password: result)

    response = Response()
    payload = accounts.login(
        LoginRequest(email="test@example.com", password="Password123"),
        response,
    )

    assert payload.state is LoginState.PENDING
    assert payload.user_id == 42
    assert payload.full_name == "Test User"
    assert "set-cookie" not in response.headers


def test_limited_session_is_rejected_by_regular_endpoints(monkeypatch):
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/notifications",
            "headers": [],
            "query_string": b"",
            "server": ("testserver", 80),
            "client": ("testclient", 50000),
            "scheme": "http",
            "state": {"user_id": 42},
        }
    )

    def reject_inactive_account(user_id):
        assert user_id == 42
        raise PermissionError("An active account is required.")

    monkeypatch.setattr(dependencies, "require_login", reject_inactive_account)

    assert asyncio.run(dependencies.get_authenticated_user(request)) == 42
    with pytest.raises(HTTPException) as error:
        asyncio.run(dependencies.get_current_user(request))
    assert error.value.status_code == 403


@pytest.mark.parametrize(
    ("handler", "service_name", "request_type"),
    [
        (accounts.approve, "approve_registration", accounts.ApproveRequest),
        (accounts.refuse, "refuse_registration", accounts.RefuseRequest),
    ],
)
def test_registration_decision_uses_authenticated_actor(
    monkeypatch,
    handler,
    service_name,
    request_type,
):
    calls = []
    monkeypatch.setattr(
        accounts,
        service_name,
        lambda actor_id, target_id: calls.append((actor_id, target_id)),
    )

    handler(request_type(user_id=99), user_id=42)

    assert calls == [(42, 99)]


def test_registration_password_without_digit_returns_clear_client_error(monkeypatch):
    def reject_password(full_name, email, password):
        raise AccountError("Le mot de passe doit contenir au moins un chiffre.")

    monkeypatch.setattr(accounts, "register_account", reject_password)

    response = TestClient(app).post(
        "/api/v1/accounts/register",
        json={
            "full_name": "Awa Mbarga",
            "email": "awa@example.com",
            "password": "password",
        },
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "Le mot de passe doit contenir au moins un chiffre."
