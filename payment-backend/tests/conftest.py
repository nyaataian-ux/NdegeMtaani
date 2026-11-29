import os
import sys
from pathlib import Path

# Set test environment BEFORE importing app modules
os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./test_payment_backend.db"
os.environ["SECRET_KEY"] = "test-secret-key-at-least-32-characters-long"
os.environ["MPESA_ENV"] = "sandbox"
os.environ["MPESA_CONSUMER_KEY"] = "test-consumer-key"
os.environ["MPESA_CONSUMER_SECRET"] = "test-consumer-secret"
os.environ["MPESA_SHORTCODE"] = "174379"
os.environ["MPESA_PASSKEY"] = "test-passkey"
os.environ["MPESA_CALLBACK_SECRET"] = ""
os.environ["MPESA_STK_CALLBACK_URL"] = "https://example.test/api/v1/callbacks/stk-result"
os.environ["MPESA_C2B_VALIDATION_URL"] = "https://example.test/api/v1/callbacks/paybill-validate"
os.environ["MPESA_C2B_CONFIRMATION_URL"] = "https://example.test/api/v1/callbacks/paybill-confirm"
os.environ["MPESA_B2C_INITIATOR_NAME"] = "testapi"
os.environ["MPESA_B2C_SECURITY_CREDENTIAL"] = "test-cred"
os.environ["MPESA_B2C_RESULT_URL"] = "https://example.test/api/v1/callbacks/disbursement-result"
os.environ["MPESA_B2C_TIMEOUT_URL"] = "https://example.test/api/v1/callbacks/disbursement-timeout"
os.environ["CASINO_WEBHOOK_SECRET"] = "test-casino-hmac-secret"
os.environ["CASINO_API_KEY"] = "test-casino-api-key"

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from typing import AsyncGenerator
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.security import create_access_token, hash_password
from app.db.models import AdminRole, AdminUser
from app.db.seed import seed_chart_of_accounts, seed_system_settings
from app.db.session import Base, build_engine, get_db
from app.main import app


@pytest_asyncio.fixture
async def db_session(tmp_path) -> AsyncGenerator[AsyncSession, None]:
    db_file = tmp_path / "finance_test.db"
    test_engine = build_engine(f"sqlite+aiosqlite:///{db_file}")
    session_maker = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False)

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with session_maker() as session:
        await seed_chart_of_accounts(session)
        await seed_system_settings(session)
        await session.commit()

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_maker() as s:
            try:
                yield s
                await s.commit()
            except Exception:
                await s.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db

    async with session_maker() as session:
        yield session

    app.dependency_overrides.clear()
    await test_engine.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


@pytest_asyncio.fixture
async def admin_tokens(db_session: AsyncSession) -> dict[str, str]:
    admins = {}
    specs = [
        ("super_admin", "super@test.local", AdminRole.SUPER_ADMIN),
        ("finance_admin", "finance@test.local", AdminRole.FINANCE_ADMIN),
        ("operator1", "op1@test.local", AdminRole.PAYMENT_OPERATOR),
        ("auditor1", "audit@test.local", AdminRole.AUDITOR),
    ]
    for username, email, role in specs:
        user = AdminUser(
            username=username,
            email=email,
            full_name=username.replace("_", " ").title(),
            hashed_password=hash_password("StrongPass123!"),
            role=role,
            is_active=True,
        )
        db_session.add(user)
        await db_session.flush()
        admins[role.value] = create_access_token(user.id, role.value)
    await db_session.commit()
    return admins
