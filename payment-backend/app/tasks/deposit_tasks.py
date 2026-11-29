import asyncio
import logging
from datetime import timedelta

from celery import shared_task
from sqlalchemy import select

from app.core.timezone import utc_now
from app.db.models import DepositRequest, TransactionStatus
from app.db.session import async_session_maker

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def check_stuck_deposits(self):
    asyncio.run(_check_stuck_deposits())


async def _check_stuck_deposits():
    async with async_session_maker() as db:
        cutoff = utc_now() - timedelta(minutes=10)
        result = await db.execute(
            select(DepositRequest).where(
                DepositRequest.status == TransactionStatus.PENDING,
                DepositRequest.created_at < cutoff,
            )
        )
        stuck = result.scalars().all()
        if stuck:
            logger.warning("Found pending deposits >10m", extra={"extra": {"count": len(stuck)}})
        await db.commit()