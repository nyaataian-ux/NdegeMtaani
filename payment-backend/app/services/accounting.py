from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional
from uuid import UUID, uuid4
from datetime import datetime

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AccountingError
from app.core.timezone import utc_now
from app.db.models import (
    AccountingAccount,
    AccountType,
    JournalEntry,
    JournalEntryLine,
)
from app.db.seed import seed_chart_of_accounts

ACCOUNT_CODES = {
    "MPESA_COLLECTION": "1100",
    "MPESA_PAYOUT": "1110",
    "COMPANY_BANK": "1120",
    "CUSTOMER_WALLET": "2100",
    "RESERVED_WITHDRAWAL": "2110",
    "UNALLOCATED_PAYMENTS": "2120",
    "GROSS_GAMING_REVENUE": "4100",
    "OTHER_REVENUE": "4200",
    "MPESA_FEES": "5100",
    "PLATFORM_FEES": "5200",
    "GAME_PROVIDER_FEES": "5300",
    "PROMO_BONUS_EXPENSE": "5400",
    "OPERATING_EXPENSES": "5500",
}


def money(value: Decimal | int | float | str) -> Decimal:
    """Convert any numeric input safely to quantized Decimal(0.01)."""
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


class AccountingService:
    """Double-entry General Ledger engine enforcing Debits == Credits and append-only immutability."""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_system_accounts(self) -> Dict[str, AccountingAccount]:
        by_code = await seed_chart_of_accounts(self.db)
        return {key: by_code[code] for key, code in ACCOUNT_CODES.items()}

    async def create_and_post_journal_entry(
        self,
        reference: str,
        description: str,
        lines: List[Dict[str, Any]],
        source_type: Optional[str] = None,
        source_id: Optional[UUID] = None,
        transaction_date: Optional[datetime] = None,
        created_by: Optional[UUID] = None,
        is_reversing: bool = False,
        reversed_entry_id: Optional[UUID] = None,
        meta: Optional[Dict[str, Any]] = None,
    ) -> JournalEntry:
        """Create and atomically post a strictly balanced double-entry journal entry."""
        if not lines:
            raise AccountingError("Journal entry must contain at least two lines")

        normalized_lines: List[Dict[str, Any]] = []
        total_debit = Decimal("0.00")
        total_credit = Decimal("0.00")

        for line in lines:
            debit = money(line.get("debit", "0.00"))
            credit = money(line.get("credit", "0.00"))
            if debit < Decimal("0.00") or credit < Decimal("0.00"):
                raise AccountingError("Debit and credit amounts must be non-negative")
            if debit > Decimal("0.00") and credit > Decimal("0.00"):
                raise AccountingError("A single journal line cannot carry both debit and credit")
            if debit == Decimal("0.00") and credit == Decimal("0.00"):
                continue
            total_debit += debit
            total_credit += credit
            normalized_lines.append({**line, "debit": debit, "credit": credit})

        if total_debit == Decimal("0.00"):
            raise AccountingError("Journal entry total must be strictly positive")
        if total_debit != total_credit:
            raise AccountingError(
                f"Journal entry unbalanced: debits={total_debit}, credits={total_credit}"
            )

        existing = await self.db.execute(
            select(JournalEntry).where(JournalEntry.reference == reference)
        )
        if existing.scalar_one_or_none():
            reference = f"{reference}-{uuid4().hex[:6].upper()}"

        now = utc_now()
        je = JournalEntry(
            reference=reference,
            description=description,
            transaction_date=transaction_date or now,
            posted_date=now,
            is_posted=True,
            is_reversing=is_reversing,
            reversed_entry_id=reversed_entry_id,
            source_type=source_type,
            source_id=source_id,
            created_by=created_by,
            meta=meta or {},
        )
        self.db.add(je)
        await self.db.flush()

        for line in normalized_lines:
            account = await self.db.get(AccountingAccount, line["account_id"])
            if not account:
                raise AccountingError(f"Accounting account {line['account_id']} not found")
            jel = JournalEntryLine(
                journal_entry_id=je.id,
                account_id=account.id,
                debit_amount=line["debit"],
                credit_amount=line["credit"],
                description=line.get("description"),
                player_id=line.get("player_id"),
                meta=line.get("meta", {}),
            )
            self.db.add(jel)

            # Update cached running balance using natural normal-balance convention:
            # ASSET / EXPENSE increase on Debit; LIABILITY / EQUITY / REVENUE increase on Credit.
            if account.account_type in (AccountType.ASSET, AccountType.EXPENSE):
                account.current_balance += line["debit"] - line["credit"]
            else:
                account.current_balance += line["credit"] - line["debit"]

        await self.db.flush()
        return je

    async def reverse_journal_entry(
        self,
        entry_id: UUID,
        admin_user_id: UUID,
        reason: str,
    ) -> JournalEntry:
        """Create an immutable equal-and-opposite reversing journal entry."""
        original = await self.db.get(JournalEntry, entry_id)
        if not original:
            raise AccountingError("Journal entry not found")
        if not original.is_posted:
            raise AccountingError("Only posted journal entries can be reversed")

        existing_reversal = await self.db.execute(
            select(JournalEntry).where(JournalEntry.reversed_entry_id == entry_id)
        )
        if existing_reversal.scalar_one_or_none():
            raise AccountingError("Journal entry has already been reversed")

        orig_lines_res = await self.db.execute(
            select(JournalEntryLine).where(JournalEntryLine.journal_entry_id == entry_id)
        )
        orig_lines = orig_lines_res.scalars().all()
        if not orig_lines:
            raise AccountingError("Cannot reverse journal entry with no lines")

        reversing_lines = [
            {
                "account_id": ln.account_id,
                "debit": ln.credit_amount,
                "credit": ln.debit_amount,
                "description": f"Reversal: {ln.description or original.reference}",
                "player_id": ln.player_id,
                "meta": {"reversed_line_id": str(ln.id), "reason": reason},
            }
            for ln in orig_lines
        ]

        return await self.create_and_post_journal_entry(
            reference=f"REV-{original.reference[:70]}",
            description=f"Reversal of {original.reference}: {reason}",
            lines=reversing_lines,
            source_type="REVERSAL",
            source_id=original.id,
            created_by=admin_user_id,
            is_reversing=True,
            reversed_entry_id=original.id,
            meta={"reason": reason, "original_reference": original.reference},
        )

    async def get_trial_balance(self, as_of: Optional[datetime] = None) -> Dict[str, Any]:
        """Compute GL Trial Balance verifying Total Debits == Total Credits."""
        accounts_by_key = await self.get_system_accounts()
        accounts_res = await self.db.execute(
            select(AccountingAccount).order_by(AccountingAccount.code)
        )
        accounts = accounts_res.scalars().all()

        rows: List[Dict[str, Any]] = []
        grand_debits = Decimal("0.00")
        grand_credits = Decimal("0.00")

        for acc in accounts:
            q = (
                select(
                    func.coalesce(func.sum(JournalEntryLine.debit_amount), Decimal("0.00")),
                    func.coalesce(func.sum(JournalEntryLine.credit_amount), Decimal("0.00")),
                )
                .join(JournalEntry, JournalEntry.id == JournalEntryLine.journal_entry_id)
                .where(
                    JournalEntryLine.account_id == acc.id,
                    JournalEntry.is_posted == True,
                )
            )
            if as_of:
                q = q.where(JournalEntry.transaction_date <= as_of)
            debit_sum, credit_sum = (await self.db.execute(q)).one()
            debit_val = money(debit_sum or 0)
            credit_val = money(credit_sum or 0)
            grand_debits += debit_val
            grand_credits += credit_val

            if acc.account_type in (AccountType.ASSET, AccountType.EXPENSE):
                net_balance = debit_val - credit_val
            else:
                net_balance = credit_val - debit_val

            rows.append(
                {
                    "account_id": str(acc.id),
                    "code": acc.code,
                    "name": acc.name,
                    "account_type": acc.account_type.value,
                    "total_debit": debit_val,
                    "total_credit": credit_val,
                    "net_balance": net_balance,
                }
            )

        return {
            "as_of": as_of or utc_now(),
            "accounts": rows,
            "total_debits": grand_debits,
            "total_credits": grand_credits,
            "is_balanced": grand_debits == grand_credits,
            "difference": grand_debits - grand_credits,
        }
