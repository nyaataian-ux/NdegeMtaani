from datetime import datetime, timedelta
from decimal import Decimal
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_admin, get_daraja_client, rate_limit, require_roles
from app.core.exceptions import PaymentError
from app.core.security import hash_password
from app.core.timezone import format_eat_iso, utc_now
from app.db.models import (
    AccountingAccount,
    AdminRole,
    AdminUser,
    AuditLog,
    B2CTransaction,
    CallbackEvent,
    DepositRequest,
    GamingTransaction,
    JournalEntry,
    JournalEntryLine,
    Player,
    PlayerKYCStatus,
    PlayerWallet,
    ReconciliationRecord,
    ReconciliationStatus,
    TransactionStatus,
    UnmatchedPayment,
    WithdrawalRequest,
    WithdrawalStatus,
)
from app.db.session import get_db
from app.services.accounting import AccountingService
from app.services.mpesa import MpesaDarajaClient, MpesaService
from app.services.reconciliation import ReconciliationService
from app.services.reporting import ReportingService
from app.services.withdrawals import WithdrawalService

router = APIRouter(
    prefix="/api/v1/admin",
    tags=["admin"],
    dependencies=[Depends(rate_limit), Depends(get_current_admin)],
)


class DashboardStats(BaseModel):
    total_players: int
    active_players_24h: int
    total_wallet_balance: Decimal
    total_reserved_balance: Decimal
    pending_deposits: int
    pending_withdrawals: int
    total_deposits_24h: Decimal
    total_withdrawals_24h: Decimal
    total_gaming_volume_24h: Decimal
    unmatched_payments: int
    reconciliation_discrepancies: int


class AllocatePaymentRequest(BaseModel):
    player_id: UUID
    resolution_note: str = Field(..., min_length=3, max_length=500)


class WithdrawalApproveRequest(BaseModel):
    admin_note: Optional[str] = Field(None, max_length=500)
    auto_dispatch_b2c: bool = False


class WithdrawalRejectRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class ReverseJournalRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class ResolveReconciliationRequest(BaseModel):
    resolution_note: str = Field(..., min_length=3, max_length=500)


class KycUpdateRequest(BaseModel):
    kyc_status: PlayerKYCStatus


class CreateAdminUserRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=100)
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=200)
    password: str = Field(..., min_length=8, max_length=200)
    role: AdminRole


@router.get("/dashboard/stats", response_model=DashboardStats)
async def get_dashboard_stats(db: AsyncSession = Depends(get_db)):
    now = utc_now()
    day_ago = now - timedelta(hours=24)

    total_players = await db.scalar(select(func.count(Player.id))) or 0
    active_players = await db.scalar(select(func.count(Player.id)).where(Player.last_login_at >= day_ago)) or 0
    total_balance = await db.scalar(
        select(
            func.coalesce(
                func.sum(
                    PlayerWallet.available_balance
                    + PlayerWallet.reserved_balance
                    + PlayerWallet.promotional_balance
                ),
                Decimal("0.00"),
            )
        )
    ) or Decimal("0.00")
    total_reserved = await db.scalar(
        select(func.coalesce(func.sum(PlayerWallet.reserved_balance), Decimal("0.00")))
    ) or Decimal("0.00")
    pending_deposits = (
        await db.scalar(select(func.count(DepositRequest.id)).where(DepositRequest.status == TransactionStatus.PENDING))
        or 0
    )
    pending_withdrawals = (
        await db.scalar(
            select(func.count(WithdrawalRequest.id)).where(
                WithdrawalRequest.status.in_(
                    [
                        WithdrawalStatus.PENDING,
                        WithdrawalStatus.PENDING_APPROVAL,
                        WithdrawalStatus.PARTIALLY_APPROVED,
                        WithdrawalStatus.APPROVED,
                        WithdrawalStatus.TIMEOUT,
                    ]
                )
            )
        )
        or 0
    )
    deposits_24h = await db.scalar(
        select(func.coalesce(func.sum(DepositRequest.amount), Decimal("0.00"))).where(
            DepositRequest.status == TransactionStatus.COMPLETED,
            DepositRequest.completed_at >= day_ago,
        )
    ) or Decimal("0.00")
    withdrawals_24h = await db.scalar(
        select(func.coalesce(func.sum(WithdrawalRequest.amount), Decimal("0.00"))).where(
            WithdrawalRequest.status == WithdrawalStatus.COMPLETED,
            WithdrawalRequest.completed_at >= day_ago,
        )
    ) or Decimal("0.00")
    gaming_volume = await db.scalar(
        select(func.coalesce(func.sum(func.abs(GamingTransaction.amount)), Decimal("0.00"))).where(
            GamingTransaction.processed_at >= day_ago
        )
    ) or Decimal("0.00")
    unmatched = (
        await db.scalar(
            select(func.count(UnmatchedPayment.id)).where(UnmatchedPayment.status == "PENDING_INVESTIGATION")
        )
        or 0
    )
    discrepancies = (
        await db.scalar(
            select(func.count(ReconciliationRecord.id)).where(
                ReconciliationRecord.status.in_([ReconciliationStatus.DISCREPANCY, ReconciliationStatus.UNMATCHED])
            )
        )
        or 0
    )

    return DashboardStats(
        total_players=total_players,
        active_players_24h=active_players,
        total_wallet_balance=total_balance,
        total_reserved_balance=total_reserved,
        pending_deposits=pending_deposits,
        pending_withdrawals=pending_withdrawals,
        total_deposits_24h=deposits_24h,
        total_withdrawals_24h=withdrawals_24h,
        total_gaming_volume_24h=gaming_volume,
        unmatched_payments=unmatched,
        reconciliation_discrepancies=discrepancies,
    )


