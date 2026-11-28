from celery import shared_task
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy import select
from datetime import datetime
import logging

from app.core.config import settings
from app.db.models import (
    WithdrawalRequest,
    WithdrawalStatus,
)
from app.services.mpesa import MpesaService
from app.services.wallet import WalletService

logger = logging.getLogger(__name__)

engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
async_session_maker = async_sessionmaker(engine, expire_on_commit=False)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def process_approved_withdrawals(self):
    """Process approved withdrawal requests via B2C."""
    import asyncio
    asyncio.run(_process_approved_withdrawals())


async def _process_approved_withdrawals():
    async with async_session_maker() as db:
        mpesa_service = MpesaService(db)
        wallet_service = WalletService(db)

        # Find approved withdrawals
        result = await db.execute(
            select(WithdrawalRequest).where(
                WithdrawalRequest.status == WithdrawalStatus.APPROVED,
            )
        )
        approved_withdrawals = result.scalars().all()

        for withdrawal in approved_withdrawals:
            try:
                # Create reservation first
                await wallet_service.create_withdrawal_reservation(withdrawal.id, withdrawal.amount)

                # Initiate B2C payout
                await mpesa_service.initiate_withdrawal_payout(
                    withdrawal_request_id=withdrawal.id,
                    phone_number=withdrawal.destination_phone,
                    amount=withdrawal.amount,
                    remarks=f"Withdrawal for {withdrawal.id}",
                )

                withdrawal.status = WithdrawalStatus.PROCESSING
                await db.commit()

                logger.info(f"Initiated B2C payout for withdrawal {withdrawal.id}")

            except Exception as e:
                logger.error(f"Failed to process withdrawal {withdrawal.id}: {e}")
                withdrawal.status = WithdrawalStatus.FAILED
                await db.commit()

        await mpesa_service.close()


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def retry_failed_withdrawal(self, withdrawal_request_id: str):
    """Retry a failed withdrawal."""
    import asyncio
    asyncio.run(_retry_failed_withdrawal(withdrawal_request_id))


async def _retry_failed_withdrawal(withdrawal_request_id: str):
    async with async_session_maker() as db:
        from uuid import UUID
        withdrawal = await db.get(WithdrawalRequest, UUID(withdrawal_request_id))
        if not withdrawal:
            logger.error(f"Withdrawal {withdrawal_request_id} not found")
            return

        if withdrawal.status not in [WithdrawalStatus.FAILED, WithdrawalStatus.TIMEOUT]:
            logger.error(f"Withdrawal {withdrawal_request_id} not in retryable status")
            return

        mpesa_service = MpesaService(db)
        wallet_service = WalletService(db)

        try:
            # Create reservation
            await wallet_service.create_withdrawal_reservation(withdrawal.id, withdrawal.amount)

            # Initiate B2C payout
            await mpesa_service.initiate_withdrawal_payout(
                withdrawal_request_id=withdrawal.id,
                phone_number=withdrawal.destination_phone,
                amount=withdrawal.amount,
                remarks=f"Retry withdrawal for {withdrawal.id}",
            )

            withdrawal.status = WithdrawalStatus.PROCESSING
            await db.commit()

            logger.info(f"Retried B2C payout for withdrawal {withdrawal.id}")

        except Exception as e:
            logger.error(f"Failed to retry withdrawal {withdrawal.id}: {e}")
            withdrawal.status = WithdrawalStatus.FAILED
            await db.commit()

        await mpesa_service.close()