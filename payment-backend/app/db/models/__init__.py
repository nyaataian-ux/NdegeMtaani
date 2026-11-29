import enum
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.timezone import utc_now
from app.db.session import Base


class TransactionStatus(str, enum.Enum):
    PENDING = "PENDING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    REVERSED = "REVERSED"
    EXPIRED = "EXPIRED"
    TIMEOUT = "TIMEOUT"


class WithdrawalStatus(str, enum.Enum):
    PENDING = "PENDING"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    PARTIALLY_APPROVED = "PARTIALLY_APPROVED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    TIMEOUT = "TIMEOUT"


class MpesaTransactionType(str, enum.Enum):
    STK_PUSH = "STK_PUSH"
    C2B = "C2B"
    B2C = "B2C"
    ACCOUNT_BALANCE = "ACCOUNT_BALANCE"
    TRANSACTION_STATUS = "TRANSACTION_STATUS"
    REVERSAL = "REVERSAL"


class LedgerEntryType(str, enum.Enum):
    MPESA_COLLECTION = "MPESA_COLLECTION"
    MPESA_PAYOUT = "MPESA_PAYOUT"
    C2B_ALLOCATION = "C2B_ALLOCATION"
    RESERVED_WITHDRAWAL = "RESERVED_WITHDRAWAL"
    WITHDRAWAL_RELEASE = "WITHDRAWAL_RELEASE"
    WITHDRAWAL_SETTLEMENT = "WITHDRAWAL_SETTLEMENT"
    BET_WAGER = "BET_WAGER"
    WIN_PAYOUT = "WIN_PAYOUT"
    BET_VOID_REFUND = "BET_VOID_REFUND"
    PROMO_BONUS = "PROMO_BONUS"
    MANUAL_ADJUSTMENT = "MANUAL_ADJUSTMENT"


class AccountType(str, enum.Enum):
    ASSET = "ASSET"
    LIABILITY = "LIABILITY"
    EQUITY = "EQUITY"
    REVENUE = "REVENUE"
    EXPENSE = "EXPENSE"


class PlayerKYCStatus(str, enum.Enum):
    UNVERIFIED = "UNVERIFIED"
    PENDING = "PENDING"
    VERIFIED = "VERIFIED"
    REJECTED = "REJECTED"
    EXPIRED = "EXPIRED"


class AdminRole(str, enum.Enum):
    SUPER_ADMIN = "SUPER_ADMIN"
    FINANCE_ADMIN = "FINANCE_ADMIN"
    PAYMENT_OPERATOR = "PAYMENT_OPERATOR"
    COMPLIANCE_OFFICER = "COMPLIANCE_OFFICER"
    AUDITOR = "AUDITOR"


class GamingTransactionType(str, enum.Enum):
    BET_PLACEMENT = "BET_PLACEMENT"
    BET_SETTLEMENT = "BET_SETTLEMENT"
    WINNING_CREDIT = "WINNING_CREDIT"
    BET_CANCELLATION = "BET_CANCELLATION"
    BET_REFUND = "BET_REFUND"
    BONUS_CREDIT = "BONUS_CREDIT"
    PROMOTIONAL_ADJUSTMENT = "PROMOTIONAL_ADJUSTMENT"
    JACKPOT_CONTRIBUTION = "JACKPOT_CONTRIBUTION"
    JACKPOT_PAYOUT = "JACKPOT_PAYOUT"


class ReconciliationStatus(str, enum.Enum):
    MATCHED = "MATCHED"
    UNMATCHED = "UNMATCHED"
    DISCREPANCY = "DISCREPANCY"
    INVESTIGATING = "INVESTIGATING"
    RESOLVED = "RESOLVED"


def generate_uuid() -> uuid.UUID:
    return uuid.uuid4()