# ==================== Players & Statements ====================

@router.get("/players")
async def list_players(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    search: Optional[str] = Query(None),
    kyc_status: Optional[PlayerKYCStatus] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    query = select(Player, PlayerWallet).join(PlayerWallet, Player.id == PlayerWallet.player_id)
    if search:
        pattern = f"%{search.strip()}%"
        query = query.where(
            Player.casino_user_id.ilike(pattern)
            | Player.username.ilike(pattern)
            | Player.phone_number.ilike(pattern)
            | Player.account_reference.ilike(pattern)
        )
    if kyc_status:
        query = query.where(Player.kyc_status == kyc_status)

    result = await db.execute(query.order_by(Player.registered_at.desc()).offset(skip).limit(limit))
    return [
        {
            "id": str(p.id),
            "casino_user_id": p.casino_user_id,
            "username": p.username,
            "full_name": p.full_name,
            "phone_number": p.phone_number,
            "account_reference": p.account_reference,
            "kyc_status": p.kyc_status.value,
            "is_active": p.is_active,
            "available_balance": w.available_balance,
            "reserved_balance": w.reserved_balance,
            "promotional_balance": w.promotional_balance,
            "total_balance": w.total_balance,
            "total_deposits": w.total_deposits,
            "total_withdrawals": w.total_withdrawals,
            "registered_at": format_eat_iso(p.registered_at),
        }
        for p, w in result.all()
    ]


@router.patch("/players/{player_id}/kyc")
async def update_player_kyc(
    player_id: UUID,
    payload: KycUpdateRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.COMPLIANCE_OFFICER, AdminRole.FINANCE_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    player = await db.get(Player, player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    old_kyc = player.kyc_status.value
    player.kyc_status = payload.kyc_status
    db.add(
        AuditLog(
            admin_user_id=admin.id,
            action="UPDATE_PLAYER_KYC",
            resource_type="PLAYER",
            resource_id=player.id,
            old_values={"kyc_status": old_kyc},
            new_values={"kyc_status": payload.kyc_status.value},
            success=True,
        )
    )
    await db.flush()
    return {"player_id": str(player.id), "kyc_status": player.kyc_status.value}


@router.get("/players/{player_id}/statement")
async def get_player_statement(
    player_id: UUID,
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
    format: str = Query("json", pattern="^(json|csv|xlsx)$"),
    db: AsyncSession = Depends(get_db),
):
    reporting = ReportingService(db)
    try:
        statement = await reporting.player_financial_statement(player_id, date_from, date_to)
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    if format == "json":
        return statement

    headers = [
        "Timestamp (EAT)",
        "Entry Type",
        "Available Delta (KES)",
        "Reserved Delta (KES)",
        "Promo Delta (KES)",
        "Available Balance After",
        "Description",
        "Reference Type",
        "Reference ID",
    ]
    rows = [
        [
            e["timestamp_eat"],
            e["entry_type"],
            e["available_delta"],
            e["reserved_delta"],
            e["promotional_delta"],
            e["balance_after"],
            e["description"],
            e["reference_type"],
            e["reference_id"],
        ]
        for e in statement["entries"]
    ]
    filename_base = f"statement_{statement['account_reference']}"
    if format == "csv":
        return Response(
            content=reporting.build_csv(headers, rows),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename_base}.csv"},
        )
    return Response(
        content=reporting.build_xlsx(statement["account_reference"], headers, rows),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename_base}.xlsx"},
    )


# ==================== Deposits & Unallocated Payments ====================

@router.get("/deposits")
async def list_deposits(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: Optional[TransactionStatus] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(DepositRequest, Player.account_reference, Player.username).join(Player).order_by(DepositRequest.created_at.desc())
    if status:
        q = q.where(DepositRequest.status == status)
    res = await db.execute(q.offset(skip).limit(limit))
    return [
        {
            "id": str(d.id),
            "player_id": str(d.player_id),
            "account_reference": ref,
            "player_username": uname,
            "payment_method": d.payment_method,
            "phone_number": d.phone_number,
            "amount": d.amount,
            "status": d.status.value,
            "checkout_request_id": d.external_reference,
            "mpesa_receipt_number": d.mpesa_receipt_number,
            "created_at_eat": format_eat_iso(d.created_at),
            "completed_at_eat": format_eat_iso(d.completed_at),
            "failed_reason": d.failed_reason,
        }
        for d, ref, uname in res.all()
    ]


@router.get("/unmatched-payments")
async def list_unmatched_payments(
    status: Optional[str] = Query("PENDING_INVESTIGATION"),
    db: AsyncSession = Depends(get_db),
):
    q = select(UnmatchedPayment).order_by(UnmatchedPayment.created_at.desc())
    if status:
        q = q.where(UnmatchedPayment.status == status)
    res = await db.execute(q)
    return [
        {
            "id": str(u.id),
            "amount": u.amount,
            "phone_number": u.phone_number,
            "account_reference": u.account_reference,
            "mpesa_receipt_number": u.mpesa_receipt_number,
            "reason": u.reason,
            "status": u.status,
            "transaction_date_eat": format_eat_iso(u.transaction_date),
            "resolved_player_id": str(u.resolved_player_id) if u.resolved_player_id else None,
            "resolution_note": u.resolution_note,
        }
        for u in res.scalars().all()
    ]


@router.post("/unmatched-payments/{unmatched_id}/allocate")
async def allocate_unmatched_payment(
    unmatched_id: UUID,
    payload: AllocatePaymentRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN, AdminRole.PAYMENT_OPERATOR)),
    db: AsyncSession = Depends(get_db),
):
    mpesa = MpesaService(db)
    try:
        updated = await mpesa.allocate_unmatched_payment(
            unmatched_id=unmatched_id,
            player_id=payload.player_id,
            admin_user_id=admin.id,
            resolution_note=payload.resolution_note,
        )
        return {
            "id": str(updated.id),
            "status": updated.status,
            "resolved_player_id": str(updated.resolved_player_id),
            "allocated_journal_entry_id": str(updated.allocated_journal_entry_id),
        }
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


