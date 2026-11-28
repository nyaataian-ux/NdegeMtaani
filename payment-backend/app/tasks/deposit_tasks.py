from celery import shared_task
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy import select, func
from datetime import datetime, timedelta
from decimal import Decimal
import logging

from app.core.config import settings
from app.db.models import (
    DepositRequest,
    TransactionStatus,
)
from app.services.wallet import WalletService

logger = logging.getLogger(__name__)

engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
async_session_maker = async_sessionmaker(engine, expire_on_commit=False)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def check_stuck_deposits(self):
    """Check for deposits stuck in pending state."""
    import asyncio
    asyncio.run(_check_stuck_deposits())


async def _check_stuck_deposits():
    async with async_session_maker() as db:
        wallet_service = WalletService(db)

        # Find deposits pending for more than 10 minutes
        cutoff = datetime.utcnow() - timedelta(minutes=10)
        result = await db.execute(
            select(DepositRequest).where(
                DepositRequest.status == TransactionStatus.PENDING,
                DepositRequest.created_at < cutoff,
            )
        )
        stuck_deposits = result.scalars().all()

        for deposit in stuck_deposits:
            logger.warning(f"Deposit {deposit.id} stuck in pending for >10 minutes")
            # Could trigger manual review or notification

        await db.commit()