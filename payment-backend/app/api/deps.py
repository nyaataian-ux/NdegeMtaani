import time
from collections import defaultdict, deque
from typing import Callable, Deque, Dict
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AuthenticationError, AuthorizationError
from app.core.security import decode_token
from app.core.timezone import utc_now
from app.db.models import AdminRole, AdminUser
from app.db.session import get_db

bearer_scheme = HTTPBearer(auto_error=False)
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)


async def rate_limit(request: Request) -> None:
    if settings.APP_ENV == "test":
        return
    ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    window = settings.RATE_LIMIT_WINDOW_SECONDS
    bucket = _rate_buckets[ip]
    while bucket and bucket[0] < now - window:
        bucket.popleft()
    if len(bucket) >= settings.RATE_LIMIT_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
        )
    bucket.append(now)


async def get_current_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> AdminUser:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token",
        )
    try:
        payload = decode_token(credentials.credentials)
        admin_id = UUID(payload["sub"])
    except (AuthenticationError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc))

    admin = await db.get(AdminUser, admin_id)
    if not admin or not admin.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive or unknown admin account")
    if admin.locked_until and admin.locked_until > utc_now():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account temporarily locked")
    return admin


def require_roles(*allowed_roles: AdminRole) -> Callable:
    async def dependency(admin: AdminUser = Depends(get_current_admin)) -> AdminUser:
        if admin.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role {admin.role.value} is not permitted for this operation",
            )
        return admin

    return dependency


def get_daraja_client():
    from app.services.mpesa import MpesaDarajaClient

    return MpesaDarajaClient()