# ==================== Withdrawals & B2C Payouts ====================

@router.get("/withdrawals")
async def list_withdrawals(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: Optional[WithdrawalStatus] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = (
        select(WithdrawalRequest, Player.account_reference, Player.username, B2CTransaction)
        .join(Player, Player.id == WithdrawalRequest.player_id)
        .outerjoin(B2CTransaction, B2CTransaction.withdrawal_request_id == WithdrawalRequest.id)
        .order_by(WithdrawalRequest.created_at.desc())
    )
    if status:
        q = q.where(WithdrawalRequest.status == status)
    res = await db.execute(q.offset(skip).limit(limit))
    return [
        {
            "id": str(w.id),
            "player_id": str(w.player_id),
            "account_reference": ref,
            "player_username": uname,
            "amount": w.amount,
            "destination_phone": w.destination_phone,
            "status": w.status.value,
            "requires_dual_approval": w.requires_dual_approval,
            "first_approved_by": str(w.first_approved_by) if w.first_approved_by else None,
            "approved_by": str(w.approved_by) if w.approved_by else None,
            "mpesa_receipt_number": b2c.transaction_id if b2c else None,
            "conversation_id": b2c.conversation_id if b2c else None,
            "created_at_eat": format_eat_iso(w.created_at),
            "completed_at_eat": format_eat_iso(w.completed_at),
            "rejection_reason": w.rejection_reason,
        }
        for w, ref, uname, b2c in res.all()
    ]


@router.post("/withdrawals/{withdrawal_id}/approve")
async def approve_withdrawal(
    withdrawal_id: UUID,
    payload: WithdrawalApproveRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN, AdminRole.PAYMENT_OPERATOR)),
    db: AsyncSession = Depends(get_db),
    daraja_client: MpesaDarajaClient = Depends(get_daraja_client),
):
    svc = WithdrawalService(db)
    try:
        wdr = await svc.approve_withdrawal(withdrawal_id, admin, payload.admin_note)
        b2c_info = None
        if payload.auto_dispatch_b2c and wdr.status == WithdrawalStatus.APPROVED:
            mpesa = MpesaService(db, client=daraja_client)
            b2c = await mpesa.initiate_withdrawal_payout(wdr.id)
            b2c_info = {"conversation_id": b2c.conversation_id, "originator_conversation_id": b2c.originator_conversation_id}
        return {
            "withdrawal_id": str(wdr.id),
            "status": wdr.status.value,
            "requires_dual_approval": wdr.requires_dual_approval,
            "b2c": b2c_info,
        }
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/withdrawals/{withdrawal_id}/dispatch-b2c")
async def dispatch_withdrawal_b2c(
    withdrawal_id: UUID,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN)),
    db: AsyncSession = Depends(get_db),
    daraja_client: MpesaDarajaClient = Depends(get_daraja_client),
):
    mpesa = MpesaService(db, client=daraja_client)
    try:
        b2c = await mpesa.initiate_withdrawal_payout(withdrawal_id)
        db.add(
            AuditLog(
                admin_user_id=admin.id,
                action="DISPATCH_B2C_PAYOUT",
                resource_type="WITHDRAWAL_REQUEST",
                resource_id=withdrawal_id,
                new_values={"conversation_id": b2c.conversation_id},
                success=True,
            )
        )
        await db.flush()
        return {
            "withdrawal_id": str(withdrawal_id),
            "b2c_transaction_id": str(b2c.id),
            "conversation_id": b2c.conversation_id,
            "originator_conversation_id": b2c.originator_conversation_id,
            "status": "PROCESSING",
        }
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/withdrawals/{withdrawal_id}/reject")
async def reject_withdrawal(
    withdrawal_id: UUID,
    payload: WithdrawalRejectRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN, AdminRole.PAYMENT_OPERATOR, AdminRole.COMPLIANCE_OFFICER)),
    db: AsyncSession = Depends(get_db),
):
    svc = WithdrawalService(db)
    try:
        wdr = await svc.reject_withdrawal(withdrawal_id, admin, payload.reason)
        return {"withdrawal_id": str(wdr.id), "status": wdr.status.value}
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/withdrawals/{withdrawal_id}/query-timeout")
async def query_timed_out_withdrawal(
    withdrawal_id: UUID,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN)),
    db: AsyncSession = Depends(get_db),
    daraja_client: MpesaDarajaClient = Depends(get_daraja_client),
):
    b2c = (
        await db.execute(select(B2CTransaction).where(B2CTransaction.withdrawal_request_id == withdrawal_id))
    ).scalar_one_or_none()
    if not b2c:
        raise HTTPException(status_code=404, detail="B2C transaction not found")
    mpesa = MpesaService(db, client=daraja_client)
    try:
        result = await mpesa.query_b2c_timeout_status(b2c.id)
        db.add(
            AuditLog(
                admin_user_id=admin.id,
                action="QUERY_B2C_TIMEOUT",
                resource_type="B2C_TRANSACTION",
                resource_id=b2c.id,
                new_values=result,
                success=True,
            )
        )
        await db.flush()
        return result
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


