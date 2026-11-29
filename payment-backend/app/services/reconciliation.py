from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthorizationError, ReconciliationError
from app.core.timezone import utc_now
from app.db.models import (
    AdminRole,
    AdminUser,
    AuditLog,
    B2CTransaction,
    C2BTransaction,
    DepositRequest,
    JournalEntry,
    JournalEntryLine,
    MpesaTransaction,
    MpesaTransactionType,
    Player,
    PlayerWallet,
    ReconciliationRecord,
    ReconciliationStatus,
    TransactionStatus,
    WalletLedger,
    WithdrawalRequest,
    WithdrawalStatus,
)
from app.services.accounting import AccountingService, money


class ReconciliationService:
    """Automated multi-rail reconciliation engine. Never auto-adjusts balances to force matches."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.accounting = AccountingService(db)

    async def _upsert_record(
        self,
        recon_date: datetime,
        source_type: str,
        source_reference: str,
        amount_external: Decimal,
        amount_internal: Decimal,
        status: ReconciliationStatus,
        internal_reference_id: Optional[UUID] = None,
        internal_reference_type: Optional[str] = None,
        discrepancy_reason: Optional[str] = None,
    ) -> ReconciliationRecord:
        existing = (
            await self.db.execute(
                select(ReconciliationRecord).where(
                    ReconciliationRecord.reconciliation_date == recon_date,
                    ReconciliationRecord.source_type == source_type,
                    ReconciliationRecord.source_reference == source_reference,
                )
            )
        ).scalar_one_or_none()

        diff = money(amount_external) - money(amount_internal)
        if existing:
            existing.internal_reference_id = internal_reference_id
            existing.internal_reference_type = internal_reference_type
            existing.amount_external = money(amount_external)
            existing.amount_internal = money(amount_internal)
            existing.difference = diff
            if existing.status != ReconciliationStatus.RESOLVED:
                existing.status = status
                existing.discrepancy_reason = discrepancy_reason
            existing.updated_at = utc_now()
            return existing

        rec = ReconciliationRecord(
            reconciliation_date=recon_date,
            source_type=source_type,
            source_reference=source_reference,
            internal_reference_id=internal_reference_id,
            internal_reference_type=internal_reference_type,
            amount_external=money(amount_external),
            amount_internal=money(amount_internal),
            difference=diff,
            status=status,
            discrepancy_reason=discrepancy_reason,
        )
        self.db.add(rec)
        return rec

    async def run_reconciliation(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        bank_settlements: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Run full payment, wallet ledger, GL liability, and optional bank reconciliation."""
        if start_date is None:
            now = utc_now()
            start_date = now.replace(hour=0, minute=0, second=0, microsecond=0)
        if end_date is None:
            end_date = start_date + timedelta(days=1)

        records: List[ReconciliationRecord] = []

        # 1. STK Push receipts vs DepositRequests
        mpesa_stk = (
            await self.db.execute(
                select(MpesaTransaction).where(
                    MpesaTransaction.transaction_type == MpesaTransactionType.STK_PUSH,
                    MpesaTransaction.status == TransactionStatus.COMPLETED,
                    MpesaTransaction.created_at >= start_date,
                    MpesaTransaction.created_at < end_date,
                )
            )
        ).scalars().all()
        dep_stk = (
            await self.db.execute(
                select(DepositRequest).where(
                    DepositRequest.payment_method == "MPESA_STK_PUSH",
                    DepositRequest.status == TransactionStatus.COMPLETED,
                    DepositRequest.completed_at >= start_date,
                    DepositRequest.completed_at < end_date,
                )
            )
        ).scalars().all()

        mpesa_map = {t.mpesa_receipt_number: t for t in mpesa_stk if t.mpesa_receipt_number}
        dep_map = {d.mpesa_receipt_number: d for d in dep_stk if d.mpesa_receipt_number}
        for receipt in sorted(set(mpesa_map.keys()) | set(dep_map.keys())):
            mt = mpesa_map.get(receipt)
            dp = dep_map.get(receipt)
            ext_amt = mt.amount if mt else Decimal("0.00")
            int_amt = dp.amount if dp else Decimal("0.00")
            reason = None
            status = ReconciliationStatus.MATCHED
            if not mt:
                status = ReconciliationStatus.DISCREPANCY
                reason = "Missing MpesaTransaction record"
            elif not dp:
                status = ReconciliationStatus.DISCREPANCY
                reason = "Missing DepositRequest record"
            elif ext_amt != int_amt:
                status = ReconciliationStatus.DISCREPANCY
                reason = f"Amount mismatch: M-Pesa={ext_amt}, Deposit={int_amt}"

            records.append(
                await self._upsert_record(
                    recon_date=start_date,
                    source_type="MPESA_STK",
                    source_reference=receipt,
                    amount_external=ext_amt,
                    amount_internal=int_amt,
                    status=status,
                    internal_reference_id=dp.id if dp else None,
                    internal_reference_type="DEPOSIT_REQUEST" if dp else None,
                    discrepancy_reason=reason,
                )
            )

        # 2. C2B PayBill receipts vs DepositRequests / Unmatched
        c2b_list = (
            await self.db.execute(
                select(C2BTransaction).where(
                    C2BTransaction.status == TransactionStatus.COMPLETED,
                    C2BTransaction.created_at >= start_date,
                    C2BTransaction.created_at < end_date,
                )
            )
        ).scalars().all()
        for c2b in c2b_list:
            dp = await self.db.get(DepositRequest, c2b.deposit_request_id) if c2b.deposit_request_id else None
            int_amt = dp.amount if dp else Decimal("0.00")
            if not c2b.is_matched:
                status = ReconciliationStatus.UNMATCHED
                reason = "Unallocated PayBill receipt awaiting admin matching"
            elif c2b.amount != int_amt:
                status = ReconciliationStatus.DISCREPANCY
                reason = f"C2B vs DepositRequest amount mismatch ({c2b.amount} vs {int_amt})"
            else:
                status = ReconciliationStatus.MATCHED
                reason = None

            records.append(
                await self._upsert_record(
                    recon_date=start_date,
                    source_type="MPESA_C2B",
                    source_reference=c2b.mpesa_receipt_number,
                    amount_external=c2b.amount,
                    amount_internal=int_amt,
                    status=status,
                    internal_reference_id=dp.id if dp else None,
                    internal_reference_type="DEPOSIT_REQUEST" if dp else None,
                    discrepancy_reason=reason,
                )
            )

        # 3. B2C payouts vs WithdrawalRequests
        b2c_list = (
            await self.db.execute(
                select(B2CTransaction).where(
                    B2CTransaction.status == TransactionStatus.COMPLETED,
                    B2CTransaction.completed_at >= start_date,
                    B2CTransaction.completed_at < end_date,
                )
            )
        ).scalars().all()
        for b2c in b2c_list:
            wdr = await self.db.get(WithdrawalRequest, b2c.withdrawal_request_id)
            int_amt = wdr.amount if (wdr and wdr.status == WithdrawalStatus.COMPLETED) else Decimal("0.00")
            if not wdr or wdr.status != WithdrawalStatus.COMPLETED:
                status = ReconciliationStatus.DISCREPANCY
                reason = "Completed B2C missing completed WithdrawalRequest"
            elif b2c.amount != int_amt:
                status = ReconciliationStatus.DISCREPANCY
                reason = f"B2C vs Withdrawal amount mismatch ({b2c.amount} vs {int_amt})"
            else:
                status = ReconciliationStatus.MATCHED
                reason = None
            records.append(
                await self._upsert_record(
                    recon_date=start_date,
                    source_type="MPESA_B2C",
                    source_reference=b2c.transaction_id or b2c.conversation_id,
                    amount_external=b2c.amount,
                    amount_internal=int_amt,
                    status=status,
                    internal_reference_id=wdr.id if wdr else None,
                    internal_reference_type="WITHDRAWAL_REQUEST" if wdr else None,
                    discrepancy_reason=reason,
                )
            )

        # 4. Wallet Balance vs WalletLedger per player
        wallets = (await self.db.execute(select(PlayerWallet))).scalars().all()
        for w in wallets:
            avail_sum, res_sum, promo_sum = (
                await self.db.execute(
                    select(
                        func.coalesce(func.sum(WalletLedger.amount), Decimal("0.00")),
                        func.coalesce(func.sum(WalletLedger.reserved_delta), Decimal("0.00")),
                        func.coalesce(func.sum(WalletLedger.promotional_delta), Decimal("0.00")),
                    ).where(WalletLedger.player_id == w.player_id)
                )
            ).one()
            ledger_total = money(avail_sum) + money(res_sum) + money(promo_sum)
            wallet_total = money(w.total_balance)
            player = await self.db.get(Player, w.player_id)
            ref = f"PLAYER_{player.account_reference if player else w.player_id}"
            matched = wallet_total == ledger_total
            records.append(
                await self._upsert_record(
                    recon_date=start_date,
                    source_type="WALLET_LEDGER",
                    source_reference=ref,
                    amount_external=wallet_total,
                    amount_internal=ledger_total,
                    status=ReconciliationStatus.MATCHED if matched else ReconciliationStatus.DISCREPANCY,
                    internal_reference_id=w.id,
                    internal_reference_type="PLAYER_WALLET",
                    discrepancy_reason=None if matched else "PlayerWallet differs from WalletLedger sum",
                )
            )

        # 5. GL Liability (2100 + 2110) vs PlayerWallets sum
        accounts = await self.accounting.get_system_accounts()
        gl_2100 = money(accounts["CUSTOMER_WALLET"].current_balance)
        gl_2110 = money(accounts["RESERVED_WITHDRAWAL"].current_balance)
        gl_liability = gl_2100 + gl_2110
        total_wallets = sum((money(w.total_balance) for w in wallets), Decimal("0.00"))
        liability_ok = gl_liability == total_wallets
        records.append(
            await self._upsert_record(
                recon_date=start_date,
                source_type="GL_CUSTOMER_LIABILITY",
                source_reference=f"LIAB_{start_date.date().isoformat()}",
                amount_external=gl_liability,
                amount_internal=total_wallets,
                status=ReconciliationStatus.MATCHED if liability_ok else ReconciliationStatus.DISCREPANCY,
                discrepancy_reason=None if liability_ok else f"GL 2100+2110 ({gl_liability}) != Wallet sum ({total_wallets})",
            )
        )

        # 6. GL Trial Balance (Total Debits == Total Credits)
        tb = await self.accounting.get_trial_balance(as_of=end_date)
        records.append(
            await self._upsert_record(
                recon_date=start_date,
                source_type="GL_TRIAL_BALANCE",
                source_reference=f"TB_{start_date.date().isoformat()}",
                amount_external=tb["total_debits"],
                amount_internal=tb["total_credits"],
                status=ReconciliationStatus.MATCHED if tb["is_balanced"] else ReconciliationStatus.DISCREPANCY,
                discrepancy_reason=None if tb["is_balanced"] else "General Ledger Debits != Credits",
            )
        )

        # 7. Optional Bank Settlement statement lines vs Company Bank account (1120)
        if bank_settlements:
            for item in bank_settlements:
                ext_ref = str(item["reference"])
                ext_amt = money(item["amount"])
                je_line_amt = (
                    await self.db.execute(
                        select(func.coalesce(func.sum(JournalEntryLine.debit_amount), Decimal("0.00")))
                        .join(JournalEntry, JournalEntry.id == JournalEntryLine.journal_entry_id)
                        .where(
                            JournalEntryLine.account_id == accounts["COMPANY_BANK"].id,
                            JournalEntry.reference == ext_ref,
                            JournalEntry.is_posted == True,
                        )
                    )
                ).scalar_one()
                int_amt = money(je_line_amt)
                ok = ext_amt == int_amt
                records.append(
                    await self._upsert_record(
                        recon_date=start_date,
                        source_type="BANK_SETTLEMENT",
                        source_reference=ext_ref,
                        amount_external=ext_amt,
                        amount_internal=int_amt,
                        status=ReconciliationStatus.MATCHED if ok else ReconciliationStatus.DISCREPANCY,
                        discrepancy_reason=None if ok else "Bank statement settlement not matched in GL 1120",
                    )
                )

        await self.db.flush()

        summary = {
            "reconciliation_date": start_date.date().isoformat(),
            "total_records": len(records),
            "matched": sum(1 for r in records if r.status == ReconciliationStatus.MATCHED),
            "unmatched": sum(1 for r in records if r.status == ReconciliationStatus.UNMATCHED),
            "discrepancies": sum(1 for r in records if r.status == ReconciliationStatus.DISCREPANCY),
            "resolved": sum(1 for r in records if r.status == ReconciliationStatus.RESOLVED),
        }
        return summary

    async def resolve_record(
        self,
        record_id: UUID,
        admin_user: AdminUser,
        resolution_note: str,
    ) -> ReconciliationRecord:
        if admin_user.role not in (AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN):
            raise AuthorizationError("Only FINANCE_ADMIN or SUPER_ADMIN can resolve reconciliation discrepancies")
        rec = await self.db.get(ReconciliationRecord, record_id)
        if not rec:
            raise ReconciliationError("Reconciliation record not found")
        old_status = rec.status.value
        rec.status = ReconciliationStatus.RESOLVED
        rec.investigated_by = admin_user.id
        rec.investigated_at = utc_now()
        rec.resolution_note = resolution_note

        self.db.add(
            AuditLog(
                admin_user_id=admin_user.id,
                action="RESOLVE_RECONCILIATION",
                resource_type="RECONCILIATION_RECORD",
                resource_id=rec.id,
                old_values={"status": old_status},
                new_values={"status": "RESOLVED", "resolution_note": resolution_note},
                success=True,
            )
        )
        await self.db.flush()
        return rec
