from celery import Celery
from app.core.config import settings

celery_app = Celery(
    "payment_backend",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
    include=[
        "app.tasks.deposit_tasks",
        "app.tasks.withdrawal_tasks",
        "app.tasks.reconciliation_tasks",
        "app.tasks.mpesa_tasks",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Africa/Nairobi",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=300,
    task_soft_time_limit=240,
    worker_prefetch_multiplier=1,
    worker_max_tasks_per_child=100,
    beat_schedule={
        "query-pending-stk-push": {
            "task": "app.tasks.mpesa_tasks.query_pending_stk_push",
            "schedule": 60.0,  # Every minute
        },
        "daily-reconciliation": {
            "task": "app.tasks.reconciliation_tasks.run_daily_reconciliation",
            "schedule": 86400.0,  # Daily at midnight
        },
        "check-pending-withdrawals": {
            "task": "app.tasks.withdrawal_tasks.process_approved_withdrawals",
            "schedule": 300.0,  # Every 5 minutes
        },
        "expire-old-stk-push": {
            "task": "app.tasks.mpesa_tasks.expire_old_stk_push",
            "schedule": 300.0,  # Every 5 minutes
        },
    },
)

celery_app.autodiscover_tasks()