# ==================== Accounting, Trial Balance & Reversals ====================

@router.get("/accounts")
async def list_accounts(db: AsyncSession = Depends(get_db)):
    accounting = AccountingService(db)
    tb = await accounting.get_trial_balance()
    return tb["accounts"]


@router.get("/trial-balance")
async def get_trial_balance(as_of: Optional[datetime] = Query(None), db: AsyncSession = Depends(get_db)):
    accounting = AccountingService(db)
    return await accounting.get_trial_balance(as_of)


@router.get("/journal-entries")
async def list_journal_entries(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(JournalEntry).order_by(JournalEntry.transaction_date.desc()).offset(skip).limit(limit))
    entries = []
    for je in res.scalars().all():
        debits, credits = (
            await db.execute(
                select(
                    func.coalesce(func.sum(JournalEntryLine.debit_amount), Decimal("0.00")),
                    func.coalesce(func.sum(JournalEntryLine.credit_amount), Decimal("0.00")),
                ).where(JournalEntryLine.journal_entry_id == je.id)
            )
        ).one()
        entries.append(
            {
                "id": str(je.id),
                "reference": je.reference,
                "description": je.description,
                "source_type": je.source_type,
                "is_posted": je.is_posted,
                "is_reversing": je.is_reversing,
                "reversed_entry_id": str(je.reversed_entry_id) if je.reversed_entry_id else None,
                "transaction_date_eat": format_eat_iso(je.transaction_date),
                "total_debit": debits,
                "total_credit": credits,
            }
        )
    return entries


