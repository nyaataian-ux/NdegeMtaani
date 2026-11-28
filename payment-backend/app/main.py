from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import logging

from app.core.config import settings
from app.db.session import init_db, close_db
from app.api.routes import payments, admin
from app.services.mpesa import MpesaService

logging.basicConfig(level=logging.INFO if not settings.DEBUG else logging.DEBUG)
logger = logging.getLogger(__name__)

# Global M-Pesa service instance for callbacks
mpesa_service_instance: MpesaService = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global mpesa_service_instance
    # Startup
    logger.info("Starting Payment Backend...")
    await init_db()
    logger.info("Database initialized")

    # Register C2B URLs
    from app.db.session import async_session_maker
    async with async_session_maker() as db:
        mpesa_service_instance = MpesaService(db)
        try:
            await mpesa_service_instance.register_c2b_urls()
            logger.info("C2B URLs registered")
        except Exception as e:
            logger.warning(f"Failed to register C2B URLs: {e}")

    yield

    # Shutdown
    logger.info("Shutting down Payment Backend...")
    if mpesa_service_instance:
        await mpesa_service_instance.close()
    await close_db()
    logger.info("Shutdown complete")


app = FastAPI(
    title="NdegeMtaani Payment Backend",
    description="Payment Management and Financial Accounting Backend for Kenyan Online Casino",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(payments.router)
app.include_router(admin.router)


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "payment-backend",
        "version": "1.0.0",
    }


@app.get("/api/mpesa/status")
async def mpesa_status():
    """Check M-Pesa Daraja configuration status."""
    return {
        "stkConfigured": bool(settings.MPESA_CONSUMER_KEY and settings.MPESA_CONSUMER_SECRET),
        "callbackSecretConfigured": bool(settings.MPESA_CALLBACK_SECRET),
        "shortcode": settings.MPESA_SHORTCODE,
        "environment": "sandbox" if "sandbox" in settings.MPESA_BASE_URL else "production",
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.DEBUG,
    )