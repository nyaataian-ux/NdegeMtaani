from decimal import Decimal, ROUND_HALF_UP
from uuid import UUID, uuid4
from typing import Optional, List, Dict, Any
from datetime import datetime
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.db.models import (
    Player,
    PlayerWallet,
    WalletLedger,
    LedgerEntryType,
    TransactionStatus,
    JournalEntry,
    JournalEntryLine,
    AccountingAccount,
    AccountType,
    DepositRequest,
    WithdrawalRequest,
    MpesaTransaction,
    GamingTransaction,
    GamingTransactionType,
    TransactionStatus as TxnStatus,
)
from app.db.repositories.wallet import (
    PlayerRepository,
    PlayerWalletRepository,
    WalletLedgerRepository,
    JournalEntryRepository,
    JournalEntryLineRepository,
    AccountingAccountRepository,
)
from app.core.exceptions import (
    InsufficientFundsError,
    WalletNotFoundError,
    PlayerNotFoundError,
    InvalidTransactionError,
    AccountingError,
)


class WalletService:
    """Core wallet service with double-entry accounting and reservation system."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.players = PlayerRepository(db)
        self.wallets = PlayerWalletRepository(db)
        self.ledger = WalletLedgerRepository(db)
        self.journal_entries = JournalEntryRepository(db)
        self.journal_lines = JournalEntryLineRepository(db)
        self.accounts = AccountingAccountRepository(db)

    # ==================== Player & Wallet Management ====================

    async def get_or_create_player(self, casino_user_id: str, data: Dict[str, Any]) -> Player:
        """Get existing player or create new one with wallet."""
        player = await self.players.get_by_casino_user_id(casino_user_id)
        if player:
            return player

        # Generate account reference: CAS + 6-digit sequential
        last_player = await self.db.execute(
            select(Player).order_by(Player.id.desc()).limit(1)
        )
        last = last_player.scalar_one_or_none()
        seq = (last.id.int % 1000000) + 1 if last else 1
        account_reference = f"CAS{seq:06d}"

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

        # Create wallet
        wallet = PlayerWallet(player_id=player.id)
        await self.wallets.create(wallet)

        # Create initial journal entry for account opening
        await self._create_opening_entry(player)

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

    # ==================== Double-Entry Accounting ====================

    async def _get_or_create_system_accounts(self) -> Dict[str, AccountingAccount]:
        """Get or create system accounts for double-entry accounting."""
        account_codes = {
            "MPESA_COLLECTION": ("1100", "M-Pesa Collection Account", AccountType.ASSET),
            "MPESA_PAYOUT": ("1110", "M-Pesa Payout Account", AccountType.ASSET),
            "COMPANY_BANK": ("1120", "Company Bank Account", AccountType.ASSET),
            "CUSTOMER_WALLET": ("2100", "Customer Wallet Liability", AccountType.LIABILITY),
            "RESERVED_WITHDRAWAL": ("2110", "Reserved Withdrawals", AccountType.LIABILITY),
            "UNALLOCATED_PAYMENTS": ("2120", "Unallocated Payments", AccountType.LIABILITY),
            "GROSS_GAMING_REVENUE": ("4100", "Gross Gaming Revenue", AccountType.REVENUE),
            "OTHER_REVENUE": ("4200", "Other Revenue", AccountType.REVENUE),
            "MPESA_FEES": ("5100", "M-Pesa Transaction Fees", AccountType.EXPENSE),
            "PLATFORM_FEES": ("5200", "Platform Fees", AccountType.EXPENSE),
            "GAME_PROVIDER_FEES": ("5300", "Game Provider Fees", AccountType.EXPENSE),
            "OPERATING_EXPENSES": ("5400", "Operating Expenses", AccountType.EXPENSE),
        }

        accounts = {}
        for key, (code, name, acc_type) in account_codes.items():
            account = await self.accounts.get_by_code(code)
            if not account:
                account = AccountingAccount(
                    code=code,
                    name=name,
                    account_type=acc_type,
                    is_system_account=True,
                    currency="KES",
                )
                account = await self.accounts.create(account)
            accounts[key] = account
        return accounts

    async def _create_journal_entry(
        self,
        reference: str,
        description: str,
        lines: List[Dict[str, Any]],
        source_type: Optional[str] = None,
        source_id: Optional[UUID] = None,
        transaction_date: Optional[datetime] = None,
    ) -> JournalEntry:
        """Create a double-entry journal entry with validation."""
        # Validate double-entry: sum of debits must equal sum of credits
        total_debit = sum(Decimal(str(line.get("debit", 0))) for line in lines)
        total_credit = sum(Decimal(str(line.get("credit", 0))) for line in lines)

        if total_debit != total_credit:
            raise AccountingError(
                f"Journal entry unbalanced: debits={total_debit}, credits={total_credit}"
            )

        if total_debit == 0 and total_credit == 0:
            raise AccountingError("Journal entry must have at least one debit or credit")

        je = JournalEntry(
            reference=reference,
            description=description,
            transaction_date=transaction_date or datetime.utcnow(),
            source_type=source_type,
            source_id=source_id,
        )
        je = await self.journal_entries.create(je)

        for line in lines:
            jel = JournalEntryLine(
                journal_entry_id=je.id,
                account_id=line["account_id"],
                debit_amount=Decimal(str(line.get("debit", 0))),
                credit_amount=Decimal(str(line.get("credit", 0))),
                description=line.get("description"),
                player_id=line.get("player_id"),
                meta=line.get("metadata", {}),
            )
            await self.journal_lines.create(jel)

        return je

    async def _post_journal_entry(self, journal_entry_id: UUID) -> JournalEntry:
        """Post a journal entry (mark as posted and update account balances)."""
        je = await self.journal_entries.get(journal_entry_id)
        if not je:
            raise AccountingError(f"Journal entry {journal_entry_id} not found")
        if je.is_posted:
            return je

        # Update account balances
        lines = await self.journal_lines.get_by_journal_entry(journal_entry_id)
        for line in lines:
            account = await self.accounts.get(line.account_id)
            if account:
                account.current_balance += line.debit_amount - line.credit_amount

        je.is_posted = True
        je.posted_date = datetime.utcnow()
        await self.db.flush()
        return je

    async def _create_opening_entry(self, player: Player) -> JournalEntry:
        """Create opening balance journal entry for new player."""
        accounts = await self._get_or_create_system_accounts()
        return await self._create_journal_entry(
            reference=f"OPEN-{player.account_reference}-{datetime.utcnow().strftime('%Y%m%d')}",
            description=f"Account opening for player {player.username}",
            lines=[
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "credit": "0",
                    "debit": "0",
                    "description": "Initial wallet balance",
                    "player_id": player.id,
                }
            ],
            source_type="PLAYER_REGISTRATION",
            source_id=player.id,
        )

    # ==================== Deposit Processing ====================

    async def process_deposit(
        self,
        deposit_request_id: UUID,
        mpesa_receipt_number: str,
        amount: Decimal,
        transaction_date: datetime,
        processing_fee: Decimal = Decimal("0"),
    ) -> JournalEntry:
        """Process a successful deposit with double-entry accounting."""
        deposit = await self.db.get(DepositRequest, deposit_request_id)
        if not deposit:
            raise InvalidTransactionError(f"Deposit request {deposit_request_id} not found")

        player = await self.players.get(deposit.player_id)
        if not player:
            raise PlayerNotFoundError(f"Player {deposit.player_id} not found")

        accounts = await self._get_or_create_system_accounts()
        net_amount = amount - processing_fee

        # Update wallet
        wallet = await self.wallets.update_balance(
            player.id,
            available_delta=net_amount,
        )

        # Create wallet ledger entry
        await self.ledger.create_entry(
            player_id=player.id,
            entry_type=LedgerEntryType.MPESA_COLLECTION,
            amount=net_amount,
            balance_after=wallet.available_balance,
            description=f"M-Pesa deposit {mpesa_receipt_number}",
            reference_id=deposit_request_id,
            reference_type="DEPOSIT",
            meta={
                "mpesa_receipt": mpesa_receipt_number,
                "gross_amount": str(amount),
                "processing_fee": str(processing_fee),
            },
        )

        # Create journal entry
        reference = f"DEP-{mpesa_receipt_number}-{datetime.utcnow().strftime('%Y%m%d')}"
        je = await self._create_journal_entry(
            reference=reference,
            description=f"M-Pesa deposit from {player.phone_number}",
            source_type="DEPOSIT",
            source_id=deposit_request_id,
            transaction_date=transaction_date,
            lines=[
                # Debit: M-Pesa Collection (Asset increases)
                {
                    "account_id": accounts["MPESA_COLLECTION"].id,
                    "debit": str(amount),
                    "credit": "0",
                    "description": f"M-Pesa collection {mpesa_receipt_number}",
                },
                # Credit: M-Pesa Fees (Expense)
                {
                    "account_id": accounts["MPESA_FEES"].id,
                    "debit": "0",
                    "credit": str(processing_fee),
                    "description": f"M-Pesa transaction fee",
                },
                # Credit: Customer Wallet (Liability increases)
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": "0",
                    "credit": str(net_amount),
                    "description": f"Player wallet credit {player.username}",
                    "player_id": player.id,
                },
            ],
        )

        await self._post_journal_entry(je.id)

        # Update deposit request
        deposit.status = TxnStatus.COMPLETED
        deposit.mpesa_receipt_number = mpesa_receipt_number
        deposit.transaction_date = transaction_date
        deposit.completed_at = datetime.utcnow()

        return je

    # ==================== Withdrawal Processing ====================

    async def create_withdrawal_reservation(
        self,
        withdrawal_request_id: UUID,
        amount: Decimal,
    ) -> WalletLedger:
        """Reserve funds for withdrawal (move from available to reserved)."""
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError(f"Withdrawal request {withdrawal_request_id} not found")

        # Reserve funds
        wallet = await self.wallets.update_balance(
            withdrawal.player_id,
            available_delta=-amount,
            reserved_delta=amount,
        )

        # Create ledger entry for reservation
        ledger_entry = await self.ledger.create_entry(
            player_id=withdrawal.player_id,
            entry_type=LedgerEntryType.RESERVED_WITHDRAWAL,
            amount=-amount,  # Negative = debit from available
            balance_after=wallet.available_balance,
            description=f"Withdrawal reservation {withdrawal.id}",
            reference_id=withdrawal_request_id,
            reference_type="WITHDRAWAL_RESERVATION",
        )

        # Create journal entry for reservation
        accounts = await self._get_or_create_system_accounts()
        reference = f"WDR-RSV-{withdrawal.id}-{datetime.utcnow().strftime('%Y%m%d')}"
        je = await self._create_journal_entry(
            reference=reference,
            description=f"Withdrawal reservation for player {withdrawal.player_id}",
            source_type="WITHDRAWAL_RESERVATION",
            source_id=withdrawal_request_id,
            lines=[
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": str(amount),
                    "credit": "0",
                    "description": f"Reserve for withdrawal {withdrawal.id}",
                    "player_id": withdrawal.player_id,
                },
                {
                    "account_id": accounts["RESERVED_WITHDRAWAL"].id,
                    "debit": "0",
                    "credit": str(amount),
                    "description": f"Withdrawal reserve liability",
                    "player_id": withdrawal.player_id,
                },
            ],
        )
        await self._post_journal_entry(je.id)

        withdrawal.reservation_ledger_id = ledger_entry.id
        await self.db.flush()

        return ledger_entry

    async def release_withdrawal_reservation(
        self,
        withdrawal_request_id: UUID,
        reason: str = "Withdrawal cancelled",
    ) -> JournalEntry:
        """Release reserved funds back to available balance."""
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError(f"Withdrawal request {withdrawal_request_id} not found")

        if not withdrawal.reservation_ledger_id:
            raise InvalidTransactionError("No reservation to release")

        # Get reservation ledger entry to find amount
        reservation = await self.ledger.get(withdrawal.reservation_ledger_id)
        if not reservation:
            raise InvalidTransactionError("Reservation ledger entry not found")

        amount = abs(reservation.amount)  # Amount is negative in reservation

        # Release funds
        wallet = await self.wallets.update_balance(
            withdrawal.player_id,
            available_delta=amount,
            reserved_delta=-amount,
        )

        # Create ledger entry for release
        await self.ledger.create_entry(
            player_id=withdrawal.player_id,
            entry_type=LedgerEntryType.RESERVED_WITHDRAWAL,
            amount=amount,  # Positive = credit to available
            balance_after=wallet.available_balance,
            description=f"Reservation released: {reason}",
            reference_id=withdrawal_request_id,
            reference_type="WITHDRAWAL_RELEASE",
            meta={"reason": reason},
        )

        # Create journal entry for release
        accounts = await self._get_or_create_system_accounts()
        reference = f"WDR-REL-{withdrawal.id}-{datetime.utcnow().strftime('%Y%m%d')}"
        je = await self._create_journal_entry(
            reference=reference,
            description=f"Release withdrawal reservation: {reason}",
            source_type="WITHDRAWAL_RELEASE",
            source_id=withdrawal_request_id,
            lines=[
                {
                    "account_id": accounts["RESERVED_WITHDRAWAL"].id,
                    "debit": str(amount),
                    "credit": "0",
                    "description": f"Release withdrawal reserve",
                    "player_id": withdrawal.player_id,
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": "0",
                    "credit": str(amount),
                    "description": f"Return to available balance",
                    "player_id": withdrawal.player_id,
                },
            ],
        )
        await self._post_journal_entry(je.id)

        withdrawal.reservation_ledger_id = None
        await self.db.flush()

        return je

    async def process_withdrawal_payout(
        self,
        withdrawal_request_id: UUID,
        mpesa_receipt_number: str,
        amount: Decimal,
        processing_fee: Decimal,
        transaction_date: datetime,
    ) -> JournalEntry:
        """Process successful withdrawal payout (B2C)."""
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError(f"Withdrawal request {withdrawal_request_id} not found")

        # Release reservation and move to payout
        if withdrawal.reservation_ledger_id:
            await self.release_withdrawal_reservation(withdrawal_request_id, "Payout completed")

        accounts = await self._get_or_create_system_accounts()

        # Create journal entry
        reference = f"WDR-PAY-{mpesa_receipt_number}-{datetime.utcnow().strftime('%Y%m%d')}"
        je = await self._create_journal_entry(
            reference=reference,
            description=f"M-Pesa B2C payout {mpesa_receipt_number}",
            source_type="WITHDRAWAL_PAYOUT",
            source_id=withdrawal_request_id,
            transaction_date=transaction_date,
            lines=[
                # Debit: Reserved Withdrawal (liability decreases)
                {
                    "account_id": accounts["RESERVED_WITHDRAWAL"].id,
                    "debit": str(amount),
                    "credit": "0",
                    "description": f"Clear withdrawal reserve",
                    "player_id": withdrawal.player_id,
                },
                # Debit: M-Pesa Fees (Expense)
                {
                    "account_id": accounts["MPESA_FEES"].id,
                    "debit": str(processing_fee),
                    "credit": "0",
                    "description": f"B2C transaction fee",
                },
                # Credit: M-Pesa Payout (Asset decreases)
                {
                    "account_id": accounts["MPESA_PAYOUT"].id,
                    "debit": "0",
                    "credit": str(amount + processing_fee),
                    "description": f"M-Pesa B2C payout {mpesa_receipt_number}",
                },
            ],
        )
        await self._post_journal_entry(je.id)

        return je

    # ==================== Gaming Transactions ====================

    async def process_gaming_transaction(
        self,
        player_id: UUID,
        transaction_type: GamingTransactionType,
        amount: Decimal,
        provider_transaction_id: str,
        idempotency_key: str,
        balance_before: Decimal,
        balance_after: Decimal,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> GamingTransaction:
        """Process a gaming transaction (bet, win, refund, bonus)."""
        # Check idempotency
        existing = await self.db.execute(
            select(GamingTransaction).where(GamingTransaction.idempotency_key == idempotency_key)
        )
        if existing.scalar_one_or_none():
            raise InvalidTransactionError(f"Duplicate gaming transaction: {idempotency_key}")

        # Determine entry type and wallet balance impact
        entry_type_map = {
            GamingTransactionType.BET_PLACEMENT: (LedgerEntryType.GAME_PROVIDER_FEES, -1),
            GamingTransactionType.BET_SETTLEMENT: (LedgerEntryType.GROSS_GAMING_REVENUE, -1),
            GamingTransactionType.WINNING_CREDIT: (LedgerEntryType.GROSS_GAMING_REVENUE, 1),
            GamingTransactionType.BET_CANCELLATION: (LedgerEntryType.GAME_PROVIDER_FEES, 1),
            GamingTransactionType.BET_REFUND: (LedgerEntryType.GAME_PROVIDER_FEES, 1),
            GamingTransactionType.BONUS_CREDIT: (LedgerEntryType.OTHER_REVENUE, 1),
            GamingTransactionType.PROMOTIONAL_ADJUSTMENT: (LedgerEntryType.OTHER_REVENUE, 1),
            GamingTransactionType.JACKPOT_CONTRIBUTION: (LedgerEntryType.GROSS_GAMING_REVENUE, -1),
            GamingTransactionType.JACKPOT_PAYOUT: (LedgerEntryType.GROSS_GAMING_REVENUE, 1),
        }

        entry_type, direction = entry_type_map.get(transaction_type, (LedgerEntryType.GAME_PROVIDER_FEES, -1))
        wallet_delta = amount * direction

        # Update wallet
        wallet = await self.wallets.update_balance(
            player_id,
            available_delta=wallet_delta,
        )

        # Verify balance matches
        if wallet.available_balance != balance_after:
            # Allow small rounding differences
            if abs(wallet.available_balance - balance_after) > Decimal("0.01"):
                raise InvalidTransactionError(
                    f"Balance mismatch: expected {balance_after}, got {wallet.available_balance}"
                )

        # Create gaming transaction record
        gaming_txn = GamingTransaction(
            player_id=player_id,
            transaction_type=transaction_type,
            provider_transaction_id=provider_transaction_id,
            amount=amount * direction,
            balance_before=balance_before,
            balance_after=wallet.available_balance,
            status=TxnStatus.COMPLETED,
            idempotency_key=idempotency_key,
            meta=metadata or {},
        )
        self.db.add(gaming_txn)
        await self.db.flush()

        # Create wallet ledger entry
        await self.ledger.create_entry(
            player_id=player_id,
            entry_type=entry_type,
            amount=wallet_delta,
            balance_after=wallet.available_balance,
            description=f"Gaming: {transaction_type.value} - {provider_transaction_id}",
            reference_id=gaming_txn.id,
            reference_type="GAMING",
            meta=metadata or {},
        )

        # Create journal entry for accounting
        accounts = await self._get_or_create_system_accounts()
        reference = f"GAM-{provider_transaction_id[:20]}-{datetime.utcnow().strftime('%Y%m%d')}"

        if direction == -1:  # Player loses (bet placement, jackpot contribution)
            lines = [
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": str(amount),
                    "credit": "0",
                    "description": f"Gaming {transaction_type.value}",
                    "player_id": player_id,
                },
                {
                    "account_id": accounts[entry_type.name].id,
                    "debit": "0",
                    "credit": str(amount),
                    "description": f"Gaming revenue {transaction_type.value}",
                    "player_id": player_id,
                },
            ]
        else:  # Player wins (winning credit, refund, bonus)
            lines = [
                {
                    "account_id": accounts[entry_type.name].id,
                    "debit": str(amount),
                    "credit": "0",
                    "description": f"Gaming payout {transaction_type.value}",
                    "player_id": player_id,
                },
                {
                    "account_id": accounts["CUSTOMER_WALLET"].id,
                    "debit": "0",
                    "credit": str(amount),
                    "description": f"Player win {transaction_type.value}",
                    "player_id": player_id,
                },
            ]

        je = await self._create_journal_entry(
            reference=reference,
            description=f"Gaming transaction: {transaction_type.value}",
            source_type="GAMING",
            source_id=gaming_txn.id,
            lines=lines,
        )
        await self._post_journal_entry(je.id)

        return gaming_txn

    # ==================== Reconciliation ====================

    async def get_wallet_trial_balance(self, as_of: Optional[datetime] = None) -> List[Dict[str, Any]]:
        """Get trial balance of all player wallets."""
        accounts = await self._get_or_create_system_accounts()
        customer_wallet = accounts["CUSTOMER_WALLET"]

        # Sum all journal entry lines for customer wallet account
        query = select(
            JournalEntryLine.player_id,
            func.sum(JournalEntryLine.debit_amount - JournalEntryLine.credit_amount).label("balance")
        ).join(JournalEntry).where(
            JournalEntryLine.account_id == customer_wallet.id,
            JournalEntry.is_posted == True,
        )

        if as_of:
            query = query.where(JournalEntry.transaction_date <= as_of)

        query = query.group_by(JournalEntryLine.player_id)

        result = await self.db.execute(query)
        balances = result.all()

        trial_balance = []
        for player_id, balance in balances:
            player = await self.players.get(player_id)
            if player:
                trial_balance.append({
                    "player_id": str(player_id),
                    "account_reference": player.account_reference,
                    "username": player.username,
                    "phone_number": player.phone_number,
                    "balance": balance or Decimal("0"),
                })

        return trial_balance

    async def get_gl_trial_balance(self, as_of: Optional[datetime] = None) -> List[Dict[str, Any]]:
        """Get general ledger trial balance."""
        accounts = await self.accounts.get_system_accounts()
        trial_balance = []

        for account in accounts:
            balance = await self.journal_lines.get_account_balance(account.id, as_of)
            trial_balance.append({
                "account_code": account.code,
                "account_name": account.name,
                "account_type": account.account_type.value,
                "balance": balance,
            })

        return trial_balance