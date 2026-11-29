import asyncio
import logging

from celery import shared_task
from sqlalchemy import select

from app.db.models import B2CTransaction, TransactionStatus, WithdrawalRequest, WithdrawalStatus
from app.db.session import async_session_maker
from app.services.mpesa import MpesaService

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def process_approved_withdrawals(self):
    """Submit approved withdrawals (already reserved) to Safaricom B2C."""
    asyncio.run(_process_approved_withdrawals())


async def _process_approved_withdrawals():
    async with async_session_maker() as db:
        mpesa_service = MpesaService(db)
        result = await db.execute(
            select(WithdrawalRequest).where(WithdrawalRequest.status == WithdrawalStatus.APPROVED)
        )
        for withdrawal in result.scalars().all():
            try:
                await mpesa_service.initiate_withdrawal_payout(
                    withdrawal_request_id=withdrawal.id,
                    remarks=f"Withdrawal {str(withdrawal.id)[:8]}",
                )
            except Exception as exc:
                logger.error(
                    "B2C initiation failed",
                    extra={"extra": {"withdrawal_id": str(withdrawal.id), "error": str(exc)}},
                )
        await db.commit()
        await mpesa_service.close()


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def query_timed_out_withdrawals(self):
    """Query Safaricom TransactionStatus for TIMEOUT B2C payouts. NEVER blindly auto-retries."""
    asyncio.run(_query_timed_out_withdrawals())


async def _query_timed_out_withdrawals():
    async with async_session_maker() as db:
        mpesa_service = MpesaService(db)
        result = await db.execute(
            select(B2CTransaction).where(
                B2CTransaction.status == TransactionStatus.TIMEOUT,
                B2CTransaction.status_query_attempts < 5,
            )
        )
        for b2c_txn in result.scalars().all():
            try:
                await mpesa_service.query_b2c_timeout_status(b2c_txn.id)
            except Exception as exc:
                logger.error(
                    "B2C timeout status query failed",
                    extra={"extra": {"b2c_id": str(b2c_txn.id), "error": str(exc)}},
                )
        await db.commit()
        await mpesa_service.close()