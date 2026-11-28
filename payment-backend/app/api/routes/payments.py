from typing import List, Optional
from uuid import UUID
from decimal import Decimal
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, Body, Request, BackgroundTasks
from pydantic import BaseModel, Field, validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.db.models import (
    Player,
    DepositRequest,
    WithdrawalRequest,
    TransactionStatus,
    WithdrawalStatus,
    MpesaTransactionType,
)
from app.services.wallet import WalletService
from app.services.mpesa import MpesaService
from app.core.exceptions import (
    InsufficientFundsError,
    WalletNotFoundError,
    PlayerNotFoundError,
    InvalidTransactionError,
    IdempotencyError,
    KycError,
    WithdrawalLimitError,
)


router = APIRouter(prefix="/api/v1", tags=["payments"])


# ==================== Pydantic Models ====================

class DepositInitiateRequest(BaseModel):
    casino_user_id: str = Field(..., description="Casino user ID")
    amount: Decimal = Field(..., gt=0, max_digits=18, decimal_places=2, description="Deposit amount")
    phone_number: str = Field(..., description="Phone number in E.164 format (2547XXXXXXXX)")
    idempotency_key: str = Field(..., description="Unique key for idempotency")
    metadata: dict = Field(default_factory=dict)

    @validator("phone_number")
    def validate_phone(cls, v):
        v = v.strip().replace(" ", "").replace("-", "")
        if v.startswith("+"):
            v = v[1:]
        if v.startswith("0"):
            v = "254" + v[1:]
        elif v.startswith("7") or v.startswith("1"):
            v = "254" + v
        elif not v.startswith("254"):
            v = "254" + v
        if not v.startswith("2547") or len(v) != 12:
            raise ValueError("Invalid Kenyan phone number format")
        return v


class DepositResponse(BaseModel):
    deposit_request_id: UUID
    checkout_request_id: str
    merchant_request_id: str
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
    casino_user_id: str = Field(..., description="Casino user ID")
    amount: Decimal = Field(..., gt=0, max_digits=18, decimal_places=2, description="Withdrawal amount")
    destination_phone: str = Field(..., description="Destination phone number in E.164 format")
    idempotency_key: str = Field(..., description="Unique key for idempotency")
    metadata: dict = Field(default_factory=dict)

    @validator("destination_phone")
    def validate_phone(cls, v):
        v = v.strip().replace(" ", "").replace("-", "")
        if v.startswith("+"):
            v = v[1:]
        if v.startswith("0"):
            v = "254" + v[1:]
        elif v.startswith("7") or v.startswith("1"):
            v = "254" + v
        elif not v.startswith("254"):
            v = "254" + v
        if not v.startswith("2547") or len(v) != 12:
            raise ValueError("Invalid Kenyan phone number format")
        return v


class WithdrawalResponse(BaseModel):
    withdrawal_request_id: UUID
    status: str
    message: str


class WithdrawalStatusResponse(BaseModel):
    withdrawal_request_id: UUID
    status: str
    amount: Decimal
    destination_phone: str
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
    balance_after: Decimal
    description: str
    reference_type: Optional[str] = None
    reference_id: Optional[UUID] = None
    created_at: datetime


class GamingTransactionRequest(BaseModel):
    casino_user_id: str
    transaction_type: str
    provider_transaction_id: str
    amount: Decimal
    idempotency_key: str
    balance_before: Decimal
    balance_after: Decimal
    metadata: dict = Field(default_factory=dict)


# ==================== Dependency ====================

def get_wallet_service(db: AsyncSession = Depends(get_db)) -> WalletService:
    return WalletService(db)


def get_mpesa_service(db: AsyncSession = Depends(get_db)) -> MpesaService:
    return MpesaService(db)


# ==================== Deposit Endpoints ====================

