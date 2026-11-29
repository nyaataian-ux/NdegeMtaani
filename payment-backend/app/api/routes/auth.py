from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_admin, rate_limit
from app.core.config import settings
from app.core.security import (
    create_access_token,
    generate_mfa_secret,
    get_mfa_provisioning_uri,
    verify_password,
    verify_totp_code,
)
from app.core.timezone import utc_now
from app.db.models import AdminUser, AuditLog
from app.db.session import get_db

router = APIRouter(prefix="/api/v1/auth", tags=["auth"], dependencies=[Depends(rate_limit)])


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=100)
    password: str = Field(..., min_length=1, max_length=200)
    mfa_code: Optional[str] = Field(None, max_length=10)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    admin_id: str
    username: str
    full_name: str
    role: str
    mfa_enabled: bool


class MfaVerifyRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=8)


@router.post("/login", response_model=LoginResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    admin = (
        await db.execute(select(AdminUser).where(AdminUser.username == payload.username.strip()))
    ).scalar_one_or_none()

    client_ip = request.client.host if request.client else None
    now = utc_now()

    if not admin or not admin.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    if admin.locked_until and admin.locked_until > now:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account locked due to failed logins")

    if not verify_password(payload.password, admin.hashed_password):
        admin.failed_login_attempts += 1
        if admin.failed_login_attempts >= settings.ADMIN_LOCKOUT_THRESHOLD:
            admin.locked_until = now + timedelta(minutes=settings.ADMIN_LOCKOUT_MINUTES)
        db.add(
            AuditLog(
                admin_user_id=admin.id,
                action="ADMIN_LOGIN_FAILED",
                resource_type="ADMIN_USER",
                resource_id=admin.id,
                ip_address=client_ip,
                success=False,
                error_message="Invalid password",
            )
        )
        await db.flush()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    if admin.mfa_enabled:
        if not payload.mfa_code or not admin.mfa_secret or not verify_totp_code(admin.mfa_secret, payload.mfa_code):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Valid TOTP MFA code required")

    admin.failed_login_attempts = 0
    admin.locked_until = None
    admin.last_login_at = now
    db.add(
        AuditLog(
            admin_user_id=admin.id,
            action="ADMIN_LOGIN_SUCCESS",
            resource_type="ADMIN_USER",
            resource_id=admin.id,
            ip_address=client_ip,
            success=True,
        )
    )
    await db.flush()

    token = create_access_token(subject=admin.id, role=admin.role.value)
    return LoginResponse(
        access_token=token,
        admin_id=str(admin.id),
        username=admin.username,
        full_name=admin.full_name,
        role=admin.role.value,
        mfa_enabled=admin.mfa_enabled,
    )


@router.get("/me")
async def get_me(admin: AdminUser = Depends(get_current_admin)):
    return {
        "id": str(admin.id),
        "username": admin.username,
        "email": admin.email,
        "full_name": admin.full_name,
        "role": admin.role.value,
        "mfa_enabled": admin.mfa_enabled,
        "last_login_at": admin.last_login_at,
    }


@router.post("/mfa/setup")
async def setup_mfa(
    admin: AdminUser = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    secret = generate_mfa_secret()
    admin.mfa_secret = secret
    admin.mfa_enabled = False
    await db.flush()
    return {
        "secret": secret,
        "provisioning_uri": get_mfa_provisioning_uri(admin.username, secret),
    }


@router.post("/mfa/enable")
async def enable_mfa(
    payload: MfaVerifyRequest,
    admin: AdminUser = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    if not admin.mfa_secret:
        raise HTTPException(status_code=400, detail="Run MFA setup first")
    if not verify_totp_code(admin.mfa_secret, payload.code):
        raise HTTPException(status_code=400, detail="Invalid TOTP verification code")
    admin.mfa_enabled = True
    db.add(
        AuditLog(
            admin_user_id=admin.id,
            action="ENABLE_MFA",
            resource_type="ADMIN_USER",
            resource_id=admin.id,
            success=True,
        )
    )
    await db.flush()
    return {"mfa_enabled": True}
