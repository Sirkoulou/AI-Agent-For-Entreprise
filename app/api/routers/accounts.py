"""API routes for account management (register, approve, login, password ops)."""

from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from pydantic import BaseModel, EmailStr, Field, validator

from app.api.dependencies import (
    get_current_user,
    get_authenticated_user,
    get_optional_user,
    set_session_cookie,
    clear_session_cookie,
)
from app.services.accounts import (
    register_account,
    approve_registration,
    refuse_registration,
    authenticate,
    acknowledge_recovery_codes,
    change_password,
    get_recovery_codes,
    reset_password_with_recovery_code,
    request_reactivation,
    AccountError,
    LoginResult,
    LoginState,
)

router = APIRouter()

class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=1)
    email: EmailStr
    password: str
    confirmation: str | None = None

    @validator("confirmation")
    def confirm_match(cls, v, values):
        if v is not None and "password" in values and v != values["password"]:
            raise ValueError("confirmation does not match password")
        return v

class RegisterResponse(BaseModel):
    user_id: int

@router.post("/accounts/register", response_model=RegisterResponse, tags=["accounts"])
def register(req: RegisterRequest):
    try:
        user_id = register_account(req.full_name, req.email, req.password)
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return RegisterResponse(user_id=user_id)

class ApproveRequest(BaseModel):
    user_id: int

@router.post("/accounts/approve", tags=["accounts"])
def approve(req: ApproveRequest, user_id: int = Depends(get_current_user)):
    try:
        approve_registration(user_id, req.user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "approved"}

class RefuseRequest(BaseModel):
    user_id: int

@router.post("/accounts/refuse", tags=["accounts"])
def refuse(req: RefuseRequest, user_id: int = Depends(get_current_user)):
    try:
        refuse_registration(user_id, req.user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "refused"}

class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8)

class LoginResponse(BaseModel):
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

@router.post("/accounts/login", response_model=LoginResponse, tags=["accounts"])
def login(req: LoginRequest, response: Response):
    result: LoginResult = authenticate(req.email, req.password)
    
    # A deactivated user needs a limited session to submit a reactivation request.
    if result.state in {LoginState.OK, LoginState.DEACTIVATED} and result.user_id is not None:
        set_session_cookie(response, result.user_id)
    
    return LoginResponse(**asdict(result))

@router.post("/accounts/logout", tags=["accounts"])
def logout(response: Response):
    clear_session_cookie(response)
    return {"status": "logged_out"}

@router.get("/accounts/me", tags=["accounts"])
def get_current_user_info(user_id: int = Depends(get_authenticated_user)):
    from app.services.accounts import get_account
    try:
        account = get_account(user_id)
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    return {
        "user_id": account["id"],
        "full_name": account["full_name"],
        "email": account["email"],
        "role_name": account["role_name"],
        "is_admin": account["is_admin"],
        "can_manage_calendar": bool(account["can_manage_calendar"]),
        "created_at": account["created_at"],
        "approved_at": account["approved_at"],
        "valid_until": account["valid_until"],
        "deactivated_at": account["deactivated_at"],
        "deleted_at": account["deleted_at"],
        "purge_at": account["purge_at"],
        "password_changed_at": account["password_changed_at"],
        "recovery_codes_acknowledged_at": account["recovery_codes_acknowledged_at"],
        "has_reactivation_request": bool(account["has_reactivation_request"]),
    }

class ReactivationRequestModel(BaseModel):
    message: str | None = Field(default=None, max_length=2000)


@router.post("/accounts/reactivation-request", tags=["accounts"])
def submit_reactivation_request(
    req: ReactivationRequestModel,
    user_id: int = Depends(get_authenticated_user),
):
    try:
        request_id = request_reactivation(user_id, req.message)
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"request_id": request_id}

class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=8)
    new_password: str = Field(..., min_length=8)
    confirmation: str

    @validator("confirmation")
    def confirm_match(cls, v, values):
        if "new_password" in values and v != values["new_password"]:
            raise ValueError("confirmation does not match new_password")
        return v

@router.post("/accounts/change-password", tags=["accounts"])
def change_pwd(req: ChangePasswordRequest, user_id: int = Depends(get_current_user)):
    try:
        change_password(
            user_id=user_id,
            current_password=req.current_password,
            new_password=req.new_password,
            confirmation=req.confirmation,
        )
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {"status": "password_changed"}

class ResetPasswordRequestModel(BaseModel):
    code: str = Field(..., min_length=8)
    new_password: str = Field(..., min_length=8)
    confirmation: str

    @validator("confirmation")
    def confirm_match(cls, v, values):
        if "new_password" in values and v != values["new_password"]:
            raise ValueError("confirmation does not match new_password")
        return v

@router.post("/accounts/reset-password", tags=["accounts"])
def reset_pwd(req: ResetPasswordRequestModel):
    try:
        reset_password_with_recovery_code(req.code, req.new_password, req.confirmation)
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {"status": "password_reset"}


@router.post("/accounts/recovery-codes/acknowledge", tags=["accounts"])
def acknowledge_codes(user_id: int = Depends(get_authenticated_user)):
    try:
        acknowledge_recovery_codes(user_id)
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "acknowledged"}


@router.get("/accounts/recovery-codes", tags=["accounts"])
def recovery_codes(user_id: int = Depends(get_authenticated_user)):
    try:
        return {"recovery_codes": get_recovery_codes(user_id)}
    except AccountError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
