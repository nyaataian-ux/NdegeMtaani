import asyncio
import logging
from datetime import timedelta

from celery import shared_task
from sqlalchemy import select

from app.core.timezone import utc_now
from app.db.models import DepositRequest, StkPushTransaction, TransactionStatus
from app.db.session import async_session_maker
from app.services.mpesa import MpesaService

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def query_pending_stk_push(self):
    asyncio.run(_query_pending_stk_push())


async def _query_pending_stk_push():
    async with async_session_maker() as db:
        mpesa_service = MpesaService(db)
        now = utc_now()
        cutoff = now - timedelta(minutes=1)
        result = await db.execute(
            select(StkPushTransaction).where(
                StkPushTransaction.status == TransactionStatus.PENDING,
                StkPushTransaction.created_at < cutoff,
                StkPushTransaction.query_attempts < 5,
                StkPushTransaction.expires_at > now,
            )
        )
        for stk_txn in result.scalars().all():
            try:
                await mpesa_service.query_stk_status(stk_txn.id)
            except Exception as exc:
                logger.error("Failed STK status query", extra={"extra": {"stk_id": str(stk_txn.id), "error": str(exc)}})
        await db.commit()
        await mpesa_service.close()


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def expire_old_stk_push(self):
    asyncio.run(_expire_old_stk_push())


async def _expire_old_stk_push():
    async with async_session_maker() as db:
        now = utc_now()
        result = await db.execute(
            select(StkPushTransaction).where(
                StkPushTransaction.status == TransactionStatus.PENDING,
                StkPushTransaction.expires_at <= now,
            )
        )
        expired_stk = result.scalars().all()
        for stk_txn in expired_stk:
            stk_txn.status = TransactionStatus.EXPIRED
            stk_txn.result_desc = "STK Push expired"
            deposit = await db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit and deposit.status == TransactionStatus.PENDING:
                deposit.status = TransactionStatus.EXPIRED
                deposit.failed_reason = "STK Push expired without confirmation"
        await db.commit()