from typing import List, Optional
from uuid import UUID
from datetime import datetime, timedelta
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.db.models import (
    Player,
    DepositRequest,
    WithdrawalRequest,
    MpesaTransaction,
    TransactionStatus,
    WithdrawalStatus,
    JournalEntry,
    AccountingAccount,
    AdminUser,
    AuditLog,
    ReconciliationRecord,
    ReconciliationStatus,
    WalletLedger,
    LedgerEntryType,
)
from app.services.wallet import WalletService
from app.core.exceptions import PlayerNotFoundError


router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


# ==================== Pydantic Models ====================

class PlayerSummary(BaseModel):
    id: UUID
    casino_user_id: str
    username: str
    phone_number: str
    account_reference: str
    kyc_status: str
    is_active: bool
    available_balance: Decimal
    reserved_balance: Decimal
    total_balance: Decimal
    total_deposits: Decimal
    total_withdrawals: Decimal
    registered_at: datetime
    last_login_at: Optional[datetime]


class PlayerDetail(PlayerSummary):
    email: Optional[str]
    currency: str
    wallet_version: int
    total_wagers: Decimal
    total_winnings: Decimal


class DepositSummary(BaseModel):
    id: UUID
    player_id: UUID
    player_username: str
    amount: Decimal
    status: str
    mpesa_receipt_number: Optional[str]
    created_at: datetime
    completed_at: Optional[datetime]


class WithdrawalSummary(BaseModel):
    id: UUID
    player_id: UUID
    player_username: str
    amount: Decimal
    destination_phone: str
    status: str
    mpesa_receipt_number: Optional[str]
    created_at: datetime
    completed_at: Optional[datetime]


class JournalEntrySummary(BaseModel):
    id: UUID
    reference: str
    description: str
    transaction_date: datetime
    is_posted: bool
    source_type: Optional[str]
    total_debit: Decimal
    total_credit: Decimal


class ReconciliationSummary(BaseModel):
    id: UUID
    reconciliation_date: datetime
    source_type: str
    source_reference: str
    amount_external: Decimal
    amount_internal: Decimal
    difference: Decimal
    status: str


class DashboardStats(BaseModel):
    total_players: int
    active_players_24h: int
    total_wallet_balance: Decimal
    pending_deposits: int
    pending_withdrawals: int
    total_deposits_24h: Decimal
    total_withdrawals_24h: Decimal
    total_gaming_volume_24h: Decimal
    unmatched_payments: int
    reconciliation_discrepancies: int


# ==================== Admin Endpoints ====================

@router.get("/dashboard/stats", response_model=DashboardStats)
async def get_dashboard_stats(
    db: AsyncSession = Depends(get_db),
):
    """Get dashboard statistics."""
    now = datetime.utcnow()
    day_ago = now - timedelta(hours=24)

    # Total players
    total_players = await db.scalar(select(func.count(Player.id)))

    # Active players in last 24h
    active_players = await db.scalar(
        select(func.count(Player.id)).where(Player.last_login_at >= day_ago)
    )

    # Total wallet balance
    total_balance = await db.scalar(
        select(func.coalesce(func.sum(
            PlayerWallet.available_balance + PlayerWallet.reserved_balance + PlayerWallet.promotional_balance
        ), Decimal("0"))).select_from(PlayerWallet)
    )

    # Pending deposits
    pending_deposits = await db.scalar(
        select(func.count(DepositRequest.id)).where(DepositRequest.status == TransactionStatus.PENDING)
    )

    # Pending withdrawals
    pending_withdrawals = await db.scalar(
        select(func.count(WithdrawalRequest.id)).where(
            WithdrawalRequest.status.in_([WithdrawalStatus.PENDING, WithdrawalStatus.PENDING_APPROVAL])
        )
    )

    # Deposits in last 24h
    deposits_24h = await db.scalar(
        select(func.coalesce(func.sum(DepositRequest.amount), Decimal("0"))).where(
            DepositRequest.status == TransactionStatus.COMPLETED,
            DepositRequest.completed_at >= day_ago,
        )
    )

    # Withdrawals in last 24h
    withdrawals_24h = await db.scalar(
        select(func.coalesce(func.sum(WithdrawalRequest.amount), Decimal("0"))).where(
            WithdrawalRequest.status == WithdrawalStatus.COMPLETED,
            WithdrawalRequest.completed_at >= day_ago,
        )
    )

    # Gaming volume in last 24h
    gaming_volume = await db.scalar(
        select(func.coalesce(func.sum(func.abs(GamingTransaction.amount)), Decimal("0"))).where(
            GamingTransaction.processed_at >= day_ago,
        )
    )

    # Unmatched payments
    unmatched = await db.scalar(
        select(func.count(UnmatchedPayment.id)).where(UnmatchedPayment.status == "PENDING_INVESTIGATION")
    )

    # Reconciliation discrepancies
    discrepancies = await db.scalar(
        select(func.count(ReconciliationRecord.id)).where(
            ReconciliationRecord.status.in_([ReconciliationStatus.DISCREPANCY, ReconciliationStatus.UNMATCHED])
        )
    )

    return DashboardStats(
        total_players=total_players or 0,
        active_players_24h=active_players or 0,
        total_wallet_balance=total_balance or Decimal("0"),
        pending_deposits=pending_deposits or 0,
        pending_withdrawals=pending_withdrawals or 0,
        total_deposits_24h=deposits_24h or Decimal("0"),
        total_withdrawals_24h=withdrawals_24h or Decimal("0"),
        total_gaming_volume_24h=gaming_volume or Decimal("0"),
        unmatched_payments=unmatched or 0,
        reconciliation_discrepancies=discrepancies or 0,
    )


