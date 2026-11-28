import httpx
import base64
import json
import logging
from datetime import datetime, timedelta
from typing import Optional, Dict, Any
from decimal import Decimal
from uuid import UUID, uuid4

from app.core.config import settings
from app.core.exceptions import (
    MpesaError,
    MpesaTimeoutError,
    MpesaValidationError,
    ConfigurationError,
)
from app.db.models import (
    MpesaTransaction,
    StkPushTransaction,
    C2BTransaction,
    B2CTransaction,
    TransactionStatus,
    MpesaTransactionType,
    DepositRequest,
    WithdrawalRequest,
)
from app.db.session import AsyncSession

logger = logging.getLogger(__name__)


class MpesaDarajaClient:
    """M-Pesa Daraja API client for STK Push, C2B, B2C operations."""

    def __init__(self):
        self.base_url = settings.MPESA_BASE_URL
        self.consumer_key = settings.MPESA_CONSUMER_KEY
        self.consumer_secret = settings.MPESA_CONSUMER_SECRET
        self.shortcode = settings.MPESA_SHORTCODE
        self.passkey = settings.MPESA_PASSKEY
        self.callback_secret = settings.MPESA_CALLBACK_SECRET
        self.initiator_name = settings.MPESA_INITIATOR_NAME
        self.security_credential = settings.MPESA_SECURITY_CREDENTIAL
        self.cert_path = settings.MPESA_CERT_PATH

        self._access_token: Optional[str] = None
        self._token_expires_at: Optional[datetime] = None
        self._client: Optional[httpx.AsyncClient] = None

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(
                timeout=settings.MPESA_TIMEOUT,
                verify=self.cert_path if self.cert_path else True,
            )
        return self._client

    async def close(self):
        if self._client:
            await self._client.aclose()
            self._client = None

    async def _get_access_token(self) -> str:
        """Get OAuth access token from Safaricom."""
        if self._access_token and self._token_expires_at and datetime.utcnow() < self._token_expires_at:
            return self._access_token

        auth_string = f"{self.consumer_key}:{self.consumer_secret}"
        encoded_auth = base64.b64encode(auth_string.encode()).decode()

        client = await self._get_client()
        response = await client.get(
            f"{self.base_url}/oauth/v1/generate?grant_type=client_credentials",
            headers={"Authorization": f"Basic {encoded_auth}"},
        )

        if response.status_code != 200:
            raise MpesaError(f"Failed to get access token: {response.text}")

        data = response.json()
        self._access_token = data["access_token"]
        expires_in = data.get("expires_in", 3600)
        self._token_expires_at = datetime.utcnow() + timedelta(seconds=expires_in - 60)

        return self._access_token

    def _generate_password(self, timestamp: str) -> str:
        """Generate STK Push password: base64(ShortCode + PassKey + Timestamp)."""
        data = f"{self.shortcode}{self.passkey}{timestamp}"
        return base64.b64encode(data.encode()).decode()

    async def _make_request(
        self,
        method: str,
        endpoint: str,
        payload: Dict[str, Any],
        headers: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        """Make authenticated request to Daraja API."""
        token = await self._get_access_token()
        client = await self._get_client()

        request_headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        if headers:
            request_headers.update(headers)

        url = f"{self.base_url}{endpoint}"

        try:
            if method.upper() == "POST":
                response = await client.post(url, json=payload, headers=request_headers)
            elif method.upper() == "GET":
                response = await client.get(url, params=payload, headers=request_headers)
            else:
                raise MpesaError(f"Unsupported HTTP method: {method}")

            if response.status_code >= 400:
                logger.error(f"Daraja API error: {response.status_code} - {response.text}")
                raise MpesaError(f"Daraja API error: {response.status_code} - {response.text}")

            return response.json()

        except httpx.TimeoutException:
            raise MpesaTimeoutError("Request to Daraja API timed out")
        except httpx.RequestError as e:
            raise MpesaError(f"Network error: {str(e)}")

    # ==================== STK Push ====================

    async def stk_push(
        self,
        phone_number: str,
        amount: Decimal,
        account_reference: str,
        transaction_desc: str,
        callback_url: str,
    ) -> Dict[str, Any]:
        """Initiate STK Push (Customer PayBill Online)."""
        timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
        password = self._generate_password(timestamp)

        # Format phone number to 254XXXXXXXXX
        formatted_phone = self._format_phone_number(phone_number)

        payload = {
            "BusinessShortCode": self.shortcode,
            "Password": password,
            "Timestamp": timestamp,
            "TransactionType": "CustomerPayBillOnline",
            "Amount": int(amount),
            "PartyA": formatted_phone,
            "PartyB": self.shortcode,
            "PhoneNumber": formatted_phone,
            "CallBackURL": callback_url,
            "AccountReference": account_reference,
            "TransactionDesc": transaction_desc,
        }

        return await self._make_request("POST", "/mpesa/stkpush/v1/processrequest", payload)

    async def stk_push_query(self, checkout_request_id: str) -> Dict[str, Any]:
        """Query STK Push transaction status."""
        timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
        password = self._generate_password(timestamp)

        payload = {
            "BusinessShortCode": self.shortcode,
            "Password": password,
            "Timestamp": timestamp,
            "CheckoutRequestID": checkout_request_id,
        }

        return await self._make_request("POST", "/mpesa/stkpushquery/v1/query", payload)

    # ==================== C2B ====================

    async def register_c2b_urls(
        self,
        validation_url: str,
        confirmation_url: str,
        response_type: str = "Completed",
    ) -> Dict[str, Any]:
        """Register C2B validation and confirmation URLs."""
        payload = {
            "ShortCode": self.shortcode,
            "ResponseType": response_type,
            "ValidationURL": validation_url,
            "ConfirmationURL": confirmation_url,
        }

        return await self._make_request("POST", "/mpesa/c2b/v1/registerurl", payload)

    async def simulate_c2b(
        self,
        phone_number: str,
        amount: Decimal,
        bill_ref_number: str,
        command_id: str = "CustomerPayBillOnline",
    ) -> Dict[str, Any]:
        """Simulate C2B transaction (sandbox only)."""
        formatted_phone = self._format_phone_number(phone_number)

        payload = {
            "ShortCode": self.shortcode,
            "CommandID": command_id,
            "Amount": int(amount),
            "Msisdn": formatted_phone,
            "BillRefNumber": bill_ref_number,
        }

        return await self._make_request("POST", "/mpesa/c2b/v1/simulate", payload)

    # ==================== B2C ====================

    async def b2c_payment(
        self,
        phone_number: str,
        amount: Decimal,
        remarks: str,
        occasion: Optional[str] = None,
        command_id: str = "BusinessPayment",
        callback_url: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Initiate B2C payment (Business to Customer)."""
        formatted_phone = self._format_phone_number(phone_number)

        payload = {
            "InitiatorName": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": command_id,
            "Amount": int(amount),
            "PartyA": self.shortcode,
            "PartyB": formatted_phone,
            "Remarks": remarks,
            "QueueTimeOutURL": callback_url or settings.MPESA_B2C_TIMEOUT_URL,
            "ResultURL": callback_url or settings.MPESA_B2C_RESULT_URL,
        }

        if occasion:
            payload["Occasion"] = occasion

        return await self._make_request("POST", "/mpesa/b2c/v1/paymentrequest", payload)

    # ==================== Account Balance ====================

    async def account_balance(self) -> Dict[str, Any]:
        """Query M-Pesa account balance."""
        timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
        password = self._generate_password(timestamp)

        payload = {
            "Initiator": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": "AccountBalance",
            "PartyA": self.shortcode,
            "IdentifierType": "4",
            "Remarks": "Balance inquiry",
            "QueueTimeOutURL": settings.MPESA_B2C_TIMEOUT_URL,
            "ResultURL": settings.MPESA_B2C_RESULT_URL,
        }

        return await self._make_request("POST", "/mpesa/accountbalance/v1/query", payload)

    # ==================== Transaction Status ====================

    async def transaction_status(
        self,
        transaction_id: str,
        originator_conversation_id: str,
    ) -> Dict[str, Any]:
        """Query transaction status."""
        timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
        password = self._generate_password(timestamp)

        payload = {
            "Initiator": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": "TransactionStatusQuery",
            "TransactionID": transaction_id,
            "PartyA": self.shortcode,
            "IdentifierType": "4",
            "ResultURL": settings.MPESA_B2C_RESULT_URL,
            "QueueTimeOutURL": settings.MPESA_B2C_TIMEOUT_URL,
            "Remarks": "Status query",
            "Occasion": originator_conversation_id,
        }

        return await self._make_request("POST", "/mpesa/transactionstatus/v1/query", payload)

    # ==================== Reversal ====================

    async def reversal(
        self,
        transaction_id: str,
        amount: Decimal,
        receiver_party: str = "11",
        remarks: str = "Reversal",
        originator_conversation_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Initiate transaction reversal."""
        timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
        password = self._generate_password(timestamp)

        payload = {
            "Initiator": self.initiator_name,
            "SecurityCredential": self.security_credential,
            "CommandID": "TransactionReversal",
            "TransactionID": transaction_id,
            "Amount": int(amount),
            "ReceiverParty": receiver_party,
            "ReceiverIdentifierType": "4",
            "ResultURL": settings.MPESA_B2C_RESULT_URL,
            "QueueTimeOutURL": settings.MPESA_B2C_TIMEOUT_URL,
            "Remarks": remarks,
        }

        if originator_conversation_id:
            payload["Occasion"] = originator_conversation_id

        return await self._make_request("POST", "/mpesa/reversal/v1/request", payload)

    # ==================== Helpers ====================

    def _format_phone_number(self, phone: str) -> str:
        """Format phone number to 254XXXXXXXXX."""
        phone = phone.strip().replace(" ", "").replace("-", "")
        if phone.startswith("+"):
            phone = phone[1:]
        if phone.startswith("0"):
            phone = "254" + phone[1:]
        elif phone.startswith("7") or phone.startswith("1"):
            phone = "254" + phone
        elif not phone.startswith("254"):
            phone = "254" + phone
        return phone

    def validate_callback_signature(self, payload: Dict[str, Any], signature: str) -> bool:
        """Validate callback signature (if using HMAC)."""
        if not self.callback_secret:
            return True  # Skip validation if no secret configured
        # Implement HMAC validation if needed
        return True


class MpesaService:
    """High-level M-Pesa service integrating with wallet and accounting."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.client = MpesaDarajaClient()
        self.stk_callback_url = settings.MPESA_STK_CALLBACK_URL
        self.c2b_validation_url = settings.MPESA_C2B_VALIDATION_URL
        self.c2b_confirmation_url = settings.MPESA_C2B_CONFIRMATION_URL
        self.b2c_callback_url = settings.MPESA_B2C_CALLBACK_URL

    async def close(self):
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
        """Initiate STK Push for deposit."""
        deposit = await self.db.get(DepositRequest, deposit_request_id)
        if not deposit:
            raise ValueError(f"Deposit request {deposit_request_id} not found")

        # Create STK Push transaction record
        stk_txn = StkPushTransaction(
            deposit_request_id=deposit_request_id,
            amount=amount,
            phone_number=phone_number,
            account_reference=account_reference,
            transaction_desc=transaction_desc,
            expires_at=datetime.utcnow() + timedelta(minutes=5),
        )
        self.db.add(stk_txn)
        await self.db.flush()

        try:
            # Call Daraja API
            response = await self.client.stk_push(
                phone_number=phone_number,
                amount=amount,
                account_reference=account_reference,
                transaction_desc=transaction_desc,
                callback_url=self.stk_callback_url,
            )

            # Update with response
            stk_txn.checkout_request_id = response.get("CheckoutRequestID", "")
            stk_txn.merchant_request_id = response.get("MerchantRequestID", "")
            stk_txn.status = TransactionStatus.PENDING

            # Update deposit request
            deposit.checkout_request_id = stk_txn.checkout_request_id
            deposit.merchant_request_id = stk_txn.merchant_request_id
            deposit.external_reference = stk_txn.checkout_request_id
            deposit.status = TransactionStatus.PENDING

            await self.db.flush()
            return stk_txn

        except Exception as e:
            stk_txn.status = TransactionStatus.FAILED
            stk_txn.result_desc = str(e)
            deposit.status = TransactionStatus.FAILED
            deposit.failed_reason = str(e)
            await self.db.flush()
            raise

    async def handle_stk_callback(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Process STK Push callback from Safaricom."""
        stk_callback = payload.get("Body", {}).get("stkCallback", {})
        checkout_request_id = stk_callback.get("CheckoutRequestID")
        merchant_request_id = stk_callback.get("MerchantRequestID")
        result_code = stk_callback.get("ResultCode")
        result_desc = stk_callback.get("ResultDesc")

        # Find STK transaction
        result = await self.db.execute(
            select(StkPushTransaction).where(
                StkPushTransaction.checkout_request_id == checkout_request_id
            )
        )
        stk_txn = result.scalar_one_or_none()

        if not stk_txn:
            logger.warning(f"STK callback for unknown checkout_request_id: {checkout_request_id}")
            return {"ResultCode": 0, "ResultDesc": "Accepted"}

        # Update STK transaction
        stk_txn.callback_received_at = datetime.utcnow()
        stk_txn.callback_payload = payload
        stk_txn.result_code = result_code
        stk_txn.result_desc = result_desc

        if result_code == 0:
            # Success - extract details
            callback_metadata = stk_callback.get("CallbackMetadata", {}).get("Item", [])
            for item in callback_metadata:
                if item.get("Name") == "MpesaReceiptNumber":
                    stk_txn.mpesa_receipt_number = item.get("Value")
                elif item.get("Name") == "TransactionDate":
                    date_str = str(item.get("Value"))
                    stk_txn.transaction_date = datetime.strptime(date_str, "%Y%m%d%H%M%S")
                elif item.get("Name") == "Amount":
                    stk_txn.amount = Decimal(str(item.get("Value")))

            stk_txn.status = TransactionStatus.COMPLETED

            # Update deposit request
            deposit = await self.db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit:
                deposit.status = TransactionStatus.COMPLETED
                deposit.mpesa_receipt_number = stk_txn.mpesa_receipt_number
                deposit.transaction_date = stk_txn.transaction_date
                deposit.callback_received_at = stk_txn.callback_received_at
                deposit.completed_at = datetime.utcnow()

            # Create M-Pesa transaction record
            mpesa_txn = MpesaTransaction(
                player_id=deposit.player_id if deposit else None,
                transaction_type=MpesaTransactionType.STK_PUSH,
                amount=stk_txn.amount,
                phone_number=stk_txn.phone_number,
                account_reference=stk_txn.account_reference,
                mpesa_receipt_number=stk_txn.mpesa_receipt_number,
                transaction_date=stk_txn.transaction_date,
                status=TransactionStatus.COMPLETED,
                result_code=result_code,
                result_desc=result_desc,
                checkout_request_id=checkout_request_id,
                merchant_request_id=merchant_request_id,
                callback_payload=payload,
                net_amount=stk_txn.amount,  # Will be adjusted with fees
            )
            self.db.add(mpesa_txn)
            await self.db.flush()

            stk_txn.mpesa_transaction_id = mpesa_txn.id

        else:
            stk_txn.status = TransactionStatus.FAILED

            deposit = await self.db.get(DepositRequest, stk_txn.deposit_request_id)
            if deposit:
                deposit.status = TransactionStatus.FAILED
                deposit.failed_reason = result_desc

        await self.db.flush()
        return {"ResultCode": 0, "ResultDesc": "Accepted"}

    async def query_stk_status(self, stk_txn_id: UUID) -> Dict[str, Any]:
        """Query STK Push status from Safaricom."""
        stk_txn = await self.db.get(StkPushTransaction, stk_txn_id)
        if not stk_txn:
            raise ValueError(f"STK transaction {stk_txn_id} not found")

        if stk_txn.status in [TransactionStatus.COMPLETED, TransactionStatus.FAILED, TransactionStatus.CANCELLED]:
            return {"status": stk_txn.status.value, "message": "Already finalized"}

        if stk_txn.query_attempts >= 5:
            stk_txn.status = TransactionStatus.EXPIRED
            await self.db.flush()
            return {"status": "EXPIRED", "message": "Max query attempts reached"}

        try:
            response = await self.client.stk_push_query(stk_txn.checkout_request_id)
            stk_txn.query_attempts += 1
            stk_txn.last_queried_at = datetime.utcnow()

            result_code = response.get("ResultCode")
            if result_code == "0":
                # Completed
                stk_txn.status = TransactionStatus.COMPLETED
                stk_txn.mpesa_receipt_number = response.get("MpesaReceiptNumber")
                stk_txn.result_desc = response.get("ResultDesc")
            elif result_code in ["1032", "1037", "1042"]:  # Pending
                stk_txn.status = TransactionStatus.PENDING
            else:
                stk_txn.status = TransactionStatus.FAILED
                stk_txn.result_desc = response.get("ResultDesc")

            await self.db.flush()
            return response

        except Exception as e:
            stk_txn.query_attempts += 1
            stk_txn.last_queried_at = datetime.utcnow()
            await self.db.flush()
            raise

    # ==================== C2B ====================

    async def register_c2b_urls(self) -> Dict[str, Any]:
        """Register C2B validation and confirmation URLs."""
        return await self.client.register_c2b_urls(
            validation_url=self.c2b_validation_url,
            confirmation_url=self.c2b_confirmation_url,
        )

    async def handle_c2b_validation(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Handle C2B validation request."""
        # Validate the payment - check if account reference matches a player
        account_ref = payload.get("BillRefNumber", "")
        amount = Decimal(str(payload.get("TransAmount", 0)))

        player = await self.db.execute(
            select(DepositRequest).where(DepositRequest.id == account_ref)
        )
        # In production, validate against player account_reference

        return {
            "ResultCode": 0,
            "ResultDesc": "Accepted",
            "ThirdPartyTransID": payload.get("TransID"),
        }

    async def handle_c2b_confirmation(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Handle C2B confirmation callback."""
        mpesa_receipt = payload.get("TransID")
        amount = Decimal(str(payload.get("TransAmount", 0)))
        phone_number = payload.get("MSISDN", "")
        account_reference = payload.get("BillRefNumber", "")
        transaction_date_str = payload.get("TransTime", "")
        transaction_date = datetime.strptime(transaction_date_str, "%Y%m%d%H%M%S") if transaction_date_str else datetime.utcnow()

        # Check for duplicate
        existing = await self.db.execute(
            select(C2BTransaction).where(C2BTransaction.mpesa_receipt_number == mpesa_receipt)
        )
        if existing.scalar_one_or_none():
            return {"ResultCode": 0, "ResultDesc": "Already processed"}

        # Try to match with player
        player = None
        deposit_request = None

        # Try to find player by account reference
        if account_reference:
            player_result = await self.db.execute(
                select(DepositRequest).where(DepositRequest.id == account_reference)
            )
            # Or match by player's account_reference
            # For now, create unmatched payment

        c2b_txn = C2BTransaction(
            amount=amount,
            phone_number=phone_number,
            account_reference=account_reference,
            mpesa_receipt_number=mpesa_receipt,
            transaction_date=transaction_date,
            status=TransactionStatus.COMPLETED,
            confirmation_payload=payload,
            is_matched=False,
        )
        self.db.add(c2b_txn)
        await self.db.flush()

        # Create M-Pesa transaction
        mpesa_txn = MpesaTransaction(
            transaction_type=MpesaTransactionType.C2B,
            amount=amount,
            phone_number=phone_number,
            account_reference=account_reference,
            mpesa_receipt_number=mpesa_receipt,
            transaction_date=transaction_date,
            status=TransactionStatus.COMPLETED,
            callback_payload=payload,
            net_amount=amount,
        )
        self.db.add(mpesa_txn)
        await self.db.flush()

        c2b_txn.mpesa_transaction_id = mpesa_txn.id

        # If matched with deposit request, link it
        if deposit_request:
            c2b_txn.deposit_request_id = deposit_request.id
            c2b_txn.is_matched = True
            c2b_txn.matched_player_id = deposit_request.player_id

            deposit_request.status = TransactionStatus.COMPLETED
            deposit_request.mpesa_receipt_number = mpesa_receipt
            deposit_request.transaction_date = transaction_date
            deposit_request.completed_at = datetime.utcnow()

        await self.db.flush()

        return {"ResultCode": 0, "ResultDesc": "Accepted"}

    # ==================== B2C ====================

    async def initiate_withdrawal_payout(
        self,
        withdrawal_request_id: UUID,
        phone_number: str,
        amount: Decimal,
        remarks: str = "Withdrawal payout",
    ) -> B2CTransaction:
        """Initiate B2C payout for withdrawal."""
        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_request_id)
        if not withdrawal:
            raise ValueError(f"Withdrawal request {withdrawal_request_id} not found")

        # Create B2C transaction record
        conversation_id = f"B2C-{uuid4().hex[:12].upper()}"
        originator_conversation_id = f"ORIG-{uuid4().hex[:12].upper()}"

        b2c_txn = B2CTransaction(
            withdrawal_request_id=withdrawal_request_id,
            conversation_id=conversation_id,
            originator_conversation_id=originator_conversation_id,
            amount=amount,
            phone_number=phone_number,
            remarks=remarks,
            command_id="BusinessPayment",
            status=TransactionStatus.PENDING,
        )
        self.db.add(b2c_txn)
        await self.db.flush()

        try:
            response = await self.client.b2c_payment(
                phone_number=phone_number,
                amount=amount,
                remarks=remarks,
                callback_url=self.b2c_callback_url,
            )

            b2c_txn.status = TransactionStatus.PENDING
            b2c_txn.result_payload = response
            b2c_txn.submitted_at = datetime.utcnow()

            withdrawal.status = TransactionStatus.PROCESSING

            await self.db.flush()
            return b2c_txn

        except Exception as e:
            b2c_txn.status = TransactionStatus.FAILED
            b2c_txn.result_desc = str(e)
            withdrawal.status = TransactionStatus.FAILED
            await self.db.flush()
            raise

    async def handle_b2c_result(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Handle B2C result callback."""
        result = payload.get("Result", {})
        conversation_id = result.get("ConversationID")
        originator_conversation_id = result.get("OriginatorConversationID")
        result_code = result.get("ResultCode")
        result_desc = result.get("ResultDesc")
        result_parameters = result.get("ResultParameters", {}).get("ResultParameter", [])

        # Extract transaction details
        transaction_id = None
        for param in result_parameters:
            if param.get("Key") == "TransactionID":
                transaction_id = param.get("Value")

        b2c_result = await self.db.execute(
            select(B2CTransaction).where(B2CTransaction.conversation_id == conversation_id)
        )
        b2c_txn = b2c_result.scalar_one_or_none()

        if not b2c_txn:
            logger.warning(f"B2C result for unknown conversation_id: {conversation_id}")
            return {"ResultCode": 0, "ResultDesc": "Accepted"}

        b2c_txn.result_payload = payload
        b2c_txn.result_code = result_code
        b2c_txn.result_desc = result_desc
        b2c_txn.transaction_id = transaction_id

        withdrawal = await self.db.get(WithdrawalRequest, b2c_txn.withdrawal_request_id)

        if result_code == 0:
            b2c_txn.status = TransactionStatus.COMPLETED
            b2c_txn.completed_at = datetime.utcnow()

            if withdrawal:
                withdrawal.status = TransactionStatus.COMPLETED
                withdrawal.completed_at = datetime.utcnow()
        else:
            b2c_txn.status = TransactionStatus.FAILED

            if withdrawal:
                withdrawal.status = TransactionStatus.FAILED

        # Create M-Pesa transaction
        mpesa_txn = MpesaTransaction(
            player_id=withdrawal.player_id if withdrawal else None,
            transaction_type=MpesaTransactionType.B2C,
            amount=b2c_txn.amount,
            phone_number=b2c_txn.phone_number,
            mpesa_receipt_number=transaction_id,
            status=b2c_txn.status,
            result_code=result_code,
            result_desc=result_desc,
            conversation_id=conversation_id,
            originator_conversation_id=originator_conversation_id,
            callback_payload=payload,
            net_amount=b2c_txn.amount,
        )
        self.db.add(mpesa_txn)
        await self.db.flush()

        b2c_txn.mpesa_transaction_id = mpesa_txn.id
        await self.db.flush()

        return {"ResultCode": 0, "ResultDesc": "Accepted"}

    async def handle_b2c_timeout(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Handle B2C timeout callback."""
        result = payload.get("Result", {})
        conversation_id = result.get("ConversationID")
        originator_conversation_id = result.get("OriginatorConversationID")
        result_desc = result.get("ResultDesc", "Timeout")

        b2c_result = await self.db.execute(
            select(B2CTransaction).where(B2CTransaction.conversation_id == conversation_id)
        )
        b2c_txn = b2c_result.scalar_one_or_none()

        if b2c_txn:
            b2c_txn.timeout_payload = payload
            b2c_txn.status = TransactionStatus.TIMEOUT
            b2c_txn.result_desc = result_desc

            withdrawal = await self.db.get(WithdrawalRequest, b2c_txn.withdrawal_request_id)
            if withdrawal:
                withdrawal.status = TransactionStatus.TIMEOUT

            await self.db.flush()

        return {"ResultCode": 0, "ResultDesc": "Accepted"}