class Player(Base):
    __tablename__ = "players"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    casino_user_id: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    username: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(255), unique=True, nullable=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    account_reference: Mapped[str] = mapped_column(String(20), unique=True, nullable=False, index=True)
    currency: Mapped[str] = mapped_column(String(3), default="KES", nullable=False)
    kyc_status: Mapped[PlayerKYCStatus] = mapped_column(
        Enum(PlayerKYCStatus), default=PlayerKYCStatus.UNVERIFIED, nullable=False
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    registered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    wallet: Mapped["PlayerWallet"] = relationship("PlayerWallet", back_populates="player", uselist=False, cascade="all, delete-orphan")
    deposit_requests: Mapped[list["DepositRequest"]] = relationship("DepositRequest", back_populates="player")
    withdrawal_requests: Mapped[list["WithdrawalRequest"]] = relationship("WithdrawalRequest", back_populates="player")
    mpesa_transactions: Mapped[list["MpesaTransaction"]] = relationship("MpesaTransaction", back_populates="player")
    gaming_transactions: Mapped[list["GamingTransaction"]] = relationship("GamingTransaction", back_populates="player")
    wallet_ledger: Mapped[list["WalletLedger"]] = relationship("WalletLedger", back_populates="player")

    __table_args__ = (
        Index("ix_players_phone_active", "phone_number", "is_active"),
        Index("ix_players_casino_user_active", "casino_user_id", "is_active"),
    )


class PlayerWallet(Base):
    __tablename__ = "player_wallets"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    player_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="CASCADE"), unique=True, nullable=False)
    available_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    reserved_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    promotional_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_deposits: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_withdrawals: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_wagers: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_winnings: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    last_transaction_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    player: Mapped["Player"] = relationship("Player", back_populates="wallet")

    __table_args__ = (
        CheckConstraint("available_balance >= 0", name="ck_wallet_available_non_neg"),
        CheckConstraint("reserved_balance >= 0", name="ck_wallet_reserved_non_neg"),
        CheckConstraint("promotional_balance >= 0", name="ck_wallet_promo_non_neg"),
    )

    @property
    def total_balance(self) -> Decimal:
        return self.available_balance + self.reserved_balance + self.promotional_balance


class DepositRequest(Base):
    __tablename__ = "deposit_requests"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    player_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="KES", nullable=False)
    payment_method: Mapped[str] = mapped_column(String(30), default="MPESA_STK_PUSH", nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[TransactionStatus] = mapped_column(Enum(TransactionStatus), default=TransactionStatus.PENDING, nullable=False, index=True)
    external_reference: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)
    merchant_request_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    mpesa_receipt_number: Mapped[Optional[str]] = mapped_column(String(50), unique=True, nullable=True, index=True)
    transaction_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    result_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    result_desc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    callback_received_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    failed_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    idempotency_key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    player: Mapped["Player"] = relationship("Player", back_populates="deposit_requests")
    stk_push_transaction: Mapped["StkPushTransaction"] = relationship("StkPushTransaction", back_populates="deposit_request", uselist=False)
    c2b_transaction: Mapped["C2BTransaction"] = relationship("C2BTransaction", back_populates="deposit_request", uselist=False)

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_deposit_amount_positive"),
    )


class MpesaTransaction(Base):
    __tablename__ = "mpesa_transactions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    player_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="SET NULL"), nullable=True, index=True)
    transaction_type: Mapped[MpesaTransactionType] = mapped_column(Enum(MpesaTransactionType), nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    account_reference: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, index=True)
    mpesa_receipt_number: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, index=True)
    transaction_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[TransactionStatus] = mapped_column(Enum(TransactionStatus), default=TransactionStatus.PENDING, nullable=False, index=True)
    result_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    result_desc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    checkout_request_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)
    merchant_request_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    conversation_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)
    originator_conversation_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)
    callback_payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    processing_fee: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    net_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    player: Mapped[Optional["Player"]] = relationship("Player", back_populates="mpesa_transactions")
    stk_push: Mapped["StkPushTransaction"] = relationship("StkPushTransaction", back_populates="mpesa_transaction", uselist=False)
    c2b: Mapped["C2BTransaction"] = relationship("C2BTransaction", back_populates="mpesa_transaction", uselist=False)
    b2c: Mapped["B2CTransaction"] = relationship("B2CTransaction", back_populates="mpesa_transaction", uselist=False)

    __table_args__ = (
        Index("ix_mpesa_transactions_type_status", "transaction_type", "status"),
        Index("ix_mpesa_transactions_phone_date", "phone_number", "created_at"),
        Index("ix_mpesa_transactions_receipt", "mpesa_receipt_number"),
    )


