import logging
import json
from typing import Any, Dict

SENSITIVE_KEYS = {
    "password",
    "hashed_password",
    "passkey",
    "secret",
    "secret_key",
    "consumer_secret",
    "securitycredential",
    "security_credential",
    "authorization",
    "access_token",
    "refresh_token",
    "mfa_secret",
    "pin",
    "mpesa_pin",
    "x-casino-signature",
    "cookie",
}


def redact_dict(data: Any) -> Any:
    """Recursively redact sensitive keys from dictionaries/lists before logging or storing headers."""
    if isinstance(data, dict):
        sanitized: Dict[str, Any] = {}
        for k, v in data.items():
            key_lower = str(k).lower()
            if any(s in key_lower for s in SENSITIVE_KEYS):
                sanitized[k] = "[REDACTED]"
            else:
                sanitized[k] = redact_dict(v)
        return sanitized
    if isinstance(data, list):
        return [redact_dict(item) for item in data]
    return data


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        log_record = {
            "timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if hasattr(record, "extra") and isinstance(record.extra, dict):
            log_record["context"] = redact_dict(record.extra)
        if record.exc_info:
            log_record["exception"] = self.formatException(record.exc_info)
        return json.dumps(log_record, default=str)


def configure_logging(level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]
