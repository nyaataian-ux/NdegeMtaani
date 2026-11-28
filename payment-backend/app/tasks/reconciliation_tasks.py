from celery import shared_task
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy import select, func, and_
from datetime import datetime, timedelta
from decimal import Decimal
import logging

from app.core.config import settings
from app.db.models import (
    ReconciliationRecord,
    ReconciliationStatus,
    MpesaTransaction,
    MpesaTransactionType,
    TransactionStatus,
    DepositRequest,
    WithdrawalRequest,
    WithdrawalStatus,
    B2CTransaction,
    WalletLedger,
    JournalEntry,
    JournalEntryLine,
    AccountingAccount,
    AccountType,
)
from app.services.wallet import WalletService

logger = logging.getLogger(__name__)

engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
async_session_maker = async_sessionmaker(engine, expire_on_commit=False)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def run_daily_reconciliation(self):
    """Run daily reconciliation of all payment flows."""
    import asyncio
    asyncio.run(_run_daily_reconciliation())


async def _run_daily_reconciliation():
    async with async_session_maker() as db:
        wallet_service = WalletService(db)

        # Reconcile for previous day
        recon_date = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=1)
        end_date = recon_date + timedelta(days=1)

        logger.info(f"Running daily reconciliation for {recon_date.date()}")

        # 1. Reconcile STK Push deposits
        await _reconcile_stk_push(db, recon_date, end_date)

        # 2. Reconcile C2B deposits
        await _reconcile_c2b(db, recon_date, end_date)

        # 3. Reconcile B2C withdrawals
        await _reconcile_b2c(db, recon_date, end_date)

        # 4. Reconcile wallet ledger vs journal entries
        await _reconcile_wallet_ledger(db, recon_date, end_date)

        # 5. Reconcile general ledger trial balance
        await _reconcile_gl_trial_balance(db, recon_date)

        logger.info(f"Daily reconciliation completed for {recon_date.date()}")


async def _reconcile_stk_push(db, start_date, end_date):
    """Reconcile STK Push deposits."""
    # Get completed STK Push transactions from M-Pesa
    mpesa_result = await db.execute(
        select(MpesaTransaction).where(
            MpesaTransaction.transaction_type == MpesaTransactionType.STK_PUSH,
            MpesaTransaction.status == TransactionStatus.COMPLETED,
            MpesaTransaction.created_at >= start_date,
            MpesaTransaction.created_at < end_date,
        )
    )
    mpesa_txns = mpesa_result.scalars().all()

    # Get completed deposit requests
    deposit_result = await db.execute(
        select(DepositRequest).where(
            DepositRequest.status == TransactionStatus.COMPLETED,
            DepositRequest.completed_at >= start_date,
            DepositRequest.completed_at < end_date,
        )
    )
    deposits = deposit_result.scalars().all()

    # Match by M-Pesa receipt number
    mpesa_by_receipt = {txn.mpesa_receipt_number: txn for txn in mpesa_txns if txn.mpesa_receipt_number}
    deposit_by_receipt = {d.mpesa_receipt_number: d for d in deposits if d.mpesa_receipt_number}

    all_receipts = set(mpesa_by_receipt.keys()) | set(deposit_by_receipt.keys())

    for receipt in all_receipts:
        mpesa_txn = mpesa_by_receipt.get(receipt)
        deposit = deposit_by_receipt.get(receipt)

        amount_external = mpesa_txn.net_amount if mpesa_txn else Decimal("0")
        amount_internal = deposit.amount if deposit else Decimal("0")
        difference = amount_external - amount_internal

        status = ReconciliationStatus.MATCHED
        if not mpesa_txn:
            status = ReconciliationStatus.DISCREPANCY
        elif not deposit:
            status = ReconciliationStatus.DISCREPANCY
        elif difference != 0:
            status = ReconciliationStatus.DISCREPANCY

        rec = ReconciliationRecord(
            reconciliation_date=start_date,
            source_type="MPESA_STK",
            source_reference=receipt,
            internal_reference_id=deposit.id if deposit else None,
            internal_reference_type="DEPOSIT_REQUEST" if deposit else None,
            amount_external=amount_external,
            amount_internal=amount_internal,
            difference=difference,
            status=status,
            discrepancy_reason="Missing in internal records" if not deposit else
                             "Missing in M-Pesa records" if not mpesa_txn else
                             "Amount mismatch" if difference != 0 else None,
        )
        db.add(rec)

    await db.commit()


async def _reconcile_c2b(db, start_date, end_date):
    """Reconcile C2B deposits."""
    from app.db.models import C2BTransaction

    c2b_result = await db.execute(
        select(C2BTransaction).where(
            C2BTransaction.status == TransactionStatus.COMPLETED,
            C2BTransaction.created_at >= start_date,
            C2BTransaction.created_at < end_date,
        )
    )
    c2b_txns = c2b_result.scalars().all()

    for c2b in c2b_txns:
        rec = ReconciliationRecord(
            reconciliation_date=start_date,
            source_type="MPESA_C2B",
            source_reference=c2b.mpesa_receipt_number,
            internal_reference_id=c2b.deposit_request_id,
            internal_reference_type="DEPOSIT_REQUEST" if c2b.deposit_request_id else None,
            amount_external=c2b.amount,
            amount_internal=c2b.deposit_request.amount if c2b.deposit_request else Decimal("0"),
            difference=c2b.amount - (c2b.deposit_request.amount if c2b.deposit_request else Decimal("0")),
            status=ReconciliationStatus.MATCHED if c2b.is_matched else ReconciliationStatus.UNMATCHED,
            discrepancy_reason=None if c2b.is_matched else "Unmatched C2B payment",
        )
        db.add(rec)

    await db.commit()