@router.post("/journal-entries/{entry_id}/reverse")
async def reverse_journal_entry(
    entry_id: UUID,
    payload: ReverseJournalRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    accounting = AccountingService(db)
    try:
        rev = await accounting.reverse_journal_entry(entry_id, admin.id, payload.reason)
        db.add(
            AuditLog(
                admin_user_id=admin.id,
                action="REVERSE_JOURNAL_ENTRY",
                resource_type="JOURNAL_ENTRY",
                resource_id=entry_id,
                new_values={"reversing_entry_id": str(rev.id), "reason": payload.reason},
                success=True,
            )
        )
        await db.flush()
        return {"reversing_entry_id": str(rev.id), "reference": rev.reference}
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


# ==================== Reconciliation & Financial Reports ====================

@router.get("/reconciliation")
async def list_reconciliation(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    status: Optional[ReconciliationStatus] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(ReconciliationRecord).order_by(ReconciliationRecord.reconciliation_date.desc())
    if status:
        q = q.where(ReconciliationRecord.status == status)
    res = await db.execute(q.offset(skip).limit(limit))
    return [
        {
            "id": str(r.id),
            "reconciliation_date": r.reconciliation_date.date().isoformat(),
            "source_type": r.source_type,
            "source_reference": r.source_reference,
            "amount_external": r.amount_external,
            "amount_internal": r.amount_internal,
            "difference": r.difference,
            "status": r.status.value,
            "discrepancy_reason": r.discrepancy_reason,
            "resolution_note": r.resolution_note,
        }
        for r in res.scalars().all()
    ]


@router.post("/reconciliation/run")
async def run_reconciliation_now(
    reconciliation_date: Optional[datetime] = Query(None),
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN, AdminRole.PAYMENT_OPERATOR)),
    db: AsyncSession = Depends(get_db),
):
    recon = ReconciliationService(db)
    summary = await recon.run_reconciliation(start_date=reconciliation_date)
    db.add(
        AuditLog(
            admin_user_id=admin.id,
            action="RUN_RECONCILIATION",
            resource_type="RECONCILIATION",
            new_values=summary,
            success=True,
        )
    )
    await db.flush()
    return summary


