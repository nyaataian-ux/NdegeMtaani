from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import admin, auth, payments, provider
from app.core.config import settings
from app.core.logging import configure_logging
from app.db.seed import seed_chart_of_accounts, seed_system_settings
from app.db.session import async_session_maker, close_db, init_db

configure_logging(settings.LOG_LEVEL)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting Financial & Payment Management Backend")
    await init_db()
    async with async_session_maker() as db:
        await seed_chart_of_accounts(db)
        await seed_system_settings(db)
        await db.commit()
    yield
    await close_db()
    logger.info("Financial & Payment Management Backend shutdown complete")


app = FastAPI(
    title="BetMtaani Financial & Payment Accounting Backend",
    description="Centralized M-Pesa Daraja (STK/C2B/B2C), Double-Entry GL, Wallet Ledger, White-Label Adapter & Reconciliation Engine",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(payments.router)
app.include_router(provider.router)
app.include_router(admin.router)


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "payment-backend",
        "environment": settings.APP_ENV,
        "mpesa_env": settings.MPESA_ENV,
    }


@app.get("/api/v1/system/daraja-status")
async def daraja_status():
    return {
        "stkConfigured": bool(
            settings.MPESA_CONSUMER_KEY
            and settings.MPESA_CONSUMER_SECRET
            and settings.MPESA_SHORTCODE
            and settings.MPESA_PASSKEY
        ),
        "b2cConfigured": bool(
            settings.MPESA_B2C_INITIATOR_NAME
            and settings.MPESA_B2C_SECURITY_CREDENTIAL
            and settings.effective_b2c_shortcode
        ),
        "callbackSecretConfigured": bool(settings.MPESA_CALLBACK_SECRET),
        "environment": settings.MPESA_ENV,
        "darajaBaseUrl": settings.daraja_base_url,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=settings.DEBUG)