from datetime import datetime
from decimal import Decimal
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_daraja_client, rate_limit
from app.core.config import settings
from app.core.exceptions import PaymentError
from app.core.logging import redact_dict
from app.db.models import (
    CallbackEvent,
    DepositRequest,
    LedgerEntryType,
    StkPushTransaction,
    TransactionStatus,
    WithdrawalRequest,
)
from app.db.session import get_db
from app.services.mpesa import MpesaDarajaClient, MpesaService, format_kenyan_msisdn
from app.services.wallet import WalletService
from app.services.withdrawals import WithdrawalService

router = APIRouter(prefix="/api/v1", tags=["payments"], dependencies=[Depends(rate_limit)])


class DepositInitiateRequest(BaseModel):
    casino_user_id: str = Field(..., min_length=1, max_length=100)
    amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)
    phone_number: str = Field(..., min_length=9, max_length=20)
    idempotency_key: str = Field(..., min_length=1, max_length=100)
    metadata: dict = Field(default_factory=dict)

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        return format_kenyan_msisdn(v)


class DepositResponse(BaseModel):
    deposit_request_id: UUID
    checkout_request_id: str
    merchant_request_id: str
    account_reference: str
    status: str
    message: str


class DepositStatusResponse(BaseModel):
    deposit_request_id: UUID
    status: str
    amount: Decimal
    mpesa_receipt_number: Optional[str] = None
    transaction_date: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    failed_reason: Optional[str] = None


class WithdrawalInitiateRequest(BaseModel):
    casino_user_id: str = Field(..., min_length=1, max_length=100)
    amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)
    destination_phone: str = Field(..., min_length=9, max_length=20)
    idempotency_key: str = Field(..., min_length=1, max_length=100)
    metadata: dict = Field(default_factory=dict)

    @field_validator("destination_phone")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        return format_kenyan_msisdn(v)


class WithdrawalResponse(BaseModel):
    withdrawal_request_id: UUID
    status: str
    requires_dual_approval: bool
    message: str


class WithdrawalStatusResponse(BaseModel):
    withdrawal_request_id: UUID
    status: str
    amount: Decimal
    destination_phone: str
    requires_dual_approval: bool
    mpesa_receipt_number: Optional[str] = None
    completed_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None


class BalanceResponse(BaseModel):
    player_id: UUID
    casino_user_id: str
    account_reference: str
    available_balance: Decimal
    reserved_balance: Decimal
    promotional_balance: Decimal
    total_balance: Decimal
    currency: str


class WalletLedgerEntryResponse(BaseModel):
    id: UUID
    entry_type: str
    amount: Decimal
    reserved_delta: Decimal
    promotional_delta: Decimal
    balance_after: Decimal
    reserved_after: Decimal
    promotional_after: Decimal
    description: str
    reference_type: Optional[str] = None
    reference_id: Optional[UUID] = None
    created_at: datetime


def get_wallet_service(db: AsyncSession = Depends(get_db)) -> WalletService:
    return WalletService(db)


def get_mpesa_service(
    db: AsyncSession = Depends(get_db),
    daraja_client: MpesaDarajaClient = Depends(get_daraja_client),
) -> MpesaService:
    return MpesaService(db, client=daraja_client)


def get_withdrawal_service(db: AsyncSession = Depends(get_db)) -> WithdrawalService:
    return WithdrawalService(db)


