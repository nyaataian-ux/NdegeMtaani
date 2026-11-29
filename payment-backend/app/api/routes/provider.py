from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError, InsufficientFundsError, InvalidTransactionError, PlayerNotFoundError
from app.db.models import GamingTransactionType
from app.db.session import get_db
from app.services.whitelabel import WhiteLabelCasinoAdapter

router = APIRouter(prefix="/api/v1/provider", tags=["white-label-provider"])


class PlayerSyncRequest(BaseModel):
    casino_user_id: str = Field(..., min_length=1, max_length=100)
    username: Optional[str] = Field(None, max_length=100)
    full_name: Optional[str] = Field(None, max_length=200)
    phone_number: str = Field(..., min_length=9, max_length=20)
    email: Optional[str] = Field(None, max_length=255)
    currency: str = Field("KES", min_length=3, max_length=3)


class ProviderTransactionRequest(BaseModel):
    casino_user_id: str = Field(..., min_length=1, max_length=100)
    transaction_type: str
    provider_transaction_id: str = Field(..., min_length=1, max_length=100)
    amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)
    idempotency_key: str = Field(..., min_length=1, max_length=100)
    provider_game_id: Optional[str] = None
    provider_round_id: Optional[str] = None
    game_name: Optional[str] = None
    bet_id: Optional[str] = None
    round_id: Optional[str] = None
    metadata: dict = Field(default_factory=dict)


@router.post("/players/sync")
async def sync_player(
    request: Request,
    payload: PlayerSyncRequest,
    x_casino_signature: Optional[str] = Header(None),
    x_casino_timestamp: Optional[str] = Header(None),
    x_casino_api_key: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db),
):
    adapter = WhiteLabelCasinoAdapter(db)
    raw = await request.body()
    try:
        adapter.verify_signed_webhook(raw, x_casino_signature, x_casino_timestamp, x_casino_api_key)
        player = await adapter.sync_player(payload.model_dump())
        return {
            "player_id": str(player.id),
            "casino_user_id": player.casino_user_id,
            "account_reference": player.account_reference,
            "kyc_status": player.kyc_status.value,
        }
    except AuthenticationError as exc:
        raise HTTPException(status_code=401, detail=str(exc))


@router.get("/players/{casino_user_id}/balance")
async def provider_player_balance(
    casino_user_id: str,
    x_casino_api_key: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db),
):
    adapter = WhiteLabelCasinoAdapter(db)
    try:
        adapter.verify_signed_webhook(b"", None, None, x_casino_api_key)
        return await adapter.get_authoritative_balance(casino_user_id)
    except AuthenticationError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    except PlayerNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/transactions")
async def ingest_provider_transaction(
    request: Request,
    payload: ProviderTransactionRequest,
    x_casino_signature: Optional[str] = Header(None),
    x_casino_timestamp: Optional[str] = Header(None),
    x_casino_api_key: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db),
):
    adapter = WhiteLabelCasinoAdapter(db)
    raw = await request.body()
    try:
        adapter.verify_signed_webhook(raw, x_casino_signature, x_casino_timestamp, x_casino_api_key)
        txn_type = GamingTransactionType(payload.transaction_type)
        txn, created_now = await adapter.process_provider_transaction(
            casino_user_id=payload.casino_user_id,
            transaction_type=txn_type,
            amount=payload.amount,
            provider_transaction_id=payload.provider_transaction_id,
            idempotency_key=payload.idempotency_key,
            provider_game_id=payload.provider_game_id,
            provider_round_id=payload.provider_round_id,
            game_name=payload.game_name,
            bet_id=payload.bet_id,
            round_id=payload.round_id,
            metadata=payload.metadata,
        )
        return {
            "gaming_transaction_id": str(txn.id),
            "idempotent_replay": not created_now,
            "status": txn.status.value,
            "balance_before": txn.balance_before,
            "balance_after": txn.balance_after,
            "is_real_money": txn.is_real_money,
        }
    except AuthenticationError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    except PlayerNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid transaction_type: {payload.transaction_type}")
    except (InsufficientFundsError, InvalidTransactionError) as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
