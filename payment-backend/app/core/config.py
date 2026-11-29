from functools import lru_cache
from typing import List, Optional
from decimal import Decimal
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # Application
    APP_NAME: str = "BetMtaani Financial & Payment Backend"
    APP_ENV: str = "development"
    DEBUG: bool = False
    SECRET_KEY: str = "dev-only-change-before-production-minimum-32-bytes"
    API_V1_PREFIX: str = "/api/v1"
    CORS_ORIGINS: List[str] = ["http://localhost:3000", "http://localhost:5173", "http://localhost:8080"]

    # Database
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/payment_backend"
    DATABASE_POOL_SIZE: int = 20
    DATABASE_MAX_OVERFLOW: int = 10

    # Redis & Celery
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/1"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/2"

    # Safaricom M-Pesa Daraja
    MPESA_ENV: str = "sandbox"
    MPESA_BASE_URL: str = ""
    MPESA_CONSUMER_KEY: str = ""
    MPESA_CONSUMER_SECRET: str = ""
    MPESA_SHORTCODE: str = ""
    MPESA_PARTY_B: str = ""
    MPESA_PASSKEY: str = ""
    MPESA_TRANSACTION_TYPE: str = "CustomerPayBillOnline"
    MPESA_CALLBACK_SECRET: str = ""
    MPESA_CALLBACK_BASE_URL: str = ""
    MPESA_STK_CALLBACK_URL: str = ""
    MPESA_C2B_VALIDATION_URL: str = ""
    MPESA_C2B_CONFIRMATION_URL: str = ""
    MPESA_B2C_INITIATOR_NAME: str = ""
    MPESA_B2C_SECURITY_CREDENTIAL: str = ""
    MPESA_B2C_SHORTCODE: str = ""
    MPESA_B2C_COMMAND_ID: str = "BusinessPayment"
    MPESA_B2C_RESULT_URL: str = ""
    MPESA_B2C_TIMEOUT_URL: str = ""
    MPESA_CERT_PATH: str = ""
    MPESA_TIMEOUT: float = 30.0
    MPESA_ALLOW_UNALLOCATED_C2B: bool = True

    # White-label Casino Integration
    CASINO_API_BASE_URL: str = ""
    CASINO_API_KEY: str = ""
    CASINO_WEBHOOK_SECRET: str = ""
    CASINO_WEBHOOK_MAX_SKEW_SECONDS: int = 300

    # Limits & Risk Rules (KES)
    MIN_DEPOSIT_KES: Decimal = Decimal("10.00")
    MAX_DEPOSIT_KES: Decimal = Decimal("150000.00")
    MIN_WITHDRAWAL_KES: Decimal = Decimal("50.00")
    MAX_SINGLE_WITHDRAWAL_KES: Decimal = Decimal("150000.00")
    MAX_DAILY_WITHDRAWAL_KES: Decimal = Decimal("300000.00")
    DUAL_APPROVAL_THRESHOLD_KES: Decimal = Decimal("20000.00")
    REQUIRE_KYC_FOR_WITHDRAWAL: bool = True

    # Security & Auth
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    ADMIN_LOCKOUT_THRESHOLD: int = 5
    ADMIN_LOCKOUT_MINUTES: int = 15
    MFA_ISSUER_NAME: str = "BetMtaani Finance"

    # Rate Limiting
    RATE_LIMIT_REQUESTS: int = 120
    RATE_LIMIT_WINDOW_SECONDS: int = 60

    # Monitoring
    SENTRY_DSN: str = ""
    LOG_LEVEL: str = "INFO"

    # Kenya Timezone
    TIMEZONE: str = "Africa/Nairobi"

    @field_validator("MPESA_ENV")
    @classmethod
    def validate_mpesa_env(cls, v: str) -> str:
        val = v.strip().lower()
        if val not in ("sandbox", "production"):
            raise ValueError("MPESA_ENV must be 'sandbox' or 'production'")
        return val

    @field_validator("APP_ENV")
    @classmethod
    def validate_app_env(cls, v: str) -> str:
        val = v.strip().lower()
        if val not in ("development", "staging", "production", "test"):
            raise ValueError("APP_ENV must be 'development', 'staging', 'production', or 'test'")
        return val

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    @property
    def is_sandbox(self) -> bool:
        return self.MPESA_ENV == "sandbox"

    @property
    def daraja_base_url(self) -> str:
        if self.MPESA_BASE_URL:
            return self.MPESA_BASE_URL.rstrip("/")
        if self.MPESA_ENV == "production":
            return "https://api.safaricom.co.ke"
        return "https://sandbox.safaricom.co.ke"

    @property
    def effective_party_b(self) -> str:
        return self.MPESA_PARTY_B or self.MPESA_SHORTCODE

    @property
    def effective_b2c_shortcode(self) -> str:
        return self.MPESA_B2C_SHORTCODE or self.MPESA_SHORTCODE

    def resolve_callback_url(self, explicit_url: str, default_path: str) -> str:
        if explicit_url:
            return explicit_url
        if self.MPESA_CALLBACK_BASE_URL:
            return f"{self.MPESA_CALLBACK_BASE_URL.rstrip('/')}{default_path}"
        return ""


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()