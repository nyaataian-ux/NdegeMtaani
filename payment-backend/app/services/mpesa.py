import base64
import hmac
import logging
import re
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Dict, Optional
from uuid import UUID, uuid4

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    ConfigurationError,
    InvalidTransactionError,
    MpesaError,
    MpesaTimeoutError,
    PlayerNotFoundError,
)
from app.core.logging import redact_dict
from app.core.timezone import EAT_TZ, to_eat, utc_now
from app.db.models import (
    AuditLog,
    B2CTransaction,
    C2BTransaction,
    DepositRequest,
    MpesaTransaction,
    MpesaTransactionType,
    PaymentFee,
    Player,
    StkPushTransaction,
    TransactionStatus,
    UnmatchedPayment,
    WithdrawalRequest,
    WithdrawalStatus,
)
from app.services.accounting import money
from app.services.wallet import WalletService

logger = logging.getLogger(__name__)

RECEIPT_PATTERN = re.compile(r"^[A-Z0-9_-]{6,32}$", re.IGNORECASE)


def format_kenyan_msisdn(phone: str) -> str:
    cleaned = phone.strip().replace(" ", "").replace("-", "")
    if cleaned.startswith("+"):
        cleaned = cleaned[1:]
    if cleaned.startswith("0") and len(cleaned) == 10:
        cleaned = "254" + cleaned[1:]
    elif (cleaned.startswith("7") or cleaned.startswith("1")) and len(cleaned) == 9:
        cleaned = "254" + cleaned
    if not re.fullmatch(r"254(7|1)\d{8}", cleaned):
        raise InvalidTransactionError(f"Invalid Kenyan MSISDN format: {phone}")
    return cleaned


def parse_daraja_timestamp(value: Any) -> datetime:
    if value is None:
        return utc_now()
    s = str(value).strip()
    if len(s) == 14 and s.isdigit():
        eat_dt = datetime.strptime(s, "%Y%m%d%H%M%S").replace(tzinfo=EAT_TZ)
        return eat_dt.astimezone(utc_now().tzinfo)
    return utc_now()