@router.post("/reconciliation/{record_id}/resolve")
async def resolve_reconciliation_record(
    record_id: UUID,
    payload: ResolveReconciliationRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    recon = ReconciliationService(db)
    try:
        rec = await recon.resolve_record(record_id, admin, payload.resolution_note)
        return {"id": str(rec.id), "status": rec.status.value}
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/reports/summary")
async def get_financial_report(
    period: str = Query("daily", pattern="^(daily|weekly|monthly)$"),
    format: str = Query("json", pattern="^(json|csv|xlsx)$"),
    db: AsyncSession = Depends(get_db),
):
    reporting = ReportingService(db)
    summary = await reporting.period_financial_summary(period=period)
    if format == "json":
        return summary

    headers = ["Metric", "Value"]
    rows = [[k, v] for k, v in summary.items()]
    filename = f"financial_report_{period}_{summary['start_utc'][:10]}"
    if format == "csv":
        return Response(
            content=reporting.build_csv(headers, rows),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename}.csv"},
        )
    return Response(
        content=reporting.build_xlsx(f"{period.title()} Report", headers, rows),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}.xlsx"},
    )


# ==================== Callbacks, Audit Logs & Admin Users ====================

@router.get("/callbacks")
async def list_callback_events(
    limit: int = Query(50, ge=1, le=200),
    callback_type: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(CallbackEvent).order_by(CallbackEvent.created_at.desc())
    if callback_type:
        q = q.where(CallbackEvent.callback_type == callback_type)
    res = await db.execute(q.limit(limit))
    return [
        {
            "id": str(e.id),
            "callback_type": e.callback_type,
            "source_ip": e.source_ip,
            "is_valid": e.is_valid,
            "processed": e.processed,
            "processing_error": e.processing_error,
            "payload": e.payload,
            "created_at_eat": format_eat_iso(e.created_at),
        }
        for e in res.scalars().all()
    ]


@router.get("/audit-logs")
async def list_audit_logs(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    action: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(AuditLog).order_by(AuditLog.created_at.desc())
    if action:
        q = q.where(AuditLog.action == action)
    if resource_type:
        q = q.where(AuditLog.resource_type == resource_type)
    res = await db.execute(q.offset(skip).limit(limit))
    return [
        {
            "id": str(log.id),
            "admin_user_id": str(log.admin_user_id) if log.admin_user_id else None,
            "action": log.action,
            "resource_type": log.resource_type,
            "resource_id": str(log.resource_id) if log.resource_id else None,
            "old_values": log.old_values,
            "new_values": log.new_values,
            "success": log.success,
            "error_message": log.error_message,
            "created_at_eat": format_eat_iso(log.created_at),
        }
        for log in res.scalars().all()
    ]


@router.get("/users")
async def list_admin_users(
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN, AdminRole.AUDITOR)),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(AdminUser).order_by(AdminUser.created_at.desc()))
    return [
        {
            "id": str(u.id),
            "username": u.username,
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role.value,
            "is_active": u.is_active,
            "mfa_enabled": u.mfa_enabled,
            "last_login_at_eat": format_eat_iso(u.last_login_at),
        }
        for u in res.scalars().all()
    ]


@router.post("/users")
async def create_admin_user(
    payload: CreateAdminUserRequest,
    admin: AdminUser = Depends(require_roles(AdminRole.SUPER_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    existing = (
        await db.execute(
            select(AdminUser).where(
                (AdminUser.username == payload.username) | (AdminUser.email == payload.email)
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Username or email already exists")

    user = AdminUser(
        username=payload.username.strip(),
        email=payload.email.strip(),
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    db.add(user)
    await db.flush()
    db.add(
        AuditLog(
            admin_user_id=admin.id,
            action="CREATE_ADMIN_USER",
            resource_type="ADMIN_USER",
            resource_id=user.id,
            new_values={"username": user.username, "role": user.role.value},
            success=True,
        )
    )
    await db.flush()
    return {"id": str(user.id), "username": user.username, "role": user.role.value}