class StkPushTransaction(Base):
    __tablename__ = "stk_push_transactions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    deposit_request_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("deposit_requests.id", ondelete="CASCADE"), unique=True, nullable=False)
    mpesa_transaction_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("mpesa_transactions.id", ondelete="SET NULL"), unique=True, nullable=True)
    checkout_request_id: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    merchant_request_id: Mapped[str] = mapped_column(String(100), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False)
    account_reference: Mapped[str] = mapped_column(String(50), nullable=False)
    transaction_desc: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[TransactionStatus] = mapped_column(Enum(TransactionStatus), default=TransactionStatus.PENDING, nullable=False)
    result_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    result_desc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mpesa_receipt_number: Mapped[Optional[str]] = mapped_column(String(50), unique=True, nullable=True)
    transaction_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    callback_received_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    callback_payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    query_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_queried_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    deposit_request: Mapped["DepositRequest"] = relationship("DepositRequest", back_populates="stk_push_transaction")
    mpesa_transaction: Mapped[Optional["MpesaTransaction"]] = relationship("MpesaTransaction", back_populates="stk_push")


class C2BTransaction(Base):
    __tablename__ = "c2b_transactions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    deposit_request_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("deposit_requests.id", ondelete="SET NULL"), unique=True, nullable=True)
    mpesa_transaction_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("mpesa_transactions.id", ondelete="SET NULL"), unique=True, nullable=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    account_reference: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    transaction_desc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mpesa_receipt_number: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    transaction_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[TransactionStatus] = mapped_column(Enum(TransactionStatus), default=TransactionStatus.COMPLETED, nullable=False)
    result_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    result_desc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    validation_result: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    confirmation_payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    is_matched: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    matched_player_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    deposit_request: Mapped[Optional["DepositRequest"]] = relationship("DepositRequest", back_populates="c2b_transaction")
    mpesa_transaction: Mapped[Optional["MpesaTransaction"]] = relationship("MpesaTransaction", back_populates="c2b")
    matched_player: Mapped[Optional["Player"]] = relationship("Player", foreign_keys=[matched_player_id])

    __table_args__ = (
        Index("ix_c2b_transactions_account_ref", "account_reference"),
        Index("ix_c2b_transactions_unmatched", "is_matched", "created_at"),
    )


class WithdrawalRequest(Base):
    __tablename__ = "withdrawal_requests"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    player_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="KES", nullable=False)
    destination_phone: Mapped[str] = mapped_column(String(20), nullable=False)
    destination_account_ref: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    status: Mapped[WithdrawalStatus] = mapped_column(Enum(WithdrawalStatus), default=WithdrawalStatus.PENDING_APPROVAL, nullable=False, index=True)
    payout_channel: Mapped[str] = mapped_column(String(20), default="MPESA_B2C", nullable=False)
    reservation_ledger_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    requires_dual_approval: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    first_approved_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    first_approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    admin_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    idempotency_key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    player: Mapped["Player"] = relationship("Player", back_populates="withdrawal_requests")
    b2c_transaction: Mapped["B2CTransaction"] = relationship("B2CTransaction", back_populates="withdrawal_request", uselist=False)

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_withdrawal_amount_positive"),
        Index("ix_withdrawal_requests_status_created", "status", "created_at"),
        Index("ix_withdrawal_requests_player_status", "player_id", "status"),
    )