class MpesaDarajaClient:
    """Official Safaricom Daraja REST client (Sandbox & Production separated by MPESA_ENV)."""

    def __init__(self, http_client: Optional[httpx.AsyncClient] = None):
        self.base_url = settings.daraja_base_url
        self.consumer_key = settings.MPESA_CONSUMER_KEY
        self.consumer_secret = settings.MPESA_CONSUMER_SECRET
        self.shortcode = settings.MPESA_SHORTCODE
        self.party_b = settings.effective_party_b
        self.b2c_shortcode = settings.effective_b2c_shortcode
        self.passkey = settings.MPESA_PASSKEY
        self.callback_secret = settings.MPESA_CALLBACK_SECRET
        self.initiator_name = settings.MPESA_B2C_INITIATOR_NAME
        self.security_credential = settings.MPESA_B2C_SECURITY_CREDENTIAL
        self.cert_path = settings.MPESA_CERT_PATH

        self._access_token: Optional[str] = None
        self._token_expires_at: Optional[datetime] = None
        self._client: Optional[httpx.AsyncClient] = http_client

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            verify = self.cert_path if self.cert_path else True
            self._client = httpx.AsyncClient(timeout=settings.MPESA_TIMEOUT, verify=verify)
        return self._client

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    def _require_stk_credentials(self) -> None:
        if not self.consumer_key or not self.consumer_secret or not self.shortcode or not self.passkey:
            raise ConfigurationError("Incomplete Daraja STK credentials configuration")

    def _require_b2c_credentials(self) -> None:
        if not self.consumer_key or not self.consumer_secret or not self.b2c_shortcode:
            raise ConfigurationError("Incomplete Daraja B2C shortcode/OAuth configuration")
        if not self.initiator_name or not self.security_credential:
            raise ConfigurationError("Incomplete Daraja B2C initiator credentials")

    async def _get_access_token(self) -> str:
        if self._access_token and self._token_expires_at and utc_now() < self._token_expires_at:
            return self._access_token

        if not self.consumer_key or not self.consumer_secret:
            raise ConfigurationError("MPESA_CONSUMER_KEY / MPESA_CONSUMER_SECRET not configured")

        auth_string = f"{self.consumer_key}:{self.consumer_secret}"
        encoded_auth = base64.b64encode(auth_string.encode("utf-8")).decode("utf-8")

        client = await self._get_client()
        response = await client.get(
            f"{self.base_url}/oauth/v1/generate",
            params={"grant_type": "client_credentials"},
            headers={"Authorization": f"Basic {encoded_auth}"},
        )
        if response.status_code != 200:
            raise MpesaError(f"Daraja OAuth failed ({response.status_code}): {response.text}")

        data = response.json()
        self._access_token = data["access_token"]
        expires_in = int(data.get("expires_in", 3600))
        self._token_expires_at = utc_now() + timedelta(seconds=max(30, expires_in - 60))
        return self._access_token

    def _eat_timestamp(self) -> str:
        return to_eat(utc_now()).strftime("%Y%m%d%H%M%S")

    def _generate_password(self, timestamp: str) -> str:
        raw = f"{self.shortcode}{self.passkey}{timestamp}"
        return base64.b64encode(raw.encode("utf-8")).decode("utf-8")

    async def _make_request(
        self,
        method: str,
        endpoint: str,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        token = await self._get_access_token()
        client = await self._get_client()
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        url = f"{self.base_url}{endpoint}"
        try:
            response = await client.request(method.upper(), url, json=payload, headers=headers)
            if response.status_code >= 400:
                logger.error(
                    "Daraja API error",
                    extra={"extra": {"endpoint": endpoint, "status": response.status_code, "body": response.text}},
                )
                raise MpesaError(f"Daraja API error ({response.status_code}): {response.text}")
            return response.json()
        except httpx.TimeoutException as exc:
            raise MpesaTimeoutError("Request to Daraja API timed out") from exc
        except httpx.RequestError as exc:
            raise MpesaError(f"Daraja network error: {exc}") from exc

    async def stk_push(
        self,
        phone_number: str,
        amount: Decimal,
        account_reference: str,
        transaction_desc: str,
        callback_url: str,
    ) -> Dict[str, Any]:
        self._require_stk_credentials()
        if not callback_url:
            raise ConfigurationError("STK callback URL is not configured")

        timestamp = self._eat_timestamp()
        formatted_phone = format_kenyan_msisdn(phone_number)
        payload = {
            "BusinessShortCode": self.shortcode,
            "Password": self._generate_password(timestamp),
            "Timestamp": timestamp,
            "TransactionType": settings.MPESA_TRANSACTION_TYPE,
            "Amount": int(money(amount)),
            "PartyA": formatted_phone,
            "PartyB": self.party_b,
            "PhoneNumber": formatted_phone,
            "CallBackURL": callback_url,
            "AccountReference": account_reference[:12],
            "TransactionDesc": transaction_desc[:13],
        }
        return await self._make_request("POST", "/mpesa/stkpush/v1/processrequest", payload)

    async def stk_push_query(self, checkout_request_id: str) -> Dict[str, Any]:
        self._require_stk_credentials()
        timestamp = self._eat_timestamp()
        payload = {
            "BusinessShortCode": self.shortcode,
            "Password": self._generate_password(timestamp),
            "Timestamp": timestamp,
            "CheckoutRequestID": checkout_request_id,
        }
        return await self._make_request("POST", "/mpesa/stkpushquery/v1/query", payload)

    async def register_c2b_urls(
        self,
        validation_url: str,
        confirmation_url: str,
        response_type: str = "Completed",
    ) -> Dict[str, Any]:
        if not self.shortcode:
            raise ConfigurationError("MPESA_SHORTCODE is required for C2B registration")
        payload = {
            "ShortCode": self.shortcode,
            "ResponseType": response_type,
            "ValidationURL": validation_url,
            "ConfirmationURL": confirmation_url,
        }
        endpoint = "/mpesa/c2b/v2/registerurl" if settings.is_production else "/mpesa/c2b/v1/registerurl"
        return await self._make_request("POST", endpoint, payload)

    async def b2c_payment(
        self,
        originator_conversation_id: str,
        phone_number: str,
        amount: Decimal,
        remarks: str,
        occasion: Optional[str] = None,
        command_id: Optional[str] = None,
        result_url: Optional[str] = None,
        timeout_url: Optional[str] = None,
    ) -> Dict[str, Any]:
        self._require_b2c_credentials()
        resolved_result = result_url or settings.resolve_callback_url(
            settings.MPESA_B2C_RESULT_URL, "/api/v1/callbacks/disbursement-result"
        )
        resolved_timeout = timeout_url or settings.resolve_callback_url(
            settings.MPESA_B2C_TIMEOUT_URL, "/api/v1/callbacks/disbursement-timeout"
        )
        if not resolved_result or not resolved_timeout:
            raise ConfigurationError("B2C ResultURL / QueueTimeOutURL not configured")

        formatted_phone = format_kenyan_msisdn(phone_number)
        payload: Dict[str, Any] = {
            "OriginatorConversationID": originator_conversation_id,
            "InitiatorName": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": command_id or settings.MPESA_B2C_COMMAND_ID,
            "Amount": int(money(amount)),
            "PartyA": self.b2c_shortcode,
            "PartyB": formatted_phone,
            "Remarks": remarks[:100],
            "QueueTimeOutURL": resolved_timeout,
            "ResultURL": resolved_result,
        }
        if occasion:
            payload["Occasion"] = occasion[:100]
        return await self._make_request("POST", "/mpesa/b2c/v3/paymentrequest", payload)

    async def account_balance(self, result_url: str, timeout_url: str) -> Dict[str, Any]:
        self._require_b2c_credentials()
        payload = {
            "Initiator": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": "AccountBalance",
            "PartyA": self.b2c_shortcode,
            "IdentifierType": "4",
            "Remarks": "Treasury balance check",
            "QueueTimeOutURL": timeout_url,
            "ResultURL": result_url,
        }
        return await self._make_request("POST", "/mpesa/accountbalance/v1/query", payload)

    async def transaction_status(
        self,
        transaction_id: Optional[str],
        originator_conversation_id: str,
        result_url: str,
        timeout_url: str,
    ) -> Dict[str, Any]:
        self._require_b2c_credentials()
        payload: Dict[str, Any] = {
            "Initiator": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": "TransactionStatusQuery",
            "PartyA": self.b2c_shortcode,
            "IdentifierType": "4",
            "ResultURL": result_url,
            "QueueTimeOutURL": timeout_url,
            "Remarks": "B2C timeout status query",
            "Occasion": originator_conversation_id,
            "OriginatorConversationID": originator_conversation_id,
        }
        if transaction_id:
            payload["TransactionID"] = transaction_id
        return await self._make_request("POST", "/mpesa/transactionstatus/v1/query", payload)

    async def reversal(
        self,
        transaction_id: str,
        amount: Decimal,
        receiver_party: str,
        result_url: str,
        timeout_url: str,
        remarks: str = "Payment reversal",
    ) -> Dict[str, Any]:
        self._require_b2c_credentials()
        payload = {
            "Initiator": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": "TransactionReversal",
            "TransactionID": transaction_id,
            "Amount": int(money(amount)),
            "ReceiverParty": receiver_party,
            "RecieverIdentifierType": "11",
            "ResultURL": result_url,
            "QueueTimeOutURL": timeout_url,
            "Remarks": remarks[:100],
            "Occasion": transaction_id,
        }
        return await self._make_request("POST", "/mpesa/reversal/v1/request", payload)

    def validate_callback_token(self, provided_token: Optional[str]) -> bool:
        if not self.callback_secret:
            return True
        if not provided_token:
            return False
        return hmac.compare_digest(self.callback_secret, provided_token.strip())


class MpesaService:
    """High-level Safaricom M-Pesa orchestration integrated with atomic Wallet & GL accounting."""

    def __init__(self, db: AsyncSession, client: Optional[MpesaDarajaClient] = None):
        self.db = db
        self.client = client or MpesaDarajaClient()
        self.wallet_service = WalletService(db)
        self.stk_callback_url = settings.resolve_callback_url(
            settings.MPESA_STK_CALLBACK_URL, "/api/v1/callbacks/stk-result"
        )
        self.c2b_validation_url = settings.resolve_callback_url(
            settings.MPESA_C2B_VALIDATION_URL, "/api/v1/callbacks/paybill-validate"
        )
        self.c2b_confirmation_url = settings.resolve_callback_url(
            settings.MPESA_C2B_CONFIRMATION_URL, "/api/v1/callbacks/paybill-confirm"
        )
        self.b2c_result_url = settings.resolve_callback_url(
            settings.MPESA_B2C_RESULT_URL, "/api/v1/callbacks/disbursement-result"
        )
        self.b2c_timeout_url = settings.resolve_callback_url(
            settings.MPESA_B2C_TIMEOUT_URL, "/api/v1/callbacks/disbursement-timeout"
        )

    async def close(self) -> None:
        await self.client.close()

    # ==================== STK Push ====================

    async def initiate_deposit(
        self,
        deposit_request_id: UUID,
        phone_number: str,
        amount: Decimal,
        account_reference: str,
        transaction_desc: str,
    ) -> StkPushTransaction:
        deposit = await self.db.get(DepositRequest, deposit_request_id)
        if not deposit:
            raise InvalidTransactionError(f"Deposit request {deposit_request_id} not found")

        formatted_phone = format_kenyan_msisdn(phone_number)
        response = await self.client.stk_push(
            phone_number=formatted_phone,
            amount=amount,
            account_reference=account_reference,
            transaction_desc=transaction_desc,
            callback_url=self.stk_callback_url,
        )

        checkout_id = response.get("CheckoutRequestID")
        merchant_id = response.get("MerchantRequestID", "")
        if not checkout_id:
            raise MpesaError("Daraja did not return CheckoutRequestID")

        stk_txn = StkPushTransaction(
            deposit_request_id=deposit.id,
            checkout_request_id=checkout_id,
            merchant_request_id=merchant_id,
            amount=money(amount),
            phone_number=formatted_phone,
            account_reference=account_reference,
            transaction_desc=transaction_desc,
            status=TransactionStatus.PENDING,
            expires_at=utc_now() + timedelta(minutes=5),
        )
        self.db.add(stk_txn)

        deposit.external_reference = checkout_id
        deposit.merchant_request_id = merchant_id
        deposit.status = TransactionStatus.PENDING
        await self.db.flush()
        return stk_txn

    async def handle_stk_callback(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Verify and process Daraja STK Push callback with duplicate & amount protection."""
        stk_callback = payload.get("Body", {}).get("stkCallback", {})
        checkout_request_id = stk_callback.get("CheckoutRequestID")
        merchant_request_id = stk_callback.get("MerchantRequestID")
        result_code = stk_callback.get("ResultCode")
        result_desc = stk_callback.get("ResultDesc", "")

        if not checkout_request_id:
            return {"status": "ignored", "reason": "Missing CheckoutRequestID"}

        stk_txn = (
            await self.db.execute(
                select(StkPushTransaction)
                .where(StkPushTransaction.checkout_request_id == checkout_request_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not stk_txn:
            logger.warning("Unknown STK CheckoutRequestID", extra={"extra": {"checkout_request_id": checkout_request_id}})
            return {"status": "ignored", "reason": "Unknown CheckoutRequestID"}

        if stk_txn.status == TransactionStatus.COMPLETED:
            return {"status": "duplicate_ignored", "receipt": stk_txn.mpesa_receipt_number}

        if merchant_request_id and stk_txn.merchant_request_id and merchant_request_id != stk_txn.merchant_request_id:
            stk_txn.status = TransactionStatus.FAILED
            stk_txn.result_desc = "MerchantRequestID mismatch"
            await self.db.flush()
            return {"status": "rejected", "reason": "MerchantRequestID mismatch"}

        now = utc_now()
        stk_txn.callback_received_at = now
        stk_txn.callback_payload = redact_dict(payload)
        stk_txn.result_code = int(result_code) if result_code is not None else None
        stk_txn.result_desc = result_desc

        deposit = await self.db.get(DepositRequest, stk_txn.deposit_request_id)

        if str(result_code) == "0":
            items = stk_callback.get("CallbackMetadata", {}).get("Item", [])
            meta_map = {item.get("Name"): item.get("Value") for item in items if isinstance(item, dict)}

            receipt = str(meta_map.get("MpesaReceiptNumber") or "").strip()
            cb_amount_raw = meta_map.get("Amount")
            tx_date = parse_daraja_timestamp(meta_map.get("TransactionDate"))
            cb_phone = str(meta_map.get("PhoneNumber") or stk_txn.phone_number)

            if not receipt or not RECEIPT_PATTERN.match(receipt):
                stk_txn.status = TransactionStatus.FAILED
                stk_txn.result_desc = "Invalid or missing MpesaReceiptNumber"
                if deposit:
                    deposit.status = TransactionStatus.FAILED
                    deposit.failed_reason = stk_txn.result_desc
                await self.db.flush()
                return {"status": "rejected", "reason": "Invalid receipt"}

            # Duplicate receipt check
            dup_receipt = (
                await self.db.execute(
                    select(DepositRequest).where(DepositRequest.mpesa_receipt_number == receipt)
                )
            ).scalar_one_or_none()
            if dup_receipt:
                return {"status": "duplicate_receipt_ignored", "receipt": receipt}

            cb_amount = money(cb_amount_raw if cb_amount_raw is not None else "0.00")
            if cb_amount != money(stk_txn.amount):
                stk_txn.status = TransactionStatus.FAILED
                stk_txn.result_desc = f"Amount mismatch: expected {stk_txn.amount}, callback {cb_amount}"
                if deposit:
                    deposit.status = TransactionStatus.FAILED
                    deposit.failed_reason = stk_txn.result_desc
                await self.db.flush()
                return {"status": "rejected", "reason": "Amount mismatch"}

            stk_txn.mpesa_receipt_number = receipt
            stk_txn.transaction_date = tx_date
            stk_txn.status = TransactionStatus.COMPLETED

            mpesa_txn = MpesaTransaction(
                player_id=deposit.player_id if deposit else None,
                transaction_type=MpesaTransactionType.STK_PUSH,
                amount=cb_amount,
                phone_number=cb_phone,
                account_reference=stk_txn.account_reference,
                mpesa_receipt_number=receipt,
                transaction_date=tx_date,
                status=TransactionStatus.COMPLETED,
                result_code=0,
                result_desc=result_desc,
                checkout_request_id=checkout_request_id,
                merchant_request_id=merchant_request_id,
                callback_payload=redact_dict(payload),
                processing_fee=Decimal("0.00"),
                net_amount=cb_amount,
                completed_at=now,
            )
            self.db.add(mpesa_txn)
            await self.db.flush()
            stk_txn.mpesa_transaction_id = mpesa_txn.id

            if deposit:
                deposit.callback_received_at = now
                deposit.result_code = 0
                deposit.result_desc = result_desc
                await self.wallet_service.credit_verified_deposit(
                    deposit_request_id=deposit.id,
                    mpesa_receipt_number=receipt,
                    amount=cb_amount,
                    transaction_date=tx_date,
                    processing_fee=Decimal("0.00"),
                    source_channel="STK_PUSH",
                )

            await self.db.flush()
            return {"status": "completed", "receipt": receipt}

        # Non-zero result code: cancelled (1032) or failed
        terminal_status = TransactionStatus.CANCELLED if str(result_code) == "1032" else TransactionStatus.FAILED
        stk_txn.status = terminal_status
        if deposit:
            deposit.status = terminal_status
            deposit.result_code = stk_txn.result_code
            deposit.result_desc = result_desc
            deposit.callback_received_at = now
            deposit.failed_reason = result_desc or f"Daraja ResultCode={result_code}"
        await self.db.flush()
        return {"status": terminal_status.value.lower(), "result_code": result_code}

    async def query_stk_status(self, stk_txn_id: UUID) -> Dict[str, Any]:
        stk_txn = await self.db.get(StkPushTransaction, stk_txn_id)
        if not stk_txn:
            raise InvalidTransactionError(f"STK transaction {stk_txn_id} not found")

        if stk_txn.status in (TransactionStatus.COMPLETED, TransactionStatus.FAILED, TransactionStatus.CANCELLED):
            return {"status": stk_txn.status.value, "message": "Already finalized"}

        if stk_txn.query_attempts >= 5:
            stk_txn.status = TransactionStatus.EXPIRED
            deposit = await self.db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit and deposit.status == TransactionStatus.PENDING:
                deposit.status = TransactionStatus.EXPIRED
                deposit.failed_reason = "STK Push expired after max status queries"
            await self.db.flush()
            return {"status": "EXPIRED", "message": "Max query attempts reached"}

        response = await self.client.stk_push_query(stk_txn.checkout_request_id)
        stk_txn.query_attempts += 1
        stk_txn.last_queried_at = utc_now()
        result_code = str(response.get("ResultCode", ""))

        if result_code == "0":
            # Synthesize verified callback structure only if query reports confirmed payment AND receipt is present
            receipt = response.get("MpesaReceiptNumber")
            if receipt:
                await self.handle_stk_callback(
                    {
                        "Body": {
                            "stkCallback": {
                                "CheckoutRequestID": stk_txn.checkout_request_id,
                                "MerchantRequestID": stk_txn.merchant_request_id,
                                "ResultCode": 0,
                                "ResultDesc": response.get("ResultDesc", "Confirmed via STK Query"),
                                "CallbackMetadata": {
                                    "Item": [
                                        {"Name": "Amount", "Value": str(stk_txn.amount)},
                                        {"Name": "MpesaReceiptNumber", "Value": receipt},
                                        {"Name": "PhoneNumber", "Value": stk_txn.phone_number},
                                    ]
                                },
                            }
                        }
                    }
                )
        elif result_code == "1032":
            stk_txn.status = TransactionStatus.CANCELLED
            deposit = await self.db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit:
                deposit.status = TransactionStatus.CANCELLED
                deposit.failed_reason = response.get("ResultDesc", "Cancelled by user")
        elif result_code not in ("", "1037", "1042", "500.001.1001"):
            stk_txn.status = TransactionStatus.FAILED
            stk_txn.result_desc = response.get("ResultDesc")
            deposit = await self.db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit:
                deposit.status = TransactionStatus.FAILED
                deposit.failed_reason = response.get("ResultDesc")

        await self.db.flush()
        return response

    # ==================== C2B PayBill ====================

    async def register_c2b_urls(self) -> Dict[str, Any]:
        return await self.client.register_c2b_urls(
            validation_url=self.c2b_validation_url,
            confirmation_url=self.c2b_confirmation_url,
        )

    async def handle_c2b_validation(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Validate direct PayBill C2B deposit before Safaricom commits."""
        account_ref = str(payload.get("BillRefNumber") or "").strip()
        try:
            amount = money(payload.get("TransAmount", "0"))
        except Exception:
            return {"ResultCode": "C2B00013", "ResultDesc": "Invalid Amount"}

        if amount < settings.MIN_DEPOSIT_KES or amount > settings.MAX_DEPOSIT_KES:
            return {"ResultCode": "C2B00013", "ResultDesc": "Amount outside permitted limits"}

        player = await self.wallet_service.players.get_by_account_reference(account_ref) if account_ref else None
        if not player and not settings.MPESA_ALLOW_UNALLOCATED_C2B:
            return {"ResultCode": "C2B00012", "ResultDesc": "Invalid Account Number"}

        return {"ResultCode": 0, "ResultDesc": "Accepted"}

    async def handle_c2b_confirmation(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Process C2B confirmation: credit matched CASxxxxxx player or isolate in UNALLOCATED queue."""
        mpesa_receipt = str(payload.get("TransID") or "").strip()
        if not mpesa_receipt:
            raise InvalidTransactionError("Missing TransID in C2B confirmation")

        existing = (
            await self.db.execute(
                select(C2BTransaction).where(C2BTransaction.mpesa_receipt_number == mpesa_receipt)
            )
        ).scalar_one_or_none()
        if existing:
            return {"status": "duplicate_ignored", "mpesa_receipt": mpesa_receipt}

        amount = money(payload.get("TransAmount", "0"))
        phone_number = str(payload.get("MSISDN") or "").strip()
        account_reference = str(payload.get("BillRefNumber") or "").strip()
        tx_date = parse_daraja_timestamp(payload.get("TransTime"))

        player: Optional[Player] = None
        if account_reference:
            player = await self.wallet_service.players.get_by_account_reference(account_reference)

        mpesa_txn = MpesaTransaction(
            player_id=player.id if player else None,
            transaction_type=MpesaTransactionType.C2B,
            amount=amount,
            phone_number=phone_number,
            account_reference=account_reference,
            mpesa_receipt_number=mpesa_receipt,
            transaction_date=tx_date,
            status=TransactionStatus.COMPLETED,
            result_code=0,
            result_desc="C2B Confirmation Received",
            callback_payload=redact_dict(payload),
            processing_fee=Decimal("0.00"),
            net_amount=amount,
            completed_at=utc_now(),
        )
        self.db.add(mpesa_txn)
        await self.db.flush()

        c2b_txn = C2BTransaction(
            mpesa_transaction_id=mpesa_txn.id,
            amount=amount,
            phone_number=phone_number,
            account_reference=account_reference,
            mpesa_receipt_number=mpesa_receipt,
            transaction_date=tx_date,
            status=TransactionStatus.COMPLETED,
            confirmation_payload=redact_dict(payload),
            is_matched=bool(player),
            matched_player_id=player.id if player else None,
        )
        self.db.add(c2b_txn)
        await self.db.flush()

        if player:
            deposit = DepositRequest(
                player_id=player.id,
                amount=amount,
                currency="KES",
                payment_method="MPESA_C2B",
                phone_number=phone_number,
                status=TransactionStatus.PENDING,
                external_reference=mpesa_receipt,
                idempotency_key=f"C2B-{mpesa_receipt}",
                callback_received_at=utc_now(),
                meta={"account_reference": account_reference},
            )
            self.db.add(deposit)
            await self.db.flush()
            c2b_txn.deposit_request_id = deposit.id

            await self.wallet_service.credit_verified_deposit(
                deposit_request_id=deposit.id,
                mpesa_receipt_number=mpesa_receipt,
                amount=amount,
                transaction_date=tx_date,
                source_channel="C2B",
            )
            return {"status": "matched_and_credited", "player_id": str(player.id), "receipt": mpesa_receipt}

        # Never credit unidentified payment — isolate in UnmatchedPayment queue + 2120 liability
        unmatched = UnmatchedPayment(
            c2b_transaction_id=c2b_txn.id,
            amount=amount,
            phone_number=phone_number,
            account_reference=account_reference or "EMPTY",
            mpesa_receipt_number=mpesa_receipt,
            transaction_date=tx_date,
            reason=f"No player matches account reference '{account_reference}'",
            status="PENDING_INVESTIGATION",
        )
        self.db.add(unmatched)
        await self.db.flush()

        await self.wallet_service.record_unallocated_c2b_receipt(
            c2b_transaction_id=c2b_txn.id,
            mpesa_receipt_number=mpesa_receipt,
            amount=amount,
            account_reference=account_reference,
            transaction_date=tx_date,
        )
        return {"status": "queued_unallocated", "unmatched_id": str(unmatched.id), "receipt": mpesa_receipt}

    async def allocate_unmatched_payment(
        self,
        unmatched_id: UUID,
        player_id: UUID,
        admin_user_id: UUID,
        resolution_note: str,
    ) -> UnmatchedPayment:
        """Admin-audited allocation of an unmatched C2B receipt to a verified player."""
        unmatched = await self.db.get(UnmatchedPayment, unmatched_id)
        if not unmatched:
            raise InvalidTransactionError("Unmatched payment not found")
        if unmatched.status == "RESOLVED":
            raise InvalidTransactionError("Unmatched payment already resolved")

        player = await self.wallet_service.players.get(player_id)
        if not player:
            raise PlayerNotFoundError("Target player not found")

        c2b_txn = await self.db.get(C2BTransaction, unmatched.c2b_transaction_id)
        if not c2b_txn:
            raise InvalidTransactionError("Linked C2B transaction missing")

        deposit = DepositRequest(
            player_id=player.id,
            amount=unmatched.amount,
            currency="KES",
            payment_method="MPESA_C2B_ALLOCATED",
            phone_number=unmatched.phone_number,
            status=TransactionStatus.COMPLETED,
            external_reference=unmatched.mpesa_receipt_number,
            mpesa_receipt_number=unmatched.mpesa_receipt_number,
            transaction_date=unmatched.transaction_date,
            completed_at=utc_now(),
            idempotency_key=f"C2B-ALLOC-{unmatched.mpesa_receipt_number}",
            meta={"allocated_from_ref": unmatched.account_reference, "note": resolution_note},
        )
        self.db.add(deposit)
        await self.db.flush()

        je = await self.wallet_service.allocate_c2b_to_player(
            unmatched_id=unmatched.id,
            player_id=player.id,
            deposit_request_id=deposit.id,
            mpesa_receipt_number=unmatched.mpesa_receipt_number,
            amount=unmatched.amount,
            transaction_date=unmatched.transaction_date,
            admin_user_id=admin_user_id,
        )

        c2b_txn.is_matched = True
        c2b_txn.matched_player_id = player.id
        c2b_txn.deposit_request_id = deposit.id
        if c2b_txn.mpesa_transaction_id:
            mpesa_txn = await self.db.get(MpesaTransaction, c2b_txn.mpesa_transaction_id)
            if mpesa_txn:
                mpesa_txn.player_id = player.id

        unmatched.status = "RESOLVED"
        unmatched.investigated_by = admin_user_id
        unmatched.investigated_at = utc_now()
        unmatched.resolution_note = resolution_note
        unmatched.resolved_player_id = player.id
        unmatched.allocated_journal_entry_id = je.id

        self.db.add(
            AuditLog(
                admin_user_id=admin_user_id,
                action="ALLOCATE_UNMATCHED_PAYMENT",
                resource_type="UNMATCHED_PAYMENT",
                resource_id=unmatched.id,
                old_values={"status": "PENDING_INVESTIGATION", "account_reference": unmatched.account_reference},
                new_values={"status": "RESOLVED", "player_id": str(player.id), "note": resolution_note},
                success=True,
            )
        )
        await self.db.flush()
        return unmatched

    # ==================== B2C Payouts ====================

    async def initiate_withdrawal_payout(
        self,
        withdrawal_request_id: UUID,
        remarks: str = "Player withdrawal payout",
    ) -> B2CTransaction:
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise InvalidTransactionError("Withdrawal request not found")
        if withdrawal.status != WithdrawalStatus.APPROVED:
            raise InvalidTransactionError("Withdrawal must be APPROVED before B2C dispatch")
        if not withdrawal.reservation_ledger_id:
            raise InvalidTransactionError("Withdrawal funds must be reserved prior to B2C dispatch")

        existing = (
            await self.db.execute(
                select(B2CTransaction).where(B2CTransaction.withdrawal_request_id == withdrawal.id)
            )
        ).scalar_one_or_none()
        if existing:
            raise InvalidTransactionError("B2C transaction already initiated for this withdrawal")

        originator_id = f"ORIG-{uuid4().hex[:16].upper()}"
        formatted_phone = format_kenyan_msisdn(withdrawal.destination_phone)

        response = await self.client.b2c_payment(
            originator_conversation_id=originator_id,
            phone_number=formatted_phone,
            amount=withdrawal.amount,
            remarks=remarks,
            occasion=str(withdrawal.id)[:20],
            result_url=self.b2c_result_url,
            timeout_url=self.b2c_timeout_url,
        )

        conversation_id = response.get("ConversationID") or f"CONV-{uuid4().hex[:16].upper()}"
        b2c_txn = B2CTransaction(
            withdrawal_request_id=withdrawal.id,
            conversation_id=conversation_id,
            originator_conversation_id=response.get("OriginatorConversationID") or originator_id,
            amount=withdrawal.amount,
            phone_number=formatted_phone,
            remarks=remarks,
            command_id=settings.MPESA_B2C_COMMAND_ID,
            status=TransactionStatus.PENDING,
            submitted_at=utc_now(),
        )
        self.db.add(b2c_txn)
        withdrawal.status = WithdrawalStatus.PROCESSING
        await self.db.flush()
        return b2c_txn

    async def handle_b2c_result(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        result = payload.get("Result", {})
        conversation_id = result.get("ConversationID")
        originator_id = result.get("OriginatorConversationID")
        result_code = result.get("ResultCode")
        result_desc = result.get("ResultDesc", "")
        params = result.get("ResultParameters", {}).get("ResultParameter", []) or []
        param_map = {p.get("Key"): p.get("Value") for p in params if isinstance(p, dict)}
        receipt_id = result.get("TransactionID") or param_map.get("TransactionReceipt")

        b2c_txn = (
            await self.db.execute(
                select(B2CTransaction)
                .where(
                    (B2CTransaction.conversation_id == conversation_id)
                    | (B2CTransaction.originator_conversation_id == originator_id)
                )
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not b2c_txn:
            return {"status": "ignored", "reason": "Unknown B2C ConversationID"}

        if b2c_txn.status in (TransactionStatus.COMPLETED, TransactionStatus.FAILED):
            return {"status": "duplicate_ignored", "b2c_status": b2c_txn.status.value}

        withdrawal = await self.db.get(WithdrawalRequest, b2c_txn.withdrawal_request_id)
        now = utc_now()
        b2c_txn.result_payload = redact_dict(payload)
        b2c_txn.result_code = int(result_code) if result_code is not None else None
        b2c_txn.result_desc = result_desc
        b2c_txn.transaction_id = receipt_id

        if str(result_code) == "0":
            b2c_txn.status = TransactionStatus.COMPLETED
            b2c_txn.completed_at = now
            fee = money(param_map.get("TransactionFee", "0.00") or "0.00")
            b2c_txn.processing_fee = fee

            mpesa_txn = MpesaTransaction(
                player_id=withdrawal.player_id if withdrawal else None,
                transaction_type=MpesaTransactionType.B2C,
                amount=b2c_txn.amount,
                phone_number=b2c_txn.phone_number,
                mpesa_receipt_number=receipt_id,
                transaction_date=now,
                status=TransactionStatus.COMPLETED,
                result_code=0,
                result_desc=result_desc,
                conversation_id=b2c_txn.conversation_id,
                originator_conversation_id=b2c_txn.originator_conversation_id,
                callback_payload=redact_dict(payload),
                processing_fee=fee,
                net_amount=b2c_txn.amount,
                completed_at=now,
            )
            self.db.add(mpesa_txn)
            await self.db.flush()
            b2c_txn.mpesa_transaction_id = mpesa_txn.id

            if fee > Decimal("0.00"):
                self.db.add(
                    PaymentFee(
                        mpesa_transaction_id=mpesa_txn.id,
                        fee_type="B2C_FEE",
                        gross_amount=b2c_txn.amount,
                        fee_amount=fee,
                        net_amount=b2c_txn.amount,
                        description=f"B2C payout fee for {receipt_id}",
                    )
                )

            if withdrawal:
                await self.wallet_service.finalize_withdrawal_payout(
                    withdrawal_request_id=withdrawal.id,
                    mpesa_receipt_number=receipt_id or b2c_txn.conversation_id,
                    amount=b2c_txn.amount,
                    processing_fee=fee,
                    transaction_date=now,
                )
                withdrawal.status = WithdrawalStatus.COMPLETED
                withdrawal.completed_at = now

            await self.db.flush()
            return {"status": "completed", "transaction_id": receipt_id}

        # Confirmed failure -> mark failed and release reserved funds back to player available balance
        b2c_txn.status = TransactionStatus.FAILED
        if withdrawal:
            withdrawal.status = WithdrawalStatus.FAILED
            withdrawal.rejection_reason = result_desc or f"B2C failed (ResultCode={result_code})"
            if withdrawal.reservation_ledger_id:
                await self.wallet_service.release_withdrawal_reservation(
                    withdrawal.id,
                    f"B2C failure: {withdrawal.rejection_reason}",
                )
        await self.db.flush()
        return {"status": "failed", "result_code": result_code}

    async def handle_b2c_timeout(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Record timeout WITHOUT blindly releasing funds or retrying."""
        result = payload.get("Result", {})
        conversation_id = result.get("ConversationID")
        originator_id = result.get("OriginatorConversationID")
        result_desc = result.get("ResultDesc", "Daraja queue timeout")

        b2c_txn = (
            await self.db.execute(
                select(B2CTransaction).where(
                    (B2CTransaction.conversation_id == conversation_id)
                    | (B2CTransaction.originator_conversation_id == originator_id)
                )
            )
        ).scalar_one_or_none()

        if not b2c_txn:
            return {"status": "ignored", "reason": "Unknown B2C ConversationID"}

        if b2c_txn.status == TransactionStatus.COMPLETED:
            return {"status": "already_completed"}

        b2c_txn.timeout_payload = redact_dict(payload)
        b2c_txn.status = TransactionStatus.TIMEOUT
        b2c_txn.result_desc = result_desc

        withdrawal = await self.db.get(WithdrawalRequest, b2c_txn.withdrawal_request_id)
        if withdrawal and withdrawal.status == WithdrawalStatus.PROCESSING:
            withdrawal.status = WithdrawalStatus.TIMEOUT

        await self.db.flush()
        return {"status": "timeout_recorded", "requires_status_query": True}

    async def query_b2c_timeout_status(self, b2c_txn_id: UUID) -> Dict[str, Any]:
        """Query Safaricom TransactionStatus API before any retry/release decision."""
        b2c_txn = await self.db.get(B2CTransaction, b2c_txn_id)
        if not b2c_txn:
            raise InvalidTransactionError("B2C transaction not found")
        if b2c_txn.status != TransactionStatus.TIMEOUT:
            return {"status": b2c_txn.status.value, "message": "Not in TIMEOUT state"}

        response = await self.client.transaction_status(
            transaction_id=b2c_txn.transaction_id,
            originator_conversation_id=b2c_txn.originator_conversation_id,
            result_url=self.b2c_result_url,
            timeout_url=self.b2c_timeout_url,
        )
        b2c_txn.status_query_attempts += 1
        b2c_txn.last_status_query_at = utc_now()
        await self.db.flush()
        return {"status": "query_submitted", "daraja_response": response}