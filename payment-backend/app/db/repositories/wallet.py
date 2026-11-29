from decimal import Decimal
from uuid import UUID
from typing import Optional, List
from datetime import datetime
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import InsufficientFundsError, WalletNotFoundError
from app.core.timezone import utc_now
from app.db.models import (
    Player,
    PlayerWallet,
    WalletLedger,
    LedgerEntryType,
    JournalEntry,
    JournalEntryLine,
    AccountingAccount,
    AccountType,
)
from app.db.repositories.base import BaseRepository


class PlayerRepository(BaseRepository[Player]):
    def __init__(self, db: AsyncSession):
        super().__init__(Player, db)

    async def get_by_casino_user_id(self, casino_user_id: str) -> Optional[Player]:
        return await self.get_by_field("casino_user_id", casino_user_id)

    async def get_by_phone_number(self, phone_number: str) -> Optional[Player]:
        return await self.get_by_field("phone_number", phone_number)

    async def get_by_account_reference(self, account_reference: str) -> Optional[Player]:
        normalized = account_reference.strip().upper()
        result = await self.db.execute(
            select(Player).where(func.upper(Player.account_reference) == normalized)
        )
        return result.scalar_one_or_none()


class PlayerWalletRepository(BaseRepository[PlayerWallet]):
    def __init__(self, db: AsyncSession):
        super().__init__(PlayerWallet, db)

    async def get_by_player_id(self, player_id: UUID) -> Optional[PlayerWallet]:
        return await self.get_by_field("player_id", player_id)

    async def lock_for_update(self, player_id: UUID) -> Optional[PlayerWallet]:
        """Acquire row-level lock (SELECT ... FOR UPDATE on PostgreSQL)."""
        result = await self.db.execute(
            select(PlayerWallet)
            .where(PlayerWallet.player_id == player_id)
            .with_for_update()
        )
        return result.scalar_one_or_none()

    async def update_balance(
        self,
        player_id: UUID,
        available_delta: Decimal = Decimal("0.00"),
        reserved_delta: Decimal = Decimal("0.00"),
        promotional_delta: Decimal = Decimal("0.00"),
        deposits_delta: Decimal = Decimal("0.00"),
        withdrawals_delta: Decimal = Decimal("0.00"),
        wagers_delta: Decimal = Decimal("0.00"),
        winnings_delta: Decimal = Decimal("0.00"),
    ) -> PlayerWallet:
        wallet = await self.lock_for_update(player_id)
        if not wallet:
            raise WalletNotFoundError(f"Wallet not found for player {player_id}")

        next_available = wallet.available_balance + available_delta
        next_reserved = wallet.reserved_balance + reserved_delta
        next_promotional = wallet.promotional_balance + promotional_delta

        if next_available < Decimal("0.00"):
            raise InsufficientFundsError("Insufficient available wallet balance")
        if next_reserved < Decimal("0.00"):
            raise InsufficientFundsError("Insufficient reserved wallet balance")
        if next_promotional < Decimal("0.00"):
            raise InsufficientFundsError("Insufficient promotional wallet balance")

        now = utc_now()
        wallet.available_balance = next_available
        wallet.reserved_balance = next_reserved
        wallet.promotional_balance = next_promotional
        wallet.total_deposits += deposits_delta
        wallet.total_withdrawals += withdrawals_delta
        wallet.total_wagers += wagers_delta
        wallet.total_winnings += winnings_delta
        wallet.last_transaction_at = now
        wallet.version += 1
        wallet.updated_at = now

        await self.db.flush()
        await self.db.refresh(wallet)
        return wallet


