import time
from decimal import Decimal
from typing import Any, Dict, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AuthenticationError, PlayerNotFoundError
from app.core.security import verify_hmac_sha256
from app.db.models import GamingTransaction, GamingTransactionType, Player
from app.services.wallet import WalletService


class WhiteLabelCasinoAdapter:
    """Modular adapter for integrating a white-label casino platform via signed webhooks/APIs.

    IMPORTANT: Because white-label providers vary in endpoint signatures and wallet models,
    exact remote callback URLs/schemas must be configured per provider contract before production go-live.
    """

    def __init__(self, db: AsyncSession):
        self.db = db
        self.wallet_service = WalletService(db)

    def verify_signed_webhook(
        self,
        raw_body: bytes,
        signature: Optional[str],
        timestamp: Optional[str],
        api_key: Optional[str] = None,
    ) -> None:
        if settings.CASINO_API_KEY and api_key != settings.CASINO_API_KEY:
            raise AuthenticationError("Invalid casino provider API key")

        if settings.CASINO_WEBHOOK_SECRET:
            if not timestamp or not timestamp.isdigit():
                raise AuthenticationError("Missing or invalid X-Casino-Timestamp")
            skew = abs(int(time.time()) - int(timestamp))
            if skew > settings.CASINO_WEBHOOK_MAX_SKEW_SECONDS:
                raise AuthenticationError("Casino webhook timestamp outside replay window")
            if not signature or not verify_hmac_sha256(
                settings.CASINO_WEBHOOK_SECRET, signature, raw_body, timestamp
            ):
                raise AuthenticationError("Invalid casino HMAC webhook signature")

    async def sync_player(self, payload: Dict[str, Any]) -> Player:
        return await self.wallet_service.get_or_create_player(
            casino_user_id=payload["casino_user_id"],
            data={
                "username": payload.get("username") or payload["casino_user_id"],
                "full_name": payload.get("full_name") or payload["casino_user_id"],
                "phone_number": payload["phone_number"],
                "email": payload.get("email"),
                "currency": payload.get("currency", "KES"),
            },
        )

    async def get_authoritative_balance(self, casino_user_id: str) -> Dict[str, Any]:
        player = await self.wallet_service.players.get_by_casino_user_id(casino_user_id)
        if not player:
            raise PlayerNotFoundError(f"Player {casino_user_id} not found")
        bal = await self.wallet_service.get_balance(player.id)
        return {
            "casino_user_id": player.casino_user_id,
            "account_reference": player.account_reference,
            "currency": player.currency,
            **bal,
        }

    async def process_provider_transaction(
        self,
        casino_user_id: str,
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
        player = await self.wallet_service.players.get_by_casino_user_id(casino_user_id)
        if not player:
            raise PlayerNotFoundError(f"Player {casino_user_id} not found")
        return await self.wallet_service.process_gaming_transaction(
            player_id=player.id,
            transaction_type=transaction_type,
            amount=amount,
            provider_transaction_id=provider_transaction_id,
            idempotency_key=idempotency_key,
            provider_game_id=provider_game_id,
            provider_round_id=provider_round_id,
            game_name=game_name,
            bet_id=bet_id,
            round_id=round_id,
            metadata=metadata,
        )
