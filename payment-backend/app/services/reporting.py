import csv
import io
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional
from uuid import UUID

from openpyxl import Workbook
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import PlayerNotFoundError
from app.core.timezone import format_eat_iso, to_eat, utc_now
from app.db.models import (
    DepositRequest,
    GamingTransaction,
    GamingTransactionType,
    PaymentFee,
    Player,
    PlayerWallet,
    TransactionStatus,
    UnmatchedPayment,
    WalletLedger,
    WithdrawalRequest,
    WithdrawalStatus,
)
from app.services.accounting import AccountingService, money


class ReportingService:
    """Financial, GGR, liability, player statement, CSV, and Excel reporting engine."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.accounting = AccountingService(db)

    async def period_financial_summary(
        self,
        period: str = "daily",
        reference_date: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        """Compute Daily / Weekly / Monthly financial report using UTC storage bounds & EAT metadata."""
        ref = reference_date or utc_now()
        end_dt = ref.replace(hour=23, minute=59, second=59, microsecond=999999)
        if period == "weekly":
            start_dt = (ref - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "monthly":
            start_dt = ref.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        else:
            start_dt = ref.replace(hour=0, minute=0, second=0, microsecond=0)

        deposits_total = (
            await self.db.execute(
                select(func.coalesce(func.sum(DepositRequest.amount), Decimal("0.00"))).where(
                    DepositRequest.status == TransactionStatus.COMPLETED,
                    DepositRequest.completed_at >= start_dt,
                    DepositRequest.completed_at <= end_dt,
                )
            )
        ).scalar_one()

        withdrawals_total = (
            await self.db.execute(
                select(func.coalesce(func.sum(WithdrawalRequest.amount), Decimal("0.00"))).where(
                    WithdrawalRequest.status == WithdrawalStatus.COMPLETED,
                    WithdrawalRequest.completed_at >= start_dt,
                    WithdrawalRequest.completed_at <= end_dt,
                )
            )
        ).scalar_one()

        fees_total = (
            await self.db.execute(
                select(func.coalesce(func.sum(PaymentFee.fee_amount), Decimal("0.00"))).where(
                    PaymentFee.created_at >= start_dt,
                    PaymentFee.created_at <= end_dt,
                )
            )
        ).scalar_one()

        # Real-money GGR = Valid Real-Money Wagers - Real-Money Winnings - Cancelled/Refunded Wagers
        wagers_sum = (
            await self.db.execute(
                select(func.coalesce(func.sum(func.abs(GamingTransaction.amount)), Decimal("0.00"))).where(
                    GamingTransaction.is_real_money == True,
                    GamingTransaction.transaction_type.in_(
                        [
                            GamingTransactionType.BET_PLACEMENT,
                            GamingTransactionType.BET_SETTLEMENT,
                            GamingTransactionType.JACKPOT_CONTRIBUTION,
                        ]
                    ),
                    GamingTransaction.processed_at >= start_dt,
                    GamingTransaction.processed_at <= end_dt,
                )
            )
        ).scalar_one()

        voids_sum = (
            await self.db.execute(
                select(func.coalesce(func.sum(func.abs(GamingTransaction.amount)), Decimal("0.00"))).where(
                    GamingTransaction.is_real_money == True,
                    GamingTransaction.transaction_type.in_(
                        [GamingTransactionType.BET_CANCELLATION, GamingTransactionType.BET_REFUND]
                    ),
                    GamingTransaction.processed_at >= start_dt,
                    GamingTransaction.processed_at <= end_dt,
                )
            )
        ).scalar_one()

        winnings_sum = (
            await self.db.execute(
                select(func.coalesce(func.sum(func.abs(GamingTransaction.amount)), Decimal("0.00"))).where(
                    GamingTransaction.is_real_money == True,
                    GamingTransaction.transaction_type.in_(
                        [GamingTransactionType.WINNING_CREDIT, GamingTransactionType.JACKPOT_PAYOUT]
                    ),
                    GamingTransaction.processed_at >= start_dt,
                    GamingTransaction.processed_at <= end_dt,
                )
            )
        ).scalar_one()

        bonuses_sum = (
            await self.db.execute(
                select(func.coalesce(func.sum(func.abs(GamingTransaction.amount)), Decimal("0.00"))).where(
                    GamingTransaction.is_real_money == False,
                    GamingTransaction.transaction_type.in_(
                        [GamingTransactionType.BONUS_CREDIT, GamingTransactionType.PROMOTIONAL_ADJUSTMENT]
                    ),
                    GamingTransaction.processed_at >= start_dt,
                    GamingTransaction.processed_at <= end_dt,
                )
            )
        ).scalar_one()

        unallocated_sum = (
            await self.db.execute(
                select(func.coalesce(func.sum(UnmatchedPayment.amount), Decimal("0.00"))).where(
                    UnmatchedPayment.status == "PENDING_INVESTIGATION"
                )
            )
        ).scalar_one()

        wallet_totals = (
            await self.db.execute(
                select(
                    func.coalesce(func.sum(PlayerWallet.available_balance), Decimal("0.00")),
                    func.coalesce(func.sum(PlayerWallet.reserved_balance), Decimal("0.00")),
                    func.coalesce(func.sum(PlayerWallet.promotional_balance), Decimal("0.00")),
                )
            )
        ).one()

        valid_wagers = money(wagers_sum) - money(voids_sum)
        ggr = valid_wagers - money(winnings_sum)
        dep_m = money(deposits_total)
        wdr_m = money(withdrawals_total)

        return {
            "period": period,
            "start_utc": start_dt.isoformat(),
            "end_utc": end_dt.isoformat(),
            "start_eat": format_eat_iso(start_dt),
            "end_eat": format_eat_iso(end_dt),
            "currency": "KES",
            "total_deposits": dep_m,
            "total_withdrawals": wdr_m,
            "net_cash_flow": dep_m - wdr_m,
            "payment_fees": money(fees_total),
            "valid_real_money_wagers": valid_wagers,
            "player_winnings": money(winnings_sum),
            "gross_gaming_revenue": ggr,
            "promotional_bonuses": money(bonuses_sum),
            "unallocated_payments_liability": money(unallocated_sum),
            "player_available_liabilities": money(wallet_totals[0]),
            "player_reserved_liabilities": money(wallet_totals[1]),
            "player_promo_liabilities": money(wallet_totals[2]),
            "total_player_liabilities": money(wallet_totals[0]) + money(wallet_totals[1]) + money(wallet_totals[2]),
        }

    async def player_financial_statement(
        self,
        player_id: UUID,
        date_from: Optional[datetime] = None,
        date_to: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        player = await self.db.get(Player, player_id)
        if not player:
            raise PlayerNotFoundError("Player not found")
        wallet = (
            await self.db.execute(select(PlayerWallet).where(PlayerWallet.player_id == player_id))
        ).scalar_one()

        opening_balance = Decimal("0.00")
        if date_from:
            prev = (
                await self.db.execute(
                    select(WalletLedger.balance_after)
                    .where(WalletLedger.player_id == player_id, WalletLedger.created_at < date_from)
                    .order_by(WalletLedger.created_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            opening_balance = money(prev) if prev is not None else Decimal("0.00")

        q = select(WalletLedger).where(WalletLedger.player_id == player_id).order_by(WalletLedger.created_at.asc())
        if date_from:
            q = q.where(WalletLedger.created_at >= date_from)
        if date_to:
            q = q.where(WalletLedger.created_at <= date_to)
        entries = (await self.db.execute(q)).scalars().all()

        closing_balance = money(entries[-1].balance_after) if entries else opening_balance
        return {
            "player_id": str(player.id),
            "casino_user_id": player.casino_user_id,
            "account_reference": player.account_reference,
            "username": player.username,
            "phone_number": player.phone_number,
            "currency": player.currency,
            "opening_available_balance": opening_balance,
            "closing_available_balance": closing_balance,
            "current_available_balance": wallet.available_balance,
            "current_reserved_balance": wallet.reserved_balance,
            "current_promotional_balance": wallet.promotional_balance,
            "entries": [
                {
                    "id": str(e.id),
                    "timestamp_utc": e.created_at.isoformat(),
                    "timestamp_eat": format_eat_iso(e.created_at),
                    "entry_type": e.entry_type.value,
                    "available_delta": str(e.amount),
                    "reserved_delta": str(e.reserved_delta),
                    "promotional_delta": str(e.promotional_delta),
                    "balance_after": str(e.balance_after),
                    "description": e.description,
                    "reference_type": e.reference_type,
                    "reference_id": str(e.reference_id) if e.reference_id else None,
                }
                for e in entries
            ],
        }

    @staticmethod
    def build_csv(headers: List[str], rows: List[List[Any]]) -> bytes:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers)
        for row in rows:
            writer.writerow([str(v) if v is not None else "" for v in row])
        return buf.getvalue().encode("utf-8")

    @staticmethod
    def build_xlsx(sheet_title: str, headers: List[str], rows: List[List[Any]]) -> bytes:
        wb = Workbook()
        ws = wb.active
        ws.title = sheet_title[:31]
        ws.append(headers)
        for row in rows:
            ws.append([float(v) if isinstance(v, Decimal) else (str(v) if isinstance(v, UUID) else v) for v in row])
        out = io.BytesIO()
        wb.save(out)
        return out.getvalue()