@router.post("/deposits/initiate", response_model=DepositResponse)
async def initiate_deposit(
    request: DepositInitiateRequest,
    background_tasks: BackgroundTasks,
    wallet_service: WalletService = Depends(get_wallet_service),
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Initiate a deposit via M-Pesa STK Push."""
    # Get or create player
    try:
        player = await wallet_service.get_or_create_player(
            request.casino_user_id,
            {
                "username": request.casino_user_id,
                "full_name": request.metadata.get("full_name", request.casino_user_id),
                "phone_number": request.phone_number,
                "email": request.metadata.get("email"),
            },
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    # Check for duplicate idempotency key
    existing = await wallet_service.db.execute(
        select(DepositRequest).where(DepositRequest.idempotency_key == request.idempotency_key)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Duplicate request (idempotency key already used)")

    # Create deposit request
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

    # Initiate STK Push
    try:
        account_reference = player.account_reference
        transaction_desc = f"Deposit to {player.username}"
        stk_txn = await mpesa_service.initiate_deposit(
            deposit_request_id=deposit.id,
            phone_number=request.phone_number,
            amount=request.amount,
            account_reference=account_reference,
            transaction_desc=transaction_desc,
        )

        return DepositResponse(
            deposit_request_id=deposit.id,
            checkout_request_id=stk_txn.checkout_request_id,
            merchant_request_id=stk_txn.merchant_request_id,
            status=stk_txn.status.value,
            message="STK Push initiated. Please check your phone for M-Pesa prompt.",
        )
    except Exception as e:
        deposit.status = TransactionStatus.FAILED
        deposit.failed_reason = str(e)
        await wallet_service.db.flush()
        raise HTTPException(status_code=500, detail=f"Failed to initiate STK Push: {str(e)}")


@router.get("/deposits/{deposit_request_id}/status", response_model=DepositStatusResponse)
async def get_deposit_status(
    deposit_request_id: UUID,
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Get deposit request status."""
    deposit = await wallet_service.db.get(DepositRequest, deposit_request_id)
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
    """Query STK Push status from Safaricom."""
    deposit = await mpesa_service.db.get(DepositRequest, deposit_request_id)
    if not deposit:
        raise HTTPException(status_code=404, detail="Deposit request not found")

    # Find associated STK transaction
    from app.db.models import StkPushTransaction
    stk_result = await mpesa_service.db.execute(
        select(StkPushTransaction).where(StkPushTransaction.deposit_request_id == deposit_request_id)
    )
    stk_txn = stk_result.scalar_one_or_none()

    if not stk_txn:
        raise HTTPException(status_code=404, detail="No STK Push transaction found")

    result = await mpesa_service.query_stk_status(stk_txn.id)
    return result


# ==================== Withdrawal Endpoints ====================

@router.post("/withdrawals/initiate", response_model=WithdrawalResponse)
async def initiate_withdrawal(
    request: WithdrawalInitiateRequest,
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Initiate a withdrawal request (requires approval)."""
    # Get player
    player = await wallet_service.players.get_by_casino_user_id(request.casino_user_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    # Check KYC
    if player.kyc_status != "VERIFIED":
        raise HTTPException(status_code=403, detail="KYC verification required for withdrawals")

    # Check for duplicate idempotency key
    existing = await wallet_service.db.execute(
        select(WithdrawalRequest).where(WithdrawalRequest.idempotency_key == request.idempotency_key)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Duplicate request (idempotency key already used)")

    # Check available balance
    wallet = await wallet_service.get_wallet(player.id)
    if wallet.available_balance < request.amount:
        raise HTTPException(status_code=400, detail="Insufficient available balance")

    # Check withdrawal limits (configurable)
    daily_limit = Decimal("100000")  # KES 100,000 daily limit
    # TODO: Check actual limits from system settings

    # Create withdrawal request
    withdrawal = WithdrawalRequest(
        player_id=player.id,
        amount=request.amount,
        currency="KES",
        destination_phone=request.destination_phone,
        idempotency_key=request.idempotency_key,
        meta=request.metadata,
        status=WithdrawalStatus.PENDING_APPROVAL,
    )
    wallet_service.db.add(withdrawal)
    await wallet_service.db.flush()

    return WithdrawalResponse(
        withdrawal_request_id=withdrawal.id,
        status=withdrawal.status.value,
        message="Withdrawal request submitted for approval",
    )


@router.get("/withdrawals/{withdrawal_request_id}/status", response_model=WithdrawalStatusResponse)
async def get_withdrawal_status(
    withdrawal_request_id: UUID,
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Get withdrawal request status."""
    withdrawal = await wallet_service.db.get(WithdrawalRequest, withdrawal_request_id)
    if not withdrawal:
        raise HTTPException(status_code=404, detail="Withdrawal request not found")

    mpesa_receipt = None
    if withdrawal.b2c_transaction and withdrawal.b2c_transaction.mpesa_transaction:
        mpesa_receipt = withdrawal.b2c_transaction.mpesa_transaction.mpesa_receipt_number

    return WithdrawalStatusResponse(
        withdrawal_request_id=withdrawal.id,
        status=withdrawal.status.value,
        amount=withdrawal.amount,
        destination_phone=withdrawal.destination_phone,
        mpesa_receipt_number=mpesa_receipt,
        completed_at=withdrawal.completed_at,
        rejection_reason=withdrawal.rejection_reason,
    )


# ==================== Balance & Ledger Endpoints ====================

@router.get("/players/{casino_user_id}/balance", response_model=BalanceResponse)
async def get_player_balance(
    casino_user_id: str,
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Get player wallet balance."""
    player = await wallet_service.players.get_by_casino_user_id(casino_user_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    wallet = await wallet_service.get_wallet(player.id)
    balances = await wallet_service.get_balance(player.id)

    return BalanceResponse(
        player_id=player.id,
        casino_user_id=player.casino_user_id,
        account_reference=player.account_reference,
        available_balance=balances["available"],
        reserved_balance=balances["reserved"],
        promotional_balance=balances["promotional"],
        total_balance=balances["total"],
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
    """Get player wallet ledger entries."""
    player = await wallet_service.players.get_by_casino_user_id(casino_user_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    from app.db.models import LedgerEntryType
    ledger_type = LedgerEntryType(entry_type) if entry_type else None

    entries = await wallet_service.ledger.get_player_ledger(
        player.id, skip=skip, limit=limit, entry_type=ledger_type
    )

    return [
        WalletLedgerEntryResponse(
            id=e.id,
            entry_type=e.entry_type.value,
            amount=e.amount,
            balance_after=e.balance_after,
            description=e.description,
            reference_type=e.reference_type,
            reference_id=e.reference_id,
            created_at=e.created_at,
        )
        for e in entries
    ]


# ==================== Gaming Transaction Endpoint ====================

@router.post("/gaming/transactions")
async def process_gaming_transaction(
    request: GamingTransactionRequest,
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Process a gaming transaction (bet, win, refund, bonus)."""
    from app.db.models import GamingTransactionType, TransactionStatus as TxnStatus

    player = await wallet_service.players.get_by_casino_user_id(request.casino_user_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    try:
        txn_type = GamingTransactionType(request.transaction_type)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid transaction type: {request.transaction_type}")

    try:
        gaming_txn = await wallet_service.process_gaming_transaction(
            player_id=player.id,
            transaction_type=txn_type,
            amount=request.amount,
            provider_transaction_id=request.provider_transaction_id,
            idempotency_key=request.idempotency_key,
            balance_before=request.balance_before,
            balance_after=request.balance_after,
            metadata=request.metadata,
        )

        return {
            "gaming_transaction_id": gaming_txn.id,
            "status": gaming_txn.status.value,
            "balance_after": gaming_txn.balance_after,
        }
    except InvalidTransactionError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ==================== Reconciliation Endpoints ====================

@router.get("/reconciliation/wallet-trial-balance")
async def get_wallet_trial_balance(
    as_of: Optional[datetime] = Query(None),
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Get trial balance of all player wallets."""
    trial_balance = await wallet_service.get_wallet_trial_balance(as_of)
    return {"as_of": as_of or datetime.utcnow(), "balances": trial_balance}


@router.get("/reconciliation/gl-trial-balance")
async def get_gl_trial_balance(
    as_of: Optional[datetime] = Query(None),
    wallet_service: WalletService = Depends(get_wallet_service),
):
    """Get general ledger trial balance."""
    trial_balance = await wallet_service.get_gl_trial_balance(as_of)
    return {"as_of": as_of or datetime.utcnow(), "accounts": trial_balance}


# ==================== M-Pesa Callback Endpoints ====================

mpesa_router = APIRouter(prefix="/callbacks/mpesa", tags=["mpesa-callbacks"])


@mpesa_router.post("/stk-push")
async def stk_push_callback(
    request: Request,
    background_tasks: BackgroundTasks,
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Handle STK Push callback from Safaricom."""
    payload = await request.json()

    # Log callback event
    from app.db.models import CallbackEvent
    callback_event = CallbackEvent(
        callback_type="STK_CALLBACK",
        source_ip=request.client.host if request.client else None,
        headers=dict(request.headers),
        payload=payload,
        is_valid=True,
    )
    mpesa_service.db.add(callback_event)
    await mpesa_service.db.flush()

    # Process callback in background
    background_tasks.add_task(mpesa_service.handle_stk_callback, payload)

    return {"ResultCode": 0, "ResultDesc": "Accepted"}


@mpesa_router.post("/c2b/validation")
async def c2b_validation_callback(
    request: Request,
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Handle C2B validation callback."""
    payload = await request.json()

    callback_event = CallbackEvent(
        callback_type="C2B_VALIDATION",
        source_ip=request.client.host if request.client else None,
        headers=dict(request.headers),
        payload=payload,
        is_valid=True,
    )
    mpesa_service.db.add(callback_event)
    await mpesa_service.db.flush()

    return await mpesa_service.handle_c2b_validation(payload)


@mpesa_router.post("/c2b/confirmation")
async def c2b_confirmation_callback(
    request: Request,
    background_tasks: BackgroundTasks,
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Handle C2B confirmation callback."""
    payload = await request.json()

    callback_event = CallbackEvent(
        callback_type="C2B_CONFIRMATION",
        source_ip=request.client.host if request.client else None,
        headers=dict(request.headers),
        payload=payload,
        is_valid=True,
    )
    mpesa_service.db.add(callback_event)
    await mpesa_service.db.flush()

    background_tasks.add_task(mpesa_service.handle_c2b_confirmation, payload)

    return {"ResultCode": 0, "ResultDesc": "Accepted"}


@mpesa_router.post("/b2c/result")
async def b2c_result_callback(
    request: Request,
    background_tasks: BackgroundTasks,
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Handle B2C result callback."""
    payload = await request.json()

    callback_event = CallbackEvent(
        callback_type="B2C_RESULT",
        source_ip=request.client.host if request.client else None,
        headers=dict(request.headers),
        payload=payload,
        is_valid=True,
    )
    mpesa_service.db.add(callback_event)
    await mpesa_service.db.flush()

    background_tasks.add_task(mpesa_service.handle_b2c_result, payload)

    return {"ResultCode": 0, "ResultDesc": "Accepted"}


@mpesa_router.post("/b2c/timeout")
async def b2c_timeout_callback(
    request: Request,
    background_tasks: BackgroundTasks,
    mpesa_service: MpesaService = Depends(get_mpesa_service),
):
    """Handle B2C timeout callback."""
    payload = await request.json()

    callback_event = CallbackEvent(
        callback_type="B2C_TIMEOUT",
        source_ip=request.client.host if request.client else None,
        headers=dict(request.headers),
        payload=payload,
        is_valid=True,
    )
    mpesa_service.db.add(callback_event)
    await mpesa_service.db.flush()

    background_tasks.add_task(mpesa_service.handle_b2c_timeout, payload)

    return {"ResultCode": 0, "ResultDesc": "Accepted"}


# Include the callback router
router.include_router(mpesa_router)