class B2CTransaction(Base):
    __tablename__ = "b2c_transactions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    withdrawal_request_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("withdrawal_requests.id", ondelete="CASCADE"), unique=True, nullable=False)
    mpesa_transaction_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("mpesa_transactions.id", ondelete="SET NULL"), unique=True, nullable=True)
    conversation_id: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    originator_conversation_id: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False)
    remarks: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    occasion: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    command_id: Mapped[str] = mapped_column(String(20), default="BusinessPayment", nullable=False)
    status: Mapped[TransactionStatus] = mapped_column(Enum(TransactionStatus), default=TransactionStatus.PENDING, nullable=False)
    result_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    result_desc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    transaction_id: Mapped[Optional[str]] = mapped_column(String(50), unique=True, nullable=True)
    result_payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    timeout_payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    processing_fee: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    status_query_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_status_query_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    withdrawal_request: Mapped["WithdrawalRequest"] = relationship("WithdrawalRequest", back_populates="b2c_transaction")
    mpesa_transaction: Mapped[Optional["MpesaTransaction"]] = relationship("MpesaTransaction", back_populates="b2c")

    __table_args__ = (
        Index("ix_b2c_transactions_conv_id", "conversation_id"),
        Index("ix_b2c_transactions_orig_conv_id", "originator_conversation_id"),
    )


class AccountingAccount(Base):
    __tablename__ = "accounting_accounts"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    account_type: Mapped[AccountType] = mapped_column(Enum(AccountType), nullable=False, index=True)
    parent_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("accounting_accounts.id", ondelete="SET NULL"), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_system_account: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="KES", nullable=False)
    current_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    children: Mapped[list["AccountingAccount"]] = relationship("AccountingAccount", backref="parent", remote_side=[id])
    journal_lines: Mapped[list["JournalEntryLine"]] = relationship("JournalEntryLine", back_populates="account")


class JournalEntry(Base):
    __tablename__ = "journal_entries"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    reference: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    transaction_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    posted_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    is_posted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_reversing: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    reversed_entry_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True)
    source_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    source_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    created_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    approved_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    lines: Mapped[list["JournalEntryLine"]] = relationship("JournalEntryLine", back_populates="journal_entry", cascade="all, delete-orphan")
    reversed_entry: Mapped[Optional["JournalEntry"]] = relationship("JournalEntry", backref="reversal_entries", remote_side=[id])


class JournalEntryLine(Base):
    __tablename__ = "journal_entry_lines"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    journal_entry_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("journal_entries.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("accounting_accounts.id", ondelete="RESTRICT"), nullable=False, index=True)
    debit_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    credit_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    player_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="SET NULL"), nullable=True, index=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    journal_entry: Mapped["JournalEntry"] = relationship("JournalEntry", back_populates="lines")
    account: Mapped["AccountingAccount"] = relationship("AccountingAccount", back_populates="journal_lines")
    player: Mapped[Optional["Player"]] = relationship("Player", foreign_keys=[player_id])

    __table_args__ = (
        CheckConstraint("debit_amount >= 0 AND credit_amount >= 0", name="ck_journal_line_non_neg"),
        Index("ix_journal_lines_entry_account", "journal_entry_id", "account_id"),
        Index("ix_journal_lines_player", "player_id"),
    )


class WalletLedger(Base):
    __tablename__ = "wallet_ledger"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    player_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    journal_entry_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True, index=True)
    entry_type: Mapped[LedgerEntryType] = mapped_column(Enum(LedgerEntryType), nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)  # Signed available_balance delta (0.00 if only reserved/promo changed)
    reserved_delta: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    promotional_delta: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    reserved_after: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    promotional_after: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    reference_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    reference_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    player: Mapped["Player"] = relationship("Player", back_populates="wallet_ledger")
    journal_entry: Mapped[Optional["JournalEntry"]] = relationship("JournalEntry")

    __table_args__ = (
        Index("ix_wallet_ledger_player_type", "player_id", "entry_type"),
        Index("ix_wallet_ledger_player_created", "player_id", "created_at"),
        Index("ix_wallet_ledger_reference", "reference_type", "reference_id"),
    )