@router.post("/deposits/initiate", response_model=DepositResponse)
async def initiate_deposit(
    request: DepositInitiateRequest,
    wallet_service: WalletService = Depends(get_wallet_service),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Initiate M-Pesa STK Push deposit. Wallet is NEVER credited until verified callback."""
    if request.amount < settings.MIN_DEPOSIT_KES or request.amount > settings.MAX_DEPOSIT_KES:
        raise HTTPException(
            status_code=400,
            detail=f"Deposit amount must be between KES {settings.MIN_DEPOSIT_KES} and KES {settings.MAX_DEPOSIT_KES}",
        )

    existing = (
        await wallet_service.db.execute(
            select(DepositRequest).where(DepositRequest.idempotency_key == request.idempotency_key)
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Duplicate deposit idempotency_key")

    player = await wallet_service.get_or_create_player(
        request.casino_user_id,
        {
            "username": request.metadata.get("username", request.casino_user_id),
            "full_name": request.metadata.get("full_name", request.casino_user_id),
            "phone_number": request.phone_number,
            "email": request.metadata.get("email"),
        },
    )

    deposit = DepositRequest(
        player_id=player.id,
        amount=request.amount,
        currency="KES",
        payment_method="MPESA_STK_PUSH",
        phone_number=request.phone_number,
        idempotency_key=request.idempotency_key,
        meta=request.metadata,
    )
    wallet_service.db.add(deposit)
    await wallet_service.db.flush()

    try:
        stk_txn = await mpesa_service.initiate_deposit(
            deposit_request_id=deposit.id,
            phone_number=request.phone_number,
            amount=request.amount,
            account_reference=player.account_reference,
            transaction_desc=f"DEP {player.account_reference}",
        )
        return DepositResponse(
            deposit_request_id=deposit.id,
            checkout_request_id=stk_txn.checkout_request_id,
            merchant_request_id=stk_txn.merchant_request_id,
            account_reference=player.account_reference,
            status=stk_txn.status.value,
            message="STK Push initiated; awaiting Safaricom callback confirmation.",
        )
    except PaymentError as exc:
        deposit.status = TransactionStatus.FAILED
        deposit.failed_reason = exc.message
        await wallet_service.db.flush()
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/deposits/{deposit_request_id}/status", response_model=DepositStatusResponse)
async def get_deposit_status(
    deposit_request_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    deposit = await db.get(DepositRequest, deposit_request_id)
    if not deposit:
        raise HTTPException(status_code=404, detail="Deposit request not found")
    return DepositStatusResponse(
        deposit_request_id=deposit.id,
        status=deposit.status.value,
        amount=deposit.amount,
        mpesa_receipt_number=deposit.mpesa_receipt_number,
        transaction_date=deposit.transaction_date,
        completed_at=deposit.completed_at,
        failed_reason=deposit.failed_reason,
    )


@router.post("/deposits/{deposit_request_id}/query")
async def query_deposit_status(
    deposit_request_id: UUID,
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    stk_txn = (
        await mpesa_service.db.execute(
            select(StkPushTransaction).where(StkPushTransaction.deposit_request_id == deposit_request_id)
        )
    ).scalar_one_or_none()
    if not stk_txn:
        raise HTTPException(status_code=404, detail="STK Push transaction not found")
    try:
        return await mpesa_service.query_stk_status(stk_txn.id)
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/withdrawals/initiate", response_model=WithdrawalResponse)
async def initiate_withdrawal(
    request: WithdrawalInitiateRequest,
    withdrawal_service: WithdrawalService = Depends(get_withdrawal_service),
):
    try:
        wdr = await withdrawal_service.create_withdrawal_request(
            casino_user_id=request.casino_user_id,
            amount=request.amount,
            destination_phone=request.destination_phone,
            idempotency_key=request.idempotency_key,
            meta=request.metadata,
        )
        return WithdrawalResponse(
            withdrawal_request_id=wdr.id,
            status=wdr.status.value,
            requires_dual_approval=wdr.requires_dual_approval,
            message="Withdrawal funds reserved and queued for approval.",
        )
    except PaymentError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/withdrawals/{withdrawal_request_id}/status", response_model=WithdrawalStatusResponse)
async def get_withdrawal_status(
    withdrawal_request_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    withdrawal = await db.get(WithdrawalRequest, withdrawal_request_id)
    if not withdrawal:
        raise HTTPException(status_code=404, detail="Withdrawal request not found")

    receipt = None
    if withdrawal.b2c_transaction:
        receipt = withdrawal.b2c_transaction.transaction_id

    return WithdrawalStatusResponse(
        withdrawal_request_id=withdrawal.id,
        status=withdrawal.status.value,
        amount=withdrawal.amount,
        destination_phone=withdrawal.destination_phone,
        requires_dual_approval=withdrawal.requires_dual_approval,
        mpesa_receipt_number=receipt,
        completed_at=withdrawal.completed_at,
        rejection_reason=withdrawal.rejection_reason,
    )


@router.get("/players/{casino_user_id}/balance", response_model=BalanceResponse)
async def get_player_balance(
    casino_user_id: str,
    wallet_service: WalletService = Depends(get_wallet_service),
):
    player = await wallet_service.players.get_by_casino_user_id(casino_user_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    bal = await wallet_service.get_balance(player.id)
    return BalanceResponse(
        player_id=player.id,
        casino_user_id=player.casino_user_id,
        account_reference=player.account_reference,
        available_balance=bal["available"],
        reserved_balance=bal["reserved"],
        promotional_balance=bal["promotional"],
        total_balance=bal["total"],
        currency=player.currency,
    )


@router.get("/players/{casino_user_id}/ledger", response_model=List[WalletLedgerEntryResponse])
async def get_player_ledger(
    casino_user_id: str,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    entry_type: Optional[str] = Query(None),
    wallet_service: WalletService = Depends(get_wallet_service),
):
    player = await wallet_service.players.get_by_casino_user_id(casino_user_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    try:
        ledger_type = LedgerEntryType(entry_type) if entry_type else None
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid entry_type: {entry_type}")
    entries = await wallet_service.ledger.get_player_ledger(player.id, skip=skip, limit=limit, entry_type=ledger_type)
    return [
        WalletLedgerEntryResponse(
            id=e.id,
            entry_type=e.entry_type.value,
            amount=e.amount,
            reserved_delta=e.reserved_delta,
            promotional_delta=e.promotional_delta,
            balance_after=e.balance_after,
            reserved_after=e.reserved_after,
            promotional_after=e.promotional_after,
            description=e.description,
            reference_type=e.reference_type,
            reference_id=e.reference_id,
            created_at=e.created_at,
        )
        for e in entries
    ]


# ==================== Safaricom Daraja Callback Endpoints ====================
# Paths avoid forbidden Daraja keywords ("mpesa", "safaricom", "vodafone")

callbacks_router = APIRouter(prefix="/callbacks", tags=["daraja-callbacks"])


def _verify_callback_token(request: Request, mpesa_service: MpesaService, token: Optional[str]) -> bool:
    provided = token or request.headers.get("X-Callback-Secret")
    return mpesa_service.client.validate_callback_token(provided)


@callbacks_router.post("/stk-result")
async def stk_result_callback(
    request: Request,
    token: Optional[str] = Query(None),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    payload = await request.json()
    is_valid = _verify_callback_token(request, mpesa_service, token)
    event = CallbackEvent(
        callback_type="STK_CALLBACK",
        source_ip=request.client.host if request.client else None,
        headers=redact_dict(dict(request.headers)),
        payload=redact_dict(payload),
        is_valid=is_valid,
        validation_error=None if is_valid else "Invalid callback token",
    )
    mpesa_service.db.add(event)
    if not is_valid:
        await mpesa_service.db.flush()
        raise HTTPException(status_code=403, detail="Invalid callback token")
    try:
        await mpesa_service.handle_stk_callback(payload)
        event.processed = True
    except Exception as exc:
        event.processing_error = str(exc)
        raise
    await mpesa_service.db.flush()
    return {"ResultCode": 0, "ResultDesc": "Accepted"}


@callbacks_router.post("/paybill-validate")
async def paybill_validation_callback(
    request: Request,
    token: Optional[str] = Query(None),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    payload = await request.json()
    is_valid = _verify_callback_token(request, mpesa_service, token)
    event = CallbackEvent(
        callback_type="C2B_VALIDATION",
        source_ip=request.client.host if request.client else None,
        headers=redact_dict(dict(request.headers)),
        payload=redact_dict(payload),
        is_valid=is_valid,
        validation_error=None if is_valid else "Invalid callback token",
    )
    mpesa_service.db.add(event)
    if not is_valid:
        await mpesa_service.db.flush()
        raise HTTPException(status_code=403, detail="Invalid callback token")
    result = await mpesa_service.handle_c2b_validation(payload)
    event.processed = True
    await mpesa_service.db.flush()
    return result


@callbacks_router.post("/paybill-confirm")
async def paybill_confirmation_callback(
    request: Request,
    token: Optional[str] = Query(None),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    payload = await request.json()
    is_valid = _verify_callback_token(request, mpesa_service, token)
    event = CallbackEvent(
        callback_type="C2B_CONFIRMATION",
        source_ip=request.client.host if request.client else None,
        headers=redact_dict(dict(request.headers)),
        payload=redact_dict(payload),
        is_valid=is_valid,
        validation_error=None if is_valid else "Invalid callback token",
    )
    mpesa_service.db.add(event)
    if not is_valid:
        await mpesa_service.db.flush()
        raise HTTPException(status_code=403, detail="Invalid callback token")
    try:
        await mpesa_service.handle_c2b_confirmation(payload)
        event.processed = True
    except Exception as exc:
        event.processing_error = str(exc)
        raise
    await mpesa_service.db.flush()
    return {"ResultCode": 0, "ResultDesc": "Accepted"}


@callbacks_router.post("/disbursement-result")
async def disbursement_result_callback(
    request: Request,
    token: Optional[str] = Query(None),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    payload = await request.json()
    is_valid = _verify_callback_token(request, mpesa_service, token)
    event = CallbackEvent(
        callback_type="B2C_RESULT",
        source_ip=request.client.host if request.client else None,
        headers=redact_dict(dict(request.headers)),
        payload=redact_dict(payload),
        is_valid=is_valid,
        validation_error=None if is_valid else "Invalid callback token",
    )
    mpesa_service.db.add(event)
    if not is_valid:
        await mpesa_service.db.flush()
        raise HTTPException(status_code=403, detail="Invalid callback token")
    try:
        await mpesa_service.handle_b2c_result(payload)
        event.processed = True
    except Exception as exc:
        event.processing_error = str(exc)
        raise
    await mpesa_service.db.flush()
    return {"ResultCode": 0, "ResultDesc": "Accepted"}


@callbacks_router.post("/disbursement-timeout")
async def disbursement_timeout_callback(
    request: Request,
    token: Optional[str] = Query(None),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    payload = await request.json()
    is_valid = _verify_callback_token(request, mpesa_service, token)
    event = CallbackEvent(
        callback_type="B2C_TIMEOUT",
        source_ip=request.client.host if request.client else None,
        headers=redact_dict(dict(request.headers)),
        payload=redact_dict(payload),
        is_valid=is_valid,
        validation_error=None if is_valid else "Invalid callback token",
    )
    mpesa_service.db.add(event)
    if not is_valid:
        await mpesa_service.db.flush()
        raise HTTPException(status_code=403, detail="Invalid callback token")
    try:
        await mpesa_service.handle_b2c_timeout(payload)
        event.processed = True
    except Exception as exc:
        event.processing_error = str(exc)
        raise
    await mpesa_service.db.flush()
    return {"ResultCode": 0, "ResultDesc": "Accepted"}


router.include_router(callbacks_router)