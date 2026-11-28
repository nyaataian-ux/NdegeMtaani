from functools import lru_cache
from typing import List, Optional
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
    APP_NAME: str = "BetMtaani Payment Backend"
    APP_ENV: str = "development"
    DEBUG: bool = True
    SECRET_KEY: str
    API_V1_PREFIX: str = "/api/v1"
    CORS_ORIGINS: List[str] = ["http://localhost:3000", "http://localhost:5173"]

    # Database
    DATABASE_URL: str
    DATABASE_POOL_SIZE: int = 20
    DATABASE_MAX_OVERFLOW: int = 10

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/1"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/2"

    # Safaricom M-Pesa Daraja
    MPESA_ENV: str = "sandbox"
    MPESA_CONSUMER_KEY: str = ""
    MPESA_CONSUMER_SECRET: str = ""
    MPESA_SHORTCODE: str = ""
    MPESA_PASSKEY: str = ""
    MPESA_PARTY_B: str = ""
    MPESA_TRANSACTION_TYPE: str = "CustomerPayBillOnline"
    MPESA_CALLBACK_SECRET: str = ""
    MPESA_CALLBACK_URL: str = ""
    MPESA_B2C_INITIATOR_NAME: str = ""
    MPESA_B2C_SECURITY_CREDENTIAL: str = ""
    MPESA_B2C_SHORTCODE: str = ""
    MPESA_B2C_COMMAND_ID: str = "BusinessPayment"
    MPESA_B2C_RESULT_URL: str = ""
    MPESA_B2C_TIMEOUT_URL: str = ""

    # White-label Casino Integration
    CASINO_API_BASE_URL: str = ""
    CASINO_API_KEY: str = ""
    CASINO_WEBHOOK_SECRET: str = ""

    # Security
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    BCRYPT_ROUNDS: int = 12

    # Rate Limiting
    RATE_LIMIT_REQUESTS: int = 100
    RATE_LIMIT_WINDOW_SECONDS: int = 60

    # Monitoring
    SENTRY_DSN: str = ""
    LOG_LEVEL: str = "INFO"

    # Kenya Timezone
    TIMEZONE: str = "Africa/Nairobi"

    @field_validator("MPESA_ENV")
    @classmethod
    def validate_mpesa_env(cls, v: str) -> str:
        if v not in ("sandbox", "production"):
            raise ValueError("MPESA_ENV must be 'sandbox' or 'production'")
        return v

    @field_validator("APP_ENV")
    @classmethod
    def validate_app_env(cls, v: str) -> str:
        if v not in ("development", "staging", "production"):
            raise ValueError("APP_ENV must be 'development', 'staging', or 'production'")
        return v

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    @property
    def is_sandbox(self) -> bool:
        return self.MPESA_ENV == "sandbox"

    @property
    def daraja_base_url(self) -> str:
        if self.MPESA_ENV == "production":
            return "https://api.safaricom.co.ke"
        return "https://sandbox.safaricom.co.ke"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()