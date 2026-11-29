import asyncio
import logging
from datetime import timedelta

from celery import shared_task

from app.core.timezone import utc_now
from app.db.session import async_session_maker
from app.services.reconciliation import ReconciliationService

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def run_daily_reconciliation(self):
    asyncio.run(_run_daily_reconciliation())


async def _run_daily_reconciliation():
    async with async_session_maker() as db:
        recon = ReconciliationService(db)
        yesterday = (utc_now() - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        summary = await recon.run_reconciliation(start_date=yesterday)
        await db.commit()
        logger.info("Daily reconciliation finished", extra={"extra": summary})