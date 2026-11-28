class PaymentError(Exception):
    """Base exception for payment-related errors."""
    def __init__(self, message: str, code: str = "PAYMENT_ERROR", details: dict = None):
        self.message = message
        self.code = code
        self.details = details or {}
        super().__init__(message)


class InsufficientFundsError(PaymentError):
    def __init__(self, message: str = "Insufficient funds", details: dict = None):
        super().__init__(message, "INSUFFICIENT_FUNDS", details)


class WalletNotFoundError(PaymentError):
    def __init__(self, message: str = "Wallet not found", details: dict = None):
        super().__init__(message, "WALLET_NOT_FOUND", details)


class PlayerNotFoundError(PaymentError):
    def __init__(self, message: str = "Player not found", details: dict = None):
        super().__init__(message, "PLAYER_NOT_FOUND", details)


class InvalidTransactionError(PaymentError):
    def __init__(self, message: str = "Invalid transaction", details: dict = None):
        super().__init__(message, "INVALID_TRANSACTION", details)


class AccountingError(PaymentError):
    def __init__(self, message: str = "Accounting error", details: dict = None):
        super().__init__(message, "ACCOUNTING_ERROR", details)


class MpesaError(PaymentError):
    def __init__(self, message: str = "M-Pesa error", details: dict = None):
        super().__init__(message, "MPESA_ERROR", details)


class MpesaTimeoutError(MpesaError):
    def __init__(self, message: str = "M-Pesa request timeout", details: dict = None):
        super().__init__(message, "MPESA_TIMEOUT", details)


class MpesaValidationError(MpesaError):
    def __init__(self, message: str = "M-Pesa validation failed", details: dict = None):
        super().__init__(message, "MPESA_VALIDATION_ERROR", details)


class IdempotencyError(PaymentError):
    def __init__(self, message: str = "Duplicate request", details: dict = None):
        super().__init__(message, "IDEMPOTENCY_ERROR", details)


class KycError(PaymentError):
    def __init__(self, message: str = "KYC verification required", details: dict = None):
        super().__init__(message, "KYC_ERROR", details)


class WithdrawalLimitError(PaymentError):
    def __init__(self, message: str = "Withdrawal limit exceeded", details: dict = None):
        super().__init__(message, "WITHDRAWAL_LIMIT_ERROR", details)


class ProviderError(PaymentError):
    def __init__(self, message: str = "Game provider error", details: dict = None):
        super().__init__(message, "PROVIDER_ERROR", details)


class ReconciliationError(PaymentError):
    def __init__(self, message: str = "Reconciliation error", details: dict = None):
        super().__init__(message, "RECONCILIATION_ERROR", details)


class ConfigurationError(PaymentError):
    def __init__(self, message: str = "Configuration error", details: dict = None):
        super().__init__(message, "CONFIGURATION_ERROR", details)