async def _reconcile_b2c(db, start_date, end_date):
    """Reconcile B2C withdrawals."""
    b2c_result = await db.execute(
        select(B2CTransaction).where(
            B2CTransaction.status == TransactionStatus.COMPLETED,
            B2CTransaction.submitted_at >= start_date,
            B2CTransaction.submitted_at < end_date,
        )
    )
    b2c_txns = b2c_result.scalars().all()

    for b2c in b2c_txns:
        mpesa_txn = b2c.mpesa_transaction
        withdrawal = b2c.withdrawal_request

        amount_external = mpesa_txn.net_amount if mpesa_txn else Decimal("0")
        amount_internal = withdrawal.amount if withdrawal else Decimal("0")
        difference = amount_external - amount_internal

        status = ReconciliationStatus.MATCHED
        if not mpesa_txn:
            status = ReconciliationStatus.DISCREPANCY
        elif difference != 0:
            status = ReconciliationStatus.DISCREPANCY

        rec = ReconciliationRecord(
            reconciliation_date=start_date,
            source_type="MPESA_B2C",
            source_reference=mpesa_txn.mpesa_receipt_number if mpesa_txn else b2c.conversation_id,
            internal_reference_id=withdrawal.id if withdrawal else None,
            internal_reference_type="WITHDRAWAL_REQUEST" if withdrawal else None,
            amount_external=amount_external,
            amount_internal=amount_internal,
            difference=difference,
            status=status,
            discrepancy_reason="Missing M-Pesa record" if not mpesa_txn else
                             "Amount mismatch" if difference != 0 else None,
        )
        db.add(rec)

    await db.commit()


async def _reconcile_wallet_ledger(db, start_date, end_date):
    """Reconcile wallet ledger against journal entries."""
    # Get wallet ledger totals per player
    ledger_result = await db.execute(
        select(
            WalletLedger.player_id,
            func.sum(WalletLedger.amount).label("ledger_total"),
        ).where(
            WalletLedger.created_at >= start_date,
            WalletLedger.created_at < end_date,
        ).group_by(WalletLedger.player_id)
    )
    ledger_totals = {row.player_id: row.ledger_total for row in ledger_result}

    # Get journal entry line totals for CUSTOMER_WALLET account per player
    customer_wallet_account = await db.execute(
        select(AccountingAccount).where(AccountingAccount.code == "2100")
    )
    customer_wallet = customer_wallet_account.scalar_one_or_none()

    if customer_wallet:
        je_result = await db.execute(
            select(
                JournalEntryLine.player_id,
                func.sum(JournalEntryLine.debit_amount - JournalEntryLine.credit_amount).label("je_total"),
            ).join(JournalEntry).where(
                JournalEntryLine.account_id == customer_wallet.id,
                JournalEntry.is_posted == True,
                JournalEntry.transaction_date >= start_date,
                JournalEntry.transaction_date < end_date,
            ).group_by(JournalEntryLine.player_id)
        )
        je_totals = {row.player_id: row.je_total for row in je_result}

        all_players = set(ledger_totals.keys()) | set(je_totals.keys())

        for player_id in all_players:
            ledger_total = ledger_totals.get(player_id, Decimal("0"))
            je_total = je_totals.get(player_id, Decimal("0"))
            difference = ledger_total - je_total

            status = ReconciliationStatus.MATCHED
            if difference != 0:
                status = ReconciliationStatus.DISCREPANCY

            rec = ReconciliationRecord(
                reconciliation_date=start_date,
                source_type="WALLET_LEDGER",
                source_reference=f"PLAYER_{player_id}",
                amount_external=ledger_total,
                amount_internal=je_total,
                difference=difference,
                status=status,
                discrepancy_reason="Wallet ledger vs journal entry mismatch" if difference != 0 else None,
            )
            db.add(rec)

    await db.commit()


async def _reconcile_gl_trial_balance(db, recon_date):
    """Reconcile general ledger trial balance (debits = credits)."""
    # Sum all posted journal entry lines
    result = await db.execute(
        select(
            func.sum(JournalEntryLine.debit_amount).label("total_debits"),
            func.sum(JournalEntryLine.credit_amount).label("total_credits"),
        ).join(JournalEntry).where(
            JournalEntry.is_posted == True,
            JournalEntry.transaction_date < recon_date + timedelta(days=1),
        )
    )
    row = result.first()
    total_debits = row.total_debits or Decimal("0")
    total_credits = row.total_credits or Decimal("0")
    difference = total_debits - total_credits

    status = ReconciliationStatus.MATCHED
    if difference != 0:
        status = ReconciliationStatus.DISCREPANCY

    rec = ReconciliationRecord(
        reconciliation_date=recon_date,
        source_type="GL_TRIAL_BALANCE",
        source_reference=f"TB_{recon_date.date()}",
        amount_external=total_debits,
        amount_internal=total_credits,
        difference=difference,
        status=status,
        discrepancy_reason="Trial balance out of balance" if difference != 0 else None,
    )
    db.add(rec)

    await db.commit()