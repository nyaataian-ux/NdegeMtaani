from decimal import Decimal
from typing import Any, Dict, Optional
from uuid import UUID
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    InvalidTransactionError,
    PlayerNotFoundError,
    WalletNotFoundError,
)
from app.core.timezone import utc_now
from app.db.models import (
    DepositRequest,
    GamingTransaction,
    GamingTransactionType,
    JournalEntry,
    LedgerEntryType,
    Player,
    PlayerWallet,
    TransactionStatus,
    WalletLedger,
    WithdrawalRequest,
)
from app.db.repositories.wallet import (
    PlayerRepository,
    PlayerWalletRepository,
    WalletLedgerRepository,
)
from app.services.accounting import AccountingService, money


class WalletService:
    """Atomic wallet balance, ledger, reservation, and double-entry integration service."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.players = PlayerRepository(db)
        self.wallets = PlayerWalletRepository(db)
        self.ledger = WalletLedgerRepository(db)
        self.accounting = AccountingService(db)

    async def _next_account_reference(self) -> str:
        """Generate sequential unique PayBill account reference e.g. CAS000001."""
        result = await self.db.execute(
            select(Player.account_reference)
            .where(Player.account_reference.like("CAS%"))
            .order_by(Player.account_reference.desc())
            .limit(1)
        )
        latest = result.scalar_one_or_none()
        next_num = 1
        if latest and latest[3:].isdigit():
            next_num = int(latest[3:]) + 1
        while True:
            candidate = f"CAS{next_num:06d}"
            exists = await self.players.get_by_account_reference(candidate)
            if not exists:
                return candidate
            next_num += 1

    async def get_or_create_player(self, casino_user_id: str, data: Dict[str, Any]) -> Player:
        player = await self.players.get_by_casino_user_id(casino_user_id)
        if player:
            return player

        account_reference = data.get("account_reference") or await self._next_account_reference()
        player = Player(
            casino_user_id=casino_user_id,
            username=data["username"],
            email=data.get("email"),
            full_name=data["full_name"],
            phone_number=data["phone_number"],
            account_reference=account_reference,
            currency=data.get("currency", "KES"),
        )
        player = await self.players.create(player)

        wallet = PlayerWallet(player_id=player.id)
        await self.wallets.create(wallet)
        await self.accounting.get_system_accounts()
        return player

    async def get_wallet(self, player_id: UUID) -> PlayerWallet:
        wallet = await self.wallets.get_by_player_id(player_id)
        if not wallet:
            raise WalletNotFoundError(f"Wallet not found for player {player_id}")
        return wallet

    async def get_balance(self, player_id: UUID) -> Dict[str, Decimal]:
        wallet = await self.get_wallet(player_id)
        return {
            "available": wallet.available_balance,
            "reserved": wallet.reserved_balance,
            "promotional": wallet.promotional_balance,
            "total": wallet.total_balance,
        }

    # ==================== Deposit Accounting & Wallet Credit ====================

    async def credit_verified_deposit(
        self,
        deposit_request_id: UUID,
        mpesa_receipt_number: str,
        amount: Decimal,
        transaction_date: datetime,
        processing_fee: Decimal = Decimal("0.00"),
        source_channel: str = "STK_PUSH",
    ) -> JournalEntry:
        """Credit player wallet exactly once for a verified M-Pesa deposit and post balanced GL."""
        gross_amount = money(amount)
        fee_amount = money(processing_fee)
        if gross_amount <= Decimal("0.00"):
            raise InvalidTransactionError("Deposit amount must be positive")
        if fee_amount < Decimal("0.00") or fee_amount > gross_amount:
            raise InvalidTransactionError("Invalid processing fee")

        deposit = await self.db.get(DepositRequest, deposit_request_id)
        if not deposit:
            raise InvalidTransactionError(f"Deposit request {deposit_request_id} not found")
        if deposit.status == TransactionStatus.COMPLETED:
            existing_je = await self.accounting.db.execute(
                select(JournalEntry).where(
                    JournalEntry.source_type == "DEPOSIT",
                    JournalEntry.source_id == deposit_request_id,
                )
            )
            found = existing_je.scalar_one_or_none()
            if found:
                return found
            raise InvalidTransactionError("Deposit already completed")

        player = await self.players.get(deposit.player_id)
        if not player:
            raise PlayerNotFoundError(f"Player {deposit.player_id} not found")

        accounts = await self.accounting.get_system_accounts()
        wallet = await self.wallets.update_balance(
            player.id,
            available_delta=gross_amount,
            deposits_delta=gross_amount,
        )

        # Double-entry:
        # Debit 1100 M-Pesa Collection = gross (or net + Debit 5100 Fee = fee)
        # Credit 2100 Customer Wallet Liability = gross (player always receives full deposited stake; operator absorbs fee if any)
        net_cash = gross_amount - fee_amount
        je_lines = [
            {
                "account_id": accounts["MPESA_COLLECTION"].id,
                "debit": net_cash,
                "credit": Decimal("0.00"),
                "description": f"M-Pesa {source_channel} collection {mpesa_receipt_number}",
            },
            {
                "account_id": accounts["CUSTOMER_WALLET"].id,
                "debit": Decimal("0.00"),
                "credit": gross_amount,
                "description": f"Player deposit credit {player.account_reference}",
                "player_id": player.id,
            },
        ]
        if fee_amount > Decimal("0.00"):
            je_lines.append(
                {
                    "account_id": accounts["MPESA_FEES"].id,
                    "debit": fee_amount,
                    "credit": Decimal("0.00"),
                    "description": f"M-Pesa collection fee {mpesa_receipt_number}",
                }
            )

        je = await self.accounting.create_and_post_journal_entry(
            reference=f"DEP-{mpesa_receipt_number}",
            description=f"Verified M-Pesa {source_channel} deposit for {player.account_reference}",
            lines=je_lines,
            source_type="DEPOSIT",
            source_id=deposit.id,
            transaction_date=transaction_date,
        )

        await self.ledger.create_entry(
            player_id=player.id,
            entry_type=LedgerEntryType.MPESA_COLLECTION,
            amount=gross_amount,
            reserved_delta=Decimal("0.00"),
            balance_after=wallet.available_balance,
            reserved_after=wallet.reserved_balance,
            promotional_after=wallet.promotional_balance,
            description=f"M-Pesa {source_channel} deposit {mpesa_receipt_number}",
            reference_id=deposit.id,
            reference_type="DEPOSIT",
            journal_entry_id=je.id,
            meta={"mpesa_receipt": mpesa_receipt_number, "channel": source_channel},
        )

        deposit.status = TransactionStatus.COMPLETED
        deposit.mpesa_receipt_number = mpesa_receipt_number
        deposit.transaction_date = transaction_date
        deposit.completed_at = utc_now()
        await self.db.flush()
        return je

    async def record_unallocated_c2b_receipt(
        self,
        c2b_transaction_id: UUID,
        mpesa_receipt_number: str,
        amount: Decimal,
        account_reference: str,
        transaction_date: datetime,
    ) -> JournalEntry:
        """Book unmatched C2B receipt to 2120 Unallocated Customer Payments without crediting any wallet."""
        gross_amount = money(amount)
        accounts = await self.accounting.get_system_accounts()
        return await self.accounting.create_and_post_journal_entry(
            reference=f"UNALLOC-{mpesa_receipt_number}",
            description=f"Unmatched PayBill payment {mpesa_receipt_number} (ref={account_reference})",
            lines=[
                {
                    "account_id": accounts["MPESA_COLLECTION"].id,
                    "debit": gross_amount,
                    "credit": Decimal("0.00"),
                    "description": f"Unmatched PayBill receipt {mpesa_receipt_number}",
                },
                {
                    "account_id": accounts["UNALLOCATED_PAYMENTS"].id,
                    "debit": Decimal("0.00"),
                    "credit": gross_amount,
                    "description": f"Suspense unallocated payment {mpesa_receipt_number}",
                },
            ],
            source_type="UNALLOCATED_C2B",
            source_id=c2b_transaction_id,
            transaction_date=transaction_date,
        )

    async def allocate_c2b_to_player(
        self,
        unmatched_id: UUID,
        player_id: UUID,
        deposit_request_id: UUID,
        mpesa_receipt_number: str,
        amount: Decimal,
        transaction_date: datetime,
        admin_user_id: UUID,
    ) -> JournalEntry:
        """Reclassify Unallocated Customer Payment to player's wallet with full GL reclassification."""
        gross_amount = money(amount)
        player = await self.players.get(player_id)
        if not player:
            raise PlayerNotFoundError(f"Player {player_id} not found")

        accounts = await self.accounting.get_system_accounts()
        wallet = await self.wallets.update_balance(
            player.id,
            available_delta=gross_amount,
            deposits_delta=gross_amount,
        )

        je = await self.accounting.create_and_post_journal_entry(
            reference=f"ALLOC-{mpesa_receipt_number}",
            description=f"Admin allocation of {mpesa_receipt_number} to {player.account_reference}",
            lines=[
                {
                    "account_id": accounts["UNALLOCATED_PAYMENTS"].id,
                    "debit": gross_amount,
                    "credit": Decimal("0.00"),
                    "description": f"Clear unallocated receipt {mpesa_receipt_number}",
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": Decimal("0.00"),
                    "credit": gross_amount,
                    "description": f"Allocate deposit to {player.account_reference}",
                    "player_id": player.id,
                },
            ],
            source_type="C2B_ALLOCATION",
            source_id=unmatched_id,
            transaction_date=transaction_date,
            created_by=admin_user_id,
        )

        await self.ledger.create_entry(
            player_id=player.id,
            entry_type=LedgerEntryType.C2B_ALLOCATION,
            amount=gross_amount,
            balance_after=wallet.available_balance,
            reserved_after=wallet.reserved_balance,
            promotional_after=wallet.promotional_balance,
            description=f"Allocated PayBill deposit {mpesa_receipt_number}",
            reference_id=deposit_request_id,
            reference_type="DEPOSIT",
            journal_entry_id=je.id,
            meta={"mpesa_receipt": mpesa_receipt_number, "allocated_by": str(admin_user_id)},
        )
        return je

    # ==================== Withdrawal Reservation & Payout ====================

    async def reserve_withdrawal_funds(
        self,
        withdrawal_request_id: UUID,
        amount: Decimal,
    ) -> WalletLedger:
        """Atomically move withdrawal amount from available_balance to reserved_balance."""
        amt = money(amount)
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError(f"Withdrawal request {withdrawal_request_id} not found")
        if withdrawal.reservation_ledger_id is not None:
            existing_ledger = await self.ledger.get(withdrawal.reservation_ledger_id)
            if existing_ledger:
                return existing_ledger

        wallet = await self.wallets.update_balance(
            withdrawal.player_id,
            available_delta=-amt,
            reserved_delta=amt,
        )

        accounts = await self.accounting.get_system_accounts()
        je = await self.accounting.create_and_post_journal_entry(
            reference=f"WDR-RSV-{str(withdrawal.id)[:8].upper()}",
            description=f"Withdrawal funds reservation {withdrawal.id}",
            lines=[
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": amt,
                    "credit": Decimal("0.00"),
                    "description": f"Reserve funds for withdrawal {withdrawal.id}",
                    "player_id": withdrawal.player_id,
                },
                {
                    "account_id": accounts["RESERVED_WITHDRAWAL"].id,
                    "debit": Decimal("0.00"),
                    "credit": amt,
                    "description": f"Withdrawal reserve liability {withdrawal.id}",
                    "player_id": withdrawal.player_id,
                },
            ],
            source_type="WITHDRAWAL_RESERVATION",
            source_id=withdrawal.id,
        )

        ledger_entry = await self.ledger.create_entry(
            player_id=withdrawal.player_id,
            entry_type=LedgerEntryType.RESERVED_WITHDRAWAL,
            amount=-amt,
            reserved_delta=amt,
            balance_after=wallet.available_balance,
            reserved_after=wallet.reserved_balance,
            promotional_after=wallet.promotional_balance,
            description=f"Withdrawal reservation {withdrawal.id}",
            reference_id=withdrawal.id,
            reference_type="WITHDRAWAL_RESERVATION",
            journal_entry_id=je.id,
        )

        withdrawal.reservation_ledger_id = ledger_entry.id
        await self.db.flush()
        return ledger_entry

    async def release_withdrawal_reservation(
        self,
        withdrawal_request_id: UUID,
        reason: str = "Withdrawal rejected or failed",
    ) -> JournalEntry:
        """Release reserved funds back to available balance on rejection or confirmed B2C failure."""
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError(f"Withdrawal request {withdrawal_request_id} not found")
        if not withdrawal.reservation_ledger_id:
            raise InvalidTransactionError("No active reservation to release")

        amt = money(withdrawal.amount)
        wallet = await self.wallets.update_balance(
            withdrawal.player_id,
            available_delta=amt,
            reserved_delta=-amt,
        )

        accounts = await self.accounting.get_system_accounts()
        je = await self.accounting.create_and_post_journal_entry(
            reference=f"WDR-REL-{str(withdrawal.id)[:8].upper()}",
            description=f"Release withdrawal reservation {withdrawal.id}: {reason}",
            lines=[
                {
                    "account_id": accounts["RESERVED_WITHDRAWAL"].id,
                    "debit": amt,
                    "credit": Decimal("0.00"),
                    "description": f"Release withdrawal reserve {withdrawal.id}",
                    "player_id": withdrawal.player_id,
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": Decimal("0.00"),
                    "credit": amt,
                    "description": f"Return funds to player wallet {withdrawal.id}",
                    "player_id": withdrawal.player_id,
                },
            ],
            source_type="WITHDRAWAL_RELEASE",
            source_id=withdrawal.id,
        )

        await self.ledger.create_entry(
            player_id=withdrawal.player_id,
            entry_type=LedgerEntryType.WITHDRAWAL_RELEASE,
            amount=amt,
            reserved_delta=-amt,
            balance_after=wallet.available_balance,
            reserved_after=wallet.reserved_balance,
            promotional_after=wallet.promotional_balance,
            description=f"Withdrawal reservation released: {reason}",
            reference_id=withdrawal.id,
            reference_type="WITHDRAWAL_RELEASE",
            journal_entry_id=je.id,
            meta={"reason": reason},
        )

        withdrawal.reservation_ledger_id = None
        await self.db.flush()
        return je

    async def finalize_withdrawal_payout(
        self,
        withdrawal_request_id: UUID,
        mpesa_receipt_number: str,
        amount: Decimal,
        processing_fee: Decimal = Decimal("0.00"),
        transaction_date: Optional[datetime] = None,
    ) -> JournalEntry:
        """Finalize B2C payout by clearing reserved balance (NEVER returning to available) and posting GL."""
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError(f"Withdrawal request {withdrawal_request_id} not found")
        if not withdrawal.reservation_ledger_id:
            raise InvalidTransactionError("Withdrawal has no active fund reservation to settle")

        amt = money(amount)
        fee = money(processing_fee)

        wallet = await self.wallets.update_balance(
            withdrawal.player_id,
            available_delta=Decimal("0.00"),
            reserved_delta=-amt,
            withdrawals_delta=amt,
        )

        accounts = await self.accounting.get_system_accounts()
        lines = [
            {
                "account_id": accounts["RESERVED_WITHDRAWAL"].id,
                "debit": amt,
                "credit": Decimal("0.00"),
                "description": f"Settle reserved withdrawal {mpesa_receipt_number}",
                "player_id": withdrawal.player_id,
            },
            {
                "account_id": accounts["MPESA_PAYOUT"].id,
                "debit": Decimal("0.00"),
                "credit": amt + fee,
                "description": f"M-Pesa B2C payout {mpesa_receipt_number}",
            },
        ]
        if fee > Decimal("0.00"):
            lines.append(
                {
                    "account_id": accounts["MPESA_FEES"].id,
                    "debit": fee,
                    "credit": Decimal("0.00"),
                    "description": f"B2C disbursement fee {mpesa_receipt_number}",
                }
            )

        je = await self.accounting.create_and_post_journal_entry(
            reference=f"WDR-PAY-{mpesa_receipt_number}",
            description=f"M-Pesa B2C payout {mpesa_receipt_number}",
            lines=lines,
            source_type="WITHDRAWAL_PAYOUT",
            source_id=withdrawal.id,
            transaction_date=transaction_date or utc_now(),
        )

        await self.ledger.create_entry(
            player_id=withdrawal.player_id,
            entry_type=LedgerEntryType.WITHDRAWAL_SETTLEMENT,
            amount=Decimal("0.00"),
            reserved_delta=-amt,
            balance_after=wallet.available_balance,
            reserved_after=wallet.reserved_balance,
            promotional_after=wallet.promotional_balance,
            description=f"M-Pesa B2C payout settled {mpesa_receipt_number}",
            reference_id=withdrawal.id,
            reference_type="WITHDRAWAL_PAYOUT",
            journal_entry_id=je.id,
            meta={"mpesa_receipt": mpesa_receipt_number, "fee": str(fee)},
        )

        withdrawal.reservation_ledger_id = None
        await self.db.flush()
        return je

    # ==================== Gaming Transactions (White-Label) ====================

    async def process_gaming_transaction(
        self,
        player_id: UUID,
        transaction_type: GamingTransactionType,
        amount: Decimal,
        provider_transaction_id: str,
        idempotency_key: str,
        provider_game_id: Optional[str] = None,
        provider_round_id: Optional[str] = None,
        game_name: Optional[str] = None,
        bet_id: Optional[str] = None,
        round_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> tuple[GamingTransaction, bool]:
        """Idempotently process gaming activity with atomic wallet update and double-entry GL.

        Returns (gaming_txn, created_now). Safe on duplicate retries via idempotency_key.
        """
        existing = await self.db.execute(
            select(GamingTransaction).where(GamingTransaction.idempotency_key == idempotency_key)
        )
        existing_txn = existing.scalar_one_or_none()
        if existing_txn:
            return existing_txn, False

        amt = money(amount)
        if amt <= Decimal("0.00"):
            raise InvalidTransactionError("Gaming transaction amount must be positive")

        accounts = await self.accounting.get_system_accounts()
        current_wallet = await self.get_wallet(player_id)
        balance_before = current_wallet.available_balance

        is_real_money = True
        available_delta = Decimal("0.00")
        promo_delta = Decimal("0.00")
        wagers_delta = Decimal("0.00")
        winnings_delta = Decimal("0.00")

        if transaction_type in (
            GamingTransactionType.BET_PLACEMENT,
            GamingTransactionType.BET_SETTLEMENT,
            GamingTransactionType.JACKPOT_CONTRIBUTION,
        ):
            available_delta = -amt
            wagers_delta = amt
            ledger_type = LedgerEntryType.BET_WAGER
            je_lines = [
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": amt,
                    "credit": Decimal("0.00"),
                    "description": f"{transaction_type.value} {provider_transaction_id}",
                    "player_id": player_id,
                },
                {
                    "account_id": accounts["GROSS_GAMING_REVENUE"].id,
                    "debit": Decimal("0.00"),
                    "credit": amt,
                    "description": f"Real-money wager GGR {provider_transaction_id}",
                    "player_id": player_id,
                },
            ]
        elif transaction_type in (GamingTransactionType.WINNING_CREDIT, GamingTransactionType.JACKPOT_PAYOUT):
            available_delta = amt
            winnings_delta = amt
            ledger_type = LedgerEntryType.WIN_PAYOUT
            je_lines = [
                {
                    "account_id": accounts["GROSS_GAMING_REVENUE"].id,
                    "debit": amt,
                    "credit": Decimal("0.00"),
                    "description": f"Player win debit GGR {provider_transaction_id}",
                    "player_id": player_id,
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": Decimal("0.00"),
                    "credit": amt,
                    "description": f"Player win credit {provider_transaction_id}",
                    "player_id": player_id,
                },
            ]
        elif transaction_type in (GamingTransactionType.BET_CANCELLATION, GamingTransactionType.BET_REFUND):
            available_delta = amt
            wagers_delta = -amt
            ledger_type = LedgerEntryType.BET_VOID_REFUND
            je_lines = [
                {
                    "account_id": accounts["GROSS_GAMING_REVENUE"].id,
                    "debit": amt,
                    "credit": Decimal("0.00"),
                    "description": f"Void/refund reversal from GGR {provider_transaction_id}",
                    "player_id": player_id,
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": Decimal("0.00"),
                    "credit": amt,
                    "description": f"Void/refund credit to wallet {provider_transaction_id}",
                    "player_id": player_id,
                },
            ]
        else:
            # BONUS_CREDIT / PROMOTIONAL_ADJUSTMENT - tracked in promotional_balance, excluded from real-money GGR
            is_real_money = False
            promo_delta = amt
            ledger_type = LedgerEntryType.PROMO_BONUS
            je_lines = [
                {
                    "account_id": accounts["PROMO_BONUS_EXPENSE"].id,
                    "debit": amt,
                    "credit": Decimal("0.00"),
                    "description": f"Promotional credit {provider_transaction_id}",
                    "player_id": player_id,
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": Decimal("0.00"),
                    "credit": amt,
                    "description": f"Promotional wallet liability {provider_transaction_id}",
                    "player_id": player_id,
                },
            ]

        wallet = await self.wallets.update_balance(
            player_id,
            available_delta=available_delta,
            promotional_delta=promo_delta,
            wagers_delta=wagers_delta,
            winnings_delta=winnings_delta,
        )

        signed_amount = available_delta if available_delta != Decimal("0.00") else promo_delta
        gaming_txn = GamingTransaction(
            player_id=player_id,
            transaction_type=transaction_type,
            provider_transaction_id=provider_transaction_id,
            provider_game_id=provider_game_id,
            provider_round_id=provider_round_id,
            amount=signed_amount,
            is_real_money=is_real_money,
            balance_before=balance_before,
            balance_after=wallet.available_balance,
            status=TransactionStatus.COMPLETED,
            game_name=game_name,
            bet_id=bet_id,
            round_id=round_id,
            idempotency_key=idempotency_key,
            meta=metadata or {},
        )
        self.db.add(gaming_txn)
        await self.db.flush()

        je = await self.accounting.create_and_post_journal_entry(
            reference=f"GAM-{provider_transaction_id[:40]}",
            description=f"Gaming {transaction_type.value}: {provider_transaction_id}",
            lines=je_lines,
            source_type="GAMING",
            source_id=gaming_txn.id,
        )

        await self.ledger.create_entry(
            player_id=player_id,
            entry_type=ledger_type,
            amount=available_delta,
            promotional_delta=promo_delta,
            balance_after=wallet.available_balance,
            reserved_after=wallet.reserved_balance,
            promotional_after=wallet.promotional_balance,
            description=f"{transaction_type.value}: {provider_transaction_id}",
            reference_id=gaming_txn.id,
            reference_type="GAMING",
            journal_entry_id=je.id,
            meta=metadata or {},
        )
        return gaming_txn, True

    async def verify_wallet_ledger_invariant(self, player_id: UUID) -> Dict[str, Any]:
        """Verify wallet balances agree exactly with sum of append-only ledger rows."""
        wallet = await self.get_wallet(player_id)
        avail_sum, res_sum, promo_sum = (
            await self.db.execute(
                select(
                    func.coalesce(func.sum(WalletLedger.amount), Decimal("0.00")),
                    func.coalesce(func.sum(WalletLedger.reserved_delta), Decimal("0.00")),
                    func.coalesce(func.sum(WalletLedger.promotional_delta), Decimal("0.00")),
                ).where(WalletLedger.player_id == player_id)
            )
        ).one()

        avail_diff = wallet.available_balance - money(avail_sum)
        res_diff = wallet.reserved_balance - money(res_sum)
        promo_diff = wallet.promotional_balance - money(promo_sum)
        return {
            "player_id": str(player_id),
            "matches": avail_diff == 0 and res_diff == 0 and promo_diff == 0,
            "wallet_available": wallet.available_balance,
            "ledger_available": money(avail_sum),
            "wallet_reserved": wallet.reserved_balance,
            "ledger_reserved": money(res_sum),
            "wallet_promotional": wallet.promotional_balance,
            "ledger_promotional": money(promo_sum),
        }