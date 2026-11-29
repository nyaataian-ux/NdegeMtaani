from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from app.core.config import settings

UTC = timezone.utc
EAT_TZ = ZoneInfo(settings.TIMEZONE)


def utc_now() -> datetime:
    """Return timezone-aware UTC datetime for persistence."""
    return datetime.now(UTC)


def to_eat(dt: datetime | None) -> datetime | None:
    """Convert a UTC (or naive treated as UTC) datetime to Africa/Nairobi EAT (UTC+3)."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(EAT_TZ)


def format_eat_iso(dt: datetime | None) -> str | None:
    eat_dt = to_eat(dt)
    return eat_dt.isoformat() if eat_dt else None