class WalletLedgerRepository(BaseRepository[WalletLedger]):
    def __init__(self, db: AsyncSession):
        super().__init__(WalletLedger, db)

    async def create_entry(
        self,
        player_id: UUID,
        entry_type: LedgerEntryType,
        amount: Decimal,
        balance_after: Decimal,
        description: str,
        reserved_delta: Decimal = Decimal("0.00"),
        promotional_delta: Decimal = Decimal("0.00"),
        reserved_after: Decimal = Decimal("0.00"),
        promotional_after: Decimal = Decimal("0.00"),
        reference_id: Optional[UUID] = None,
        reference_type: Optional[str] = None,
        journal_entry_id: Optional[UUID] = None,
        meta: Optional[dict] = None,
    ) -> WalletLedger:
        entry = WalletLedger(
            player_id=player_id,
            entry_type=entry_type,
            amount=amount,
            reserved_delta=reserved_delta,
            promotional_delta=promotional_delta,
            balance_after=balance_after,
            reserved_after=reserved_after,
            promotional_after=promotional_after,
            description=description,
            reference_id=reference_id,
            reference_type=reference_type,
            journal_entry_id=journal_entry_id,
            meta=meta or {},
        )
        return await self.create(entry)

    async def get_player_ledger(
        self,
        player_id: UUID,
        skip: int = 0,
        limit: int = 100,
        entry_type: Optional[LedgerEntryType] = None,
    ) -> List[WalletLedger]:
        filters: dict = {"player_id": player_id}
        if entry_type:
            filters["entry_type"] = entry_type
        return await self.list(skip=skip, limit=limit, filters=filters, order_by="-created_at")

    async def get_balance_at(self, player_id: UUID, as_of: datetime) -> Decimal:
        result = await self.db.execute(
            select(WalletLedger.balance_after)
            .where(
                WalletLedger.player_id == player_id,
                WalletLedger.created_at <= as_of,
            )
            .order_by(WalletLedger.created_at.desc())
            .limit(1)
        )
        balance = result.scalar_one_or_none()
        return balance if balance is not None else Decimal("0.00")


class JournalEntryRepository(BaseRepository[JournalEntry]):
    def __init__(self, db: AsyncSession):
        super().__init__(JournalEntry, db)

    async def get_by_reference(self, reference: str) -> Optional[JournalEntry]:
        return await self.get_by_field("reference", reference)

    async def get_by_source(self, source_type: str, source_id: UUID) -> Optional[JournalEntry]:
        result = await self.db.execute(
            select(JournalEntry).where(
                JournalEntry.source_type == source_type,
                JournalEntry.source_id == source_id,
            )
        )
        return result.scalar_one_or_none()


class JournalEntryLineRepository(BaseRepository[JournalEntryLine]):
    def __init__(self, db: AsyncSession):
        super().__init__(JournalEntryLine, db)

    async def get_by_journal_entry(self, journal_entry_id: UUID) -> List[JournalEntryLine]:
        return await self.list(filters={"journal_entry_id": journal_entry_id})

    async def get_account_balance(self, account_id: UUID, as_of: Optional[datetime] = None) -> Decimal:
        query = (
            select(
                func.coalesce(func.sum(JournalEntryLine.debit_amount), Decimal("0.00"))
                - func.coalesce(func.sum(JournalEntryLine.credit_amount), Decimal("0.00"))
            )
            .join(JournalEntry)
            .where(
                JournalEntryLine.account_id == account_id,
                JournalEntry.is_posted == True,
            )
        )
        if as_of:
            query = query.where(JournalEntry.transaction_date <= as_of)
        result = await self.db.execute(query)
        return result.scalar_one_or_none() or Decimal("0.00")


class AccountingAccountRepository(BaseRepository[AccountingAccount]):
    def __init__(self, db: AsyncSession):
        super().__init__(AccountingAccount, db)

    async def get_by_code(self, code: str) -> Optional[AccountingAccount]:
        return await self.get_by_field("code", code)

    async def get_system_accounts(self) -> List[AccountingAccount]:
        return await self.list(filters={"is_system_account": True, "is_active": True}, order_by="code")

    async def get_accounts_by_type(self, account_type: AccountType) -> List[AccountingAccount]:
        return await self.list(filters={"account_type": account_type, "is_active": True}, order_by="code")