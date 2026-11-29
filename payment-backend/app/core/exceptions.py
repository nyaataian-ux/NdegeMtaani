class PaymentError(Exception):
    """Base exception for payment-related errors."""
    def __init__(self, message: str, code: str = "PAYMENT_ERROR", status_code: int = 400, details: dict | None = None):
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details or {}
        super().__init__(message)


class InsufficientFundsError(PaymentError):
    def __init__(self, message: str = "Insufficient available funds", details: dict | None = None):
        super().__init__(message, "INSUFFICIENT_FUNDS", 400, details)


class WalletNotFoundError(PaymentError):
    def __init__(self, message: str = "Wallet not found", details: dict | None = None):
        super().__init__(message, "WALLET_NOT_FOUND", 404, details)


class PlayerNotFoundError(PaymentError):
    def __init__(self, message: str = "Player not found", details: dict | None = None):
        super().__init__(message, "PLAYER_NOT_FOUND", 404, details)


class InvalidTransactionError(PaymentError):
    def __init__(self, message: str = "Invalid transaction", details: dict | None = None):
        super().__init__(message, "INVALID_TRANSACTION", 400, details)


class AccountingError(PaymentError):
    def __init__(self, message: str = "Accounting error", details: dict | None = None):
        super().__init__(message, "ACCOUNTING_ERROR", 422, details)


class MpesaError(PaymentError):
    def __init__(self, message: str = "M-Pesa error", details: dict | None = None):
        super().__init__(message, "MPESA_ERROR", 502, details)


class MpesaTimeoutError(MpesaError):
    def __init__(self, message: str = "M-Pesa request timeout", details: dict | None = None):
        super().__init__(message, details)
        self.code = "MPESA_TIMEOUT"
        self.status_code = 504


class MpesaValidationError(MpesaError):
    def __init__(self, message: str = "M-Pesa validation failed", details: dict | None = None):
        super().__init__(message, details)
        self.code = "MPESA_VALIDATION_ERROR"
        self.status_code = 422


class IdempotencyError(PaymentError):
    def __init__(self, message: str = "Duplicate request", details: dict | None = None):
        super().__init__(message, "IDEMPOTENCY_ERROR", 409, details)


class KycError(PaymentError):
    def __init__(self, message: str = "KYC verification required", details: dict | None = None):
        super().__init__(message, "KYC_ERROR", 403, details)


class WithdrawalLimitError(PaymentError):
    def __init__(self, message: str = "Withdrawal limit exceeded", details: dict | None = None):
        super().__init__(message, "WITHDRAWAL_LIMIT_ERROR", 400, details)


class ProviderError(PaymentError):
    def __init__(self, message: str = "Game provider error", details: dict | None = None):
        super().__init__(message, "PROVIDER_ERROR", 400, details)


class ReconciliationError(PaymentError):
    def __init__(self, message: str = "Reconciliation error", details: dict | None = None):
        super().__init__(message, "RECONCILIATION_ERROR", 400, details)


class ConfigurationError(PaymentError):
    def __init__(self, message: str = "Configuration error", details: dict | None = None):
        super().__init__(message, "CONFIGURATION_ERROR", 500, details)


class AuthenticationError(PaymentError):
    def __init__(self, message: str = "Authentication failed", details: dict | None = None):
        super().__init__(message, "AUTHENTICATION_ERROR", 401, details)


class AuthorizationError(PaymentError):
    def __init__(self, message: str = "Insufficient permissions", details: dict | None = None):
        super().__init__(message, "AUTHORIZATION_ERROR", 403, details)