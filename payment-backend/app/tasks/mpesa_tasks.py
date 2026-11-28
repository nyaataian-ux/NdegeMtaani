from celery import shared_task
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy import select
from datetime import datetime, timedelta
from decimal import Decimal
import logging

from app.core.config import settings
from app.db.models import (
    DepositRequest,
    StkPushTransaction,
    TransactionStatus,
)
from app.services.mpesa import MpesaService

logger = logging.getLogger(__name__)

# Create async engine for Celery tasks
engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
async_session_maker = async_sessionmaker(engine, expire_on_commit=False)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def query_pending_stk_push(self):
    """Query status of pending STK Push transactions."""
    import asyncio
    asyncio.run(_query_pending_stk_push())


async def _query_pending_stk_push():
    async with async_session_maker() as db:
        mpesa_service = MpesaService(db)

        # Find pending STK Push transactions older than 1 minute
        cutoff = datetime.utcnow() - timedelta(minutes=1)
        result = await db.execute(
            select(StkPushTransaction).where(
                StkPushTransaction.status == TransactionStatus.PENDING,
                StkPushTransaction.created_at < cutoff,
                StkPushTransaction.query_attempts < 5,
                StkPushTransaction.expires_at > datetime.utcnow(),
            )
        )
        pending_stk = result.scalars().all()

        for stk_txn in pending_stk:
            try:
                await mpesa_service.query_stk_status(stk_txn.id)
                logger.info(f"Queried STK Push {stk_txn.checkout_request_id}")
            except Exception as e:
                logger.error(f"Failed to query STK Push {stk_txn.id}: {e}")

        await mpesa_service.close()


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def expire_old_stk_push(self):
    """Expire old STK Push transactions."""
    import asyncio
    asyncio.run(_expire_old_stk_push())


async def _expire_old_stk_push():
    async with async_session_maker() as db:
        result = await db.execute(
            select(StkPushTransaction).where(
                StkPushTransaction.status == TransactionStatus.PENDING,
                StkPushTransaction.expires_at <= datetime.utcnow(),
            )
        )
        expired_stk = result.scalars().all()

        for stk_txn in expired_stk:
            stk_txn.status = TransactionStatus.EXPIRED
            stk_txn.result_desc = "STK Push expired"

            deposit = await db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit:
                deposit.status = TransactionStatus.EXPIRED
                deposit.failed_reason = "STK Push expired"

        await db.commit()
        logger.info(f"Expired {len(expired_stk)} STK Push transactions")