class GamingTransaction(Base):
    __tablename__ = "gaming_transactions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    player_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    transaction_type: Mapped[GamingTransactionType] = mapped_column(Enum(GamingTransactionType), nullable=False, index=True)
    provider_transaction_id: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    provider_game_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    provider_round_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    is_real_money: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="KES", nullable=False)
    balance_before: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    status: Mapped[TransactionStatus] = mapped_column(Enum(TransactionStatus), default=TransactionStatus.COMPLETED, nullable=False)
    game_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    bet_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    round_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    player: Mapped["Player"] = relationship("Player", back_populates="gaming_transactions")

    __table_args__ = (
        Index("ix_gaming_transactions_player_type", "player_id", "transaction_type"),
        Index("ix_gaming_transactions_provider_txn", "provider_transaction_id"),
        Index("ix_gaming_transactions_bet_round", "bet_id", "round_id"),
    )


class UnmatchedPayment(Base):
    __tablename__ = "unmatched_payments"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    c2b_transaction_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("c2b_transactions.id", ondelete="CASCADE"), unique=True, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False)
    account_reference: Mapped[str] = mapped_column(String(50), nullable=False)
    mpesa_receipt_number: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    transaction_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="PENDING_INVESTIGATION", nullable=False)
    investigated_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    investigated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    resolution_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    resolved_player_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("players.id", ondelete="SET NULL"), nullable=True)
    allocated_journal_entry_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    c2b_transaction: Mapped["C2BTransaction"] = relationship("C2BTransaction")
    resolved_player: Mapped[Optional["Player"]] = relationship("Player", foreign_keys=[resolved_player_id])

    __table_args__ = (
        Index("ix_unmatched_payments_status", "status"),
        Index("ix_unmatched_payments_account_ref", "account_reference"),
    )


class PaymentFee(Base):
    __tablename__ = "payment_fees"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    mpesa_transaction_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey("mpesa_transactions.id", ondelete="CASCADE"), unique=True, nullable=False)
    fee_type: Mapped[str] = mapped_column(String(50), nullable=False)
    gross_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    fee_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    net_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    fee_rate: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 6), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    __table_args__ = (
        Index("ix_payment_fees_type", "fee_type"),
    )


class AdminUser(Base):
    __tablename__ = "admin_users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    username: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[AdminRole] = mapped_column(Enum(AdminRole), default=AdminRole.AUDITOR, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mfa_secret: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    password_changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    admin_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    resource_type: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    resource_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    old_values: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    new_values: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    request_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    success: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)

    __table_args__ = (
        Index("ix_audit_logs_admin_action", "admin_user_id", "action"),
        Index("ix_audit_logs_resource", "resource_type", "resource_id"),
        Index("ix_audit_logs_created", "created_at"),
    )


class CallbackEvent(Base):
    __tablename__ = "callback_events"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    callback_type: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    source_ip: Mapped[Optional[str]] = mapped_column(String(45), nullable=True)
    headers: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    is_valid: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    validation_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    processed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    processing_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    related_transaction_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    related_transaction_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)

    __table_args__ = (
        Index("ix_callback_events_type_valid", "callback_type", "is_valid"),
        Index("ix_callback_events_processed", "processed", "created_at"),
    )


class ReconciliationRecord(Base):
    __tablename__ = "reconciliation_records"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    reconciliation_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    source_type: Mapped[str] = mapped_column(String(50), nullable=False)
    source_reference: Mapped[str] = mapped_column(String(100), nullable=False)
    internal_reference_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True, index=True)
    internal_reference_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    amount_external: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    amount_internal: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    difference: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    status: Mapped[ReconciliationStatus] = mapped_column(Enum(ReconciliationStatus), default=ReconciliationStatus.UNMATCHED, nullable=False, index=True)
    discrepancy_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    investigated_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    investigated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    resolution_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    __table_args__ = (
        Index("ix_reconciliation_date_status", "reconciliation_date", "status"),
        Index("ix_reconciliation_source_ref", "source_type", "source_reference"),
        UniqueConstraint("reconciliation_date", "source_type", "source_reference", name="uq_reconciliation_daily"),
    )


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=generate_uuid)
    key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_sensitive: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    updated_by: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)