@router.get("/players", response_model=List[PlayerSummary])
async def list_players(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    search: Optional[str] = Query(None),
    kyc_status: Optional[str] = Query(None),
    is_active: Optional[bool] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List players with pagination and filters."""
    query = select(
        Player,
        PlayerWallet.available_balance,
        PlayerWallet.reserved_balance,
        PlayerWallet.total_deposits,
        PlayerWallet.total_withdrawals,
    ).join(PlayerWallet, Player.id == PlayerWallet.player_id)

    if search:
        query = query.where(
            (Player.casino_user_id.ilike(f"%{search}%")) |
            (Player.username.ilike(f"%{search}%")) |
            (Player.phone_number.ilike(f"%{search}%")) |
            (Player.account_reference.ilike(f"%{search}%"))
        )
    if kyc_status:
        query = query.where(Player.kyc_status == kyc_status)
    if is_active is not None:
        query = query.where(Player.is_active == is_active)

    query = query.order_by(Player.registered_at.desc()).offset(skip).limit(limit)
    result = await db.execute(query)

    players = []
    for player, avail, reserved, total_dep, total_wdr in result:
        players.append(PlayerSummary(
            id=player.id,
            casino_user_id=player.casino_user_id,
            username=player.username,
            phone_number=player.phone_number,
            account_reference=player.account_reference,
            kyc_status=player.kyc_status.value,
            is_active=player.is_active,
            available_balance=avail,
            reserved_balance=reserved,
            total_balance=avail + reserved + player.wallet.promotional_balance if player.wallet else avail + reserved,
            total_deposits=total_dep,
            total_withdrawals=total_wdr,
            registered_at=player.registered_at,
            last_login_at=player.last_login_at,
        ))

    return players


@router.get("/players/{player_id}", response_model=PlayerDetail)
async def get_player_detail(
    player_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Get detailed player information."""
    result = await db.execute(
        select(Player, PlayerWallet).join(PlayerWallet).where(Player.id == player_id)
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=404, detail="Player not found")

    player, wallet = row
    return PlayerDetail(
        id=player.id,
        casino_user_id=player.casino_user_id,
        username=player.username,
        phone_number=player.phone_number,
        account_reference=player.account_reference,
        kyc_status=player.kyc_status.value,
        is_active=player.is_active,
        email=player.email,
        currency=player.currency,
        available_balance=wallet.available_balance,
        reserved_balance=wallet.reserved_balance,
        total_balance=wallet.total_balance,
        total_deposits=wallet.total_deposits,
        total_withdrawals=wallet.total_withdrawals,
        total_wagers=wallet.total_wagers,
        total_winnings=wallet.total_winnings,
        wallet_version=wallet.version,
        registered_at=player.registered_at,
        last_login_at=player.last_login_at,
    )


@router.get("/deposits", response_model=List[DepositSummary])
async def list_deposits(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: Optional[str] = Query(None),
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List deposit requests."""
    query = select(DepositRequest, Player.username).join(Player).order_by(DepositRequest.created_at.desc())

    if status:
        query = query.where(DepositRequest.status == status)
    if date_from:
        query = query.where(DepositRequest.created_at >= date_from)
    if date_to:
        query = query.where(DepositRequest.created_at <= date_to)

    query = query.offset(skip).limit(limit)
    result = await db.execute(query)

    deposits = []
    for deposit, username in result:
        deposits.append(DepositSummary(
            id=deposit.id,
            player_id=deposit.player_id,
            player_username=username,
            amount=deposit.amount,
            status=deposit.status.value,
            mpesa_receipt_number=deposit.mpesa_receipt_number,
            created_at=deposit.created_at,
            completed_at=deposit.completed_at,
        ))

    return deposits


@router.get("/withdrawals", response_model=List[WithdrawalSummary])
async def list_withdrawals(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: Optional[str] = Query(None),
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List withdrawal requests."""
    query = select(WithdrawalRequest, Player.username).join(Player).order_by(WithdrawalRequest.created_at.desc())

    if status:
        query = query.where(WithdrawalRequest.status == status)
    if date_from:
        query = query.where(WithdrawalRequest.created_at >= date_from)
    if date_to:
        query = query.where(WithdrawalRequest.created_at <= date_to)

    query = query.offset(skip).limit(limit)
    result = await db.execute(query)

    withdrawals = []
    for withdrawal, username in result:
        mpesa_receipt = None
        if withdrawal.b2c_transaction and withdrawal.b2c_transaction.mpesa_transaction:
            mpesa_receipt = withdrawal.b2c_transaction.mpesa_transaction.mpesa_receipt_number

        withdrawals.append(WithdrawalSummary(
            id=withdrawal.id,
            player_id=withdrawal.player_id,
            player_username=username,
            amount=withdrawal.amount,
            destination_phone=withdrawal.destination_phone,
            status=withdrawal.status.value,
            mpesa_receipt_number=mpesa_receipt,
            created_at=withdrawal.created_at,
            completed_at=withdrawal.completed_at,
        ))

    return withdrawals


@router.post("/withdrawals/{withdrawal_id}/approve")
async def approve_withdrawal(
    withdrawal_id: UUID,
    admin_note: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """Approve a withdrawal request."""
    withdrawal = await db.get(WithdrawalRequest, withdrawal_id)
    if not withdrawal:
        raise HTTPException(status_code=404, detail="Withdrawal request not found")

    if withdrawal.status != WithdrawalStatus.PENDING_APPROVAL:
        raise HTTPException(status_code=400, detail="Withdrawal not in pending approval status")

    withdrawal.status = WithdrawalStatus.APPROVED
    withdrawal.approved_at = datetime.utcnow()
    withdrawal.admin_note = admin_note
    await db.flush()

    return {"message": "Withdrawal approved", "withdrawal_id": withdrawal_id}


@router.post("/withdrawals/{withdrawal_id}/reject")
async def reject_withdrawal(
    withdrawal_id: UUID,
    reason: str,
    db: AsyncSession = Depends(get_db),
):
    """Reject a withdrawal request."""
    withdrawal = await db.get(WithdrawalRequest, withdrawal_id)
    if not withdrawal:
        raise HTTPException(status_code=404, detail="Withdrawal request not found")

    if withdrawal.status not in [WithdrawalStatus.PENDING, WithdrawalStatus.PENDING_APPROVAL]:
        raise HTTPException(status_code=400, detail="Withdrawal not in pending status")

    # Release reservation if exists
    if withdrawal.reservation_ledger_id:
        from app.services.wallet import WalletService
        wallet_service = WalletService(db)
        await wallet_service.release_withdrawal_reservation(withdrawal_id, f"Rejected: {reason}")

    withdrawal.status = WithdrawalStatus.REJECTED
    withdrawal.rejection_reason = reason
    await db.flush()

    return {"message": "Withdrawal rejected", "withdrawal_id": withdrawal_id}


@router.get("/journal-entries", response_model=List[JournalEntrySummary])
async def list_journal_entries(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    is_posted: Optional[bool] = Query(None),
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List journal entries."""
    query = select(JournalEntry).order_by(JournalEntry.transaction_date.desc())

    if is_posted is not None:
        query = query.where(JournalEntry.is_posted == is_posted)
    if date_from:
        query = query.where(JournalEntry.transaction_date >= date_from)
    if date_to:
        query = query.where(JournalEntry.transaction_date <= date_to)

    query = query.offset(skip).limit(limit)
    result = await db.execute(query)

    entries = []
    for je in result.scalars():
        # Calculate totals
        lines_result = await db.execute(
            select(
                func.coalesce(func.sum(JournalEntryLine.debit_amount), Decimal("0")),
                func.coalesce(func.sum(JournalEntryLine.credit_amount), Decimal("0")),
            ).where(JournalEntryLine.journal_entry_id == je.id)
        )
        total_debit, total_credit = lines_result.first()

        entries.append(JournalEntrySummary(
            id=je.id,
            reference=je.reference,
            description=je.description,
            transaction_date=je.transaction_date,
            is_posted=je.is_posted,
            source_type=je.source_type,
            total_debit=total_debit,
            total_credit=total_credit,
        ))

    return entries


@router.get("/reconciliation", response_model=List[ReconciliationSummary])
async def list_reconciliation(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: Optional[str] = Query(None),
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List reconciliation records."""
    query = select(ReconciliationRecord).order_by(ReconciliationRecord.reconciliation_date.desc())

    if status:
        query = query.where(ReconciliationRecord.status == status)
    if date_from:
        query = query.where(ReconciliationRecord.reconciliation_date >= date_from)
    if date_to:
        query = query.where(ReconciliationRecord.reconciliation_date <= date_to)

    query = query.offset(skip).limit(limit)
    result = await db.execute(query)

    return [
        ReconciliationSummary(
            id=r.id,
            reconciliation_date=r.reconciliation_date,
            source_type=r.source_type,
            source_reference=r.source_reference,
            amount_external=r.amount_external,
            amount_internal=r.amount_internal,
            difference=r.difference,
            status=r.status.value,
        )
        for r in result.scalars()
    ]


@router.get("/accounts", response_model=List[dict])
async def list_accounts(
    db: AsyncSession = Depends(get_db),
):
    """List all accounting accounts with balances."""
    accounts = await db.execute(select(AccountingAccount).order_by(AccountingAccount.code))
    result = []
    for acc in accounts.scalars():
        # Get current balance from journal lines
        balance_result = await db.execute(
            select(
                func.coalesce(func.sum(JournalEntryLine.debit_amount), Decimal("0")) -
                func.coalesce(func.sum(JournalEntryLine.credit_amount), Decimal("0"))
            ).join(JournalEntry).where(
                JournalEntryLine.account_id == acc.id,
                JournalEntry.is_posted == True,
            )
        )
        current_balance = balance_result.scalar() or Decimal("0")

        result.append({
            "id": acc.id,
            "code": acc.code,
            "name": acc.name,
            "account_type": acc.account_type.value,
            "current_balance": current_balance,
            "is_active": acc.is_active,
            "is_system_account": acc.is_system_account,
        })

    return result


@router.get("/audit-logs")
async def list_audit_logs(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    admin_user_id: Optional[UUID] = Query(None),
    action: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List audit logs."""
    query = select(AuditLog).order_by(AuditLog.created_at.desc())

    if admin_user_id:
        query = query.where(AuditLog.admin_user_id == admin_user_id)
    if action:
        query = query.where(AuditLog.action == action)
    if resource_type:
        query = query.where(AuditLog.resource_type == resource_type)
    if date_from:
        query = query.where(AuditLog.created_at >= date_from)
    if date_to:
        query = query.where(AuditLog.created_at <= date_to)

    query = query.offset(skip).limit(limit)
    result = await db.execute(query)

    return [
        {
            "id": log.id,
            "admin_user_id": log.admin_user_id,
            "action": log.action,
            "resource_type": log.resource_type,
            "resource_id": log.resource_id,
            "success": log.success,
            "created_at": log.created_at,
        }
        for log in result.scalars()
    ]


# Import HTTPException
from fastapi import HTTPException